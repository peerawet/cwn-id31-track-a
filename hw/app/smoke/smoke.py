#!/usr/bin/env python3
"""Smoke test ของ B14: ตรวจ V1–V16 (DESIGN §9.5) กับระบบที่เปิดด้วย docker compose จริง (โหมดจำลอง)

รัน:  python3 smoke/smoke.py [V1 V9 ...]      (ไม่ใส่ = ทุกข้อ)   ผลเขียนที่ smoke/out/results.json
ต้องเปิดระบบก่อน: cp .env.example .env && docker compose up -d --build
ใช้ API ทดสอบ (X-Test-Key จาก .env.example) และอ่าน data-* จาก HTML ของหน้าเว็บจริง · ไม่ใช้ BUG_MODE
"""
import base64, csv, io, json, os, re, subprocess, sys, time
from html.parser import HTMLParser
import requests

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:3430")
NGINX = os.environ.get("NGINX_URL", "http://127.0.0.1:8080")
TEST_KEY = os.environ.get("TEST_KEY", "hw-test-key")
PW = "Hw-test-pass"
APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(APP, "smoke", "out")
# JPEG 1x1 จริง (mock ไม่ถอดรหัสภาพ แต่ใช้ไฟล์จริงตาม TEST-DATA)
JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/"
    "yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=")


class Fail(AssertionError):
    pass


def check(cond, msg):
    if not cond:
        raise Fail(msg)


class Rows(HTMLParser):
    def __init__(self, testid):
        super().__init__()
        self.testid, self.rows = testid, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("data-testid") == self.testid:
            self.rows.append({k[5:]: (v or "") for k, v in a.items() if k.startswith("data-")})


def parse(html, testid):
    p = Rows(testid)
    p.feed(html)
    return p.rows


def text_of(html, testid):
    m = re.search(r'data-testid="%s"[^>]*>([^<]*)<' % re.escape(testid), html)
    return m.group(1) if m else None


def login(user, pw=PW):
    s = requests.Session()
    r = s.post(BASE + "/api/auth/login", json={"username": user, "password": pw}, timeout=30)
    return s, r


S = {}


def sess(user):
    if user not in S:
        s, r = login(user)
        check(r.status_code == 200, f"login {user} → {r.status_code}")
        S[user] = s
    return S[user]


def reset():
    r = requests.post(BASE + "/api/test/reset", headers={"X-Test-Key": TEST_KEY}, timeout=30)
    check(r.status_code == 200, f"reset → {r.status_code}")


def pause(p):
    r = requests.post(BASE + "/api/test/dispatcher", headers={"X-Test-Key": TEST_KEY}, json={"paused": p}, timeout=30)
    check(r.status_code == 200, f"dispatcher paused={p} → {r.status_code}")


def jpg(size=None):
    if size is None:
        return JPEG
    return JPEG + b"\x00" * (size - len(JPEG))


def submit(user, names, urgent=False, sizes=None, raw=None):
    files = raw if raw is not None else [
        ("files", (n, jpg(sizes[i] if sizes else None), "image/png" if n.endswith(".png") else "image/jpeg"))
        for i, n in enumerate(names)]
    data = {"urgent": "1"} if urgent else {}
    return sess(user).post(BASE + "/api/submit", files=files or None, data=data or {"x": ""}, timeout=120)


def ok_submit(user, names, urgent=False):
    r = submit(user, names, urgent)
    check(r.status_code == 201, f"submit {len(names)} ({names[0]}…) → {r.status_code} {r.text[:200]}")
    return r.json()


def rows(user="reviewer1"):
    r = sess(user).get(BASE + "/results", allow_redirects=False, timeout=60)
    check(r.status_code == 200, f"/results as {user} → {r.status_code}")
    return parse(r.text, "result-row")


def wait_final(n, timeout=90, user="reviewer1"):
    t0 = time.time()
    while True:
        rs = rows(user)
        pend = [x for x in rs if x["status"] in ("QUEUED", "PROCESSING")]
        if len(rs) >= n and not pend:
            return rs, time.time() - t0
        if time.time() - t0 > timeout:
            raise Fail(f"รอสถานะสุดท้ายเกิน {timeout}s: {len(rs)} แถว ค้าง {len(pend)}")
        time.sleep(0.3)


