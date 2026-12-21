#!/usr/bin/env python3
"""Write test/TEST-PLAN.md from test/e2e/track.json (rule cases + traceability) and the common Test Cases below.
The ids and titles are the same as in run.cjs, so the plan, the script and TEST-REPORT.md cannot drift apart."""
import json
import sys
from pathlib import Path

HW = Path(__file__).resolve().parents[2]
T = json.loads((HW / "test/e2e/track.json").read_text(encoding="utf-8"))
P = T["plan"]

COMMON = [
    # id, title, data / steps, expected, priority
    ("TC-AUTH-1", "ล็อกอินครบ 4 บัญชี แต่ละบทบาทไปหน้าแรกของตัวเอง", "UI: `/login` ทีละบัญชี `staff1` `staff2` `reviewer1` `admin1` รหัส `Hw-test-pass`", "ไปที่ `/submit` `/submit` `/results` `/telemetry` ตามลำดับ", "สูง"),
    ("TC-AUTH-2", "รหัสผ่านผิด: แสดง login-error และอยู่หน้า /login", "UI: `staff1` + `wrong-pass-1` · แล้วเปิด `/submit` โดยไม่มี session", "`login-error` มีข้อความ · URL ยัง `/login` · `/submit` ได้ 3xx/401/403", "สูง"),
    ("TC-G1-1", "G1: ชุดว่าง (0 รายการ) ถูกปฏิเสธ ไม่มีแถวใหม่", "UI `staff1`: กด `submit-send` โดยไม่เลือกไฟล์", "HTTP 400 · `submit-error` มีข้อความ · `result-row` = 0", "สูง"),
    ("TC-G1-2", "G1 · NFR-09: ชุด 30 รายการรับครบและได้สถานะสุดท้ายครบภายใน 60 วินาที", "UI `staff1`: 30 ไฟล์ `{ok}` ชื่อไม่ซ้ำ · จับเวลาตั้งแต่ได้ 201 จนแถวสุดท้ายได้สถานะสุดท้าย", "HTTP 201 · 30 แถวได้สถานะสุดท้ายภายใน **60 วินาที** (NFR-09)", "สูง"),
    ("TC-G1-3", "G1: ชุด 31 รายการ ถูกปฏิเสธทั้งชุด", "UI `staff1`: 31 ไฟล์", "HTTP 400 · `submit-error` · `result-row` = 0", "สูง"),
    ("TC-G1-4", "G1: ชุด 1 · 2 · 29 รายการรับ", "UI `staff1`: ส่ง 3 ชุดขนาด 1 · 2 · 29", "201 ทุกชุด · 32 แถว", "กลาง"),
    ("TC-G2-1", "G2: 5,242,879 และ 5,242,880 ไบต์รับ · 5,242,881 ไบต์ปฏิเสธ", "UI `staff1`: ไฟล์ 5,242,879 B · 5,242,880 B · 5,242,881 B แยกชุด", "201 · 201 · 400 · มี 2 แถว", "สูง"),
    ("TC-G2-2", "G2: ชุดที่มีไฟล์ .txt ปนถูกปฏิเสธทั้งชุด ไม่บันทึกรายการดี", "UI `staff1`: `{ok}` `{warn}` `note.txt` ในชุดเดียว", "HTTP 400 · `result-row` = 0", "สูง"),
    ("TC-G2-3", "G2: ภาพจริงที่เป็นนามสกุล .gif ถูกปฏิเสธทั้งชุด", "UI `staff1`: `{ok}` + ไฟล์ GIF 1×1 ที่ถอดรหัสได้ (42 ไบต์ · MIME `image/gif`) ชื่อเดียวกันแต่นามสกุล `.gif`", "HTTP 400 · `result-row` = 0", "กลาง"),
    ("TC-G3-1", "G3: ชุดด่วน 4 และ 5 รายการรับ (data-urgent=true) · 6 รายการปฏิเสธ", "UI `staff1`: ติ๊ก `submit-urgent` ส่ง 4 · 5 · 6", "4 → 201 · 5 → 201 · 6 → 400 · 9 แถว `data-urgent=true`", "สูง"),
    ("TC-G4-1", "G4: หยุด Dispatcher ส่งปกติ 10 + ด่วน 5 + 5 แล้วเปิด · ลำดับ data-seq ตาม 4 : 1", "API หยุด → UI ปกติ 10 · ด่วน 5 · ด่วน 5 → API เปิด", "เรียงตาม `data-seq` ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ · ด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3 (คาด `UUUUNUUUUNUUNNNNNNNN`) · ภายในกลุ่มด่วนและกลุ่มปกติเรียงตามลำดับที่ส่ง (FIFO)", "สูง"),
    ("TC-G5-1", "G5: fail2 ลองซ้ำแล้วได้ผลปกติ data-attempts=3", "UI `staff1`: `{fail2}` + `{ok}`", "`fail2` → `OK` `data-attempts=3` · `{ok}` → `OK` `data-attempts=1`", "สูง"),
    ("TC-G5-2", "G5: poison ได้ ERROR data-attempts=3 · กดส่งใหม่ได้รายการใหม่", "UI `staff1`: `{poison}` → รอ `ERROR` → กด `resubmit`", "`ERROR` attempts 3 (ไม่มีครั้งที่ 4) · หลังกดมี 2 แถว", "สูง"),
    ("TC-G6-1", "G6: ค้าง 200 แล้วชุดปกติ 1 รายการได้ 429 + Retry-After 60 · ชุดด่วนยังรับ", "API หยุด + ส่งปกติ 200 → UI ปกติ 1 → UI ด่วน 5 → `/telemetry` (`admin1`)", "+1 → 429 `Retry-After: 60` · `submit-error` บอก 60 วินาที · ด่วน → 201 · `telemetry-pending` = 200", "สูง"),
    ("TC-G6-2", "G6: ค้าง 200 · ชุดปกติ 8 → Retry-After 60 · 9 → 120 · 17 → 180 และ submit-error บอกวินาที", "API หยุด + ส่งปกติ 200 → UI ปกติ 8 → 9 → 17", "8 → 429 `Retry-After: 60` · 9 → `120` · 17 → `180` · `submit-error` บอกวินาที · ยังมี 200 แถว", "สูง"),
    ("TC-G6-3", "G6: ค้าง 180 + ชุด 19 = 199 รับ · + 1 = 200 รับ · + 1 = 201 ปฏิเสธ", "API หยุด + ส่งปกติ 180 → UI ปกติ 19 → 1 → 1", "201 · 201 · 429 · 200 แถว", "สูง"),
    ("TC-G8-1", "G8: staff ไม่มีปุ่มแก้ผล · เหตุผล 9 และ 9+ช่องว่างหัวท้ายปฏิเสธ · 10 และ 11 code point รับ สถานะเดิมยังอยู่", "API ส่ง WARN 2 รายการ → UI `staff1` ดูปุ่ม → UI `reviewer1` แก้เป็น `OK` ด้วย `123456789` · `   123456789   ` · `1234567890` (รายการที่ 1) · `12345678901` (รายการที่ 2)", "`staff1` ไม่มี `override-open` · 9 และ 9+ช่องว่าง → `override-error` · 10 และ 11 → `data-status=OK` `data-original-status=WARN` ทั้ง 2 แถว", "สูง"),
    ("TC-G8-2", "G8: นับเหตุผลเป็น Unicode code point (อีโมจินอก BMP 9 ตัวปฏิเสธ · 10 ตัวรับ)", "API ส่ง `{warn}` → UI `reviewer1` แก้เป็น OK ด้วยอีโมจิ 🧪 9 ตัว (18 หน่วย UTF-16) แล้ว 10 ตัว", "9 → `override-error` · 10 → `data-status=OK` (แยกการนับ code point ออกจากการนับ UTF-16)", "สูง"),
    ("TC-G9-1", "G9 · G10: {g91t} (เกณฑ์ < {thr} · ไม่นับ INVALID)", "API `staff1` ส่ง OK {g91[0]} · WARN {g91[1]} · INVALID {g91[2]} → UI `/report` (`reviewer1`)", "U1 `data-ok-rate={g91[3]}` `data-alert={g91[4]}`", "สูง"),
    ("TC-G10-1", "G10: {g101t}", "API `staff1` ส่ง OK {g101[0]} · WARN {g101[1]} → UI `/report`", "U1 `data-ok-rate={g101[3]}` `data-alert={g101[4]}`", "สูง"),
    ("TC-G9-2", "G9: อัตราปกติใช้สถานะหลังแก้ผล (1 OK + 1 WARN = 50.0 -> แก้ WARN เป็น OK = 100.0)", "API ส่ง OK 1 · WARN 1 → UI รายงาน → UI แก้ผล → UI รายงาน", "50.0 → 100.0", "กลาง"),
    ("TC-G9-3", "G9: ปัดครึ่งขึ้น เศษต่ำกว่าครึ่ง 1/3 = 33.3 (U1) · สูงกว่าครึ่ง 2/3 = 66.7 (U2) ทั้งคู่แดง", "API `staff1` OK 1 WARN 2 · `staff2` OK 2 WARN 1 → UI `/report`", "U1 `33.3` `red` · U2 `66.7` `red`", "สูง"),
    ("TC-G9-4", "G9: ครึ่งพอดี 1/16 = 6.3 (U1 แดง) · ตัวหาร 0 (U2 มีแต่ INVALID) = NA ไม่แดง", "API `staff1` OK 1 WARN 15 · `staff2` INVALID 1 → UI `/report`", "U1 `6.3` `red` · U2 `NA` `none`", "สูง"),
    ("TC-G10-2", "G10: {g102t}", "API `staff1` ส่ง OK {g102[0]} · WARN {g102[1]} → UI `/report`", "U1 `data-ok-rate={g102[3]}` `data-alert={g102[4]}`", "สูง"),
    ("TC-G9-5", "G9: วันของรายการตาม Asia/Bangkok (16:59:59Z -> วันเดิม · 17:00:00Z -> วันถัดไป) · unit test ของ lib/report.ts", "เปลี่ยนนาฬิกาของเซิร์ฟเวอร์ผ่านหน้าเว็บไม่ได้ จึงรัน `node --test tests/rules.test.ts` เฉพาะข้อ \"ขอบวัน\" ของฟังก์ชันที่หน้า `/report` ใช้จริง (`bangkokDay`)", "ผ่าน (16:59:59Z → วันเดิม · 17:00:00Z → วันถัดไป)", "กลาง"),
    ("TC-G11-2", "G11 · FR-14: เลือกวันที่อื่นใน report-date แล้ว CSV เป็นของวันที่เลือก", "API ส่ง 2 รายการวันนี้ → UI `reviewer1` เปลี่ยน `report-date` เป็นเมื่อวาน → กด `report-export-csv`", "ทุกแถวของ CSV ขึ้นต้นด้วยวันที่ที่เลือก · total 0 ตรงกับ `report-row`", "สูง"),
    ("TC-G11-1", "G11: CSV คอลัมน์ตามลำดับและตัวเลขตรงกับ report-row", "API ส่ง U1 3 รายการ U2 1 รายการ → UI กด `report-export-csv`", "หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · ทุกแถวตรง `report-row`", "สูง"),
    ("TC-G12-1", "G12: staff2 เห็นเฉพาะ U2 และเปิดภาพของ U1 ไม่ได้", "API U1 2 รายการ U2 1 รายการ → UI `staff2` `/results` + ขอภาพของ U1", "1 แถว (U2) · ภาพ U1 → 403", "สูง"),
    ("TC-G12-2", "G12: สิทธิ์ตามบทบาท (staff /telemetry · admin /submit /results · admin แก้ผล · reviewer /submit)", "UI เปิด URL ตรง · API `admin1` POST override", "ถูกพากลับ (ไม่อยู่หน้านั้น) ทุกข้อ · override → 403", "สูง"),
    ("TC-TEL-1", "ส่ง 30 รายการ: /telemetry มี upstream 2 แถว data-count > 0 · nginx_access.log มี 2 upstream", "UI `staff1` 30 ไฟล์ → UI `admin1` `/telemetry` · อ่านบรรทัดใหม่ของ `app/logs/nginx_access.log`", "`upstream-row` 2 แถว `up` count > 0 ทั้งคู่ · log มี 2 ที่อยู่", "สูง"),
    ("TC-FO-1", "หยุด mock-ai-1 รอ 10 วินาที ส่ง 20 รายการ ได้สถานะสุดท้ายที่ไม่ใช่ ERROR ครบ 20", "`docker compose stop mock-ai-1` → รอ 10 วินาที → UI 20 ไฟล์ → `/telemetry` → `start mock-ai-1`", "20 แถวสถานะสุดท้าย · `ERROR` = 0", "สูง"),
    ("TC-STAMP-1", "build-stamp ท้ายทุกหน้า: STUDENT_TAG · mock · commit · เวลา UTC", "UI เปิด `/login` `/submit` `/results` `/report` `/telemetry` ด้วยบัญชีที่มีสิทธิ์", "ทุกหน้ามี `build-stamp` ที่มี `{tag}` · `mock` · รหัส commit ที่ทดสอบ · เวลา ISO 8601 ลงท้าย `Z`", "กลาง"),
    ("TC-API-1", "/api/health 200 {{\"status\":\"ok\"}} · API ทดสอบต้องมี X-Test-Key", "GET `/api/health` · POST `/api/test/reset` ไม่มี key / key ผิด / key ถูก", "200 `ok` · ≥ 400 · ≥ 400 · 200", "กลาง"),
    ("TC-SEC-1", "NGINX: ไม่มี key / key ผิด ได้ 401 · key ถูกได้ 200 พร้อม X-Request-Id และ X-Upstream", "POST `{nginx_path}` ที่ `:8080` 3 แบบ", "401 · 401 · 200 + `X-Request-Id` ฐาน 16 ยาว 32 + `X-Upstream` `ip:port`", "สูง"),
    ("TC-RES-1", "/results แสดง 300 รายการในหน้าเดียว รายการใหม่อยู่บน", "API 10 ชุด × 30 (รอแต่ละชุดจบเพื่อไม่ชนเพดาน G6) → UI `reviewer1`", "300 `result-row` ในหน้าเดียว · แถวบนสุดมาจากชุดสุดท้าย", "กลาง"),
    ("TC-HIST-1", "เก็บผลดิบ สถานะเดิม และประวัติการแก้ (หน้ารายละเอียดของรายการ)", "API ส่ง `{warn}` → UI `reviewer1` แก้เป็น OK → เปิด `/results/<id>`", "หน้ารายละเอียดมีผลดิบ (JSON จากโมเดล) · สถานะเดิม `WARN` · เหตุผลและผู้แก้ · ภาพต้นฉบับ `GET /api/items/<id>/image` = 200 `image/*`", "กลาง"),
]


