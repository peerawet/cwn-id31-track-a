#!/usr/bin/env python3
"""BloodCount loadgen (track A): closed-loop load, failover run and summary.json.

Protocol = README "การวัด Serving" (fixed): requests go to http://127.0.0.1:8080 (through NGINX), images
from hidden_eval/ in ORDER (user u, request j -> ORDER[(u + j) % len(ORDER)]), think time 0, timeout 60 s,
no retry, nothing dropped. Stdlib only. The API key is read from env AI_API_KEY (never written anywhere).

  loadgen.py load     --config c1|c2|c3 --nonce N --tag T [--levels 1,2,4,...] [--warmup 10 --measure 60]
  loadgen.py failover --nonce N --tag T [--n-users K | from summary.json c3 capacity] [--kill-cmd "..."]
  loadgen.py summarize                      (rebuild summary.json from loadgen_raw.jsonl only)

Outputs under --out (default results/serving): loadgen_raw.jsonl (append, every request incl. warm-up and
errors), summary.json (always recomputed from the raw file), failover_timeline.json.
"""
import argparse
import csv
import hashlib
import http.client
import json
import math
import os
import shlex
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone

LEVELS_A = [1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256]
SLO_P95_MS = 500.0
SLO_ERR_PCT = 1.0
TIMEOUT_S = 60.0
WARMUP_S = 10.0
MEASURE_S = 60.0
FAILOVER_S = 90.0
FAILOVER_STOP_AT = 30.0


# ---------------------------------------------------------------- helpers
def iso(ts):
    if ts is None:
        return None
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % int((ts % 1) * 1000)


def parse_iso(s):
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc).timestamp()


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
    raise FileNotFoundError(f"no file for id {i} in {d}")


def nearest_rank(xs, q):
    xs = sorted(xs)
    return xs[math.ceil(q * len(xs)) - 1]


# ---------------------------------------------------------------- load generation
class Sink:
    def __init__(self, path):
        self.f = open(path, "a", encoding="utf-8")
        self.lock = threading.Lock()

    def write(self, rec):
        line = json.dumps(rec, ensure_ascii=False)
        with self.lock:
            self.f.write(line + "\n")
            self.f.flush()

    def close(self):
        self.f.close()


class Target:
    def __init__(self, host, port, key, order, images):
        self.host, self.port, self.key = host, port, key
        self.order, self.images = order, images  # images: id -> (bytes, content-type)


def one_request(tg, conn_holder, item_id):
    """Send exactly one request. Returns dict of measured fields. Never retries."""
    body, ctype = tg.images[item_id]
    hdr = {"Content-Type": ctype, "Content-Length": str(len(body))}
    if tg.key:
        hdr["Authorization"] = "Bearer " + tg.key
    r = {"request_id": None, "x_upstream": None, "status": 0, "error": None,
         "t_start": time.time(), "t_first": None, "t_end": None}
    deadline = r["t_start"] + TIMEOUT_S
    try:
        c = conn_holder.get("c")
        if c is None:
            c = http.client.HTTPConnection(tg.host, tg.port, timeout=TIMEOUT_S)
            conn_holder["c"] = c
        c.timeout = TIMEOUT_S
        if c.sock is not None:
            c.sock.settimeout(TIMEOUT_S)
        c.request("POST", "/predict", body=body, headers=hdr)
        resp = c.getresponse()
        r["t_first"] = time.time()
        r["status"] = resp.status
        r["request_id"] = resp.getheader("X-Request-Id")
        r["x_upstream"] = resp.getheader("X-Upstream")
        resp.read()
        r["t_end"] = time.time()
        if resp.status != 200:
            r["error"] = f"http {resp.status}"
        elif r["t_end"] > deadline:
            r["error"] = "timeout"
            r["status"] = 0
        if resp.will_close:
            c.close()
            conn_holder["c"] = None
    except Exception as e:  # connect failure, reset, timeout
        r["t_end"] = None
        r["status"] = 0
        r["error"] = ("timeout" if isinstance(e, TimeoutError) or "timed out" in str(e) else
                      f"{type(e).__name__}: {e}")[:200]
        try:
            if conn_holder.get("c"):
                conn_holder["c"].close()
        except Exception:
            pass
        conn_holder["c"] = None
    return r