def by_item(rs):
    return {x["item"]: x for x in rs}


def report(user="reviewer1", date=None):
    r = sess(user).get(BASE + "/report" + (f"?date={date}" if date else ""), allow_redirects=False, timeout=30)
    check(r.status_code == 200, f"/report → {r.status_code}")
    return {x["unit"]: x for x in parse(r.text, "report-row")}, r.text


# ───────────────────────── V1–V16 ─────────────────────────

def V1():
    r = requests.get(BASE + "/api/health", timeout=10)
    check(r.status_code == 200 and r.json() == {"status": "ok"}, f"health {r.status_code} {r.text}")
    for u in ("staff1", "staff2", "reviewer1", "admin1"):
        _, r = login(u)
        check(r.status_code == 200, f"login {u} → {r.status_code}")
    _, r = login("staff1", "wrong-pass")
    check(r.status_code == 401, f"รหัสผิด → {r.status_code}")
    s, _ = login("staff1", "wrong-pass")
    check(s.get(BASE + "/submit", allow_redirects=False).status_code in (302, 303, 307, 308, 401, 403), "รหัสผิดแล้วยังเข้า /submit ได้")
    reset()
    ok_submit("staff1", ["r11_w1_p1_v1.jpg"])
    rs, _ = wait_final(1)
    check(rs[0]["status"] == "OK", f"รายการปกติได้ {rs[0]['status']}")
    return "health 200 · login 4 บัญชี 200 · รหัสผิด 401 · r11_w1_p1 → OK"


R_CASES = {
    "V2": [("r11_w1_p1", "OK"), ("r11_w2_p1", "WARN"), ("r11_w3_p1", "ALERT"), ("r11_w4_p1", "ALERT")],
    "V3": [("r11_w1_p3", "OK"), ("r11_w1_p4", "WARN"), ("r11_w1_p5", "WARN")],
    "V4": [("r4_w1_p1", "ALERT"), ("r5_w1_p1", "WARN"), ("r6_w1_p1", "WARN"), ("r7_w1_p1", "WARN"),
           ("r8_w1_p1", "OK"), ("r9_w1_p1", "OK")],
    "V5": [("r0_w0_p0", "INVALID"), ("r0_w1_p0", "ALERT"), ("r0_w1_p1", "ALERT"),
           ("r37_w1_p1", "OK"), ("r38_w1_p1", "OK"), ("r39_w1_p1", "INVALID")],
    "V6": [("r39_w3_p0", "INVALID"), ("r6_w3_p1", "ALERT"), ("r7_w2_p4", "WARN"), ("r11_w3_p4", "ALERT"), ("slide", "OK")],
}


def rule_case(code):
    def f():
        reset()
        names = [f"{b}_{code.lower()}.jpg" if b != "slide" else "slide.jpg" for b, _ in R_CASES[code]]
        ok_submit("staff1", names)
        got = by_item(wait_final(len(names))[0])
        bad = [f"{n}: {got[n]['status']} (คาด {e})" for n, (_, e) in zip(names, R_CASES[code]) if got[n]["status"] != e]
        check(not bad, "; ".join(bad))
        return " · ".join(f"{b}→{e}" for b, e in R_CASES[code])
    return f


