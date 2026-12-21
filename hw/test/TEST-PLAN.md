# TEST-PLAN · BloodCount (D2 · `hw-31a-xg9wnl`)

## 1. ขอบเขต

- **ระบบที่ทดสอบ:** เว็บ BloodCount โหมดจำลอง (`AI_MODE=mock` · `BUG_MODE=0` · `ENABLE_TEST_API=1`) เปิดด้วย `docker compose up -d --build` จากโฟลเดอร์ `app/` · NGINX `:8080` · `mock-ai-0` · `mock-ai-1`
- **อยู่ในขอบเขต:** FR-01 ถึง FR-21 · BR-G1 ถึง BR-G12 · BR-R1 ถึง BR-R4 ของ `docs/REQUIREMENTS.md` ผ่านหน้าเว็บจริงและ `data-testid` ตาม `docs/DESIGN.md` 9.4
- **นอกขอบเขต (วัดในระยะ M/C บนเครื่อง GPU แล้ว ดู `results/`):** NFR-01 ถึง NFR-05 และ NFR-08 (ความเร็ว ความจุ คุณภาพโมเดล failover บน GPU) · ความปลอดภัยเชิงลึก (brute force · session fixation)
- **ข้อมูลทดสอบ:** ไฟล์ JPEG 1×1 จริงที่ตั้งชื่อตามรูปแบบจำลองของโจทย์ (`r<rbc>_w<wbc>_p<plt>`) ต่อท้ายด้วย `_<ชุด><ลำดับ>` ให้ชื่อไม่ซ้ำ (จาก EXPLORATION E-2) · ไฟล์ขนาดพอดีขีดจำกัดสร้างตอนรัน · เหตุผลการแก้ผลที่ขอบ 9/10 ใช้ตัวอักษร ASCII (EXPLORATION E-3)

## 2. วิธีทดสอบ

- สคริปต์เดียว `test/e2e/run.cjs` (Playwright 1.49 · chromium headless · viewport 960×600) · 1 Test Case = 1 browser context = 1 วิดีโอ → `evidence/gif/<TC>.gif` (10 fps · กว้าง 960 · ≤ 20 วินาที · ≤ 3 MB)
- ก่อนทุก Test Case เรียก `POST /api/test/reset` · ข้อมูลตั้งต้นจำนวนมาก (เช่น คิว 200 รายการ) ใส่ผ่าน API · **สิ่งที่ Test Case ตรวจอ่านจากหน้าเว็บจริงเสมอ** (`data-*` ของ `result-row` · `report-row` · `upstream-row` · ข้อความใน `submit-error` / `override-error` / `login-error`)
- ผลรายข้อเขียนลง `test/e2e/out/results.json` แล้วสรุปใน `test/TEST-REPORT.md` · ข้อที่ไม่ผ่านจัดเป็น **เว็บผิด / แผนผิด / สคริปต์ผิด**
- รันซ้ำ: `NODE_PATH=<โฟลเดอร์ที่มี playwright> node test/e2e/run.cjs [TC-ID ...]`

## 3. Test Case (56 ข้อ)

### 3.1 Test Case ขั้นต่ำของไฟล์โจทย์ (หัวข้อ 9) · 20 ข้อ

| รหัส | ทดสอบ | ขั้นตอน | ผลที่คาด | ความสำคัญ |
|---|---|---|---|---|
| `TC-R1-1` | R1: `r11_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=OK` | สูง |
| `TC-R1-2` | R1: `r11_w2_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=WARN` | สูง |
| `TC-R1-3` | R1: `r11_w3_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=ALERT` | สูง |
| `TC-R1-4` | R1: `r11_w4_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=ALERT` | สูง |
| `TC-R2-1` | R2: `r11_w1_p3.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=OK` | สูง |
| `TC-R2-2` | R2: `r11_w1_p4.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=WARN` | สูง |
| `TC-R2-3` | R2: `r11_w1_p5.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=WARN` | สูง |
| `TC-R3-1` | R3: `r4_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=ALERT` | สูง |
| `TC-R3-2` | R3: `r5_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=WARN` | สูง |
| `TC-R3-3` | R3: `r6_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=WARN` | สูง |
| `TC-R3-4` | R3: `r7_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=WARN` | สูง |
| `TC-R3-5` | R3: `r8_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=OK` | สูง |
| `TC-R3-6` | R3: `r9_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=OK` | สูง |
| `TC-R4-1` | R4 (T=0): `r0_w0_p0.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=INVALID` | สูง |
| `TC-R4-2` | R4 (T=1): `r0_w1_p0.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=ALERT` | สูง |
| `TC-R4-3` | R4 (T=39): `r37_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=OK` | สูง |
| `TC-R4-4` | R4 (T=40): `r38_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=OK` | สูง |
| `TC-R4-5` | R4 (T=41): `r39_w1_p1.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=INVALID` | สูง |
| `TC-PRI-1` | G7: `r39_w3_p0.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=INVALID` | สูง |
| `TC-MOCK-1` | mock default: `slide.jpg` | UI `staff1` ส่ง 1 ไฟล์ → UI `reviewer1` `/results` | `data-status=OK` | สูง |

