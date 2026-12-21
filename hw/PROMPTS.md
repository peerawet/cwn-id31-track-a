# พรอมต์ที่ใช้จริง · BloodCount

## ระยะ A · Requirement และ Design (21 ธันวาคม 2569)

เครื่องมือ: Claude Code

```text
สร้างโฟลเดอร์แล้วเริ่มเขียนเอกสารระยะ A เลย
```

ผล: `docs/USER-STORIES.md` · `REQUIREMENTS.md` · `DESIGN.md` · `TEST-DATA.md` · `BUGS-SECRET.md`

## ระยะ B · Planning (21 ธันวาคม 2569)

เครื่องมือ: Claude Code และสกิล `dag-planner` ใน container `multi-account`

```text
ทำแผนระยะ B ต่อเลย
```

ผล: `plan/blocks.json` · `plan/PLAN.md` · `plan/dag.png` · `plan/gantt-plan.png`

## ระยะ D · Verification (21 ธันวาคม 2569)

เครื่องมือ: Claude Code (เขียน Charter · Test Plan · สคริปต์ Playwright · รายงาน) · `playwright-cli` 0.1.27 (สำรวจ D1) · Codex บัญชี `cyolo1` ผ่านสกิล `agent-team` (ตรวจไขว้ D3)

```text
ลบ token แล้ว ทำต่อเลย
```

พรอมต์ที่ส่งให้ผู้ตรวจไขว้ (`cyolo1` · node `planreview_a`): ตรวจ `test/TEST-PLAN.md` เทียบ `docs/REQUIREMENTS.md` · `docs/DESIGN.md` 9.4–9.5 · `09_bloodcount.md` หัวข้อ 5 และ 9 และดูว่า `test/e2e/run.cjs` ตรวจสิ่งที่แผนอ้างจริง · ห้ามแก้ไฟล์ · ตอบตาราง ความรุนแรง สูง/กลาง/ต่ำ พร้อมข้อเสนอแก้ (คำตอบเต็ม `test/evidence/plan-review-cyolo1.md`)

ผล: `test/CHARTERS.md` · `EXPLORATION.md` · `TEST-PLAN.md` (53 Test Case) · `PLAN-REVIEW.md` · `TEST-REPORT.md` (ผ่าน 53/53) · `BUG-HUNT.md` (จับได้ 3/3) · `test/e2e/` · `evidence/gif/TC-*.gif`
