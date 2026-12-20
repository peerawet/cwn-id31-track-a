# SMOKE · BloodCount (B14 รวมระบบและ smoke test)

ป้ายเครื่อง `hw-31a-xg9wnl` · โหมดจำลอง (`AI_MODE=mock`) · `BUG_MODE=0` ตลอดการทดสอบ (ไม่ได้เปิด `BUG_MODE=1`)
รันจริงใน container นี้ด้วย Docker Compose เมื่อ 2026-12-21 (เวลาไทย) · ผลดิบ: `smoke/out/results.json`

## 1. เปิดระบบจากโฟลเดอร์ใหม่ (DESIGN 9.1 · NFR-10)

ขั้นตอนที่รันจริง
1. `docker compose down -v` แล้วลบ image `bloodcount-web`, `bloodcount-mock-ai-0`, `bloodcount-mock-ai-1` และ `docker builder prune -af` เพื่อไม่ให้ใช้ cache ของ build
2. คัดลอกโฟลเดอร์ `app/` ไปยังโฟลเดอร์ใหม่ โดยไม่เอา `.env`, `web/node_modules`, `web/.next`, `logs/*.log` และ `smoke/out` ไปด้วย
3. ในโฟลเดอร์ใหม่ `cp .env.example .env && docker compose up -d --build` โดยไม่แก้ไฟล์ใด

| รายการ | ผล |
|---|---|
| exit code ของ `docker compose up -d --build` | 0 (ล็อก: `smoke/out/fresh_up.log`) |
| เวลาของคำสั่ง | 55 วินาที |
| `GET /api/health` | **200** `{"status":"ok"}` ที่ 56 วินาทีหลังเริ่มคำสั่ง (เกณฑ์ ≤ 600 วินาที) |
| service | `db` · `mock-ai-0` · `mock-ai-1` · `nginx` · `web` (ชื่อตาม DESIGN 9.1) |
| ค่าใน container web | `BUG_MODE=0` `AI_MODE=mock` |

หลังทดสอบเสร็จ ปิดสแตกของโฟลเดอร์ใหม่ ลบโฟลเดอร์นั้นทิ้ง แล้วเปิดสแตกจากโฟลเดอร์ `app/` ตามเดิม ซึ่ง health ตอบ 200 อีกครั้ง

## 2. V1–V16 (DESIGN 9.5) · `python3 smoke/smoke.py`

รันกับสแตกที่ build จากโฟลเดอร์ใหม่ ระหว่าง 2026-12-20T20:36:04Z ถึง 2026-12-20T20:36:54Z (UTC) · สคริปต์เรียก API จริงและอ่าน `data-*` จาก HTML ของหน้าเว็บจริง · เรียก `POST /api/test/reset` ก่อนทุกข้อ

