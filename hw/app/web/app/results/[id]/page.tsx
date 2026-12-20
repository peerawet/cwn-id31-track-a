// /results/{id} — ภาพต้นฉบับเทียบกับผลของโมเดล สถานะเดิม และประวัติการแก้ (FR-12 · US-17 · US-28)
import { notFound } from "next/navigation";
import { guardPage, HttpError } from "../../../lib/auth";
import { query } from "../../../lib/db";
import { getItem } from "../../../lib/items";
import { Nav } from "../../ui";

export const dynamic = "force-dynamic";

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await guardPage("staff", "reviewer");
  let it;
  try {
    it = await getItem((await params).id, user);
  } catch (e) {
    if (e instanceof HttpError) notFound(); // รายการของหน่วยอื่น: ไม่บอกว่ามีอยู่
    throw e;
  }
  if (!it) notFound();
  const ov = (await query(
    `SELECT o.from_status, o.to_status, o.reason, o.created_at, u.username
       FROM overrides o JOIN users u ON u.id = o.user_id WHERE o.item_id = $1 ORDER BY o.id`, [it.id])).rows;
  const status = it.state === "DONE" ? it.final_status : it.state;
  const time = (d: Date) => new Date(d).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", hour12: false });
  return (
    <>
      <Nav user={user} />
      <main className="page">
        <p><a href="/results">กลับไปหน้าผล</a></p>
        <h1>{it.filename}</h1>
        <p>หน่วย {it.unit} · สถานะ <strong>{status}</strong> · สถานะเดิม {it.original_status ?? "-"} · ส่ง {it.attempts} ครั้ง · {time(it.created_at)}</p>
        {it.answer && <p>เม็ดเลือดแดง {it.answer.rbc} · เม็ดเลือดขาว {it.answer.wbc} · เกล็ดเลือด {it.answer.plt}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {it.file_path && <img src={`/api/items/${it.id}/image`} alt={`ภาพต้นฉบับ ${it.filename}`} style={{ maxWidth: "100%" }} />}
        <h2>ประวัติการแก้ผล</h2>
        {ov.length === 0 ? <p>ยังไม่มีการแก้</p> : (
          <ul data-testid="override-history">
            {ov.map((o, i) => <li key={i}>{time(o.created_at)} · {o.username} · {o.from_status} → {o.to_status} · {o.reason}</li>)}
          </ul>
        )}
        <h2>ผลดิบของโมเดล</h2>
        <details><summary>แสดง JSON</summary><pre style={{ overflowX: "auto" }}>{JSON.stringify(it.raw, null, 1)}</pre></details>
      </main>
    </>
  );
}
