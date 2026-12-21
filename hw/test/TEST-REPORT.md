# TEST-REPORT · BloodCount (D4 · `hw-31a-xg9wnl`)

- **รันจริง:** 2026-12-21T04:26:10.762Z – 2026-12-21T04:29:09.582Z (UTC) · เว็บโหมดจำลอง `BUG_MODE=0` · build-stamp `hw-31a-xg9wnl · mock · d7e0874` · Playwright 1.49 chromium headless
- **คำสั่ง:** `NODE_PATH=<playwright> COMMIT=d7e0874 node test/e2e/run.cjs` · ผลดิบ `test/e2e/out/results.json` · GIF ใน `evidence/gif/TC-*.gif` (10 fps · กว้าง 960 · ≤ 20 วินาที)
- **ผลรวม: ผ่าน 53/53** · GIF 53/53 ไฟล์ รวม 32.0 MB (เพดาน 90 MB) ไม่มีไฟล์ใดเกิน 3 MB

## 1. Exit Criteria (จาก TEST-PLAN หัวข้อ 5)

| # | เงื่อนไข | ผลที่วัดได้ | ผ่าน |
|---|---|---|---|
| X1 | Test Case ขั้นต่ำของโจทย์ผ่าน 100% | 20/20 | ✅ |
| X2 | Test Case ทั้งหมดผ่าน ≥ 95% | 53/53 = 100.0% | ✅ |
| X3 | ไม่ผ่านแบบ "เว็บผิด" ความสำคัญสูง = 0 | 0 | ✅ |
| X4 | ทุก Test Case มี GIF ≤ 3 MB | 53/53 | ✅ |
| X5 | BUG_MODE=1 จับบั๊กได้ ≥ 2 จาก 3 | 3/3 (TC-R1-3 · TC-R4-4 · TC-G3-1) | ✅ |

**สรุป: ผ่าน Exit Criteria ครบทุกข้อ**

## 2. ผลรายข้อ (รอบสุดท้าย)

