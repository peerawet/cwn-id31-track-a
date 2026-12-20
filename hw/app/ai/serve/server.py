"""BloodCount GPU serving · FastAPI + YOLO11s + micro-batching (1 process = 1 GPU, 1 inference thread).

POST /predict   body = image bytes (Content-Type image/jpeg) -> 200
    {"boxes": [{"cls": "RBC", "conf": 0.9134, "xyxy": [x1, y1, x2, y2]}], "conf_threshold": 0.25, "imgsz": 640}
    every box with conf >= MIN_CONF (0.10) is returned; pixel coordinates of the ORIGINAL image.
    X-Request-Id and X-Upstream are added by NGINX (not here). X-Item-Name / X-Attempt are ignored (mock only).
    The API key is checked by NGINX (401 never reaches this process); no key lives here.
GET  /health    200 {"status":"ready",...} only after load + warm-up, else 503

Environment (set by cluster.sh):
  MODEL_PATH      best.pt / baseline.pt ; the value "fake" (or FAKE_MODEL=1) = fake model on CPU, no torch needed
  MODE            single (1 image per model call) | micro (every waiting image, <= MAX_BATCH, wait <= MAX_WAIT_MS)
  MAX_BATCH=32  MAX_WAIT_MS=5  IMGSZ=640  MIN_CONF=0.10  CONF_THRESHOLD=0.25  SERVER_ID  FAKE_LATENCY_MS=20
Run:  python -m uvicorn server:app --host 127.0.0.1 --port 8101 --workers 1 --no-access-log
"""
import asyncio
import hashlib
import os
import queue
import threading
import time
from contextlib import asynccontextmanager

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

MODEL_PATH = os.environ.get("MODEL_PATH", "best.pt")
FAKE = MODEL_PATH == "fake" or os.environ.get("FAKE_MODEL", "") == "1"
MODE = os.environ.get("MODE", "micro").lower()
IMGSZ = int(os.environ.get("IMGSZ", "640"))
MIN_CONF = float(os.environ.get("MIN_CONF", "0.10"))
CONF_THRESHOLD = float(os.environ.get("CONF_THRESHOLD", "0.25"))
MAX_WAIT_MS = float(os.environ.get("MAX_WAIT_MS", "5"))
SERVER_ID = os.environ.get("SERVER_ID", "server-1")
FAKE_LATENCY_MS = float(os.environ.get("FAKE_LATENCY_MS", "20"))
MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_MB", "32")) * 1024 * 1024
GPU_MEM_FRACTION = float(os.environ.get("GPU_MEM_FRACTION", "0"))

if MODE not in ("single", "micro"):
    raise SystemExit(f"MODE must be 'single' or 'micro', got {MODE!r}")
MAX_BATCH = 1 if MODE == "single" else int(os.environ.get("MAX_BATCH", "32"))


class FakeModel:
    """CPU stand-in: deterministic boxes derived from the image bytes (same image -> same answer)."""
    names = {0: "RBC", 1: "WBC", 2: "Platelets"}

    def predict(self, images):
        time.sleep(FAKE_LATENCY_MS / 1000.0)            # one "model call" costs the same for any batch size
        out = []
        for img in images:
            h, w = img.shape[:2]
            seed = int.from_bytes(hashlib.sha256(img[::16, ::16].tobytes()).digest()[:8], "big")
            rng = np.random.default_rng(seed)
            dets = []
            for _ in range(int(rng.integers(3, 9))):
                c = int(rng.choice(3, p=[0.7, 0.1, 0.2]))
                x1, y1 = float(rng.uniform(0, w * 0.8)), float(rng.uniform(0, h * 0.8))
                x2, y2 = x1 + float(rng.uniform(w * 0.03, w * 0.2)), y1 + float(rng.uniform(h * 0.03, h * 0.2))
                dets.append((c, float(rng.uniform(0.12, 0.99)), [x1, y1, min(x2, w), min(y2, h)]))
            out.append(dets)
        return out


class YoloModel:
    def __init__(self):
        import torch
        from ultralytics import YOLO
        self.device = "cuda:0" if torch.cuda.is_available() else "cpu"
        if self.device != "cpu" and 0 < GPU_MEM_FRACTION < 1:
            torch.cuda.set_per_process_memory_fraction(GPU_MEM_FRACTION, 0)
        self.model = YOLO(MODEL_PATH)
        self.model.to(self.device)
        self.names = dict(self.model.names)

    def predict(self, images):
        results = self.model.predict(images, imgsz=IMGSZ, conf=MIN_CONF, verbose=False)
        out = []
        for r in results:
            b = r.boxes
            out.append(list(zip(b.cls.cpu().numpy().astype(int).tolist(), b.conf.cpu().numpy().tolist(),
                                b.xyxy.cpu().numpy().tolist())))
        return out