def V7():
    reset()
    pause(True)
    notes = []
    r = submit("staff1", [], raw=[])
    check(r.status_code == 400 and r.json().get("error"), f"0 ไฟล์ → {r.status_code}")
    for n, want in ((1, 201), (2, 201), (29, 201), (30, 201), (31, 400)):
        before = len(rows())
        r = submit("staff1", [f"r11_w1_p1_g1n{n}_{i}.jpg" for i in range(n)])
        check(r.status_code == want, f"{n} ไฟล์ → {r.status_code} (คาด {want})")
        added = len(rows()) - before
        check(added == (n if want == 201 else 0), f"{n} ไฟล์ เพิ่ม {added} แถว")
        notes.append(f"{n}→{r.status_code}")
    for size, want in ((5242879, 201), (5242880, 201), (5242881, 400)):
        before = len(rows())
        r = submit("staff1", [f"r11_w1_p1_sz{size}.jpg"], sizes=[size])
        check(r.status_code == want, f"{size} ไบต์ → {r.status_code} (คาด {want})")
        check(len(rows()) - before == (1 if want == 201 else 0), f"{size} ไบต์ จำนวนแถวผิด")
        notes.append(f"{size}B→{r.status_code}")
    before = len(rows())
    r = submit("staff1", [], raw=[("files", ("r11_w1_p1_a.jpg", JPEG, "image/jpeg")),
                                  ("files", ("r11_w1_p1_b.jpg", JPEG, "image/jpeg")),
                                  ("files", ("note.txt", b"hello", "text/plain"))])
    check(r.status_code == 400 and len(rows()) == before, f"ไฟล์ดี 2 + note.txt → {r.status_code}")
    notes.append("2 ดี + note.txt→400 ไม่เพิ่มแถว")
    pause(False)
    wait_final(1 + 2 + 29 + 30 + 2, timeout=120)
    return "0→400 · " + " · ".join(notes)


def V8():
    reset()
    for n, want in ((4, 201), (5, 201), (6, 400)):
        before = len(rows())
        r = submit("staff1", [f"r11_w1_p1_u{n}_{i}.jpg" for i in range(n)], urgent=True)
        check(r.status_code == want, f"ด่วน {n} → {r.status_code} (คาด {want})")
        check(len(rows()) - before == (n if want == 201 else 0), f"ด่วน {n}: จำนวนแถวผิด")
    ok_submit("staff1", ["r11_w1_p1_normal.jpg"])
    rs, _ = wait_final(10)
    check(all(x["urgent"] == ("false" if "normal" in x["item"] else "true") for x in rs), "data-urgent ผิด")
    return "ด่วน 4→201 · 5→201 · 6→400 (ไม่เพิ่มแถว) · data-urgent true/false ถูก"


def g4_check(rs):
    seq = sorted((int(x["seq"]), x["urgent"] == "true") for x in rs)
    check([s for s, _ in seq] == list(range(1, len(seq) + 1)), f"data-seq ไม่ต่อเนื่อง {[s for s, _ in seq]}")
    order = "".join("U" if u else "N" for _, u in seq)
    total_n = order.count("N")
    streak = 0
    for i, ch in enumerate(order):
        streak = streak + 1 if ch == "U" else 0
        n_waiting = total_n - order[:i].count("N")
        check(not (ch == "U" and streak > 4 and n_waiting > 0), f"ด่วนติดกันเกิน 4 ขณะมีปกติรอ: {order}")
    return order


def V9():
    reset()
    pause(True)
    ok_submit("staff1", [f"r11_w1_p1_n{i}.jpg" for i in range(1, 11)])
    time.sleep(0.05)
    ok_submit("staff1", [f"r11_w1_p1_ua{i}.jpg" for i in range(1, 6)], urgent=True)
    time.sleep(0.05)
    ok_submit("staff2", [f"r11_w1_p1_ub{i}.jpg" for i in range(1, 6)], urgent=True)
    check(all(x["seq"] == "" for x in rows()), "หยุดอยู่แต่มีรายการถูกหยิบ")
    pause(False)
    rs, _ = wait_final(20)
    order = g4_check(rs)
    third_n = [i for i, c in enumerate(order) if c == "N"][2]
    check(order[:third_n].count("U") == 10, f"ด่วนไม่ครบ 10 ก่อนปกติรายการที่ 3: {order}")
    # ในกลุ่มเดียวกันเรียงตามเวลาที่รับ
    seqs = {x["item"]: int(x["seq"]) for x in rs}
    check([seqs[f"r11_w1_p1_n{i}.jpg"] for i in range(1, 11)] == sorted(seqs[f"r11_w1_p1_n{i}.jpg"] for i in range(1, 11)), "ปกติไม่เรียงตามลำดับรับ")
    ua = [seqs[f"r11_w1_p1_ua{i}.jpg"] for i in range(1, 6)]
    ub = [seqs[f"r11_w1_p1_ub{i}.jpg"] for i in range(1, 6)]
    check(ua == sorted(ua) and ub == sorted(ub) and max(ua) < min(ub), "ด่วนไม่เรียงตามลำดับรับ")
    # ไม่มีปกติรอ → ด่วนติดกันได้ไม่จำกัด
    reset()
    pause(True)
    ok_submit("staff1", [f"r11_w1_p1_xa{i}.jpg" for i in range(1, 6)], urgent=True)
    ok_submit("staff1", [f"r11_w1_p1_xb{i}.jpg" for i in range(1, 6)], urgent=True)
    pause(False)
    rs2, _ = wait_final(10)
    check(sorted(int(x["seq"]) for x in rs2) == list(range(1, 11)), "ด่วนล้วน 10: seq ไม่ใช่ 1–10")
    return f"ลำดับตาม data-seq = {order} · ด่วนล้วน 10 → seq 1–10"