| รหัส | กติกา | ผล | วินาที | สิ่งที่วัดได้จริง |
|---|---|---|---|---|
| V1 | — | ผ่าน | 0.8 | health 200 · login 4 บัญชี 200 · รหัสผิด 401 · r11_w1_p1 → OK |
| V2 | R1 | ผ่าน | 0.4 | r11_w1_p1→OK · r11_w2_p1→WARN · r11_w3_p1→ALERT · r11_w4_p1→ALERT |
| V3 | R2 | ผ่าน | 0.4 | r11_w1_p3→OK · r11_w1_p4→WARN · r11_w1_p5→WARN |
| V4 | R3 | ผ่าน | 0.4 | r4_w1_p1→ALERT · r5_w1_p1→WARN · r6_w1_p1→WARN · r7_w1_p1→WARN · r8_w1_p1→OK · r9_w1_p1→OK |
| V5 | R4 | ผ่าน | 0.4 | r0_w0_p0→INVALID · r0_w1_p0→ALERT · r0_w1_p1→ALERT · r37_w1_p1→OK · r38_w1_p1→OK · r39_w1_p1→INVALID |
| V6 | G7 | ผ่าน | 0.4 | r39_w3_p0→INVALID · r6_w3_p1→ALERT · r7_w2_p4→WARN · r11_w3_p4→ALERT · slide→OK |
| V7 | G1 · G2 | ผ่าน | 3.4 | 0→400 · 1→201 · 2→201 · 29→201 · 30→201 · 31→400 · 5242879B→201 · 5242880B→201 · 5242881B→400 · 2 ดี + note.txt→400 ไม่เพิ่มแถว |
| V8 | G3 | ผ่าน | 0.8 | ด่วน 4→201 · 5→201 · 6→400 (ไม่เพิ่มแถว) · data-urgent true/false ถูก |
| V9 | G4 | ผ่าน | 2.0 | ลำดับตาม data-seq = UUUUNUUUUNUUNNNNNNNN · ด่วนล้วน 10 → seq 1–10 |
| V10 | G5 | ผ่าน | 5.9 | fail2 → OK attempts 3 · poison → ERROR attempts 3 (ไม่มีครั้งที่ 4) · ok1/ok2 → OK · ส่ง poison ใหม่ได้รายการใหม่ 201 (กดซ้ำ 409) |
| V11 | G6 | ผ่าน | 1.6 | 180+19=199→201 · 199+1=200→201 · 200+1→429 Retry-After 60 · 200+8→429 Retry-After 60 · 200+9→429 Retry-After 120 · ด่วน 5→201 · telemetry-pending=200 · P=199 สองหน่วยส่งพร้อมกัน → [201, 429] |
| V12 | G8 | ผ่าน | 0.4 | staff1/admin1 → 403 · เหตุผล 9→400 · 9(มีช่องว่าง)→400 · 10→200 · 11→200 · data-status OK, data-original-status WARN · ประวัติ 2 ครั้งพร้อมผู้แก้ |
| V13 | G9 · G10 · G11 | ผ่าน | 10.8 | 1/2/0→33.3 red · 1/15/0→6.3 red · 2/1/0→66.7 red · 51/22/0→69.9 red · 7/3/0→70.0 none · 47/20/0→70.1 none · 7/3/5→70.0 none · 0/0/1→NA none · แก้ WARN→OK: 50.0→100.0 · CSV 2 แถว หัวคอลัมน์และตัวเลขตรง report-row (U1 total 5, ok_rate 33.3) |
| V14 | G12 | ผ่าน | 0.5 | staff2 เห็นเฉพาะ U2 · ภาพ U1 → 403 · admin1 ส่งงาน 403 แก้ผล 403 · staff1 /telemetry→307 · admin1 /submit→307 · admin1 /results→307 · admin1 /report→307 · reviewer1 /submit→307 · staff1 /report→307 · reviewer1 /telemetry→307 |
| V15 | — | ผ่าน | 1.1 | 30 รายการจบใน 1.0s · upstream-row 172.19.0.3:8201=15 (up), 172.19.0.4:8101=15 (up) · nginx_access.log มี ['172.19.0.3:8201', '172.19.0.4:8101'] |
| V16 | — | ผ่าน | 20.7 | stop mock-ai-1 → รอ 10s → 20 รายการ OK ครบใน 1.0s (attempts ['1']) · telemetry 172.19.0.4:8101=20 up · ส่งทันทีหลัง stop (ไม่รอ) ก็ OK ครบ 20 · start mock-ai-1 แล้วกลับมาใช้ 2 upstream |

**สรุป: ผ่าน 16/16 ข้อ**

V17 (เปิดด้วย `BUG_MODE=1`) **ไม่ได้รัน** เพราะงานนี้ห้ามเปิด `BUG_MODE=1`

## 3. ตรวจเพิ่ม (รันจริงบนสแตกเดียวกัน)