class Job:
    __slots__ = ("image", "loop", "future")

    def __init__(self, image, loop):
        self.image, self.loop, self.future = image, loop, loop.create_future()


class InferenceWorker(threading.Thread):
    """The only thread that touches the model (load, warm-up and every call)."""

    def __init__(self):
        super().__init__(name="inference-worker", daemon=True)
        self.jobs: "queue.Queue[Job | None]" = queue.Queue()
        self.ready = threading.Event()
        self.error = None
        self.model = None
        self.device = "cpu"
        self.names = {}

    def _load(self):
        self.model = FakeModel() if FAKE else YoloModel()
        self.device = "cpu" if FAKE else self.model.device
        self.names = dict(self.model.names)
        dummy = np.random.default_rng(0).integers(0, 255, (IMGSZ, IMGSZ, 3), dtype=np.uint8)
        self.model.predict([dummy])
        if not FAKE:
            for n in range(1, MAX_BATCH + 1):            # every batch size this mode can produce
                self.model.predict([dummy] * n)

    def _take_batch(self):
        first = self.jobs.get()
        if first is None:
            return None
        batch = [first]
        if MAX_BATCH > 1:
            deadline = time.perf_counter() + MAX_WAIT_MS / 1000.0
            while len(batch) < MAX_BATCH:
                try:
                    rem = deadline - time.perf_counter()
                    job = self.jobs.get_nowait() if rem <= 0 else self.jobs.get(timeout=rem)
                except queue.Empty:
                    break
                if job is None:
                    self.jobs.put(None)
                    break
                batch.append(job)
        return batch

    def run(self):
        try:
            self._load()
        except Exception as exc:
            self.error = f"{type(exc).__name__}: {exc}"
            self.ready.set()
            return
        self.ready.set()
        while True:
            batch = self._take_batch()
            if batch is None:
                return
            try:
                results = self.model.predict([j.image for j in batch])
                for job, dets in zip(batch, results):
                    body = {
                        "boxes": [{"cls": self.names.get(c, str(c)), "conf": round(float(p), 4),
                                   "xyxy": [round(float(v)) for v in xy]}
                                  for c, p, xy in dets if p >= MIN_CONF],
                        "conf_threshold": CONF_THRESHOLD,
                        "imgsz": IMGSZ,
                    }
                    job.loop.call_soon_threadsafe(_resolve, job.future, body, None)
            except Exception as exc:
                for job in batch:
                    job.loop.call_soon_threadsafe(_resolve, job.future, None, exc)


def _resolve(future, value, exc):
    if future.done():
        return
    future.set_exception(exc) if exc is not None else future.set_result(value)


worker = InferenceWorker()


@asynccontextmanager
async def lifespan(app: FastAPI):
    worker.start()
    await asyncio.to_thread(worker.ready.wait)           # port opens only after warm-up
    if worker.error:
        raise RuntimeError(f"model startup failed: {worker.error}")
    yield
    worker.jobs.put(None)


app = FastAPI(title="BloodCount predict", lifespan=lifespan)


@app.get("/health")
async def health():
    ok = worker.ready.is_set() and worker.error is None and worker.is_alive()
    return JSONResponse({
        "status": "ready" if ok else "not_ready", "server": SERVER_ID, "mode": MODE, "max_batch": MAX_BATCH,
        "max_wait_ms": MAX_WAIT_MS if MODE == "micro" else 0, "imgsz": IMGSZ, "device": worker.device,
        "model": "fake" if FAKE else os.path.basename(MODEL_PATH), "classes": list(worker.names.values()),
        "queue_len": worker.jobs.qsize(),
    }, status_code=200 if ok else 503)


def _decode(data: bytes):
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


@app.post("/predict")
async def predict(request: Request):
    data = await request.body()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="image too large")
    image = await asyncio.to_thread(_decode, data) if data else None
    if image is None:
        raise HTTPException(status_code=400, detail="body is not a readable image")
    job = Job(image, asyncio.get_running_loop())
    worker.jobs.put(job)
    try:
        return await job.future
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"inference failed: {type(exc).__name__}")
