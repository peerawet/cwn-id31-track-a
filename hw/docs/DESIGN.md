# Design · BloodCount

แบบทดสอบจบการศึกษา Teaching CWN · แทร็ก A ข้อ 9 · เลขผู้สอบ 31

ป้ายเครื่อง: `hw-31a-xg9wnl` · Requirement อยู่ใน [REQUIREMENTS.md](REQUIREMENTS.md)

หลักของการออกแบบ 3 ข้อ

1. **ฐานข้อมูลเป็นคิวงาน** รายการที่ตอบว่ารับแล้วจึงไม่หายเมื่อเว็บ restart
2. **กติกาอยู่ที่เว็บที่เดียว** ตัวประมวลผลส่งกลับเฉพาะผลของโมเดล โหมดจำลองและโหมด GPU ใช้โค้ดกติกาชุดเดียวกัน
3. **เครื่องเราเป็นฝ่ายเรียกเสมอ** เพราะเครื่องที่เช่าเรียกกลับมาไม่ได้

## 1. Architecture

```mermaid
flowchart LR
  B["เบราว์เซอร์"] --> W
  subgraph L["เครื่องเรา"]
    W["web: Next.js พอร์ต 3430"]
    Q[("PostgreSQL: ข้อมูลและ Outbox")]
    D["Dispatcher ใน service web"]
    W --> Q
    D --> Q
  end
  subgraph G["เครื่องที่เช่า 1 เครื่อง 2 GPU"]
    N["NGINX พอร์ต 8080 least_conn"]
    U0["GPU 0 พอร์ต 8101–8104"]
    U1["GPU 1 พอร์ต 8201–8204"]
    N --> U0
    N --> U1
  end
  D -->|"HTTP และ API key"| N
```

โมเดลที่ upstream: YOLO11s + FastAPI micro-batching · โหมดจำลองแทนฝั่งขวาด้วย container `nginx` · `mock-ai-0` · `mock-ai-1`

## 2. ER

```mermaid
erDiagram
  USERS ||--o{ BATCHES : submits
  BATCHES ||--|{ ITEMS : contains
  ITEMS ||--o{ ATTEMPTS : has
  ITEMS ||--o{ OVERRIDES : has
  USERS ||--o{ OVERRIDES : makes
  USERS {
    int id PK
    string username
    string password_hash
    string role
    string unit
  }
  BATCHES {
    int id PK
    int user_id FK
    string unit
    boolean urgent
    datetime created_at
  }
  ITEMS {
    int id PK
    int batch_id FK
    int resubmit_of FK
    string filename
    string file_path
    string state
    string original_status
    string final_status
    int seq
    int attempts
    json raw
    json answer
    datetime lease_until
  }
  ATTEMPTS {
    int id PK
    int item_id FK
    int attempt_no
    int http_status
    string request_id
    string upstream
    datetime sent_at
    datetime finished_at
  }
  OVERRIDES {
    int id PK
    int item_id FK
    int user_id FK
    string from_status
    string to_status
    string reason
    datetime created_at
  }
  DISPATCHER_STATE {
    int id PK
    boolean paused
    int next_seq
    int urgent_streak
  }
```

- `state` เป็น `QUEUED` · `PROCESSING` · `DONE` · `ERROR` · หน้าเว็บแสดง `final_status` เมื่อ `state` เป็น `DONE`
- `original_status` เขียนครั้งเดียวตอนระบบตัดสิน · การแก้ผลเปลี่ยนเฉพาะ `final_status` และเพิ่มแถวใน `OVERRIDES`
- `answer` เก็บ rbc · wbc · plt
- `DISPATCHER_STATE` มีแถวเดียว ใช้เป็นตัวล็อกของการหยิบงาน

## 3. Sequence

