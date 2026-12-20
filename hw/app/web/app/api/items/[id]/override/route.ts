// POST /api/items/{id}/override {to_status, reason} — ผู้ตรวจทานแก้ผล (G8)
import { errorResponse, requireRole } from "../../../../../lib/auth";
import { tx } from "../../../../../lib/db";
import { reasonValid } from "../../../../../lib/rules";

export const dynamic = "force-dynamic";

const STATUSES = ["OK", "WARN", "ALERT", "INVALID"];
const bad = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try { user = await requireRole("reviewer"); } catch (e) { return errorResponse(e); }
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const to = body?.to_status;
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (!STATUSES.includes(to)) return bad(400, "สถานะใหม่ไม่ถูกต้อง");
  if (!reasonValid(reason)) return bad(400, "เหตุผลต้องมีอย่างน้อย 10 ตัวอักษร");
  if (!/^\d{1,9}$/.test(id)) return bad(404, "ไม่พบรายการ");

  return tx(async (c) => {
    const r = await c.query(`SELECT state, original_status, final_status FROM items WHERE id = $1 FOR UPDATE`, [Number(id)]);
    const it = r.rows[0];
    if (!it) return bad(404, "ไม่พบรายการ");
    if (it.state !== "DONE") return bad(409, "แก้ได้เฉพาะรายการที่มีผลแล้ว");
    await c.query(
      `INSERT INTO overrides (item_id, user_id, from_status, to_status, reason) VALUES ($1,$2,$3,$4,$5)`,
      [Number(id), user.id, it.final_status, to, reason]);
    await c.query(`UPDATE items SET final_status = $2 WHERE id = $1`, [Number(id), to]);
    return Response.json({ ok: true, original_status: it.original_status, from_status: it.final_status, final_status: to });
  });
}
