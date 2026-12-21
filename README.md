```text
แบบทดสอบจบการศึกษา Teaching CWN

ชื่อ-นามสกุล: พีรเวทย์ เชื้อสุข
รหัสพนักงาน: 33724
เลขผู้สอบ: 31
repository นี้: แทร็ก A ข้อ 9 BloodCount

แทร็ก A: ข้อ 9 BloodCount
github.com/peerawet/cwn-id31-track-a

แทร็ก B: ข้อ 3 InvoiceFlow
github.com/peerawet/cwn-id31-track-b
```

เอกสารระยะ A อยู่ใน [hw/docs](hw/docs/)

## เปิดโหมดจำลอง (ไม่ต้องใช้ GPU)

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build      # แล้วเปิด http://127.0.0.1:3430 · บัญชีทดสอบอยู่ใน hw/docs/DESIGN.md 9.2
```

## เอกสาร

- รายงานส่งมอบ: [hw/DELIVERY.md](hw/DELIVERY.md)
- Requirement และ Design: [hw/docs/](hw/docs/) · แผนและทีม AI: [hw/plan/](hw/plan/) · [hw/agent-team/](hw/agent-team/) · พรอมต์: [hw/PROMPTS.md](hw/PROMPTS.md)
- ผลเทรนและวิเคราะห์: [hw/results/train/COMPARE.md](hw/results/train/COMPARE.md) · Serving: [hw/results/serving/SERVING.md](hw/results/serving/SERVING.md) · ค่าใช้จ่าย: [hw/results/cost.md](hw/results/cost.md)
- ทดสอบ: [hw/test/TEST-PLAN.md](hw/test/TEST-PLAN.md) · [hw/test/TEST-REPORT.md](hw/test/TEST-REPORT.md) · [hw/test/BUG-HUNT.md](hw/test/BUG-HUNT.md)
- หลักฐานระหว่างเช่า GPU: branch `evidence-live` · weights: Release `hw-final`
