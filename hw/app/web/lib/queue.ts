// G6 — เพดานงานปกติ 200 รายการ ใช้ร่วมกันโดยการส่งชุดและการส่งรายการ ERROR ใหม่
import type { PoolClient } from "pg";

export const QUEUE_CAP = 200;
const LOCK_KEY = 6006001;

export const PENDING_NORMAL_SQL =
  `SELECT count(*)::int AS p FROM items i JOIN batches b ON b.id = i.batch_id
    WHERE b.urgent = false AND i.state IN ('QUEUED','PROCESSING')`;

/**
 * เรียกใน transaction ก่อนบันทึกงานปกติ n รายการ: ล็อกแล้วนับ P
 * คืน null เมื่อรับได้ หรือจำนวนวินาทีของ Retry-After เมื่อเกินเพดาน (ล็อกอยู่จนจบ transaction)
 */
export async function reserveNormal(c: PoolClient, n: number): Promise<number | null> {
  await c.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
  const p: number = (await c.query(PENDING_NORMAL_SQL)).rows[0].p;
  if (p + n <= QUEUE_CAP) return null;
  return Math.max(60, Math.ceil((p + n - QUEUE_CAP) / 8) * 60);
}

export function queueFull(wait: number): Response {
  return Response.json(
    { error: `คิวเต็ม (เพดาน ${QUEUE_CAP} รายการ) กรุณารอ ${wait} วินาที` },
    { status: 429, headers: { "Retry-After": String(wait) } },
  );
}