def fmt(s):
    r = T["rules"]
    G = T["report"]; gt = lambda x: f"{x[0]} OK + {x[1]} WARN" + (f" + {x[2]} INVALID" if x[2] else "") + f" = {x[3]} " + ("แดง" if x[4] == "red" else "ไม่แดง")
    return s.format(thr=G["thr"], g91=G["g91"], g101=G["g101"], g102=G["g102"], g91t=gt(G["g91"]), g101t=gt(G["g101"]), g102t=gt(G["g102"]), ok=r["ok"], warn=r["warn"], fail2=r["ok"].replace(".", "_fail2."), poison=r["ok"].replace(".", "_poison."),
                    tag=T["tag"], nginx_path=T["nginx"]["path"])


rule_rows = [f"| `{c['id']}` | {c['rule']}: `{c['file']}` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status={c['expect']}` | สูง |"
             for c in T["ruleCases"]]
common_rows = [f"| `{i}` | {fmt(t)} | {fmt(d)} | {fmt(e)} | {p} |" for i, t, d, e, p in COMMON]
ids = [c["id"] for c in T["ruleCases"]] + [c[0] for c in COMMON]
trace = P["trace"]
missing = [k for k, v in trace.items() if not v]
unknown = sorted({t for v in trace.values() for t in v} - set(ids))
if missing or unknown:
    sys.exit(f"traceability error: no TC for {missing} · unknown TC {unknown}")

