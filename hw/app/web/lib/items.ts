// อ่านรายการ 1 รายการพร้อมตรวจสิทธิ์หน่วยงาน (G12)
import { HttpError, requireRole, type SessionUser } from "./auth";
import { query } from "./db";
import type { Answer } from "./rules";

export interface ItemRow {
  id: number; filename: string; file_path: string | null; unit: string; urgent: boolean; state: string;
  original_status: string | null; final_status: string | null; seq: number | null; attempts: number;
  raw: any; answer: Answer | null; upstream: string | null; request_id: string | null; created_at: Date;
}

/** null = ไม่มีรายการ · ผู้ส่งงานที่เปิดรายการของหน่วยอื่นได้ 403 */
export async function getItem(idText: string, user: SessionUser): Promise<ItemRow | null> {
  if (!/^\d{1,9}$/.test(idText)) return null;
  const r = await query<ItemRow>(
    `SELECT i.id, i.filename, i.file_path, b.unit, b.urgent, i.state, i.original_status, i.final_status,
            i.seq, i.attempts, i.raw, i.answer, i.upstream, i.request_id, b.created_at
       FROM items i JOIN batches b ON b.id = i.batch_id WHERE i.id = $1`, [Number(idText)]);
  const it = r.rows[0] ?? null;
  if (it && user.role !== "reviewer" && it.unit !== user.unit) throw new HttpError(403, "forbidden");
  return it;
}

export const requireViewer = () => requireRole("staff", "reviewer");