```mermaid
sequenceDiagram
  actor U as ผู้ส่งงาน
  participant W as เว็บ
  participant Q as PostgreSQL
  participant D as Dispatcher
  participant N as NGINX
  participant M as โมเดล GPU 0 หรือ 1
  U->>W: ส่งชุด
  W->>W: ตรวจ G1 G2 G3
  W->>Q: ล็อกคิว ตรวจ G6 และบันทึกทั้งชุด
  alt คิวเกิน 200
    W-->>U: 429 พร้อม Retry-After
  else รับได้
    W-->>U: 201 รับแล้ว
    D->>Q: หยิบรายการตาม G4
    loop ไม่เกิน 3 ครั้งตาม G5
      D->>Q: บันทึกครั้งที่ส่ง
      D->>N: HTTP และ API key
      N->>M: least_conn
      M-->>N: ผลของโมเดล
      N-->>D: ผล X-Upstream X-Request-Id
    end
    D->>Q: บันทึก raw answer และสถานะจาก R1 ถึง R4
    U->>W: เปิดหน้าผล
    W-->>U: สถานะล่าสุด
  end
```

## 4. State ของรายการ

```mermaid
stateDiagram-v2
  [*] --> QUEUED: รับชุด
  QUEUED --> PROCESSING: Dispatcher หยิบ
  PROCESSING --> PROCESSING: ไม่สำเร็จ ครั้งที่ 1 หรือ 2
  PROCESSING --> ERROR: ไม่สำเร็จครบ 3 ครั้ง
  PROCESSING --> OK
  PROCESSING --> WARN
  PROCESSING --> ALERT
  PROCESSING --> INVALID
  ERROR --> [*]: ส่งใหม่เป็นรายการใหม่
```

ผู้ตรวจทานเปลี่ยน `OK` · `WARN` · `ALERT` · `INVALID` เป็นสถานะอื่นใน 4 ค่านี้ได้พร้อมเหตุผล

## 5. API contract · Dispatcher ↔ NGINX

```http
POST /predict HTTP/1.1
Authorization: Bearer <AI_API_KEY>
Content-Type: image/jpeg
X-Item-Name: <ชื่อไฟล์ แบบ URL-encoded>
X-Attempt: 1

<ไบต์ของภาพ>
```

คำตอบ 200 (กรอบทุกอันที่ `conf` ≥ 0.10 · พิกัดเป็นพิกเซลของภาพต้นฉบับ)

```json
{"boxes": [{"cls": "RBC", "conf": 0.9134, "xyxy": [12, 40, 118, 96]}], "conf_threshold": 0.25, "imgsz": 640}
```

เว็บนับกรอบที่ `conf` ≥ `conf_threshold` แยกตามชื่อคลาส `RBC` · `WBC` · `Platelets` เป็น `rbc` · `wbc` · `plt` · ค่า 0.25 และ 640 เป็นตัวอย่าง ค่าจริงเลือกจาก validation

| เรื่อง | ข้อตกลง |
|---|---|
| header ของคำตอบ | `X-Request-Id` (32 ตัวอักษรฐาน 16) และ `X-Upstream` · Dispatcher บันทึกตามที่ได้รับ ไม่สร้างเอง |
| สำเร็จ | HTTP 200 และแปลงคำตอบได้ |
| ไม่สำเร็จ | HTTP อื่น · เกิน 60 วินาที · เชื่อมต่อไม่ได้ → นับ 1 ครั้งตาม G5 |
| key ผิดหรือไม่มี | 401 จาก NGINX คำขอไม่ถึง upstream |
| `X-Item-Name` · `X-Attempt` | ใช้เฉพาะ mock: เลือกผลจากชื่อไฟล์ และให้ `fail2` ตอบ 500 เมื่อ `X-Attempt` ≤ 2 แม้ครั้งถัดไปไปคนละ mock · โมเดลจริงไม่อ่าน 2 header นี้ |
| `X-Upstream` หลายที่อยู่ | เกิดเมื่อ NGINX ย้าย upstream · ตัวสุดท้ายคือตัวที่ตอบ ตัวก่อนหน้าถือว่าล้มเหลวใน `/telemetry` |