def V10():
    reset()
    ok_submit("staff1", ["r11_w1_p1_fail2.jpg"])
    ok_submit("staff1", ["r11_w1_p1_poison.jpg", "r11_w1_p1_ok1.jpg", "r11_w1_p1_ok2.jpg"])
    g = by_item(wait_final(4)[0])
    f2, po = g["r11_w1_p1_fail2.jpg"], g["r11_w1_p1_poison.jpg"]
    check(f2["status"] == "OK" and f2["attempts"] == "3", f"fail2: {f2['status']} attempts {f2['attempts']}")
    check(po["status"] == "ERROR" and po["attempts"] == "3", f"poison: {po['status']} attempts {po['attempts']}")
    check(g["r11_w1_p1_ok1.jpg"]["status"] == "OK" and g["r11_w1_p1_ok2.jpg"]["status"] == "OK", "รายการอื่นในชุดไม่ OK")
    check(g["r11_w1_p1_ok1.jpg"]["attempts"] == "1", "รายการปกติส่งเกิน 1 ครั้ง")
    time.sleep(2)
    po2 = by_item(rows())["r11_w1_p1_poison.jpg"]
    check(po2["attempts"] == "3" and po2["status"] == "ERROR", "poison มีครั้งที่ 4")
    # ส่งใหม่ (FR-09)
    pid = None
    html = sess("staff1").get(BASE + "/results").text
    m = re.search(r'data-act="resubmit" data-id="(\d+)"', html)
    check(m, "ไม่มีปุ่มส่งใหม่ของ poison")
    pid = m.group(1)
    r = sess("staff1").post(f"{BASE}/api/items/{pid}/resubmit")
    check(r.status_code == 201, f"resubmit → {r.status_code}")
    r2 = sess("staff1").post(f"{BASE}/api/items/{pid}/resubmit")
    check(r2.status_code == 409, f"resubmit ซ้ำ → {r2.status_code}")
    rs, _ = wait_final(5)
    check(sum(1 for x in rs if x["item"] == "r11_w1_p1_poison.jpg") == 2, "ส่งใหม่ไม่ได้รายการใหม่")
    return "fail2 → OK attempts 3 · poison → ERROR attempts 3 (ไม่มีครั้งที่ 4) · ok1/ok2 → OK · ส่ง poison ใหม่ได้รายการใหม่ 201 (กดซ้ำ 409)"