| Test Case | ทดสอบ | ผล | สิ่งที่วัดได้จริง | GIF |
|---|---|---|---|---|
| `TC-R1-1` | R1: r11_w1_p1.jpg -> OK | ผ่าน | data-status=OK | [`TC-R1-1.gif`](../evidence/gif/TC-R1-1.gif) 0.64 MB |
| `TC-R1-2` | R1: r11_w2_p1.jpg -> WARN | ผ่าน | data-status=WARN | [`TC-R1-2.gif`](../evidence/gif/TC-R1-2.gif) 0.65 MB |
| `TC-R1-3` | R1: r11_w3_p1.jpg -> ALERT | ผ่าน | data-status=ALERT | [`TC-R1-3.gif`](../evidence/gif/TC-R1-3.gif) 0.65 MB |
| `TC-R1-4` | R1: r11_w4_p1.jpg -> ALERT | ผ่าน | data-status=ALERT | [`TC-R1-4.gif`](../evidence/gif/TC-R1-4.gif) 0.67 MB |
| `TC-R2-1` | R2: r11_w1_p3.jpg -> OK | ผ่าน | data-status=OK | [`TC-R2-1.gif`](../evidence/gif/TC-R2-1.gif) 0.63 MB |
| `TC-R2-2` | R2: r11_w1_p4.jpg -> WARN | ผ่าน | data-status=WARN | [`TC-R2-2.gif`](../evidence/gif/TC-R2-2.gif) 0.68 MB |
| `TC-R2-3` | R2: r11_w1_p5.jpg -> WARN | ผ่าน | data-status=WARN | [`TC-R2-3.gif`](../evidence/gif/TC-R2-3.gif) 0.70 MB |
| `TC-R3-1` | R3: r4_w1_p1.jpg -> ALERT | ผ่าน | data-status=ALERT | [`TC-R3-1.gif`](../evidence/gif/TC-R3-1.gif) 0.67 MB |
| `TC-R3-2` | R3: r5_w1_p1.jpg -> WARN | ผ่าน | data-status=WARN | [`TC-R3-2.gif`](../evidence/gif/TC-R3-2.gif) 0.67 MB |
| `TC-R3-3` | R3: r6_w1_p1.jpg -> WARN | ผ่าน | data-status=WARN | [`TC-R3-3.gif`](../evidence/gif/TC-R3-3.gif) 0.72 MB |
| `TC-R3-4` | R3: r7_w1_p1.jpg -> WARN | ผ่าน | data-status=WARN | [`TC-R3-4.gif`](../evidence/gif/TC-R3-4.gif) 0.68 MB |
| `TC-R3-5` | R3: r8_w1_p1.jpg -> OK | ผ่าน | data-status=OK | [`TC-R3-5.gif`](../evidence/gif/TC-R3-5.gif) 0.68 MB |
| `TC-R3-6` | R3: r9_w1_p1.jpg -> OK | ผ่าน | data-status=OK | [`TC-R3-6.gif`](../evidence/gif/TC-R3-6.gif) 0.65 MB |
| `TC-R4-1` | R4 (T=0): r0_w0_p0.jpg -> INVALID | ผ่าน | data-status=INVALID | [`TC-R4-1.gif`](../evidence/gif/TC-R4-1.gif) 0.70 MB |
| `TC-R4-2` | R4 (T=1): r0_w1_p0.jpg -> ALERT | ผ่าน | data-status=ALERT | [`TC-R4-2.gif`](../evidence/gif/TC-R4-2.gif) 0.67 MB |
| `TC-R4-3` | R4 (T=39): r37_w1_p1.jpg -> OK | ผ่าน | data-status=OK | [`TC-R4-3.gif`](../evidence/gif/TC-R4-3.gif) 0.67 MB |
| `TC-R4-4` | R4 (T=40): r38_w1_p1.jpg -> OK | ผ่าน | data-status=OK | [`TC-R4-4.gif`](../evidence/gif/TC-R4-4.gif) 0.67 MB |
| `TC-R4-5` | R4 (T=41): r39_w1_p1.jpg -> INVALID | ผ่าน | data-status=INVALID | [`TC-R4-5.gif`](../evidence/gif/TC-R4-5.gif) 0.69 MB |
| `TC-PRI-1` | G7: r39_w3_p0.jpg -> INVALID | ผ่าน | data-status=INVALID | [`TC-PRI-1.gif`](../evidence/gif/TC-PRI-1.gif) 0.70 MB |
| `TC-MOCK-1` | mock default: slide.jpg -> OK | ผ่าน | data-status=OK | [`TC-MOCK-1.gif`](../evidence/gif/TC-MOCK-1.gif) 0.66 MB |
| `TC-AUTH-1` | ล็อกอินครบ 4 บัญชี แต่ละบทบาทไปหน้าแรกของตัวเอง | ผ่าน | staff1->/submit · staff2->/submit · reviewer1->/results · admin1->/telemetry | [`TC-AUTH-1.gif`](../evidence/gif/TC-AUTH-1.gif) 0.90 MB |
| `TC-AUTH-2` | รหัสผ่านผิด: แสดง login-error และอยู่หน้า /login | ผ่าน | login-error="ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" · /submit -> 307 | [`TC-AUTH-2.gif`](../evidence/gif/TC-AUTH-2.gif) 0.42 MB |
| `TC-G1-1` | G1: ชุดว่าง (0 รายการ) ถูกปฏิเสธ ไม่มีแถวใหม่ | ผ่าน | 400 · rows 0 | [`TC-G1-1.gif`](../evidence/gif/TC-G1-1.gif) 0.57 MB |
| `TC-G1-2` | G1: ชุด 30 รายการ (ขอบบน) รับครบและได้สถานะสุดท้ายครบ 30 | ผ่าน | 201 · 30 rows final | [`TC-G1-2.gif`](../evidence/gif/TC-G1-2.gif) 1.28 MB |
| `TC-G1-3` | G1: ชุด 31 รายการ ถูกปฏิเสธทั้งชุด | ผ่าน | 400 · rows 0 | [`TC-G1-3.gif`](../evidence/gif/TC-G1-3.gif) 0.61 MB |
| `TC-G2-1` | G2: 5,242,879 และ 5,242,880 ไบต์รับ · 5,242,881 ไบต์ปฏิเสธ | ผ่าน | 5242879 B 201 · 5242880 B 201 · 5242881 B 400 · rows 2 | [`TC-G2-1.gif`](../evidence/gif/TC-G2-1.gif) 0.68 MB |
| `TC-G2-2` | G2: ชุดที่มีไฟล์ .txt ปนถูกปฏิเสธทั้งชุด ไม่บันทึกรายการดี | ผ่าน | 400 · rows 0 | [`TC-G2-2.gif`](../evidence/gif/TC-G2-2.gif) 0.56 MB |
| `TC-G2-3` | G2: ภาพจริงที่เป็นนามสกุล .gif ถูกปฏิเสธทั้งชุด | ผ่าน | 400 · rows 0 | [`TC-G2-3.gif`](../evidence/gif/TC-G2-3.gif) 0.63 MB |
| `TC-G3-1` | G3: ชุดด่วน 4 และ 5 รายการรับ (data-urgent=true) · 6 รายการปฏิเสธ | ผ่าน | 4 -> 201 · 5 -> 201 · 6 -> 400 · urgent rows 9 | [`TC-G3-1.gif`](../evidence/gif/TC-G3-1.gif) 0.93 MB |
| `TC-G4-1` | G4: หยุด Dispatcher ส่งปกติ 10 + ด่วน 5 + 5 แล้วเปิด · ลำดับ data-seq ตาม 4 : 1 | ผ่าน | seq UUUUNUUUUNUUNNNNNNNN · FIFO true | [`TC-G4-1.gif`](../evidence/gif/TC-G4-1.gif) 1.11 MB |
| `TC-G5-1` | G5: fail2 ลองซ้ำแล้วได้ผลปกติ data-attempts=3 | ผ่าน | fail2 OK attempts 3 · อีกรายการ OK attempts 1 | [`TC-G5-1.gif`](../evidence/gif/TC-G5-1.gif) 0.80 MB |
| `TC-G5-2` | G5: poison ได้ ERROR data-attempts=3 · กดส่งใหม่ได้รายการใหม่ | ผ่าน | ERROR attempts 3 · resubmit -> 2 rows | [`TC-G5-2.gif`](../evidence/gif/TC-G5-2.gif) 0.81 MB |
| `TC-G6-1` | G6: ค้าง 200 แล้วชุดปกติ 1 รายการได้ 429 + Retry-After 60 · ชุดด่วนยังรับ | ผ่าน | 429 Retry-After 60 · urgent 201 · pending 200 | [`TC-G6-1.gif`](../evidence/gif/TC-G6-1.gif) 0.55 MB |
| `TC-G6-2` | G6: ค้าง 200 · ชุดปกติ 8 รายการได้ Retry-After 60 · 9 รายการได้ 120 และ submit-error บอกวินาที | ผ่าน | +8 429/60 · +9 429/120 · rows 200 | [`TC-G6-2.gif`](../evidence/gif/TC-G6-2.gif) 0.30 MB |
| `TC-G8-1` | G8: staff ไม่มีปุ่มแก้ผล · เหตุผล 9 และ 9+ช่องว่างหัวท้ายปฏิเสธ · 10 และ 11 code point รับ สถานะเดิมยังอยู่ | ผ่าน | 9 และ 9+ช่องว่าง ปฏิเสธ · 10 และ 11 รับ · OK/WARN 2 แถว | [`TC-G8-1.gif`](../evidence/gif/TC-G8-1.gif) 0.77 MB |
| `TC-G9-1` | G9 · G10: 7 OK + 3 WARN + 5 INVALID = 70.0 ไม่แดง (ไม่นับ INVALID) | ผ่าน | ok-rate 70.0 · none | [`TC-G9-1.gif`](../evidence/gif/TC-G9-1.gif) 0.23 MB |
| `TC-G10-1` | G10: 51 OK + 22 WARN = 69.9 แดง | ผ่าน | ok-rate 69.9 · red | [`TC-G10-1.gif`](../evidence/gif/TC-G10-1.gif) 0.14 MB |
| `TC-G9-2` | G9: อัตราปกติใช้สถานะหลังแก้ผล (1 OK + 1 WARN = 50.0 -> แก้ WARN เป็น OK = 100.0) | ผ่าน | 50.0 -> 100.0 | [`TC-G9-2.gif`](../evidence/gif/TC-G9-2.gif) 0.67 MB |
| `TC-G9-3` | G9: ปัดครึ่งขึ้น เศษต่ำกว่าครึ่ง 1/3 = 33.3 (U1) · สูงกว่าครึ่ง 2/3 = 66.7 (U2) ทั้งคู่แดง | ผ่าน | U1 33.3 red · U2 66.7 red | [`TC-G9-3.gif`](../evidence/gif/TC-G9-3.gif) 0.21 MB |
| `TC-G9-4` | G9: ครึ่งพอดี 1/16 = 6.3 (U1 แดง) · ตัวหาร 0 (U2 มีแต่ INVALID) = NA ไม่แดง | ผ่าน | U1 6.3 red · U2 NA none | [`TC-G9-4.gif`](../evidence/gif/TC-G9-4.gif) 0.16 MB |
| `TC-G10-2` | G10: 47 OK + 20 WARN = 70.1 ไม่แดง | ผ่าน | ok-rate 70.1 · none | [`TC-G10-2.gif`](../evidence/gif/TC-G10-2.gif) 0.17 MB |
| `TC-G9-5` | G9: วันของรายการตาม Asia/Bangkok (16:59:59Z -> วันเดิม · 17:00:00Z -> วันถัดไป) · unit test ของ lib/report.ts | ผ่าน | unit test ขอบวัน Asia/Bangkok ผ่าน | [`TC-G9-5.gif`](../evidence/gif/TC-G9-5.gif) 0.30 MB |
| `TC-G11-2` | G11 · FR-14: เลือกวันที่อื่นใน report-date แล้ว CSV เป็นของวันที่เลือก | ผ่าน | CSV วันที่ 2026-12-20 · total 0 ทุกหน่วย | [`TC-G11-2.gif`](../evidence/gif/TC-G11-2.gif) 0.24 MB |
| `TC-G11-1` | G11: CSV คอลัมน์ตามลำดับและตัวเลขตรงกับ report-row | ผ่าน | header ตรง · 2 แถวตรง report-row | [`TC-G11-1.gif`](../evidence/gif/TC-G11-1.gif) 0.17 MB |
| `TC-G12-1` | G12: staff2 เห็นเฉพาะ U2 และเปิดภาพของ U1 ไม่ได้ | ผ่าน | rows 1 (U2) · image U1 403 | [`TC-G12-1.gif`](../evidence/gif/TC-G12-1.gif) 0.14 MB |
| `TC-G12-2` | G12: สิทธิ์ตามบทบาท (staff /telemetry · admin /submit /results · admin แก้ผล · reviewer /submit) | ผ่าน | staff1 /telemetry -> /login · admin1 /submit -> /login · admin1 /results -> /login · reviewer1 /submit -> /login · admin1 POST override -> 403 | [`TC-G12-2.gif`](../evidence/gif/TC-G12-2.gif) 0.40 MB |
| `TC-TEL-1` | ส่ง 30 รายการ: /telemetry มี upstream 2 แถว data-count > 0 · nginx_access.log มี 2 upstream | ผ่าน | 172.18.0.3:8201 state=up count=15 · 172.18.0.4:8101 state=up count=15 · log 172.18.0.4:8101,172.18.0.3:8201 | [`TC-TEL-1.gif`](../evidence/gif/TC-TEL-1.gif) 0.72 MB |
| `TC-FO-1` | หยุด mock-ai-1 รอ 10 วินาที ส่ง 20 รายการ ได้สถานะสุดท้ายที่ไม่ใช่ ERROR ครบ 20 | ผ่าน | 20 final · ERROR 0 · 172.18.0.4:8101 up 20 | [`TC-FO-1.gif`](../evidence/gif/TC-FO-1.gif) 1.62 MB |
| `TC-STAMP-1` | build-stamp ท้ายทุกหน้า: STUDENT_TAG · mock · commit · เวลา UTC | ผ่าน | 5 หน้ามี build-stamp ครบ | [`TC-STAMP-1.gif`](../evidence/gif/TC-STAMP-1.gif) 0.90 MB |
| `TC-API-1` | /api/health 200 {"status":"ok"} · API ทดสอบต้องมี X-Test-Key | ผ่าน | health 200 · reset no key 403 · wrong 403 · ok 200 | [`TC-API-1.gif`](../evidence/gif/TC-API-1.gif) 0.18 MB |
| `TC-SEC-1` | NGINX: ไม่มี key / key ผิด ได้ 401 · key ถูกได้ 200 พร้อม X-Request-Id และ X-Upstream | ผ่าน | 401 · 401 · 200 rid a47e245051dfe76d5e3d7cf490280c3a | [`TC-SEC-1.gif`](../evidence/gif/TC-SEC-1.gif) 0.16 MB |
| `TC-RES-1` | /results แสดง 300 รายการในหน้าเดียว รายการใหม่อยู่บน | ผ่าน | 300 rows · top r11_w1_p1_p9030.jpg | [`TC-RES-1.gif`](../evidence/gif/TC-RES-1.gif) 0.61 MB |
| `TC-HIST-1` | เก็บผลดิบ สถานะเดิม และประวัติการแก้ (หน้ารายละเอียดของรายการ) | ผ่าน | raw · original WARN · history · image 200 | [`TC-HIST-1.gif`](../evidence/gif/TC-HIST-1.gif) 0.57 MB |