md = f"""# TEST-PLAN · {P['name']} (D2 · `{T['tag']}`)

## 1. ขอบเขต

- **ระบบที่ทดสอบ:** เว็บ {P['name']} โหมดจำลอง (`AI_MODE=mock` · `BUG_MODE=0` · `ENABLE_TEST_API=1`) เปิดด้วย `docker compose up -d --build` จากโฟลเดอร์ `app/` · NGINX `:8080` · `mock-ai-0` · `mock-ai-1`
- **อยู่ในขอบเขต:** FR-01 ถึง FR-{len([k for k in trace if k.startswith('FR')]):02d} · BR-G1 ถึง BR-G12 · BR-R1 ถึง BR-R4 ของ `docs/REQUIREMENTS.md` ผ่านหน้าเว็บจริงและ `data-testid` ตาม `docs/DESIGN.md` 9.4
- **นอกขอบเขต (วัดในระยะ M/C บนเครื่อง GPU แล้ว ดู `results/`):** NFR-01 ถึง NFR-05 และ NFR-08 (ความเร็ว ความจุ คุณภาพโมเดล failover บน GPU) · ความปลอดภัยเชิงลึก (brute force · session fixation)
- **ข้อมูลทดสอบ:** ไฟล์ JPEG 1×1 จริงที่ตั้งชื่อตามรูปแบบจำลองของโจทย์ (`{P['mock_pattern']}`) ต่อท้ายด้วย `_<ชุด><ลำดับ>` ให้ชื่อไม่ซ้ำ (จาก EXPLORATION E-2) · ไฟล์ขนาดพอดีขีดจำกัดสร้างตอนรัน · เหตุผลการแก้ผลที่ขอบ 9/10 ใช้ตัวอักษร ASCII (EXPLORATION E-3)

## 2. วิธีทดสอบ

- สคริปต์เดียว `test/e2e/run.cjs` (Playwright 1.49 · chromium headless · viewport 960×600) · 1 Test Case = 1 browser context = 1 วิดีโอ → `evidence/gif/<TC>.gif` (10 fps · กว้าง 960 · ≤ 20 วินาที · ≤ 3 MB)
- ก่อนทุก Test Case เรียก `POST /api/test/reset` · ข้อมูลตั้งต้นจำนวนมาก (เช่น คิว 200 รายการ) ใส่ผ่าน API · **สิ่งที่ Test Case ตรวจอ่านจากหน้าเว็บจริงเสมอ** (`data-*` ของ `result-row` · `report-row` · `upstream-row` · ข้อความใน `submit-error` / `override-error` / `login-error`)
- ผลรายข้อเขียนลง `test/e2e/out/results.json` แล้วสรุปใน `test/TEST-REPORT.md` · ข้อที่ไม่ผ่านจัดเป็น **เว็บผิด / แผนผิด / สคริปต์ผิด**
- รันซ้ำ: `NODE_PATH=<โฟลเดอร์ที่มี playwright> node test/e2e/run.cjs [TC-ID ...]`

## 3. Test Case ({len(ids)} ข้อ)

### 3.1 Test Case ขั้นต่ำของไฟล์โจทย์ (หัวข้อ 9) · {len(rule_rows)} ข้อ

| รหัส | ทดสอบ | ขั้นตอน | ผลที่คาด | ความสำคัญ |
|---|---|---|---|---|
""" + "\n".join(rule_rows) + f"""

### 3.2 กติกากลาง หน้าเว็บ และระบบ · {len(common_rows)} ข้อ

| รหัส | ทดสอบ | ข้อมูล / ขั้นตอน | ผลที่คาด | ความสำคัญ |
|---|---|---|---|---|
""" + "\n".join(common_rows) + """

## 4. Traceability (ทุก FR และ BR มี Test Case ≥ 1 ข้อ)

| Requirement | Test Case |
|---|---|
""" + "\n".join(f"| {k} | " + " · ".join(f"`{t}`" for t in v) + " |" for k, v in trace.items()) + f"""

## 5. Entry / Exit Criteria

**Entry:** `docker compose up -d --build` exit 0 · `GET /api/health` = 200 · `POST /api/test/reset` = 200 · build-stamp แสดง commit ที่ทดสอบ

**Exit (ส่งมอบได้เมื่อครบทุกข้อ):**

| # | เงื่อนไข | เกณฑ์ |
|---|---|---|
| X1 | Test Case ขั้นต่ำของโจทย์ (3.1) ผ่าน | **{len(rule_rows)}/{len(rule_rows)} = 100%** |
| X2 | Test Case ทั้งหมดผ่าน | **≥ 95%** ({-(-len(ids) * 95 // 100)}/{len(ids)} ขึ้นไป) |
| X3 | ข้อที่ไม่ผ่านแบบ "เว็บผิด" ความสำคัญสูง | **0 ข้อ** |
| X4 | Test Case ที่มี GIF ใน `evidence/gif/` ขนาด ≤ 3 MB | **{len(ids)}/{len(ids)}** |
| X5 | ชุดเดียวกันกับเว็บที่เปิด `BUG_MODE=1` (รันใน `BUG-HUNT.md`) ไม่ผ่านอย่างน้อย 3 กติกาในกลุ่ม R1–R4 · G3–G6 (ตาม V17) | **≥ 3 กติกา** |

## 6. ความเสี่ยงของการทดสอบ

| ความเสี่ยง | ผลกระทบ | การลด |
|---|---|---|
| หาแถวด้วย `data-item` แต่ชื่อไฟล์ซ้ำได้ (E-2) | ตรวจผิดแถว | ชื่อไฟล์ทุกตัวในชุดไม่ซ้ำ |
| Dispatcher ทำงานเร็ว (`MOCK_DELAY_MS=200`) จนคิวไม่ค้างตอนตรวจ G4 / G6 | ลำดับหรือเพดานไม่ถูกทดสอบจริง | หยุด Dispatcher ด้วย API ทดสอบก่อนส่ง แล้วค่อยเปิด |
| ส่งข้อมูลตั้งต้นเร็วเกินจนชนเพดาน G6 เอง | Test Case ล้มเพราะสคริปต์ | รอแต่ละชุดจบก่อนส่งชุดถัดไป (`TC-RES-1`) |
| ความยาวเหตุผลภาษาไทยนับ code point รวมสระ/วรรณยุกต์ (E-3 · ตรง BR-G8) | ผู้ทดสอบนับตัวอักษรที่เห็นแล้วคาดผลผิด | ทดสอบขอบ 9/10/11 ด้วย ASCII |
| เวลา UTC/Asia-Bangkok ของรายงาน | วันที่ของรายงานคลาด | รันระหว่าง 07:00–23:59 เวลาไทย (วันเดียวกันทั้ง 2 เขต) · ขอบวันตรวจด้วย unit test ของฟังก์ชันจริง (`TC-G9-5`) |
"""
(HW / "test/TEST-PLAN.md").write_text(md, encoding="utf-8")
print(f"TEST-PLAN.md · {len(ids)} TC · {len(trace)} requirements traced")