def run_level(tg, sink, tag, config, n, run, duration, level_start=None):
    """n closed-loop users for `duration` s. Users stop *starting* requests at the end."""
    level_start = level_start or time.time()
    end = level_start + duration
    ls_iso = iso(level_start)

    def user(u):
        holder, j = {}, 0
        while time.time() < end:
            item = tg.order[(u + j) % len(tg.order)]
            r = one_request(tg, holder, item)
            sink.write({"tag": tag, "request_id": r["request_id"], "x_upstream": r["x_upstream"],
                        "status": r["status"], "error": r["error"], "config": config, "n": n, "run": run,
                        "user": u, "item_id": item, "level_start": ls_iso,
                        "t_start": iso(r["t_start"]), "t_first": iso(r["t_first"]), "t_end": iso(r["t_end"])})
            j += 1
        c = holder.get("c")
        if c:
            c.close()

    ths = [threading.Thread(target=user, args=(u,), daemon=True) for u in range(n)]
    for t in ths:
        t.start()
    return level_start, ths


# ---------------------------------------------------------------- summary (from raw only)
def load_raw(path):
    out = []
    with open(path, encoding="utf-8") as f:
        for ln in f:
            if ln.strip():
                out.append(json.loads(ln))
    return out


def is_error(rec):
    return rec["status"] != 200 or rec["error"] is not None


def latency_ms(rec):
    return (parse_iso(rec["t_end"]) - parse_iso(rec["t_start"])) * 1000.0


def level_stats(recs, warmup=WARMUP_S, measure=MEASURE_S):
    ls = parse_iso(recs[0]["level_start"])
    lo, hi = ls + warmup, ls + warmup + measure
    counted = [r for r in recs if lo <= parse_iso(r["t_start"]) < hi]
    errs = [r for r in counted if is_error(r)]
    ok = [r for r in counted if not is_error(r)]
    err_rate = (len(errs) / len(counted) * 100.0) if counted else 100.0
    p95 = nearest_rank([latency_ms(r) for r in ok], 0.95) if ok else None
    passed = bool(ok) and p95 <= SLO_P95_MS and err_rate < SLO_ERR_PCT
    return {"n": recs[0]["n"], "run": recs[0]["run"], "requests": len(counted), "errors": len(errs),
            "error_rate_pct": round(err_rate, 4), "throughput_rps": round(len(ok) / measure, 4),
            "p95_ms": None if p95 is None else round(p95, 3), "pass": passed}


def failover_stats(recs, n_users=None):
    t0 = parse_iso(recs[0]["level_start"])
    b = {"0_30": 0, "30_40": 0, "40_90": 0}
    stop = t0 + 30.0                              # README: started before 30 s but still open at the stop -> [30, 40)
    for r in recs:
        if not is_error(r):
            continue
        dt = parse_iso(r["t_start"]) - t0
        if dt < 30 and (r.get("t_end") is None or parse_iso(r["t_end"]) >= stop):
            dt = 30.0
        if 0 <= dt < 30:
            b["0_30"] += 1
        elif 30 <= dt < 40:
            b["30_40"] += 1
        elif 40 <= dt < 90:
            b["40_90"] += 1
    return {"n_users": n_users if n_users is not None else recs[0]["n"],
            "errors_0_30": b["0_30"], "errors_30_40": b["30_40"], "errors_40_90": b["40_90"],
            "pass": b["40_90"] == 0}


def build_summary(raw, warmup=WARMUP_S, measure=MEASURE_S):
    groups = {}
    for r in raw:
        groups.setdefault((r["config"], r["n"], r["run"], r["level_start"]), []).append(r)
    summary = {"slo": {"p95_ms": SLO_P95_MS, "error_rate_pct_lt": SLO_ERR_PCT}}
    for cfg in ("c1", "c2", "c3"):
        lv = [level_stats(v, warmup, measure) for k, v in sorted(groups.items(), key=lambda kv: kv[0][3])
              if k[0] == cfg]
        if not lv:
            continue
        first = {}
        for x in lv:  # hw_checker uses the first run of each level
            first.setdefault(x["n"], x)
        cap = max([x["n"] for x in first.values() if x["pass"]], default=0)
        summary[cfg] = {"capacity": cap, "levels": [{k: v for k, v in x.items() if k != "errors"} for x in lv]}
    fo = [v for k, v in sorted(groups.items(), key=lambda kv: kv[0][3]) if k[0] == "failover"]
    if fo:
        summary["failover"] = failover_stats(fo[0])
    return summary