def V11():
    reset()
    pause(True)
    for b in range(6):
        ok_submit("staff1" if b % 2 == 0 else "staff2", [f"r11_w1_p1_q{b}_{i}.jpg" for i in range(30)])
    notes = []
    r = submit("staff1", [f"r11_w1_p1_q19_{i}.jpg" for i in range(19)])
    check(r.status_code == 201, f"ค้าง 180 + 19 → {r.status_code}"); notes.append("180+19=199→201")
    r = submit("staff2", ["r11_w1_p1_q20.jpg"])
    check(r.status_code == 201, f"199 + 1 → {r.status_code}"); notes.append("199+1=200→201")
    for n, ra in ((1, "60"), (8, "60"), (9, "120")):
        before = len(rows())
        r = submit("staff1", [f"r11_w1_p1_over{n}_{i}.jpg" for i in range(n)])
        check(r.status_code == 429 and r.headers.get("Retry-After") == ra,
              f"ค้าง 200 + {n} → {r.status_code} Retry-After {r.headers.get('Retry-After')} (คาด 429/{ra})")
        check(len(rows()) == before, f"429 แล้วยังเพิ่มแถว")
        check("รอ" in r.json().get("error", ""), "ข้อความ 429 ไม่บอกเวลารอ")
        notes.append(f"200+{n}→429 Retry-After {ra}")
    r = submit("staff1", [f"r11_w1_p1_urg{i}.jpg" for i in range(5)], urgent=True)
    check(r.status_code == 201, f"ด่วน 5 ขณะคิวเต็ม → {r.status_code}"); notes.append("ด่วน 5→201")
    tel = sess("admin1").get(BASE + "/telemetry").text
    check(text_of(tel, "telemetry-pending") == "200", f"telemetry-pending = {text_of(tel, 'telemetry-pending')}")
    notes.append("telemetry-pending=200")
    # สองหน่วยส่งพร้อมกันเมื่อเหลือที่ 1: รับได้ไม่เกิน 1 ชุด
    reset(); pause(True)
    for b in range(6):
        ok_submit("staff1", [f"r11_w1_p1_c{b}_{i}.jpg" for i in range(30)])
    ok_submit("staff1", [f"r11_w1_p1_c6_{i}.jpg" for i in range(19)])
    import concurrent.futures as cf
    with cf.ThreadPoolExecutor(2) as ex:
        codes = sorted(f.result().status_code for f in [ex.submit(submit, u, [f"r11_w1_p1_race_{u}.jpg"]) for u in ("staff1", "staff2")])
    check(codes == [201, 429], f"ส่งพร้อมกัน 2 หน่วยที่ P=199 → {codes}")
    notes.append("P=199 สองหน่วยส่งพร้อมกัน → [201, 429]")
    reset()
    return " · ".join(notes)


def V12():
    reset()
    ok_submit("staff1", ["r11_w2_p1_ov.jpg", "r11_w1_p1_ov.jpg"])
    rs, _ = wait_final(2)
    html = sess("reviewer1").get(BASE + "/results").text
    ids = dict((n, i) for i, n in re.findall(r'data-act="open" data-id="(\d+)" data-name="([^"]+)"', html))
    check(len(ids) == 2, "reviewer ไม่เห็นปุ่ม override-open ครบ")
    check("override-open" not in sess("staff1").get(BASE + "/results").text, "staff เห็นปุ่ม override-open")
    iid = ids["r11_w2_p1_ov.jpg"]
    url = f"{BASE}/api/items/{iid}/override"
    for u in ("staff1", "admin1"):
        r = sess(u).post(url, json={"to_status": "OK", "reason": "ตรวจซ้ำแล้วโดยไม่มีสิทธิ์"})
        check(r.status_code == 403, f"{u} แก้ผล → {r.status_code}")
    res = []
    for reason, want in (("ตรวจซ้ำแล", 400), ("  ตรวจซ้ำแล  ", 400), ("ตรวจซ้ำแล้", 200), ("ตรวจซ้ำแล้ว", 200)):
        r = sess("reviewer1").post(url, json={"to_status": "OK" if want == 200 else "ALERT", "reason": reason})
        check(r.status_code == want, f"เหตุผล {len(reason.strip())} ตัว → {r.status_code} (คาด {want})")
        if want != 200:
            check(r.json().get("error"), "ปฏิเสธแต่ไม่มีข้อความ error")
        res.append(f"{len(reason.strip())}{'(มีช่องว่าง)' if reason != reason.strip() else ''}→{r.status_code}")
    x = by_item(rows())["r11_w2_p1_ov.jpg"]
    check(x["status"] == "OK" and x["original-status"] == "WARN", f"หลังแก้ status {x['status']} original {x['original-status']}")
    page = sess("reviewer1").get(f"{BASE}/results/{iid}").text
    check(page.count("ตรวจซ้ำแล้") >= 2 and "reviewer1" in page, "ไม่มีประวัติการแก้ในหน้ารายละเอียด")
    return "staff1/admin1 → 403 · เหตุผล " + " · ".join(res) + " · data-status OK, data-original-status WARN · ประวัติ 2 ครั้งพร้อมผู้แก้"