### 3.2 กติกากลาง หน้าเว็บ และระบบ · 36 ข้อ

| รหัส | ทดสอบ | ข้อมูล / ขั้นตอน | ผลที่คาด | ความสำคัญ |
|---|---|---|---|---|
| `TC-AUTH-1` | ล็อกอินครบ 4 บัญชี แต่ละบทบาทไปหน้าแรกของตัวเอง | UI: `/login` ทีละบัญชี `staff1` `staff2` `reviewer1` `admin1` รหัส `Hw-test-pass` | ไปที่ `/submit` `/submit` `/results` `/telemetry` ตามลำดับ | สูง |
| `TC-AUTH-2` | รหัสผ่านผิด: แสดง login-error และอยู่หน้า /login | UI: `staff1` + `wrong-pass-1` · แล้วเปิด `/submit` โดยไม่มี session | `login-error` มีข้อความ · URL ยัง `/login` · `/submit` ได้ 3xx/401/403 | สูง |
| `TC-G1-1` | G1: ชุดว่าง (0 รายการ) ถูกปฏิเสธ ไม่มีแถวใหม่ | UI `staff1`: กด `submit-send` โดยไม่เลือกไฟล์ | HTTP 400 · `submit-error` มีข้อความ · `result-row` = 0 | สูง |
| `TC-G1-2` | G1 · NFR-09: ชุด 30 รายการรับครบและได้สถานะสุดท้ายครบภายใน 60 วินาที | UI `staff1`: 30 ไฟล์ `r11_w1_p1.jpg` ชื่อไม่ซ้ำ · จับเวลาตั้งแต่ได้ 201 จนแถวสุดท้ายได้สถานะสุดท้าย | HTTP 201 · 30 แถวได้สถานะสุดท้ายภายใน **60 วินาที** (NFR-09) | สูง |
| `TC-G1-3` | G1: ชุด 31 รายการ ถูกปฏิเสธทั้งชุด | UI `staff1`: 31 ไฟล์ | HTTP 400 · `submit-error` · `result-row` = 0 | สูง |
| `TC-G1-4` | G1: ชุด 1 · 2 · 29 รายการรับ | UI `staff1`: ส่ง 3 ชุดขนาด 1 · 2 · 29 | 201 ทุกชุด · 32 แถว | กลาง |
| `TC-G2-1` | G2: 5,242,879 และ 5,242,880 ไบต์รับ · 5,242,881 ไบต์ปฏิเสธ | UI `staff1`: ไฟล์ 5,242,879 B · 5,242,880 B · 5,242,881 B แยกชุด | 201 · 201 · 400 · มี 2 แถว | สูง |
| `TC-G2-2` | G2: ชุดที่มีไฟล์ .txt ปนถูกปฏิเสธทั้งชุด ไม่บันทึกรายการดี | UI `staff1`: `r11_w1_p1.jpg` `r11_w2_p1.jpg` `note.txt` ในชุดเดียว | HTTP 400 · `result-row` = 0 | สูง |
| `TC-G2-3` | G2: ภาพจริงที่เป็นนามสกุล .gif ถูกปฏิเสธทั้งชุด | UI `staff1`: `r11_w1_p1.jpg` + ไฟล์ GIF 1×1 ที่ถอดรหัสได้ (42 ไบต์ · MIME `image/gif`) ชื่อเดียวกันแต่นามสกุล `.gif` | HTTP 400 · `result-row` = 0 | กลาง |
| `TC-G3-1` | G3: ชุดด่วน 4 และ 5 รายการรับ (data-urgent=true) · 6 รายการปฏิเสธ | UI `staff1`: ติ๊ก `submit-urgent` ส่ง 4 · 5 · 6 | 4 → 201 · 5 → 201 · 6 → 400 · 9 แถว `data-urgent=true` | สูง |
| `TC-G4-1` | G4: หยุด Dispatcher ส่งปกติ 10 + ด่วน 5 + 5 แล้วเปิด · ลำดับ data-seq ตาม 4 : 1 | API หยุด → UI ปกติ 10 · ด่วน 5 · ด่วน 5 → API เปิด | เรียงตาม `data-seq` ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ · ด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3 (คาด `UUUUNUUUUNUUNNNNNNNN`) · ภายในกลุ่มด่วนและกลุ่มปกติเรียงตามลำดับที่ส่ง (FIFO) | สูง |
| `TC-G5-1` | G5: fail2 ลองซ้ำแล้วได้ผลปกติ data-attempts=3 | UI `staff1`: `r11_w1_p1_fail2.jpg` + `r11_w1_p1.jpg` | `fail2` → `OK` `data-attempts=3` · `r11_w1_p1.jpg` → `OK` `data-attempts=1` | สูง |
| `TC-G5-2` | G5: poison ได้ ERROR data-attempts=3 · กดส่งใหม่ได้รายการใหม่ | UI `staff1`: `r11_w1_p1_poison.jpg` → รอ `ERROR` → กด `resubmit` | `ERROR` attempts 3 (ไม่มีครั้งที่ 4) · หลังกดมี 2 แถว | สูง |
| `TC-G6-1` | G6: ค้าง 200 แล้วชุดปกติ 1 รายการได้ 429 + Retry-After 60 · ชุดด่วนยังรับ | API หยุด + ส่งปกติ 200 → UI ปกติ 1 → UI ด่วน 5 → `/telemetry` (`admin1`) | +1 → 429 `Retry-After: 60` · `submit-error` บอก 60 วินาที · ด่วน → 201 · `telemetry-pending` = 200 | สูง |
| `TC-G6-2` | G6: ค้าง 200 · ชุดปกติ 8 → Retry-After 60 · 9 → 120 · 17 → 180 และ submit-error บอกวินาที | API หยุด + ส่งปกติ 200 → UI ปกติ 8 → 9 → 17 | 8 → 429 `Retry-After: 60` · 9 → `120` · 17 → `180` · `submit-error` บอกวินาที · ยังมี 200 แถว | สูง |
| `TC-G6-3` | G6: ค้าง 180 + ชุด 19 = 199 รับ · + 1 = 200 รับ · + 1 = 201 ปฏิเสธ | API หยุด + ส่งปกติ 180 → UI ปกติ 19 → 1 → 1 | 201 · 201 · 429 · 200 แถว | สูง |
| `TC-G8-1` | G8: staff ไม่มีปุ่มแก้ผล · เหตุผล 9 และ 9+ช่องว่างหัวท้ายปฏิเสธ · 10 และ 11 code point รับ สถานะเดิมยังอยู่ | API ส่ง WARN 2 รายการ → UI `staff1` ดูปุ่ม → UI `reviewer1` แก้เป็น `OK` ด้วย `123456789` · `   123456789   ` · `1234567890` (รายการที่ 1) · `12345678901` (รายการที่ 2) | `staff1` ไม่มี `override-open` · 9 และ 9+ช่องว่าง → `override-error` · 10 และ 11 → `data-status=OK` `data-original-status=WARN` ทั้ง 2 แถว | สูง |
| `TC-G8-2` | G8: นับเหตุผลเป็น Unicode code point (อีโมจินอก BMP 9 ตัวปฏิเสธ · 10 ตัวรับ) | API ส่ง `r11_w2_p1.jpg` → UI `reviewer1` แก้เป็น OK ด้วยอีโมจิ 🧪 9 ตัว (18 หน่วย UTF-16) แล้ว 10 ตัว | 9 → `override-error` · 10 → `data-status=OK` (แยกการนับ code point ออกจากการนับ UTF-16) | สูง |
| `TC-G9-1` | G9 · G10: 7 OK + 3 WARN + 5 INVALID = 70.0 ไม่แดง (เกณฑ์ < 70.0 · ไม่นับ INVALID) | API `staff1` ส่ง OK 7 · WARN 3 · INVALID 5 → UI `/report` (`reviewer1`) | U1 `data-ok-rate=70.0` `data-alert=none` | สูง |
| `TC-G10-1` | G10: 51 OK + 22 WARN = 69.9 แดง | API `staff1` ส่ง OK 51 · WARN 22 → UI `/report` | U1 `data-ok-rate=69.9` `data-alert=red` | สูง |
| `TC-G9-2` | G9: อัตราปกติใช้สถานะหลังแก้ผล (1 OK + 1 WARN = 50.0 -> แก้ WARN เป็น OK = 100.0) | API ส่ง OK 1 · WARN 1 → UI รายงาน → UI แก้ผล → UI รายงาน | 50.0 → 100.0 | กลาง |
| `TC-G9-3` | G9: ปัดครึ่งขึ้น เศษต่ำกว่าครึ่ง 1/3 = 33.3 (U1) · สูงกว่าครึ่ง 2/3 = 66.7 (U2) ทั้งคู่แดง | API `staff1` OK 1 WARN 2 · `staff2` OK 2 WARN 1 → UI `/report` | U1 `33.3` `red` · U2 `66.7` `red` | สูง |
| `TC-G9-4` | G9: ครึ่งพอดี 1/16 = 6.3 (U1 แดง) · ตัวหาร 0 (U2 มีแต่ INVALID) = NA ไม่แดง | API `staff1` OK 1 WARN 15 · `staff2` INVALID 1 → UI `/report` | U1 `6.3` `red` · U2 `NA` `none` | สูง |
| `TC-G10-2` | G10: 47 OK + 20 WARN = 70.1 ไม่แดง | API `staff1` ส่ง OK 47 · WARN 20 → UI `/report` | U1 `data-ok-rate=70.1` `data-alert=none` | สูง |
| `TC-G9-5` | G9: วันของรายการตาม Asia/Bangkok (16:59:59Z -> วันเดิม · 17:00:00Z -> วันถัดไป) · unit test ของ lib/report.ts | เปลี่ยนนาฬิกาของเซิร์ฟเวอร์ผ่านหน้าเว็บไม่ได้ จึงรัน `node --test tests/rules.test.ts` เฉพาะข้อ "ขอบวัน" ของฟังก์ชันที่หน้า `/report` ใช้จริง (`bangkokDay`) | ผ่าน (16:59:59Z → วันเดิม · 17:00:00Z → วันถัดไป) | กลาง |
| `TC-G11-2` | G11 · FR-14: เลือกวันที่อื่นใน report-date แล้ว CSV เป็นของวันที่เลือก | API ส่ง 2 รายการวันนี้ → UI `reviewer1` เปลี่ยน `report-date` เป็นเมื่อวาน → กด `report-export-csv` | ทุกแถวของ CSV ขึ้นต้นด้วยวันที่ที่เลือก · total 0 ตรงกับ `report-row` | สูง |
| `TC-G11-1` | G11: CSV คอลัมน์ตามลำดับและตัวเลขตรงกับ report-row | API ส่ง U1 3 รายการ U2 1 รายการ → UI กด `report-export-csv` | หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · ทุกแถวตรง `report-row` | สูง |
| `TC-G12-1` | G12: staff2 เห็นเฉพาะ U2 และเปิดภาพของ U1 ไม่ได้ | API U1 2 รายการ U2 1 รายการ → UI `staff2` `/results` + ขอภาพของ U1 | 1 แถว (U2) · ภาพ U1 → 403 | สูง |
| `TC-G12-2` | G12: สิทธิ์ตามบทบาท (staff /telemetry · admin /submit /results · admin แก้ผล · reviewer /submit) | UI เปิด URL ตรง · API `admin1` POST override | ถูกพากลับ (ไม่อยู่หน้านั้น) ทุกข้อ · override → 403 | สูง |
| `TC-TEL-1` | ส่ง 30 รายการ: /telemetry มี upstream 2 แถว data-count > 0 · nginx_access.log มี 2 upstream | UI `staff1` 30 ไฟล์ → UI `admin1` `/telemetry` · อ่านบรรทัดใหม่ของ `app/logs/nginx_access.log` | `upstream-row` 2 แถว `up` count > 0 ทั้งคู่ · log มี 2 ที่อยู่ | สูง |
| `TC-FO-1` | หยุด mock-ai-1 รอ 10 วินาที ส่ง 20 รายการ ได้สถานะสุดท้ายที่ไม่ใช่ ERROR ครบ 20 | `docker compose stop mock-ai-1` → รอ 10 วินาที → UI 20 ไฟล์ → `/telemetry` → `start mock-ai-1` | 20 แถวสถานะสุดท้าย · `ERROR` = 0 | สูง |
| `TC-STAMP-1` | build-stamp ท้ายทุกหน้า: STUDENT_TAG · mock · commit · เวลา UTC | UI เปิด `/login` `/submit` `/results` `/report` `/telemetry` ด้วยบัญชีที่มีสิทธิ์ | ทุกหน้ามี `build-stamp` ที่มี `hw-31a-xg9wnl` · `mock` · รหัส commit ที่ทดสอบ · เวลา ISO 8601 ลงท้าย `Z` | กลาง |
| `TC-API-1` | /api/health 200 {"status":"ok"} · API ทดสอบต้องมี X-Test-Key | GET `/api/health` · POST `/api/test/reset` ไม่มี key / key ผิด / key ถูก | 200 `ok` · ≥ 400 · ≥ 400 · 200 | กลาง |
| `TC-SEC-1` | NGINX: ไม่มี key / key ผิด ได้ 401 · key ถูกได้ 200 พร้อม X-Request-Id และ X-Upstream | POST `/predict` ที่ `:8080` 3 แบบ | 401 · 401 · 200 + `X-Request-Id` ฐาน 16 ยาว 32 + `X-Upstream` `ip:port` | สูง |
| `TC-RES-1` | /results แสดง 300 รายการในหน้าเดียว รายการใหม่อยู่บน | API 10 ชุด × 30 (รอแต่ละชุดจบเพื่อไม่ชนเพดาน G6) → UI `reviewer1` | 300 `result-row` ในหน้าเดียว · แถวบนสุดมาจากชุดสุดท้าย | กลาง |
| `TC-HIST-1` | เก็บผลดิบ สถานะเดิม และประวัติการแก้ (หน้ารายละเอียดของรายการ) | API ส่ง `r11_w2_p1.jpg` → UI `reviewer1` แก้เป็น OK → เปิด `/results/<id>` | หน้ารายละเอียดมีผลดิบ (JSON จากโมเดล) · สถานะเดิม `WARN` · เหตุผลและผู้แก้ · ภาพต้นฉบับ `GET /api/items/<id>/image` = 200 `image/*` | กลาง |

