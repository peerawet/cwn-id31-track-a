// POST /api/items/{id}/resubmit — ส่งรายการ ERROR ใหม่เป็นชุดใหม่ 1 รายการ (FR-09 · G5 · G6)
import { copyFile, mkdir, rm } from "fs/promises";
import path from "path";
import { errorResponse, requireRole } from "../../../../../lib/auth";
import { tx } from "../../../../../lib/db";
import { getItem } from "../../../../../lib/items";
import { kick } from "../../../../../lib/dispatcher";
import { queueFull, reserveNormal } from "../../../../../lib/queue";

export const dynamic = "force-dynamic";

const bad = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  let user, it;
  try {
    user = await requireRole("staff");
    it = await getItem((await params).id, user);
  } catch (e) { return errorResponse(e); }
  if (!it) return bad(404, "ไม่พบรายการ");
  if (it.state !== "ERROR") return bad(409, "ส่งใหม่ได้เฉพาะรายการ ERROR");

  const old = it, me = user;
  let copied: string | null = null;
  try {
    const res = await tx(async (c) => {
      await c.query(`SELECT 1 FROM items WHERE id = $1 FOR UPDATE`, [old.id]); // กันกดซ้ำพร้อมกัน
      if ((await c.query(`SELECT 1 FROM items WHERE resubmit_of = $1`, [old.id])).rowCount) {
        return bad(409, "รายการนี้ส่งใหม่ไปแล้ว");
      }
      if (!old.urgent) {
        const wait = await reserveNormal(c, 1);
        if (wait !== null) return queueFull(wait);
      }
      const b = await c.query(
        `INSERT INTO batches (user_id, unit, urgent) VALUES ($1,$2,$3) RETURNING id`, [me.id, old.unit, old.urgent]);
      const n = await c.query(
        `INSERT INTO items (batch_id, filename, resubmit_of) VALUES ($1,$2,$3) RETURNING id`,
        [b.rows[0].id, old.filename, old.id]);
      if (old.file_path) {
        const dir = path.join(process.env.UPLOAD_DIR || "/data/uploads", String(b.rows[0].id));
        await mkdir(dir, { recursive: true });
        copied = path.join(dir, `${n.rows[0].id}${path.extname(old.file_path)}`);
        await copyFile(old.file_path, copied);
        await c.query(`UPDATE items SET file_path = $2 WHERE id = $1`, [n.rows[0].id, copied]);
      }
      return Response.json({ ok: true, batch_id: b.rows[0].id, item_id: n.rows[0].id }, { status: 201 });
    });
    if (res.status === 201) kick();
    return res;
  } catch (e) {
    if (copied) await rm(copied, { force: true }).catch(() => {});
    throw e;
  }
}