ค่าหลักของ NGINX

```nginx
upstream ai { least_conn; server <upstream GPU 0> max_fails=1 fail_timeout=10s; server <upstream GPU 1> max_fails=1 fail_timeout=10s; }
proxy_next_upstream error timeout non_idempotent;
proxy_connect_timeout 1s;
proxy_read_timeout 60s;
client_max_body_size 32m;
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-31a-xg9wnl';
```

- `proxy_next_upstream` ไม่รวม `http_500` เพื่อให้ HTTP 500 กลับมาถึง Dispatcher และนับครั้งตาม G5 ได้ถูก
- `proxy_connect_timeout 1s` ทำให้ย้ายงานได้เร็วเมื่อ container หรือ GPU กลุ่มหนึ่งหายไป
- ค่า `max_fails` และ `fail_timeout` เป็นค่าเริ่มต้น ค่าที่ใช้จริงรายงานใน `SERVING.md`

## 6. Outbox และ Dispatcher

| กติกา | วิธีทำ |
|---|---|
| **G3** ชุดด่วนไม่เกิน 5 | API ตรวจ `urgent && n > 5` ก่อนเปิด transaction แล้วปฏิเสธทั้งชุด · `urgent` เก็บที่ `BATCHES` จึงใช้กับทุกรายการในชุด |
| **G4** ลำดับ 4 : 1 | ทุก worker ล็อกแถวเดียวของ `DISPATCHER_STATE` ด้วย `FOR UPDATE` ก่อนเลือก · ถ้ามีงานปกติรอและ `urgent_streak` ≥ 4 เลือกงานปกติ · ไม่เช่นนั้นเลือกงานด่วนก่อน · ในกลุ่มเดียวกันเรียง `created_at` แล้ว `id` · หยิบด่วนเพิ่ม `urgent_streak` 1 หยิบปกติตั้งเป็น 0 · ออก `seq` จาก `next_seq` ใน transaction เดียวกัน |
| **G5** 3 ครั้ง | เพิ่ม `attempts` และบันทึกแถว `ATTEMPTS` **ก่อน** ส่ง HTTP · ไม่สำเร็จและ `attempts` < 3 ส่งซ้ำโดย worker เดิมหลังรอ 0.5 วินาที · ครบ 3 เป็น `ERROR` · timeout 60 วินาทีต่อครั้ง |
| **G6** เพดาน 200 | ใน transaction รับงาน ใช้ `pg_advisory_xact_lock` แล้วนับ P จึงค่อยบันทึก · สองหน่วยส่งพร้อมกันจึงไม่เกิน 200 · เกินแล้ว rollback และตอบ 429 · ชุดด่วนข้ามการนับ |

ลำดับการหยิบ 1 ครั้ง

```sql
BEGIN;
SELECT paused, next_seq, urgent_streak FROM dispatcher_state WHERE id = 1 FOR UPDATE;
-- เลือกกลุ่มด่วนหรือปกติตาม G4 แล้ว
SELECT i.id FROM items i JOIN batches b ON b.id = i.batch_id
 WHERE i.state = 'QUEUED' AND b.urgent = $1
 ORDER BY b.created_at, i.id LIMIT 1 FOR UPDATE OF i SKIP LOCKED;
-- ตั้ง PROCESSING · seq · lease_until และปรับ dispatcher_state
COMMIT;
```

- **จำนวน worker:** 8 ในโหมดจำลอง ชุด 30 รายการที่ 200 ms จึงใช้ราว 1 วินาทีโดยไม่รวมงานอื่น
- **เว็บหยุดกลางงาน:** รายการ `PROCESSING` ที่ `lease_until` หมดอายุถูกหยิบต่อด้วย `seq` และ `attempts` เดิม · ถ้าส่งครบ 3 ครั้งแล้วเป็น `ERROR`
- **หยุด Dispatcher ด้วย API ทดสอบ:** ตั้ง `paused` · รายการที่ส่งไปแล้วทำจนจบ
- **reset:** หยุดการหยิบ ล้างข้อมูล แล้วเพิ่มเลขรุ่นในหน่วยความจำ ผลของคำขอเก่าที่กลับมาทีหลังจึงถูกทิ้ง