## 4. Traceability (ทุก FR และ BR มี Test Case ≥ 1 ข้อ)

| Requirement | Test Case |
|---|---|
| FR-01 | `TC-AUTH-1` · `TC-AUTH-2` |
| FR-02 | `TC-G1-2` · `TC-G1-4` |
| FR-03 | `TC-G1-1` · `TC-G1-3` · `TC-G2-1` · `TC-G2-2` · `TC-G2-3` |
| FR-04 | `TC-G3-1` |
| FR-05 | `TC-G4-1` |
| FR-06 | `TC-G6-1` · `TC-G6-2` · `TC-G6-3` |
| FR-07 | `TC-RES-1` · `TC-G12-1` |
| FR-08 | `TC-G5-1` |
| FR-09 | `TC-G5-2` |
| FR-10 | `TC-R1-1` · `TC-R1-2` · `TC-R1-3` · `TC-R1-4` · `TC-R2-1` · `TC-R2-2` · `TC-R2-3` · `TC-R3-1` · `TC-R3-2` · `TC-R3-3` · `TC-R3-4` · `TC-R3-5` · `TC-R3-6` · `TC-R4-1` · `TC-R4-2` · `TC-R4-3` · `TC-R4-4` · `TC-R4-5` · `TC-PRI-1` |
| FR-11 | `TC-G8-1` · `TC-G8-2` |
| FR-12 | `TC-HIST-1` · `TC-G8-1` |
| FR-13 | `TC-G9-1` · `TC-G10-1` · `TC-G9-2` · `TC-G9-3` · `TC-G9-4` · `TC-G10-2` · `TC-G9-5` |
| FR-14 | `TC-G11-1` · `TC-G11-2` |
| FR-15 | `TC-TEL-1` · `TC-G6-1` · `TC-FO-1` |
| FR-16 | `TC-SEC-1` |
| FR-17 | `TC-TEL-1` · `TC-FO-1` |
| FR-18 | `TC-STAMP-1` |
| FR-19 | `TC-API-1` · `TC-G4-1` |
| FR-20 | `TC-MOCK-1` · `TC-G5-1` · `TC-G5-2` |
| FR-21 | `TC-API-1` |
| BR-G1 | `TC-G1-1` · `TC-G1-2` · `TC-G1-3` · `TC-G1-4` |
| BR-G2 | `TC-G2-1` · `TC-G2-2` · `TC-G2-3` |
| BR-G3 | `TC-G3-1` |
| BR-G4 | `TC-G4-1` |
| BR-G5 | `TC-G5-1` · `TC-G5-2` |
| BR-G6 | `TC-G6-1` · `TC-G6-2` · `TC-G6-3` |
| BR-G7 | `TC-PRI-1` · `TC-R4-5` |
| BR-G8 | `TC-G8-1` · `TC-G8-2` |
| BR-G9 | `TC-G9-1` · `TC-G9-2` · `TC-G9-3` · `TC-G9-4` · `TC-G9-5` |
| BR-G10 | `TC-G9-1` · `TC-G10-1` · `TC-G9-3` · `TC-G9-4` · `TC-G10-2` |
| BR-G11 | `TC-G11-1` · `TC-G11-2` |
| BR-G12 | `TC-G12-1` · `TC-G12-2` · `TC-AUTH-1` |
| BR-R1 | `TC-R1-1` · `TC-R1-2` · `TC-R1-3` · `TC-R1-4` |
| BR-R2 | `TC-R2-1` · `TC-R2-2` · `TC-R2-3` |
| BR-R3 | `TC-R3-1` · `TC-R3-2` · `TC-R3-3` · `TC-R3-4` · `TC-R3-5` · `TC-R3-6` |
| BR-R4 | `TC-R4-1` · `TC-R4-2` · `TC-R4-3` · `TC-R4-4` · `TC-R4-5` |