| เรื่อง | ผล |
|---|---|
| NFR-07 · NGINX ไม่มี key / key ผิด / key โหมดจำลอง | 401 / 401 / 200 · คำตอบมี `X-Request-Id` เป็นเลขฐาน 16 ยาว 32 ตัว และ `X-Upstream` เป็น `ip:port` |
| NFR-06 · หยุด Dispatcher รับ 90 รายการ แล้ว `docker compose restart web` | จำนวนแถว 90 → 90 · เปิด Dispatcher แล้วได้ `OK` ครบ 90 ใน 3.6 วินาที |
| NFR-11 · 300 รายการ (ส่ง 10 ชุด ชุดละ 30) | `/results` มี `result-row` 300 แถวในหน้าเดียว รายการใหม่อยู่บน |
| NFR-09 · ชุด 30 รายการ | ได้สถานะสุดท้ายครบใน 1.0 วินาที (V15) |
| ล็อก NGINX | `logs/nginx_access.log` ใช้รูปแบบ `hw` ตาม DESIGN 5 มี 9 ฟิลด์ ปิดท้ายด้วย `hw-31a-xg9wnl` และมี upstream 2 ที่อยู่ (สำเนาของรอบนี้: `smoke/out/fresh_nginx_access.log` 1,111 บรรทัด) |
| `build-stamp` | `hw-31a-xg9wnl · mock · dev · <เวลา UTC>` (ไม่มี git repo จึงได้รหัส commit `dev` จาก `GIT_COMMIT`) |
| UI ผ่าน Playwright บนเบราว์เซอร์จริง | รหัสผิดแสดง `login-error` → ล็อกอิน `staff1` แล้วส่ง 2 ไฟล์ผ่าน `submit-files` และ `submit-send` ได้ `submit-ok` → ส่งชุดด่วน 6 ไฟล์ได้ `submit-error` → `staff1` ไม่เห็นปุ่ม `override-open` → `reviewer1` แก้ผลด้วยเหตุผล 9 ตัวอักษรได้ `override-error` ส่วน 10 ตัวอักษรได้ `data-status=OK` และ `data-original-status=WARN` → `/report` เปิดเป็นวันนี้ตามเวลาไทย (2026-12-21) U1 อัตรา 100.0 U2 `NA` |
| data-testid | ครบทุกตัวใน DESIGN 9.4 (ตรวจจาก HTML ของ `/login`, `/submit`, `/results`, `/report`, `/telemetry`) |
| ความลับ | ไม่พบรูปแบบ key จริงในไฟล์ใด · `.env` อยู่ใน `.gitignore` · ใช้แค่ค่า `mock-api-key` และ `hw-test-key` ของโหมดจำลอง |

## 4. สิ่งที่แก้เพื่อรวมระบบ (B14)

- ย้ายโค้ดจาก `web/src/app` ไปรวมที่ `web/app` ที่เดียว และแก้ import แบบ relative ให้ Next.js อ่าน route ของ B06/B07/B08 ได้ (ดูบอร์ดของ B05–B08)
- เขียนไฟล์ที่ยังไม่มีใครทำ: `mock-ai/Dockerfile`, `nginx/default.conf.template` (มี `proxy_hide_header X-Upstream/X-Request-Id`), API `items/[id]/override|resubmit|image`, `test/reset`, `test/dispatcher`, `telemetry` และหน้าเว็บที่ยังเป็น stub
- เพิ่ม `smoke/_fresh/` ใน `.gitignore` สำหรับโฟลเดอร์ทดสอบชั่วคราว

## 5. สิ่งที่ไม่ได้ทดสอบในงานนี้

- V17 (`BUG_MODE=1`) เพราะงานนี้ห้ามเปิด
- โหมด GPU, loadgen, failover บนเครื่องเช่า, NFR-01 ถึง NFR-05 และ NFR-08: ต้องใช้เครื่อง 2 GPU ซึ่งไม่มีใน container นี้
- ขอบวันของ G9 (16:59:59Z/17:00:00Z) ตรวจด้วย unit test ของ B04 ไม่ได้ตรวจผ่านหน้าเว็บ

## รันซ้ำ

```bash
cp .env.example .env && docker compose up -d --build
pip install requests   # ถ้ายังไม่มี
python3 smoke/smoke.py            # ทุกข้อ หรือระบุ เช่น python3 smoke/smoke.py V9 V16
```