def V13():
    notes = []
    def scenario(ok, warn, invalid=0):
        reset()
        names = [f"r11_w1_p1_ok{i}.jpg" for i in range(ok)] + [f"r11_w2_p1_wa{i}.jpg" for i in range(warn)] + \
                [f"r0_w0_p0_in{i}.jpg" for i in range(invalid)]
        for i in range(0, len(names), 30):
            ok_submit("staff1", names[i:i + 30])
        wait_final(len(names), timeout=120)
        return report()[0]["U1"]
    for ok, warn, inv, rate, alert in ((1, 2, 0, "33.3", "red"), (1, 15, 0, "6.3", "red"), (2, 1, 0, "66.7", "red"),
                                       (51, 22, 0, "69.9", "red"), (7, 3, 0, "70.0", "none"), (47, 20, 0, "70.1", "none"),
                                       (7, 3, 5, "70.0", "none"), (0, 0, 1, "NA", "none")):
        u = scenario(ok, warn, inv)
        check(u["ok-rate"] == rate and u["alert"] == alert and u["n-invalid"] == str(inv),
              f"OK {ok} WARN {warn} INVALID {inv}: {u['ok-rate']}/{u['alert']} (คาด {rate}/{alert})")
        notes.append(f"{ok}/{warn}/{inv}→{rate} {alert}")
    # เปลี่ยนตามการแก้ผล
    u = scenario(1, 1)
    check(u["ok-rate"] == "50.0", f"1+1 → {u['ok-rate']}")
    html = sess("reviewer1").get(BASE + "/results").text
    iid = re.search(r'data-act="open" data-id="(\d+)" data-name="r11_w2_p1_wa0.jpg"', html).group(1)
    r = sess("reviewer1").post(f"{BASE}/api/items/{iid}/override", json={"to_status": "OK", "reason": "ตรวจซ้ำแล้วปกติ"})
    check(r.status_code == 200, f"override → {r.status_code}")
    u = report()[0]["U1"]
    check(u["ok-rate"] == "100.0", f"หลังแก้ → {u['ok-rate']}")
    notes.append("แก้ WARN→OK: 50.0→100.0")
    # CSV ของวันที่มีครบ 5 สถานะ
    reset()
    ok_submit("staff1", ["r11_w1_p1_c.jpg", "r11_w2_p1_c.jpg", "r11_w3_p1_c.jpg", "r0_w0_p0_c.jpg", "r11_w1_p1_poison.jpg"])
    ok_submit("staff2", ["r11_w1_p1_d.jpg", "r11_w2_p1_d.jpg"])
    wait_final(7)
    rep, html = report()
    day = text_of(html, "report-day")
    m = re.search(r'href="([^"]+)"[^>]*data-testid="report-export-csv"', html)
    check(m, "ไม่มีลิงก์ report-export-csv")
    r = sess("reviewer1").get(BASE + m.group(1).replace("&amp;", "&"))
    check(r.status_code == 200 and "text/csv" in r.headers.get("content-type", ""), f"CSV → {r.status_code}")
    rd = list(csv.reader(io.StringIO(r.text)))
    check(rd[0] == ["date", "unit", "total", "ok", "warn", "alert", "invalid", "error", "ok_rate"], f"หัว CSV {rd[0]}")
    for line in rd[1:]:
        x = rep[line[1]]
        want = [day, x["unit"], x["total"], x["n-ok"], x["n-warn"], x["n-alert"], x["n-invalid"], x["n-error"], x["ok-rate"]]
        check(line == want, f"CSV {line} ≠ report-row {want}")
    check(rep["U1"]["total"] == "5" and rep["U1"]["n-error"] == "1" and rep["U1"]["ok-rate"] == "33.3", f"U1 {rep['U1']}")
    notes.append(f"CSV {len(rd) - 1} แถว หัวคอลัมน์และตัวเลขตรง report-row (U1 total 5, ok_rate 33.3)")
    r = sess("staff1").get(BASE + "/api/report?format=csv")
    check(r.status_code == 403, f"staff1 CSV → {r.status_code}")
    return " · ".join(notes)