## 5. Entry / Exit Criteria

**Entry:** `docker compose up -d --build` exit 0 · `GET /api/health` = 200 · `POST /api/test/reset` = 200 · build-stamp แสดง commit ที่ทดสอบ

**Exit (ส่งมอบได้เมื่อครบทุกข้อ):**

| # | เงื่อนไข | เกณฑ์ |
|---|---|---|
| X1 | Test Case ขั้นต่ำของโจทย์ (3.1) ผ่าน | **20/20 = 100%** |
| X2 | Test Case ทั้งหมดผ่าน | **≥ 95%** (54/56 ขึ้นไป) |
| X3 | ข้อที่ไม่ผ่านแบบ "เว็บผิด" ความสำคัญสูง | **0 ข้อ** |
| X4 | Test Case ที่มี GIF ใน `evidence/gif/` ขนาด ≤ 3 MB | **56/56** |
| X5 | ชุดเดียวกันกับเว็บที่เปิด `BUG_MODE=1` (รันใน `BUG-HUNT.md`) ไม่ผ่านอย่างน้อย 3 กติกาในกลุ่ม R1–R4 · G3–G6 (ตาม V17) | **≥ 3 กติกา** |

## 6. ความเสี่ยงของการทดสอบ

| ความเสี่ยง | ผลกระทบ | การลด |
|---|---|---|
| หาแถวด้วย `data-item` แต่ชื่อไฟล์ซ้ำได้ (E-2) | ตรวจผิดแถว | ชื่อไฟล์ทุกตัวในชุดไม่ซ้ำ |
| Dispatcher ทำงานเร็ว (`MOCK_DELAY_MS=200`) จนคิวไม่ค้างตอนตรวจ G4 / G6 | ลำดับหรือเพดานไม่ถูกทดสอบจริง | หยุด Dispatcher ด้วย API ทดสอบก่อนส่ง แล้วค่อยเปิด |
| ส่งข้อมูลตั้งต้นเร็วเกินจนชนเพดาน G6 เอง | Test Case ล้มเพราะสคริปต์ | รอแต่ละชุดจบก่อนส่งชุดถัดไป (`TC-RES-1`) |
| ความยาวเหตุผลภาษาไทยนับ code point รวมสระ/วรรณยุกต์ (E-3 · ตรง BR-G8) | ผู้ทดสอบนับตัวอักษรที่เห็นแล้วคาดผลผิด | ทดสอบขอบ 9/10/11 ด้วย ASCII |
| เวลา UTC/Asia-Bangkok ของรายงาน | วันที่ของรายงานคลาด | รันระหว่าง 07:00–23:59 เวลาไทย (วันเดียวกันทั้ง 2 เขต) · ขอบวันตรวจด้วย unit test ของฟังก์ชันจริง (`TC-G9-5`) |