## 7. กติกาและรายงาน

- ฟังก์ชัน `decide(answer, limits)` ไม่อ่านฐานข้อมูลหรือเวลา ตรวจตามลำดับ `INVALID` → `ALERT` → `WARN` → `OK`
- อัตราปกติในหน่วย 0.1 = `floor((2000 × ok + den) ÷ (2 × den))` โดย `den` = `ok` + `warn` + `alert` · แดงเมื่อค่านี้ < 700 · `den` = 0 แสดง `NA`
- วันของรายการ = `created_at` ของชุดตาม Asia/Bangkok
- `BUG_MODE=1` เปลี่ยนเฉพาะค่าใน `limits`

## 8. สิทธิ์

| หน้าและ API | ผู้ส่งงาน | ผู้ตรวจทาน | ผู้ดูแลระบบ |
|---|---|---|---|
| `/submit` และส่งใหม่ | ได้ | 403 | 403 |
| `/results` | เฉพาะหน่วยตัวเอง | ทุกหน่วย | 403 |
| แก้ผล | 403 | ได้ | 403 |
| `/report` และ CSV | 403 | ได้ | 403 |
| `/telemetry` | 403 | 403 | ได้ |

ตรวจที่เซิร์ฟเวอร์ทั้งหน้าและ API · ภาพต้นฉบับเปิดผ่าน API ที่ตรวจหน่วยงานด้วย

## 9. ข้อกำหนดของเว็บเพื่อการตรวจ

คัดจากโจทย์กลาง ใช้เป็นสัญญาของหน้าเว็บและชุดทดสอบ

### 9.1 · การเปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

- หลังคำสั่งที่ 3 จบ `GET http://127.0.0.1:3430/api/health` ต้องตอบ 200 พร้อม `{"status":"ok"}` ภายใน **600 วินาที** โดยไม่ต้องแก้ไฟล์ใด
- ค่าใน `.env.example` เป็นโหมดจำลอง: `AI_MODE=mock` · `ENABLE_TEST_API=1` · `TEST_KEY=hw-test-key` · `BUG_MODE=0` · `MOCK_DELAY_MS=200` · `STUDENT_TAG=hw-31a-xg9wnl`
- service ใน `docker-compose.yml` ต้องใช้ชื่อ: `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`
- NGINX ของโหมดจำลองใช้ `least_conn` + Failover และ รูปแบบล็อก NGINX เขียนล็อกที่ `hw/app/logs/nginx_access.log` (mount ออกมานอก container)
- ชุดขนาด 30 รายการต้องได้สถานะสุดท้ายครบภายใน 60 วินาที

### 9.2 · บัญชีทดสอบ

รหัสผ่านของทุกบัญชีคือ `Hw-test-pass` (ใช้ได้เฉพาะโหมดจำลอง)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน |
|---|---|---|
| `staff1` | ผู้ส่งงาน | `U1` |
| `staff2` | ผู้ส่งงาน | `U2` |
| `reviewer1` | ผู้ตรวจทาน | ทุกหน่วยงาน |
| `admin1` | ผู้ดูแลระบบ | — |

### 9.3 · ตัวประมวลผลจำลองและ API สำหรับทดสอบ

- `mock-ai-0` และ `mock-ai-1` ใช้ API contract เดียวกับฝั่ง GPU · ผลของโมเดลมาจาก **ชื่อไฟล์หรือข้อความนำหน้า** ตามหัวข้อ "รูปแบบจำลอง" ในไฟล์โจทย์ · ใช้เวลา `MOCK_DELAY_MS` มิลลิวินาทีต่อรายการ
- ชื่อไฟล์มีข้อความต่อท้ายรูปแบบได้ เช่น `_a` ก่อนนามสกุลไฟล์
- รายการที่ชื่อไฟล์หรือข้อความมีคำว่า `poison` → mock ตอบ HTTP 500 ทุกครั้ง · มีคำว่า `fail2` → mock ตอบ HTTP 500 ใน 2 ครั้งแรกของรายการนั้น แล้วตอบปกติในครั้งที่ 3 (ใช้ทดสอบ G5)
- API ทดสอบ (เปิดเมื่อ `ENABLE_TEST_API=1` · ต้องมี header `X-Test-Key: hw-test-key`)