## 3. ข้อที่ไม่ผ่านและการจัดสาเหตุ (เว็บผิด / แผนผิด / สคริปต์ผิด)

รอบสุดท้ายผ่านทุกข้อ · ข้อที่เคยไม่ผ่านระหว่างพัฒนาชุดทดสอบ:

| รอบ | Test Case | อาการ | สาเหตุ | การแก้ | ผลหลังแก้ |
|---|---|---|---|---|---|
| 1 (46 TC · 04:08Z) | `TC-RES-1` | ส่งข้อมูลตั้งต้น 300 รายการผ่าน API ได้ 429 "คิวเต็ม (เพดาน 200 รายการ)" ตั้งแต่ชุดที่ 8 | **สคริปต์ผิด** | เว็บทำงานถูกตาม G6 (ค้างเกิน 200) · สคริปต์ส่ง 10 ชุดติดกันโดยไม่รอ แก้ให้รอแต่ละชุดได้สถานะสุดท้ายก่อนส่งชุดถัดไป | ผ่าน (300 แถว · แถวบนสุดมาจากชุดสุดท้าย) |
| 1 (46 TC) | `TC-G8-1 · TC-G6-1 · TC-G9-* · TC-G4-1 · TC-G5-1 · TC-HIST-1 · TC-G2-1 · TC-G3-1 · TC-STAMP-1` | ผ่าน แต่ผู้ตรวจไขว้ (Codex) ชี้ว่าไม่ได้ตรวจค่าขอบหรือสิ่งที่แผนอ้างครบ (สูง 8 · กลาง 2) | **แผนผิด** | เพิ่ม/แก้ Test Case ตาม `PLAN-REVIEW.md` (46 → 53 ข้อ) | ผ่าน 53/53 ในรอบสุดท้าย |

