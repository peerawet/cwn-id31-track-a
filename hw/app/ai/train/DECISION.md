# DECISION.md — ค่าเทรน YOLO11s (บล็อก B09)

ผู้ตัดสิน: B09 · run `bloodcount-20261221-030634` · ป้ายเครื่อง `hw-31a-xg9wnl`

## 1. ค่าที่เลือก (ชุดเดียว)

| พารามิเตอร์ | ค่า |
|---|---|
| โมเดลตั้งต้น | `yolo11s.pt` (fine-tune 3 คลาส plt/rbc/wbc ยึดชื่อคลาส) |
| `imgsz` | **640** |
| `epochs` | **50** (≥ 10) |
| `batch` | **16** |
| `seed` | `SEED` ตามสูตรในโจทย์กลาง · `deterministic=True` |
| `device` | `0` (RTX 3090 ใบเดียว) |
| `patience` | 50 (ไม่ให้ early stop ตัดก่อน epoch 3) |
| `save_period` | 1 (เก็บ checkpoint ทุก epoch เพื่อคัด `epoch3.pt` เป็น `baseline.pt`) |
| `workers` / `cache` | 8 / `ram` |
| `conf_threshold` | เลือกจาก validation (§4) ค่าเดียวใช้ตลอด ห้ามเปลี่ยนตอนวัดผล |

## 2. Augmentation

ภาพสเมียร์ไม่มีทิศบน-ล่าง/ซ้าย-ขวาตายตัว จึง flip ได้ทั้งสองแกน สีย้อมต่างกันเล็กน้อยจึงเปิด HSV ระดับกลาง

| พารามิเตอร์ | ค่า | เหตุผล |
|---|---|---|
| `fliplr` / `flipud` | 0.5 / 0.5 | ภาพไม่มีทิศ |
| `mosaic` | 1.0 | เพิ่มความหลากหลายจากข้อมูลน้อย |
| `close_mosaic` | 10 | 10 epoch สุดท้ายปิด mosaic ให้ใกล้ภาพตอนใช้งาน |
| `scale` | 0.3 | ขนาดเซลล์ใกล้กัน กันเกล็ดเลือดเล็กหาย |
| `translate` | 0.1 | ค่าปริยาย |
| `degrees` | 0 | หมุนแล้วกรอบขยายเพี้ยน |
| `hsv_h`/`hsv_s`/`hsv_v` | 0.015 / 0.5 / 0.3 | ชดเชยสีย้อมและแสง ไม่ให้สีเพี้ยนจนแยก RBC/WBC ไม่ได้ |
| `mixup` | 0.0 | ซ้อนภาพทำให้จำนวนเซลล์กำกวม กระทบ `status_agreement` |
| `copy_paste` | 0.0 | ไม่จำเป็น |

## 3. เหตุผลจากขนาดข้อมูล 255 ภาพ

- 255 ภาพ ÷ batch 16 ≈ 16 iteration/epoch → 50 epoch ≈ 800 iteration พอ fine-tune จาก COCO โดยไม่ overfit เมื่อมี augmentation; ถ้าใช้ 10–20 epoch จะได้เพียง 160–320 iteration และ warmup กินสัดส่วนสูง
- batch 32 จะเหลือ 8 iteration/epoch (รวม 400) อัปเดตน้อยเกินไป; batch 16 มี noise พอช่วย generalize และ VRAM 24 GB เหลือเฟือ
- imgsz 640 = ขนาดต้นฉบับ (640×480) ไม่ต้องย่อ เกล็ดเลือดเล็กและมีผลต่อ WARN (plt ≥ 4); 960 เป็นแค่การขยาย ไม่คุ้มเวลา
- `status_agreement` ขึ้นกับจำนวน WBC (2 → WARN, ≥ 3 → ALERT) และ Platelets (≥ 4 → WARN) นับผิด 1 เซลล์ก็เปลี่ยนสถานะ จึงเน้น recall/precision ของ WBC และ Platelets ไม่ใช่แค่ mAP รวม
- `baseline.pt` = checkpoint จบ epoch 3 (ยังอยู่ใน warmup ของการเทรน 50 epoch) จึงมีโอกาสสูงที่ `status_agreement` ต่ำกว่าโมเดลสุดท้าย ≥ 5.0 จุดร้อยละ (NFR-04)