| API | ผล |
|---|---|
| `POST /api/test/reset` | ล้างรายการ ผล และรายงานทั้งหมด คงบัญชีผู้ใช้ · ตั้ง Dispatcher เป็นทำงาน · ตั้งเลข `data-seq` กลับเป็น 0 |
| `POST /api/test/dispatcher` body `{"paused": true}` หรือ `{"paused": false}` | หยุดหรือเปิด Dispatcher (ใช้ทดสอบ G4 และ G6: หยุด → ส่งชุด → เปิด) |

### 9.4 · หน้าเว็บและ data-testid

| หน้า | เส้นทาง | `data-testid` ที่ต้องมี |
|---|---|---|
| เข้าสู่ระบบ | `/login` | `login-username` · `login-password` · `login-submit` · `login-error` |
| ส่งงาน | `/submit` | `submit-files` (input type=file เลือกหลายไฟล์) **หรือ** `submit-text` (textarea 1 บรรทัดต่อ 1 ข้อความ) · `submit-urgent` (checkbox) · `submit-send` · `submit-error` |
| ผล | `/results` | `result-row` (1 แถวต่อ 1 รายการ) · ในแถวมีปุ่ม `override-open` (เห็นเฉพาะผู้มีสิทธิ์) |
| แก้ผล | กล่องโต้ตอบ | `override-status` (select) · `override-reason` · `override-submit` · `override-error` |
| รายงานรายวัน | `/report` | `report-date` (input type=date) · `report-row` (1 แถวต่อ 1 หน่วยงาน) · `report-export-csv` |
| สถานะระบบ | `/telemetry` | `telemetry-pending` (จำนวนรายการปกติที่ `QUEUED` + `PROCESSING`) · `upstream-row` (1 แถวต่อ 1 upstream) |
| ทุกหน้า | — | `build-stamp` ท้ายหน้า แสดง `STUDENT_TAG` · `AI_MODE` · รหัส commit แบบสั้น · เวลา UTC ของเซิร์ฟเวอร์ (โหมด GPU แสดง instance id ของ Vast.ai ด้วย) |

| องค์ประกอบ | แอตทริบิวต์ที่ต้องมี |
|---|---|
| `result-row` | `data-item` (ชื่อไฟล์ หรือลำดับของข้อความในชุด เริ่มที่ 1) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` · `data-original-status` · `data-seq` (เลขลำดับที่ Dispatcher หยิบครั้งแรก เริ่มที่ 1 เพิ่มทีละ 1 ทั้งระบบ · ว่างเมื่อยังไม่ถูกหยิบ) · `data-attempts` (0–3) · `data-upstream` · `data-request-id` |
| `report-row` | `data-unit` · `data-ok-rate` (เช่น `90.0` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` (ค่าเดียวกับ `X-Upstream`) · `data-state` (`up` หรือ `down`: `down` เมื่อคำขอล่าสุดที่ส่งไป upstream นี้ล้มเหลว หรือไม่มีคำตอบจาก upstream นี้ใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี) · `data-count` (จำนวนคำตอบที่ได้จาก upstream นี้ตั้งแต่ reset) |

