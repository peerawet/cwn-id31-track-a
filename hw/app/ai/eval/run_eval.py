#!/usr/bin/env python3
"""BloodCount eval (track A, problem 9): hidden set + validation -> predictions.jsonl, metrics.

Protocol (README "การวัดคุณภาพบนชุดวัดผลลับ"): every item goes to http://127.0.0.1:8080/predict (through NGINX),
in ORDER, 1 request per item, 4 in flight, no retry, nothing dropped (failure -> error + answer = null).
X-Request-Id / X-Upstream are copied from the response, never invented. API key: env AI_API_KEY only. Stdlib only.

  run_eval.py hidden --model baseline|trained --nonce N --tag T --manifest hidden_eval/manifest.csv --images hidden_eval
                     [--out results/quality/predictions.jsonl]
  run_eval.py val    --model baseline|trained --nonce N --tag T --split results/train/split.json
                     --images DATA/val/images --labels DATA/val/labels [--out results/train/val_predictions.jsonl]
  run_eval.py check   --pred FILE [--manifest M] [--tag T] [--model M]    schema + completeness + answer == f(raw)
  run_eval.py metrics --pred FILE [--json OUT]                            status_agreement · wape_* · acc_wbc

answer = number of boxes with conf >= conf_threshold per class (conf_threshold comes back in raw, one value
for the whole job). Metrics follow problem 9 section 6 (1 decimal, half-up; answer null -> mismatch, counts 0).
"""
import argparse
import csv
import hashlib
import http.client
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal

CONCURRENCY = 4
TIMEOUT_S = 60.0
CLASS_KEY = {"RBC": "rbc", "WBC": "wbc", "Platelets": "plt"}
YOLO_ID = {0: "plt", 1: "rbc", 2: "wbc"}     # data.yaml of bccd-ouzjz v2: ['Platelets', 'RBC', 'WBC']


def iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % int((ts % 1) * 1000)