## 4. ความเสี่ยงที่เหลือและข้อเสนอ

| # | เรื่อง | ระดับ | ข้อเสนอ |
|---|---|---|---|
| 1 | ไฟล์ข้อความที่ตั้งนามสกุล `.jpg` ผ่าน G2 (EXPLORATION E-1) · ในโหมด GPU จะกลายเป็น `ERROR` หลังลอง 3 ครั้ง | ต่ำ | ตรวจ magic bytes (`FF D8 FF` / `89 50 4E 47`) ตอนรับชุด |
| 2 | `data-item` ซ้ำได้เมื่อชื่อไฟล์ซ้ำในชุดเดียว (E-2) | ข้อมูล | แสดงลำดับในชุดคู่กับชื่อไฟล์ |
| 3 | ขอบวัน Asia/Bangkok ตรวจด้วย unit test ของฟังก์ชันจริง ไม่ได้ตรวจผ่านหน้าเว็บ (`TC-G9-5`) | ต่ำ | เพิ่ม API ทดสอบที่ตั้งเวลาส่งของรายการได้ เพื่อทดสอบผ่านหน้าเว็บ |
| 4 | ไม่มีสิทธิ์ถูกพากลับ `/login` ไม่ใช่ 403 (E-4) ผู้ใช้ไม่รู้สาเหตุ | ต่ำ | แสดงข้อความ "ไม่มีสิทธิ์เข้าหน้านี้" |
| 5 | NFR-01 ถึง NFR-05 ไม่ได้ทดสอบในโหมดจำลอง | — | วัดแล้วบน GPU จริง: `results/serving/SERVING.md` · `results/train/COMPARE.md` |
