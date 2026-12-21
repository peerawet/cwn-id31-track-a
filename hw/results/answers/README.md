# answers · BloodCount

คำตอบของ AI แต่ละขั้นอยู่ในไฟล์ผลของขั้นนั้นโดยตรง (ไม่ได้คัดลอกซ้ำ) · พรอมต์ที่ใช้อยู่ใน `hw/PROMPTS.md` · รหัสขั้นตรงกับเกณฑ์คะแนนของโจทย์กลาง

| ขั้น | ผู้ตอบ (เครื่องมือ · บัญชี) | คำตอบของ AI |
|---|---|---|
| A1–A4 Requirement และ Design | Claude Code | `hw/docs/USER-STORIES.md` · `REQUIREMENTS.md` · `DESIGN.md` · `TEST-DATA.md` · `BUGS-SECRET.md` |
| B1–B4 Planning และ Agent team | Claude Code + สกิล `dag-planner` · `agent-team` (yolo1 · yolo2 · cyolo1) | `hw/plan/PLAN.md` · `blocks.json` · `REPORT.md` · `hw/agent-team/board.md` · `state.json` · `ledger.jsonl` (ทุก node ของทีม) |
| B5 รวมระบบและ smoke | yolo2 (node B14) | `hw/app/SMOKE.md` · `hw/app/smoke/out/` |
| M1–M4 เทรนและวิเคราะห์ | Claude Code (สคริปต์ `hw/app/ai/train/` · `eval/`) | `hw/results/train/` · `COMPARE.md` |
| C1–C5 Deploy · คุณภาพ · Serving | Claude Code (สคริปต์ `hw/app/gpu/` · `ai/serve/` · `ai/loadgen/`) | `hw/results/deploy/E2E.md` · `results/quality/` · `results/serving/SERVING.md` |
| D1 Charter และการสำรวจ | Claude Code + `playwright-cli` | `hw/test/CHARTERS.md` · `EXPLORATION.md` · `hw/test/evidence/exploration/` |
| D2 Test Plan | Claude Code | `hw/test/TEST-PLAN.md` |
| D3 ตรวจไขว้ | Codex · `cyolo1` | `hw/test/evidence/plan-review-cyolo1.md` (คำตอบเต็มของผู้ตรวจ) · ผลการแก้ `hw/test/PLAN-REVIEW.md` |
| D4 Playwright | Claude Code | `hw/test/e2e/` · `hw/test/TEST-REPORT.md` · `hw/evidence/gif/TC-*.gif` |
| D5 Bug hunt | Claude Code | `hw/test/BUG-HUNT.md` · `hw/test/evidence/bughunt/` |
| E1 ปิดงาน | Claude Code | `hw/results/cost.md` · branch `evidence-live` |
| E3 ส่งมอบ | Claude Code | `hw/DELIVERY.md` |