def r1(x):
    return float(Decimal(str(x)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def status_of(rbc, wbc, plt):
    total = rbc + wbc + plt
    if total == 0 or total > 40:
        return "INVALID"
    if wbc >= 3 or rbc < 5:
        return "ALERT"
    if wbc == 2 or plt >= 4 or 5 <= rbc <= 7:
        return "WARN"
    return "OK"


def make_order(nonce, ids):
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def read_manifest(path):
    with open(path, newline="", encoding="utf-8") as f:
        return [r["id"] for r in csv.DictReader(f)]


def find_image(d, i):
    for ext in ("", ".jpg", ".jpeg", ".png", ".JPG", ".JPEG", ".PNG"):
        p = os.path.join(d, i + ext)
        if os.path.isfile(p):
            return p
    raise FileNotFoundError(f"image for id {i} not in {d}")


def answer_from_raw(raw):
    """answer = count of boxes with conf >= conf_threshold per class."""
    thr = raw["conf_threshold"]
    out = {"rbc": 0, "wbc": 0, "plt": 0}
    for b in raw["boxes"]:
        if b["conf"] >= thr:
            out[CLASS_KEY[b["cls"]]] += 1
    return out


def truth_from_label(path):
    out = {"rbc": 0, "wbc": 0, "plt": 0}
    with open(path) as f:
        for line in f:
            parts = line.split()
            if parts:
                out[YOLO_ID[int(parts[0])]] += 1
    return out


class Caller:
    def __init__(self, host, port, key):
        self.host, self.port, self.key = host, port, key

    def call(self, data, ctype):
        hdr = {"Content-Type": ctype}
        if self.key:
            hdr["Authorization"] = "Bearer " + self.key
        t0 = time.time()
        rid = ups = None
        status, raw, err = 0, None, None
        try:
            c = http.client.HTTPConnection(self.host, self.port, timeout=TIMEOUT_S)
            c.request("POST", "/predict", body=data, headers=hdr)
            r = c.getresponse()
            body = r.read()
            status = r.status
            rid, ups = r.getheader("X-Request-Id"), r.getheader("X-Upstream")
            c.close()
            if status != 200:
                err = f"http {status}"
            else:
                raw = json.loads(body)
                if time.time() - t0 > TIMEOUT_S:
                    err, raw = "timeout", None
        except Exception as e:  # connection refused / timeout / bad json
            err = f"{type(e).__name__}: {e}"[:200]
            raw = None if status != 200 else raw
            if isinstance(e, (TimeoutError,)) or "timed out" in str(e):
                status = 0
        return t0, time.time(), status, rid, ups, raw, err


def run(items, caller, tag, model, out, truth=None):
    """items: list of (id, path) already in ORDER. Writes lines in ORDER."""
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    results = [None] * len(items)
    lock = threading.Lock()
    done = [0, 0]

    def one(k):
        i, p = items[k]
        with open(p, "rb") as f:
            data = f.read()
        ctype = "image/png" if p.lower().endswith(".png") else "image/jpeg"
        t0, t1, status, rid, ups, raw, err = caller.call(data, ctype)
        answer = None
        if err is None:
            try:
                answer = answer_from_raw(raw)
            except Exception as e:
                err, answer = f"bad raw: {e}"[:200], None
        rec = {"tag": tag, "id": i, "model": model, "request_id": rid, "x_upstream": ups,
               "t_send": iso(t0), "t_recv": iso(t1), "status": status,
               "raw": raw if raw is not None else {}, "answer": answer}
        if truth is not None:
            rec["truth"] = truth[i]
        rec["error"] = err
        results[k] = rec
        with lock:
            done[0] += 1
            done[1] += err is not None
            print(f"\r[{model}] {done[0]}/{len(items)} errors={done[1]}", end="", file=sys.stderr, flush=True)

    with ThreadPoolExecutor(CONCURRENCY) as ex:
        list(ex.map(one, range(len(items))))
    print(file=sys.stderr)
    with open(out, "w", encoding="utf-8") as f:
        for rec in results:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return results


def metrics(recs, truth=None):
    n = len(recs)
    agree = 0
    absd = {"rbc": 0, "wbc": 0, "plt": 0}
    tot = {"rbc": 0, "wbc": 0, "plt": 0}
    accw = 0
    for r in recs:
        t = (truth or {}).get(r["id"]) or r.get("truth")
        a = r["answer"]
        ok = a is not None
        av = a if ok else {"rbc": 0, "wbc": 0, "plt": 0}
        if ok and status_of(av["rbc"], av["wbc"], av["plt"]) == status_of(t["rbc"], t["wbc"], t["plt"]):
            agree += 1
        for k in absd:
            absd[k] += abs(av[k] - t[k])
            tot[k] += t[k]
        accw += av["wbc"] == t["wbc"]
    m = {"n": n, "status_agreement": r1(agree / n * 100)}
    for k in ("rbc", "wbc", "plt"):
        m[f"wape_{k}"] = r1(absd[k] / tot[k] * 100) if tot[k] else None
    m["acc_wbc"] = r1(accw / n * 100)
    m["errors"] = sum(1 for r in recs if r["error"] is not None)
    return m


def check(recs, ids=None, tag=None, model=None):
    probs = []
    seen = set()
    for k, r in enumerate(recs):
        for f in ("tag", "id", "model", "request_id", "x_upstream", "t_send", "t_recv", "status", "raw", "answer", "error"):
            if f not in r:
                probs.append(f"line {k+1}: missing {f}")
        if (r["model"], r["id"]) in seen:
            probs.append(f"line {k+1}: duplicate id {r['id']}")
        seen.add((r["model"], r["id"]))
        if tag and r["tag"] != tag:
            probs.append(f"line {k+1}: tag {r['tag']}")
        if model and r["model"] != model:
            probs.append(f"line {k+1}: model {r['model']}")
        if r["error"] is None:
            if r["answer"] != answer_from_raw(r["raw"]):
                probs.append(f"line {k+1}: answer != f(raw)")
            if any(b["conf"] < 0.10 for b in r["raw"]["boxes"]):
                probs.append(f"line {k+1}: box with conf < 0.10")
            if not r["request_id"] or len(r["request_id"]) != 32:
                probs.append(f"line {k+1}: request_id")
        elif r["answer"] is not None:
            probs.append(f"line {k+1}: error but answer not null")
    if ids is not None:
        got = {i for _, i in seen}
        miss = set(ids) - got
        extra = got - set(ids)
        if miss:
            probs.append(f"missing ids: {sorted(miss)[:5]}… ({len(miss)})")
        if extra:
            probs.append(f"ids not in manifest: {sorted(extra)[:5]}… ({len(extra)})")
    return probs


def load(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("hidden", "val"):
        p = sub.add_parser(name)
        p.add_argument("--model", required=True, choices=["baseline", "trained"])
        p.add_argument("--nonce", required=True)
        p.add_argument("--tag", required=True)
        p.add_argument("--images", required=True)
        p.add_argument("--host", default="127.0.0.1")
        p.add_argument("--port", type=int, default=8080)
        p.add_argument("--out")
    sub.choices["hidden"].add_argument("--manifest", required=True)
    sub.choices["val"].add_argument("--split", required=True)
    sub.choices["val"].add_argument("--labels", required=True)
    p = sub.add_parser("check")
    p.add_argument("--pred", required=True)
    p.add_argument("--manifest")
    p.add_argument("--tag")
    p.add_argument("--model")
    p = sub.add_parser("metrics")
    p.add_argument("--pred", required=True)
    p.add_argument("--json")
    a = ap.parse_args()

    if a.cmd in ("hidden", "val"):
        caller = Caller(a.host, a.port, os.environ.get("AI_API_KEY", ""))
        if a.cmd == "hidden":
            ids = make_order(a.nonce, read_manifest(a.manifest))
            items = [(i, find_image(a.images, i)) for i in ids]
            out = a.out or ("results/quality/" + ("baseline_predictions.jsonl" if a.model == "baseline" else "predictions.jsonl"))
            recs = run(items, caller, a.tag, a.model, out)
            print(json.dumps({"file": out, "n": len(recs), "errors": sum(r["error"] is not None for r in recs)}))
        else:
            split = json.load(open(a.split))
            ids = make_order(a.nonce, [x["id"] for x in split["val"]])
            items = [(i, os.path.join(a.images, i)) for i in ids]
            truth = {i: truth_from_label(os.path.join(a.labels, os.path.splitext(i)[0] + ".txt")) for i in ids}
            out = a.out or "results/train/val_predictions.jsonl"
            if os.path.exists(out):      # baseline + trained go in the same file
                prev = load(out)
                prev = [r for r in prev if r["model"] != a.model]
            else:
                prev = []
            tmp = out + f".{a.model}.part"
            recs = run(items, caller, a.tag, a.model, tmp, truth)
            with open(out, "w", encoding="utf-8") as f:
                for r in prev + recs:
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
            os.remove(tmp)
            print(json.dumps({"file": out, "model": a.model, **metrics(recs)}))
    elif a.cmd == "check":
        recs = load(a.pred)
        ids = read_manifest(a.manifest) if a.manifest else None
        probs = check(recs, ids, a.tag, a.model)
        print("OK" if not probs else "\n".join(probs))
        sys.exit(1 if probs else 0)
    else:
        recs = load(a.pred)
        out = {}
        for model in sorted({r["model"] for r in recs}):
            out[model] = metrics([r for r in recs if r["model"] == model])
        print(json.dumps(out, indent=1))
        if a.json:
            json.dump(out, open(a.json, "w"), indent=1)


if __name__ == "__main__":
    main()