def V14():
    reset()
    ok_submit("staff1", ["r11_w1_p1_u1only.jpg"])
    ok_submit("staff2", ["r11_w1_p1_u2only.jpg"])
    wait_final(2)
    s2 = rows("staff2")
    check([x["unit"] for x in s2] == ["U2"], f"staff2 เห็น {[x['item'] for x in s2]}")
    check(len(rows("reviewer1")) == 2, "reviewer1 ไม่เห็นครบ 2 หน่วย")
    u1id = re.search(r'href="/results/(\d+)"', sess("staff1").get(BASE + "/results").text).group(1)
    check(sess("staff2").get(f"{BASE}/api/items/{u1id}/image").status_code == 403, "staff2 เปิดภาพของ U1 ได้")
    check(sess("staff2").get(f"{BASE}/results/{u1id}").status_code == 404, "staff2 เปิดรายละเอียดของ U1 ได้")
    r = submit("admin1", ["r11_w1_p1_admin.jpg"])
    check(r.status_code == 403, f"admin1 ส่งงาน → {r.status_code}")
    r = sess("admin1").post(f"{BASE}/api/items/{u1id}/override", json={"to_status": "WARN", "reason": "ผู้ดูแลระบบลองแก้"})
    check(r.status_code == 403, f"admin1 แก้ผล → {r.status_code}")
    out = []
    for u, path in (("staff1", "/telemetry"), ("admin1", "/submit"), ("admin1", "/results"), ("admin1", "/report"),
                    ("reviewer1", "/submit"), ("staff1", "/report"), ("reviewer1", "/telemetry")):
        r = sess(u).get(BASE + path, allow_redirects=False)
        check(r.status_code in (403,) or (r.status_code in (302, 303, 307, 308) and "/login" in r.headers.get("location", "")),
              f"{u} {path} → {r.status_code} {r.headers.get('location')}")
        out.append(f"{u} {path}→{r.status_code}")
    r = requests.get(BASE + "/results", allow_redirects=False)
    check(r.status_code in (307, 302, 303) and "/login" in r.headers.get("location", ""), "ไม่ล็อกอินเปิด /results ได้")
    check(sess("staff1").get(BASE + "/api/telemetry").status_code == 403, "staff1 /api/telemetry ไม่ใช่ 403")
    return "staff2 เห็นเฉพาะ U2 · ภาพ U1 → 403 · admin1 ส่งงาน 403 แก้ผล 403 · " + " · ".join(out)


def log_upstreams(since):
    path = os.path.join(APP, "logs", "nginx_access.log")
    ups = set()
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            p = line.rstrip("\n").split("|")
            if len(p) == 9 and float(p[1]) >= since and p[7] == "/predict":
                check(p[8] == "hw-31a-xg9wnl", f"ป้ายเครื่องในล็อก {p[8]}")
                for a in p[2].split(", "):
                    if re.match(r"^[\d.]+:\d+$", a):
                        ups.add(a)
    return ups