- หน้า `/results` แสดงทุกรายการที่ผู้ใช้มีสิทธิ์เห็นในหน้าเดียว **ไม่แบ่งหน้า** (อย่างน้อย 300 แถว) รายการใหม่อยู่บน
- หน้า `/report` เปิดมาเป็นวันนี้ตามเวลา Asia/Bangkok · `total` คือจำนวนรายการที่ได้สถานะสุดท้ายแล้ว (`OK` + `WARN` + `ALERT` + `INVALID` + `ERROR`)
- คำขอที่ถูกปฏิเสธต้องแสดงข้อความใน `submit-error` หรือ `override-error` และ **ไม่บันทึกรายการใดในชุดนั้น** · การปฏิเสธตาม G6 ต้องตอบ HTTP 429 พร้อม `Retry-After` ที่ API ส่งชุด
- ผู้ใช้ที่ไม่มีสิทธิ์เข้าหน้าใด ต้องถูกพากลับ `/login` หรือได้รหัส 403

### 9.5 · สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V · 22 คะแนน · K14)

| รหัส | ทดสอบอะไร | กติกา | คะแนน |
|---|---|---|---|
| V1 | เปิดระบบได้ · `/api/health` · ล็อกอินครบ 4 บัญชี · รหัสผิดเข้าไม่ได้ · รายการปกติได้ `OK` | — | 1 |
| V2 · V3 · V4 · V5 | กติกาเฉพาะของโจทย์ที่ค่าขอบ 3 จุดตามตารางในไฟล์โจทย์ | R1 · R2 · R3 · R4 | ข้อละ 2 |
| V6 | รายการที่เข้าหลายเงื่อนไขได้สถานะตามลำดับ | G7 | 1 |
| V7 | ขนาดชุด 30 และ 31 · ขนาดรายการพอดีขีดจำกัดและเกิน | G1 · G2 | 1 |
| V8 | ชุดด่วน 5 รายการรับ · 6 รายการปฏิเสธ · `data-urgent` ถูก | G3 | 1 |
| V9 | หยุด Dispatcher → ส่งปกติ 10 และด่วน 5 + 5 → เปิด → ตรวจ `data-seq` ว่าไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ และด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3 | G4 | 1 |
| V10 | `fail2` ได้ผลปกติ `data-attempts` = 3 · `poison` ได้ `ERROR` `data-attempts` = 3 · รายการอื่นในชุดได้ผลครบ | G5 | 1 |
| V11 | หยุด Dispatcher → ค้าง 200 รับ · รายการที่ 201 ได้ 429 + `Retry-After: 60` · ชุดด่วนยังรับ | G6 | 1 |
| V12 | การแก้ผล: สิทธิ์ · เหตุผล 9 · 10 · 11 ตัวอักษร · สถานะเดิมยังอยู่ | G8 | 1 |
| V13 | อัตราปกติและสีแดงที่ค่าขอบ 3 จุด · ไม่นับ `INVALID` · เปลี่ยนตามการแก้ผล (1) · ไฟล์ CSV คอลัมน์ถูกและตัวเลขตรงกับ `report-row` (1) | G9 · G10 · G11 | 2 |
| V14 | `staff2` ไม่เห็นรายการของ `U1` · `admin1` ส่งงานและแก้ผลไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ | G12 | 1 |
| V15 | ส่ง 30 รายการ → `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ และ `nginx_access.log` มี upstream 2 ที่อยู่ | — | 1 |
| V16 | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 รายการ → ได้สถานะสุดท้ายที่ไม่ใช่ `ERROR` ครบ 20 | — | 1 |
| V17 | เปิดเว็บด้วย `BUG_MODE=1` แล้วชุดทดสอบของผู้สอนไม่ผ่านอย่างน้อย 3 กติกา (ในกลุ่ม R1–R4 และ G3–G6) | — | 1 |

V2–V5: ถูกครบ 3 จุดได้ 2 · ผิด 1 จุดได้ 1 · ผิดตั้งแต่ 2 จุดได้ 0 · V13: ได้ส่วนละ 1 ตามวงเล็บในแถว · ข้ออื่นได้คะแนนเมื่อผ่านทุกเงื่อนไขในแถว ไม่ผ่านเงื่อนไขใดได้ 0
