#!/usr/bin/env python3
"""BloodCount · B10 — เตรียมข้อมูล · เทรน YOLO11s · วัด validation (ไฟล์เดียว 3 คำสั่งย่อย)

  python train.py prepare  [--synthetic | --src DIR]   -> data/ · split.json · DATA-CARD.md
  python train.py train    [--epochs 50 ...]           -> train-log.csv · val-log.csv · weights/ ·
                                                          train-config.json · model-card.json · curves.png
  python train.py validate --weights W.pt              -> val-sweep (กวาด conf บน validation เท่านั้น)
  python train.py all                                  -> prepare + train (+ validate ในตัว)

กติกา: SEED จาก nonce · ใช้เฉพาะ train/valid · ไม่แตะ Test Set · ไม่มี key ในไฟล์
(ROBOFLOW_API_KEY อ่านจาก env เท่านั้น) · หยุดเองก่อน 55 นาที · baseline.pt = จบ epoch 3
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import random
import shutil
import sys
import time
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

NONCE = "xg9wnlaprsnn"
SEED = int(hashlib.sha256(NONCE.encode()).hexdigest()[:8], 16)
TAG = os.environ.get("STUDENT_TAG", "hw-31a-xg9wnl")
CLASSES = ["Platelets", "RBC", "WBC"]  # id 0,1,2 ตามตารางโจทย์ (ยึดชื่อคลาส)
SHORT = {"Platelets": "plt", "RBC": "rbc", "WBC": "wbc"}
N_TRAIN, N_VAL = 255, 73
TIME_LIMIT_S = 55 * 60
BASELINE_EPOCH = 3
SWEEP = [round(0.10 + 0.05 * i, 2) for i in range(15)]  # 0.10 … 0.80

HERE = Path(__file__).resolve().parent
LOG_HEADER_TRAIN = ["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"]
LOG_HEADER_VAL = ["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"]


def now_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def seed_all(seed: int) -> None:
    random.seed(seed)
    os.environ["PYTHONHASHSEED"] = str(seed)
    try:
        import numpy as np
        np.random.seed(seed % (2**32))
    except Exception:
        pass
    try:
        import torch
        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)
    except Exception:
        pass


# --------------------------------------------------------------------------- status rule (BR-R1..R4)
def status_of(rbc: int, wbc: int, plt: int) -> str:
    total = rbc + wbc + plt
    if total == 0 or total > 40:
        return "INVALID"
    if wbc >= 3 or rbc < 5:
        return "ALERT"
    if wbc == 2 or plt >= 4 or 5 <= rbc <= 7:
        return "WARN"
    return "OK"


# --------------------------------------------------------------------------- prepare
def _write_yaml(data_dir: Path) -> Path:
    y = data_dir / "data.yaml"
    y.write_text(
        f"path: {data_dir}\ntrain: train/images\nval: valid/images\n"
        "names:\n" + "".join(f"  {i}: {n}\n" for i, n in enumerate(CLASSES))
    )
    return y


def _synth(data_dir: Path, n_train: int, n_val: int, size=(320, 240)) -> None:
    from PIL import Image, ImageDraw
    rng = random.Random(SEED)
    for split, n in (("train", n_train), ("valid", n_val)):
        (data_dir / split / "images").mkdir(parents=True, exist_ok=True)
        (data_dir / split / "labels").mkdir(parents=True, exist_ok=True)
        for i in range(n):
            w, h = size
            im = Image.new("RGB", size, (235, 200, 205))
            d = ImageDraw.Draw(im)
            lines = []
            cells = [(1, rng.randint(3, 14), 14, (200, 60, 70)),
                     (2, rng.randint(0, 2), 26, (90, 60, 150)),
                     (0, rng.randint(0, 5), 6, (120, 90, 110))]
            for cls, k, r, col in cells:
                for _ in range(k):
                    cx, cy = rng.randint(r, w - r), rng.randint(r, h - r)
                    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)
                    lines.append(f"{cls} {cx / w:.6f} {cy / h:.6f} {2 * r / w:.6f} {2 * r / h:.6f}")
            name = f"syn_{split}_{i:03d}"
            im.save(data_dir / split / "images" / f"{name}.jpg", quality=92)
            (data_dir / split / "labels" / f"{name}.txt").write_text("\n".join(lines) + ("\n" if lines else ""))


def _download_roboflow(dest: Path) -> Path:
    key = os.environ.get("ROBOFLOW_API_KEY")
    if not key:
        sys.exit("ต้องตั้ง env ROBOFLOW_API_KEY (หรือใช้ --src / --synthetic)")
    meta_url = f"https://universe.roboflow.com/ds/__"  # placeholder ไม่ใช้
    # Roboflow API: https://api.roboflow.com/{workspace}/{project}/{version}/yolov8?api_key=...
    api = f"https://api.roboflow.com/roboflow-100/bccd-ouzjz/2/yolov8?api_key={key}"
    with urllib.request.urlopen(api, timeout=60) as r:
        info = json.load(r)
    link = info["export"]["link"]
    dest.mkdir(parents=True, exist_ok=True)
    zp = dest / "dl.zip"
    urllib.request.urlretrieve(link, zp)
    ex = dest / "raw"
    with zipfile.ZipFile(zp) as z:
        for m in z.namelist():  # กัน path traversal
            if Path(m).is_absolute() or ".." in Path(m).parts:
                sys.exit("zip ไม่ปลอดภัย")
        z.extractall(ex)
    zp.unlink()
    return ex


def _class_remap(src: Path) -> dict[int, int]:
    import yaml
    y = yaml.safe_load((src / "data.yaml").read_text())
    names = y["names"]
    names = [names[k] for k in sorted(names)] if isinstance(names, dict) else list(names)
    low = {n.lower(): i for i, n in enumerate(CLASSES)}
    return {i: low[n.lower()] for i, n in enumerate(names)}


def _copy_split(src: Path, dst: Path, split_src: str, split_dst: str, remap: dict[int, int] | None):
    out_i, out_l = dst / split_dst / "images", dst / split_dst / "labels"
    out_i.mkdir(parents=True, exist_ok=True)
    out_l.mkdir(parents=True, exist_ok=True)
    for img in sorted((src / split_src / "images").iterdir()):
        if img.suffix.lower() not in (".jpg", ".jpeg", ".png"):
            continue
        shutil.copy2(img, out_i / img.name)
        lab = src / split_src / "labels" / (img.stem + ".txt")
        txt = lab.read_text() if lab.exists() else ""
        if remap:
            rows = []
            for ln in txt.splitlines():
                p = ln.split()
                if p:
                    p[0] = str(remap[int(p[0])])
                    rows.append(" ".join(p))
            txt = "\n".join(rows) + ("\n" if rows else "")
        (out_l / (img.stem + ".txt")).write_text(txt)


def _counts(labels_dir: Path) -> dict:
    per = {c: 0 for c in CLASSES}
    imgs = {c: 0 for c in CLASSES}
    n = 0
    mx = {c: 0 for c in CLASSES}
    for f in sorted(labels_dir.glob("*.txt")):
        n += 1
        c = {k: 0 for k in CLASSES}
        for ln in f.read_text().splitlines():
            if ln.strip():
                c[CLASSES[int(ln.split()[0])]] += 1
        for k in CLASSES:
            per[k] += c[k]
            imgs[k] += 1 if c[k] else 0
            mx[k] = max(mx[k], c[k])
    return {"images": n, "boxes": per, "images_with": imgs, "max_per_image": mx}


def cmd_prepare(a) -> dict:
    data = Path(a.data).resolve()
    out = Path(a.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    if data.exists():
        shutil.rmtree(data)
    data.mkdir(parents=True)
    if a.synthetic:
        _synth(data, a.n_train, a.n_val)
        source = "synthetic (สร้างเองสำหรับทดสอบท่อเทรน ไม่ใช่ข้อมูลจริง)"
        want_t, want_v = a.n_train, a.n_val
    else:
        src = Path(a.src) if a.src else _download_roboflow(data.parent / "_download")
        remap = _class_remap(src)
        # อ่านเฉพาะ train และ valid — ไม่เปิดโฟลเดอร์ test เลย
        _copy_split(src, data, "train", "train", remap)
        _copy_split(src, data, "valid" if (src / "valid").exists() else "val", "valid", remap)
        source = "Roboflow bccd-ouzjz v2 (roboflow-100) · CC BY 4.0"
        want_t, want_v = N_TRAIN, N_VAL
    _write_yaml(data)

    split = {}
    for key, sub in (("train", "train"), ("val", "valid")):
        items = []
        for img in sorted((data / sub / "images").iterdir()):
            items.append({"id": img.name, "sha256": sha256_file(img)})
        split[key] = items
    if (len(split["train"]), len(split["val"])) != (want_t, want_v):
        sys.exit(f"จำนวนไม่ตรง: train={len(split['train'])} val={len(split['val'])} ต้องเป็น {want_t}/{want_v}")
    overlap = {i["sha256"] for i in split["train"]} & {i["sha256"] for i in split["val"]}
    split["_note"] = "train/val ไม่มีภาพ sha256 ซ้ำกัน" if not overlap else f"พบซ้ำ {len(overlap)} ภาพ"
    (out / "split.json").write_text(json.dumps(split, indent=1, ensure_ascii=False))

    ct, cv = _counts(data / "train" / "labels"), _counts(data / "valid" / "labels")
    rows = "\n".join(
        f"| {c} (`{SHORT[c]}`) | {ct['boxes'][c]} | {ct['images_with'][c]} | {cv['boxes'][c]} | {cv['images_with'][c]} | {cv['max_per_image'][c]} |"
        for c in CLASSES)
    (out / "DATA-CARD.md").write_text(
        f"# DATA-CARD · {TAG}\n\n- แหล่งข้อมูล: {source}\n- seed: {SEED} (nonce `{NONCE}`)\n"
        f"- Train: **{ct['images']}** ภาพ · Validation: **{cv['images']}** ภาพ · รวม {ct['images'] + cv['images']}\n"
        "- Test Set: ไม่ได้ใช้และไม่ได้เปิดอ่านในการเตรียมข้อมูล/เทรน/เลือก checkpoint/เลือก conf_threshold\n"
        f"- train/val ซ้ำกัน (sha256): {len(overlap)} ภาพ\n\n"
        "| คลาส | กรอบ train | ภาพที่มี (train) | กรอบ val | ภาพที่มี (val) | มากสุด/ภาพ (val) |\n|---|---|---|---|---|---|\n"
        f"{rows}\n\nตัวเลขทั้งหมดนับจากไฟล์ label ที่ใช้จริง\n")
    print(f"prepare OK train={ct['images']} val={cv['images']}")
    return {"data_yaml": str(data / "data.yaml")}


# --------------------------------------------------------------------------- validate
def _gt_counts(label_file: Path) -> dict:
    c = {"plt": 0, "rbc": 0, "wbc": 0}
    if label_file.exists():
        for ln in label_file.read_text().splitlines():
            if ln.strip():
                c[SHORT[CLASSES[int(ln.split()[0])]]] += 1
    return c


def predict_boxes(weights: Path, data: Path, imgsz: int, device: str, min_conf=0.10) -> dict:
    from ultralytics import YOLO
    m = YOLO(str(weights))
    out = {}
    imgs = sorted((data / "valid" / "images").iterdir())
    for i in range(0, len(imgs), 16):
        res = m.predict([str(p) for p in imgs[i:i + 16]], imgsz=imgsz, conf=min_conf,
                        device=device, verbose=False)
        for p, r in zip(imgs[i:i + 16], res):
            out[p.name] = [(SHORT[m.names[int(c)]], float(s))
                           for c, s in zip(r.boxes.cls.tolist(), r.boxes.conf.tolist())]
    return out


def sweep(boxes: dict, data: Path) -> dict:
    gts = {n: _gt_counts(data / "valid" / "labels" / (Path(n).stem + ".txt")) for n in boxes}
    results = []
    for t in SWEEP:
        agree = 0
        tp = {"wbc": 0, "plt": 0}
        npred = {"wbc": 0, "plt": 0}
        ngt = {"wbc": 0, "plt": 0}
        for n, bl in boxes.items():
            pc = {"plt": 0, "rbc": 0, "wbc": 0}
            for c, s in bl:
                if s >= t:
                    pc[c] += 1
            g = gts[n]
            agree += status_of(**pc) == status_of(**g)
            for k in tp:
                tp[k] += min(pc[k], g[k]); npred[k] += pc[k]; ngt[k] += g[k]
        f1s = []
        for k in tp:
            pr = tp[k] / npred[k] if npred[k] else 0.0
            rc = tp[k] / ngt[k] if ngt[k] else 0.0
            f1s.append(2 * pr * rc / (pr + rc) if pr + rc else 0.0)
        results.append({"conf": t, "status_agreement": round(100.0 * agree / len(boxes), 4),
                        "macro_f1_wbc_plt": round(sum(f1s) / 2, 4)})
    best = max(r["status_agreement"] for r in results)
    tied = [r for r in results if r["status_agreement"] == best]
    bf = max(r["macro_f1_wbc_plt"] for r in tied)
    tied = [r for r in tied if r["macro_f1_wbc_plt"] == bf]
    chosen = tied[len(tied) // 2]  # ค่ากลางของ plateau
    return {"n_images": len(boxes), "sweep": results, "chosen_conf": chosen["conf"],
            "status_agreement_at_chosen": chosen["status_agreement"]}


def cmd_validate(a) -> dict:
    data = Path(a.data).resolve()
    boxes = predict_boxes(Path(a.weights), data, a.imgsz, a.device)
    res = sweep(boxes, data)
    if a.conf is not None:  # ใช้ conf เดียวกันกับโมเดลหลัก (เช่นกับ baseline)
        res["chosen_conf"] = a.conf
        res["status_agreement_at_chosen"] = next(r["status_agreement"] for r in res["sweep"] if r["conf"] == a.conf)
    print(json.dumps({k: v for k, v in res.items() if k != "sweep"}))
    return res


# --------------------------------------------------------------------------- train
def cmd_train(a) -> None:
    import torch
    from ultralytics import YOLO

    out = Path(a.out).resolve()
    data = Path(a.data).resolve()
    yaml_path = data / "data.yaml"
    if not yaml_path.exists():
        sys.exit("ยังไม่มีข้อมูล: รัน prepare ก่อน")
    wdir = out / "weights"
    wdir.mkdir(parents=True, exist_ok=True)
    device = a.device or ("0" if torch.cuda.is_available() else "cpu")
    seed_all(SEED)

    t0 = time.time()
    ts_start = now_utc()
    f_tr = open(out / "train-log.csv", "w", newline="")
    f_va = open(out / "val-log.csv", "w", newline="")
    w_tr, w_va = csv.writer(f_tr), csv.writer(f_va)
    w_tr.writerow(LOG_HEADER_TRAIN)
    w_va.writerow(LOG_HEADER_VAL)
    state = {"step": 0, "stopped_by_time": False, "baseline": False, "last_val_epoch": 0, "best_epoch": None}

    def gpu_mb() -> float:
        return round(torch.cuda.memory_reserved() / 1048576, 1) if torch.cuda.is_available() else 0.0

    def on_batch_end(tr):
        state["step"] += 1
        tl = tr.tloss
        if isinstance(tl, dict):
            loss = sum(float(v) for v in tl.values())
        else:
            loss = float(tl.sum()) if hasattr(tl, "sum") else float(tl)
        lr = tr.optimizer.param_groups[0]["lr"]
        w_tr.writerow([TAG, now_utc(), state["step"], tr.epoch + 1, f"{loss:.6f}", f"{lr:.8f}", gpu_mb()])
        f_tr.flush()
        if time.time() - t0 > a.time_limit:
            state["stopped_by_time"] = True
            tr.stop = True

    def on_epoch_end(tr):
        ep = tr.epoch + 1
        if ep > tr.epochs or ep <= state["last_val_epoch"]:  # final_eval ของ ultralytics ไม่นับเป็น epoch
            return
        state["last_val_epoch"] = ep
        m = tr.metrics or {}
        vl = sum(float(m.get(k, 0.0)) for k in ("val/box_loss", "val/cls_loss", "val/dfl_loss"))
        w_va.writerow([TAG, now_utc(), tr.epoch + 1, state["step"], f"{vl:.6f}",
                       f"{float(m.get('metrics/mAP50(B)', 0.0)):.6f}"])
        f_va.flush()
        if time.time() - t0 > a.time_limit:
            state["stopped_by_time"] = True
            tr.stop = True

    def on_model_save(tr):
        # เรียกหลัง save_model: last.pt = สถานะจบ epoch นี้ (epoch แรก = 1)
        if tr.epoch + 1 == BASELINE_EPOCH and not state["baseline"]:
            shutil.copy2(tr.last, wdir / "baseline.pt")
            from ultralytics.utils.torch_utils import strip_optimizer
            strip_optimizer(wdir / "baseline.pt")
            state["baseline"] = True

    model = YOLO(a.model)
    model.add_callback("on_train_batch_end", on_batch_end)
    model.add_callback("on_fit_epoch_end", on_epoch_end)
    model.add_callback("on_model_save", on_model_save)
    aug = dict(fliplr=0.5, flipud=0.5, mosaic=1.0, close_mosaic=min(10, max(0, a.epochs - 1)),
               scale=0.3, translate=0.1, degrees=0.0, hsv_h=0.015, hsv_s=0.5, hsv_v=0.3,
               mixup=0.0, copy_paste=0.0)
    model.train(data=str(yaml_path), epochs=a.epochs, imgsz=a.imgsz, batch=a.batch, seed=SEED,
                deterministic=True, device=device, patience=a.epochs, save_period=1,
                workers=a.workers, cache=a.cache, nbs=a.batch,  # nbs=batch → 1 batch = 1 optimizer step
                project=str(out / "runs"), name="train", exist_ok=True, plots=False, amp=(device != "cpu"),
                **aug)
    t1 = time.time()
    ts_end = now_utc()
    f_tr.close(); f_va.close()

    run_w = out / "runs" / "train" / "weights"
    shutil.copy2(run_w / "best.pt", wdir / "best.pt")
    if not (wdir / "baseline.pt").exists():
        print("WARN: ไม่มี baseline.pt (เทรนไม่ถึง epoch 3)", file=sys.stderr)

    # เลือก conf_threshold จาก validation เท่านั้น (ค่าเดียว ใช้ทั้ง best และ baseline)
    boxes = predict_boxes(wdir / "best.pt", data, a.imgsz, device if device != "0" else "0")
    sw = sweep(boxes, data)
    conf = sw["chosen_conf"]
    report = {"trained": sw}
    if (wdir / "baseline.pt").exists():
        bsw = sweep(predict_boxes(wdir / "baseline.pt", data, a.imgsz, device), data)
        b_at = next(r["status_agreement"] for r in bsw["sweep"] if r["conf"] == conf)
        report["baseline"] = {"sweep": bsw["sweep"], "conf": conf, "status_agreement": b_at}
        report["delta_status_agreement"] = round(sw["status_agreement_at_chosen"] - b_at, 4)
    (out / "val-sweep.json").write_text(json.dumps(report, indent=1))

    # best_epoch จาก val-log (mAP50 สูงสุด)
    with open(out / "val-log.csv") as f:
        rows = list(csv.DictReader(f))
    n_epochs_done = len(rows)
    if rows:
        state["best_epoch"] = int(max(rows, key=lambda r: float(r["val_metric"]))["epoch"])
    if n_epochs_done < 10:
        print(f"WARN: เทรนได้ {n_epochs_done} epoch (<10 ที่โจทย์ต้องการ)", file=sys.stderr)

    cfg = {"tag": TAG, "nonce": NONCE, "base_model": a.model, "method": "finetune", "seed": SEED,
           "epochs": a.epochs, "epochs_completed": n_epochs_done, "batch_size": a.batch,
           "learning_rate": float(model.trainer.args.lr0), "image_size": a.imgsz,
           "gpus": 1 if device != "cpu" else 0, "conf_threshold": conf,
           "selected_checkpoint": "best.pt (fitness บน validation)", "baseline_checkpoint": "baseline.pt (จบ epoch 3)",
           "augmentation": aug, "optimizer_nbs": a.batch, "train_start_utc": ts_start, "train_end_utc": ts_end,
           "time_limit_s": a.time_limit, "stopped_by_time": state["stopped_by_time"], "device": device}
    (out / "train-config.json").write_text(json.dumps(cfg, indent=1))

    files = []
    for n in ("best.pt", "baseline.pt"):
        p = wdir / n
        if p.exists():
            files.append({"name": n, "sha256": sha256_file(p), "bytes": p.stat().st_size})
    (out / "model-card.json").write_text(json.dumps(
        {"tag": TAG, "base_model": a.model, "train_seconds": round(t1 - t0, 1),
         "best_epoch": state["best_epoch"], "files": files}, indent=1))

    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        tr = list(csv.DictReader(open(out / "train-log.csv")))
        fig, ax = plt.subplots(1, 2, figsize=(10, 4))
        ax[0].plot([int(r["step"]) for r in tr], [float(r["train_loss"]) for r in tr]); ax[0].set_title("train loss/step")
        ax[1].plot([int(r["epoch"]) for r in rows], [float(r["val_loss"]) for r in rows], label="val_loss")
        ax[1].plot([int(r["epoch"]) for r in rows], [float(r["val_metric"]) for r in rows], label="mAP50")
        ax[1].legend(); ax[1].set_title("validation")
        fig.savefig(out / "curves.png", dpi=110); plt.close(fig)
    except Exception as e:  # curves ไม่ใช่เงื่อนไขหลัก
        print("curves.png ข้าม:", e, file=sys.stderr)
    print(json.dumps({"conf_threshold": conf, "epochs_completed": n_epochs_done,
                      "train_seconds": round(t1 - t0, 1), **{k: v for k, v in report.items() if k == "delta_status_agreement"}}))


# --------------------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["prepare", "train", "validate", "all"])
    ap.add_argument("--data", default=str(HERE / "data"))
    ap.add_argument("--out", default=str(HERE / "out"))
    ap.add_argument("--synthetic", action="store_true", help="ข้อมูลสังเคราะห์สำหรับทดสอบท่อ")
    ap.add_argument("--src", help="โฟลเดอร์ YOLO ที่ดาวน์โหลดแล้ว (มี train/ valid/ data.yaml)")
    ap.add_argument("--n-train", type=int, default=N_TRAIN)
    ap.add_argument("--n-val", type=int, default=N_VAL)
    ap.add_argument("--model", default="yolo11s.pt")
    ap.add_argument("--epochs", type=int, default=50)
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--cache", default="ram")
    ap.add_argument("--device", default=None)
    ap.add_argument("--time-limit", type=float, default=TIME_LIMIT_S, help="วินาที (ปริยาย 55 นาที)")
    ap.add_argument("--weights")
    ap.add_argument("--conf", type=float)
    a = ap.parse_args()
    if a.cmd in ("train", "all") and a.epochs < 10 and not a.synthetic:
        sys.exit("epochs ต้อง ≥ 10")
    if a.cmd == "prepare":
        cmd_prepare(a)
    elif a.cmd == "train":
        cmd_train(a)
    elif a.cmd == "validate":
        if not a.weights:
            sys.exit("--weights จำเป็น")
        a.device = a.device or "cpu"
        cmd_validate(a)
    else:
        cmd_prepare(a)
        cmd_train(a)


if __name__ == "__main__":
    main()