def V15():
    reset()
    t0 = time.time()
    ok_submit("staff1", [f"r11_w1_p1_lb{i}.jpg" for i in range(30)])
    rs, dt = wait_final(30)
    check(dt <= 60, f"30 รายการใช้ {dt:.1f}s")
    tel = sess("admin1").get(BASE + "/telemetry").text
    ups = parse(tel, "upstream-row")
    check(len(ups) == 2 and all(int(u["count"]) > 0 for u in ups), f"upstream-row {ups}")
    check(sum(int(u["count"]) for u in ups) == 30, f"รวม data-count {sum(int(u['count']) for u in ups)}")
    seen = {x["upstream"] for x in rs}
    check(seen == {u["upstream"] for u in ups}, f"data-upstream ของรายการ {seen} ≠ upstream-row")
    check(all(re.fullmatch(r"[0-9a-f]{32}", x["request-id"]) for x in rs), "data-request-id ไม่ใช่ hex 32")
    lg = log_upstreams(t0 - 1)
    check(len(lg) >= 2, f"nginx_access.log มี upstream {lg}")
    return (f"30 รายการจบใน {dt:.1f}s · upstream-row " + ", ".join(f"{u['upstream']}={u['count']} ({u['state']})" for u in ups)
            + f" · nginx_access.log มี {sorted(lg)}")


def compose(*args):
    return subprocess.run(["docker", "compose", *args], cwd=APP, capture_output=True, text=True, timeout=180)


def V16():
    reset()
    try:
        compose("stop", "mock-ai-1")
        time.sleep(10)
        ok_submit("staff1", [f"r11_w1_p1_fo{i}.jpg" for i in range(20)])
        rs, dt = wait_final(20, timeout=120)
        bad = [x["item"] for x in rs if x["status"] != "OK"]
        check(not bad, f"ไม่ใช่ OK: {bad}")
        tel = parse(sess("admin1").get(BASE + "/telemetry").text, "upstream-row")
        note = f"stop mock-ai-1 → รอ 10s → 20 รายการ OK ครบใน {dt:.1f}s (attempts {sorted({x['attempts'] for x in rs})}) · telemetry " + \
               ", ".join(f"{u['upstream']}={u['count']} {u['state']}" for u in tel)
    finally:
        compose("start", "mock-ai-1")
    # ทันทีหลังหยุด (ไม่รอ 10s): NGINX ย้ายงานเอง
    reset()
    try:
        compose("stop", "mock-ai-1")
        ok_submit("staff1", [f"r11_w1_p1_fx{i}.jpg" for i in range(20)])
        rs, _ = wait_final(20, timeout=120)
        bad = [x["item"] for x in rs if x["status"] != "OK"]
        check(not bad, f"(ไม่รอ) ไม่ใช่ OK: {bad}")
        note += " · ส่งทันทีหลัง stop (ไม่รอ) ก็ OK ครบ 20"
    finally:
        compose("start", "mock-ai-1")
    time.sleep(6)
    reset()
    ok_submit("staff1", [f"r11_w1_p1_back{i}.jpg" for i in range(30)])
    rs, _ = wait_final(30)
    check(len({x["upstream"] for x in rs}) == 2, "start mock-ai-1 แล้วงานไม่กลับไป 2 upstream")
    return note + " · start mock-ai-1 แล้วกลับมาใช้ 2 upstream"


TESTS = {"V1": V1, **{k: rule_case(k) for k in R_CASES}, "V7": V7, "V8": V8, "V9": V9, "V10": V10, "V11": V11,
         "V12": V12, "V13": V13, "V14": V14, "V15": V15, "V16": V16}


def main():
    want = sys.argv[1:] or list(TESTS)
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "results.json")
    res = json.load(open(path)) if os.path.exists(path) else {}
    for k in want:
        t0 = time.time()
        try:
            note, ok = TESTS[k](), True
        except Exception as e:  # noqa: BLE001
            note, ok = f"{type(e).__name__}: {e}", False
        res[k] = {"pass": ok, "note": note, "seconds": round(time.time() - t0, 1),
                  "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        print(f"{k:4} {'PASS' if ok else 'FAIL'} ({res[k]['seconds']}s) {note}", flush=True)
        json.dump(res, open(path, "w"), ensure_ascii=False, indent=1)
    return 0 if all(res[k]["pass"] for k in want) else 1


if __name__ == "__main__":
    sys.exit(main())
