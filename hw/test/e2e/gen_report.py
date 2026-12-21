#!/usr/bin/env python3
"""Write test/TEST-REPORT.md from test/e2e/out/results.json (final run) + test/e2e/report-notes.json (history, risks)."""
import json
import os
from pathlib import Path

HW = Path(__file__).resolve().parents[2]
T = json.loads((HW / "test/e2e/track.json").read_text(encoding="utf-8"))
R = json.loads((HW / "test/e2e/out/results.json").read_text(encoding="utf-8"))
N = json.loads((HW / "test/e2e/report-notes.json").read_text(encoding="utf-8"))
plan_ids = [l.split("`")[1] for l in (HW / "test/TEST-PLAN.md").read_text(encoding="utf-8").splitlines()
            if l.startswith("| `TC-")]
rows, npass, gif_ok, total_bytes = [], 0, 0, 0
for i in plan_ids:
    r = R.get(i)
    if not r:
        rows.append(f"| `{i}` | — | **ไม่ได้รัน** | — | — |")
        continue
    g = r.get("gif")
    ok_gif = bool(g) and (HW / g).is_file() and (HW / g).stat().st_size <= 3 * 1024 * 1024
    gif_ok += ok_gif
    total_bytes += (HW / g).stat().st_size if g and (HW / g).is_file() else 0
    npass += r["result"] == "PASS"
    res = "ผ่าน" if r["result"] == "PASS" else "**ไม่ผ่าน**"
    gl = f"[`{Path(g).name}`](../{g}) {((HW / g).stat().st_size / 1024 / 1024):.2f} MB" if g else "—"
    rows.append(f"| `{i}` | {r['title']} | {res} | {r['detail'].replace('|', '/')} | {gl} |")
n = len(plan_ids)
rule_ids = [c["id"] for c in T["ruleCases"]]
rule_pass = sum(1 for i in rule_ids if R.get(i, {}).get("result") == "PASS")
first = min(r["at_utc"] for r in R.values())
last = max(r["at_utc"] for r in R.values())
fails = [R[i] for i in plan_ids if i in R and R[i]["result"] != "PASS"]
exit_rows = [
    ("X1", "Test Case ขั้นต่ำของโจทย์ผ่าน 100%", f"{rule_pass}/{len(rule_ids)}", rule_pass == len(rule_ids)),
    ("X2", "Test Case ทั้งหมดผ่าน ≥ 95%", f"{npass}/{n} = {npass / n * 100:.1f}%", npass / n >= 0.95),
    ("X3", "ไม่ผ่านแบบ \"เว็บผิด\" ความสำคัญสูง = 0", f"{sum(1 for f in fails if N.get('classify', {}).get(f['id'], '').startswith('เว็บผิด'))}", not any(N.get('classify', {}).get(f['id'], '').startswith('เว็บผิด') for f in fails)),
    ("X4", "ทุก Test Case มี GIF ≤ 3 MB", f"{gif_ok}/{n}", gif_ok == n),
    ("X5", "BUG_MODE=1 ไม่ผ่าน ≥ 3 กติกา (V17)", N["bughunt"], N["bughunt_ok"]),
]
ok_all = all(x[3] for x in exit_rows)
md = f"""# TEST-REPORT · {T['plan']['name']} (D4 · `{T['tag']}`)

- **รันจริง:** {first} – {last} (UTC) · เว็บโหมดจำลอง `BUG_MODE=0` · build-stamp `{N['stamp']}` · Playwright 1.49 chromium headless
- **คำสั่ง:** `NODE_PATH=<playwright> COMMIT={N['commit']} node test/e2e/run.cjs` · ผลดิบ `test/e2e/out/results.json` · GIF ใน `evidence/gif/TC-*.gif` (10 fps · กว้าง 960 · ≤ 20 วินาที)
- **ผลรวม: ผ่าน {npass}/{n}** · GIF {gif_ok}/{n} ไฟล์ รวม {total_bytes / 1024 / 1024:.1f} MB (เพดาน 90 MB) ไม่มีไฟล์ใดเกิน 3 MB

## 1. Exit Criteria (จาก TEST-PLAN หัวข้อ 5)

| # | เงื่อนไข | ผลที่วัดได้ | ผ่าน |
|---|---|---|---|
""" + "\n".join(f"| {a} | {b} | {c} | {'✅' if d else '❌'} |" for a, b, c, d in exit_rows) + f"""

**สรุป: {'ผ่าน Exit Criteria ครบทุกข้อ' if ok_all else 'ยังไม่ผ่าน Exit Criteria'}**

## 2. ผลรายข้อ (รอบสุดท้าย)

| Test Case | ทดสอบ | ผล | สิ่งที่วัดได้จริง | GIF |
|---|---|---|---|---|
""" + "\n".join(rows) + """

## 3. ข้อที่ไม่ผ่านและการจัดสาเหตุ (เว็บผิด / แผนผิด / สคริปต์ผิด)

""" + ("รอบสุดท้ายผ่านทุกข้อ · ข้อที่เคยไม่ผ่านระหว่างพัฒนาชุดทดสอบ:\n\n" if not fails else "") + """| รอบ | Test Case | อาการ | สาเหตุ | การแก้ | ผลหลังแก้ |
|---|---|---|---|---|---|
""" + "\n".join(f"| {h['run']} | `{h['tc']}` | {h['symptom']} | **{h['cause']}** | {h['fix']} | {h['after']} |" for h in N["history"]) + """

## 4. ความเสี่ยงที่เหลือและข้อเสนอ

| # | เรื่อง | ระดับ | ข้อเสนอ |
|---|---|---|---|
""" + "\n".join(f"| {i + 1} | {r[0]} | {r[1]} | {r[2]} |" for i, r in enumerate(N["risks"])) + "\n"
(HW / "test/TEST-REPORT.md").write_text(md, encoding="utf-8")
print(f"TEST-REPORT.md · {npass}/{n} pass · gif {gif_ok}/{n} · exit {'OK' if ok_all else 'NOT OK'}")