## 4. วิธีเลือก `conf_threshold` จาก validation

ใช้เฉพาะ Validation Set 73 ภาพ ห้ามแตะ Test Set 36 ภาพ/ชุดวัดผลลับ

1. รัน `best.pt` บน validation ด้วย `conf=0.10` (เกณฑ์ขั้นต่ำที่ API ส่งกรอบกลับ) เก็บกรอบดิบทุกภาพ
2. แปลงเป็นสถานะด้วยกติกาเดียวกับเว็บ ลำดับ INVALID → ALERT → WARN → OK: รวม = rbc+wbc+plt เป็น 0 หรือ > 40 → INVALID; wbc ≥ 3 หรือ rbc < 5 → ALERT; wbc = 2 หรือ plt ≥ 4 หรือ rbc 5–7 → WARN; อื่น ๆ → OK
3. กวาด t = 0.10, 0.15, … , 0.80 (ก้าว 0.05) นับกรอบ conf ≥ t แยกคลาส แล้วคำนวณ `status_agreement` = ภาพที่สถานะตรงเฉลย ÷ 73 × 100
4. เลือก t ที่ `status_agreement` สูงสุด ถ้าเสมอเป็น plateau เลือกค่ากลางของช่วงที่เสมอ ถ้ายังเสมอดู macro-F1 ของการนับ WBC/Platelets
5. ช่วงที่คาดว่าดี 0.25–0.45 (0.25 ในเอกสารเป็นแค่ตัวอย่าง)
6. บันทึกค่าเดียวใน `train-config.json` พร้อม `imgsz=640` ใช้ค่าเดียวกันกับ `baseline.pt` ห้ามปรับจูนซ้ำหลังเห็นผลชุดลับ

## 5. งบเวลา (≤ 60 นาที)

| ช่วง | ประมาณการบน RTX 3090 |
|---|---|
| เทรน 50 epoch (16 iter/epoch + val 73 ภาพ) | ราว 4–8 นาที |
| โหลด dataset/โมเดล/AMP check | ≤ 2 นาที |
| กวาด `conf_threshold` | ≤ 1 นาที |
| เผื่อความเสี่ยง | ≥ 3 เท่า |

รวมราว 8–12 นาที เหลือเผื่อเกิน 45 นาที ถ้า epoch แรกช้ากว่า 60 วินาทีให้ตรวจ `cache`/`workers` และถ้าจำเป็นลดเหลือ 30 epoch (ยัง ≥ 10) พร้อมบันทึกเหตุผลใน `train-config.json`

## 6. ข้อกำหนดการบันทึกผล

- `train-config.json`: model, epochs=50, imgsz=640, batch=16, seed, conf_threshold, augmentation ทั้งหมดใน §2, เวลาเริ่ม/จบช่วง train
- `best.pt` เลือกโดย fitness บน validation (ค่าปริยาย Ultralytics) ไม่ใช้ Test Set
- `baseline.pt` = checkpoint จบ epoch 3 ของการเทรนครั้งเดียวกัน (นับ epoch แรกเป็น 1)
- ไม่ใส่ `ROBOFLOW_API_KEY` หรือ key ใด ๆ ในไฟล์ ใช้ผ่านตัวแปรสภาพแวดล้อมเท่านั้น

## 7. สรุปตรวจรับ

| เกณฑ์ | ผล |
|---|---|
| เลือกค่าชุดเดียว | ใช่ (§1) |
| มีเหตุผลจากข้อมูล 255 ภาพ | ใช่ (§3) |
| epoch ≥ 10 | ใช่ (50) |
| จบใน 60 นาที | ใช่ (ประมาณ 8–12 นาที) |