def write_summary(out_dir, warmup=WARMUP_S, measure=MEASURE_S):
    raw = load_raw(os.path.join(out_dir, "loadgen_raw.jsonl"))
    s = build_summary(raw, warmup, measure)
    p = os.path.join(out_dir, "summary.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(s, f, indent=2, ensure_ascii=False)
        f.write("\n")
    return s


# ---------------------------------------------------------------- commands
def setup(a):
    ids = read_manifest(a.manifest)
    order = make_order(a.nonce, ids)
    images = {}
    for i in set(order):
        p = find_image(a.images, i)
        with open(p, "rb") as f:
            images[i] = (f.read(), "image/png" if p.lower().endswith(".png") else "image/jpeg")
    host, port = a.host, a.port
    os.makedirs(a.out, exist_ok=True)
    return Target(host, port, os.environ.get("AI_API_KEY", ""), order, images), Sink(os.path.join(a.out, "loadgen_raw.jsonl"))


def next_run(out_dir, config, n):
    p = os.path.join(out_dir, "loadgen_raw.jsonl")
    runs = set()
    if os.path.exists(p):
        for r in load_raw(p):
            if r["config"] == config and r["n"] == n:
                runs.add(r["run"])
    return max(runs, default=0) + 1


def cmd_load(a):
    tg, sink = setup(a)
    levels = [int(x) for x in a.levels.split(",")]
    fails = 0
    for n in levels:
        run = next_run(a.out, a.config, n)
        print(f"[{a.config}] N={n} run={run} ...", flush=True)
        _, ths = run_level(tg, sink, a.tag, a.config, n, run, a.warmup + a.measure)
        for t in ths:
            t.join()
        recs = [r for r in load_raw(os.path.join(a.out, "loadgen_raw.jsonl"))
                if r["config"] == a.config and r["n"] == n and r["run"] == run]
        st = level_stats(recs, a.warmup, a.measure) if recs else {"pass": False}
        print("   ", st, flush=True)
        fails = 0 if st["pass"] else fails + 1
        if fails >= 2:
            break
    sink.close()
    write_summary(a.out, a.warmup, a.measure)


def cmd_failover(a):
    n_users = a.n_users
    if n_users is None:
        s = json.load(open(os.path.join(a.out, "summary.json")))
        n_users = max(1, int(s["c3"]["capacity"] * 0.5))
    tg, sink = setup(a)
    run = next_run(a.out, "failover", n_users)
    t0, ths = run_level(tg, sink, a.tag, "failover", n_users, run, a.duration)
    print(f"FAILOVER_T0 {iso(t0)}", flush=True)   # local.sh failover-gif starts /telemetry recording at t0 + 22 s
    stop_utc = restart_utc = None
    stopped = []
    time.sleep(max(0, t0 + a.stop_at - time.time()))
    if a.kill_cmd:
        stop_utc = iso(time.time())
        subprocess.run(shlex.split(a.kill_cmd), check=False)
        stopped = a.stopped.split(",") if a.stopped else []
    for t in ths:
        t.join()
    if a.restart_cmd:  # only after the whole 90 s window
        restart_utc = iso(time.time())
        subprocess.run(shlex.split(a.restart_cmd), check=False)
    sink.close()
    with open(os.path.join(a.out, "failover_timeline.json"), "w", encoding="utf-8") as f:
        json.dump({"tag": a.tag, "t0_utc": iso(t0), "stop_utc": stop_utc, "restart_utc": restart_utc,
                   "stopped_upstreams": stopped, "n_users": n_users}, f, indent=2)
        f.write("\n")
    s = write_summary(a.out, a.warmup, a.measure)
    print(s.get("failover"))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    def common(p):
        p.add_argument("--nonce", required=True)
        p.add_argument("--tag", required=True)
        p.add_argument("--manifest", default="hidden_eval/manifest.csv")
        p.add_argument("--images", default="hidden_eval")
        p.add_argument("--host", default="127.0.0.1")
        p.add_argument("--port", type=int, default=8080)
        p.add_argument("--out", default="results/serving")
        p.add_argument("--warmup", type=float, default=WARMUP_S)
        p.add_argument("--measure", type=float, default=MEASURE_S)

    p = sub.add_parser("load")
    common(p)
    p.add_argument("--config", required=True, choices=["c1", "c2", "c3"])
    p.add_argument("--levels", default=",".join(map(str, LEVELS_A)))
    p = sub.add_parser("failover")
    common(p)
    p.add_argument("--n-users", type=int, default=None)
    p.add_argument("--duration", type=float, default=FAILOVER_S)
    p.add_argument("--stop-at", type=float, default=FAILOVER_STOP_AT)
    p.add_argument("--kill-cmd", default="bash ai/serve/cluster.sh kill-gpu 1")
    p.add_argument("--restart-cmd", default="")
    p.add_argument("--stopped", default="127.0.0.1:8201,127.0.0.1:8202,127.0.0.1:8203,127.0.0.1:8204")
    p = sub.add_parser("summarize")
    p.add_argument("--out", default="results/serving")
    p.add_argument("--warmup", type=float, default=WARMUP_S)
    p.add_argument("--measure", type=float, default=MEASURE_S)
    a = ap.parse_args()
    if a.cmd == "load":
        cmd_load(a)
    elif a.cmd == "failover":
        cmd_failover(a)
    else:
        print(json.dumps(write_summary(a.out, a.warmup, a.measure), indent=2))


if __name__ == "__main__":
    sys.exit(main())
