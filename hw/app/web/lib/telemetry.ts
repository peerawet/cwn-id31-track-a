// สถานะระบบสำหรับ /telemetry (DESIGN §9.4) — คิดจากตาราง attempts จึงเริ่มนับใหม่เมื่อ reset
import { query } from "./db";
import { splitUpstreams } from "./ai-client";
import { PENDING_NORMAL_SQL } from "./queue";

export interface UpstreamRow { upstream: string; state: "up" | "down"; count: number; lastAnswer: Date | null }
export interface AttemptRow { upstream: string; http_status: number | null; finished_at: Date }

const WINDOW_MS = 30_000;

/**
 * rows เรียงเวลาเก่า → ใหม่ · ที่อยู่ก่อนตัวสุดท้ายคือ upstream ที่ล้มเหลวแล้ว NGINX ย้ายงานออก
 * 502/504 เป็นคำตอบของ NGINX เอง จึงไม่นับเป็นคำตอบจาก upstream
 * down = คำขอล่าสุดล้มเหลว หรือไม่มีคำตอบใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี
 */
export function upstreamRows(rows: AttemptRow[], now = Date.now()): UpstreamRow[] {
  const m = new Map<string, { count: number; lastOk: boolean; last: number | null }>();
  const at = (u: string) => {
    let x = m.get(u);
    if (!x) m.set(u, (x = { count: 0, lastOk: true, last: null }));
    return x;
  };
  const isAddr = (u: string | null): u is string => !!u && /:\d+$/.test(u); // ตัดชื่อกลุ่ม "ai" เมื่อไม่มี upstream เหลือ
  for (const r of rows) {
    const { responded, failed } = splitUpstreams(r.upstream);
    for (const f of failed) if (isAddr(f)) at(f).lastOk = false;
    if (!isAddr(responded)) continue;
    const x = at(responded);
    x.lastOk = r.http_status === 200;
    if (r.http_status !== null && r.http_status !== 502 && r.http_status !== 504) {
      x.count += 1;
      x.last = new Date(r.finished_at).getTime();
    }
  }
  const fresh = (x: { last: number | null }) => x.last !== null && now - x.last <= WINDOW_MS;
  const all = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  return all.map(([upstream, x]) => {
    const otherFresh = all.some(([u, y]) => u !== upstream && fresh(y));
    const down = !x.lastOk || (!fresh(x) && otherFresh);
    return { upstream, state: down ? "down" : "up", count: x.count, lastAnswer: x.last ? new Date(x.last) : null };
  });
}

export async function telemetry() {
  const [p, a, d] = await Promise.all([
    query<{ p: number }>(PENDING_NORMAL_SQL),
    query<AttemptRow>(
      `SELECT upstream, http_status, finished_at FROM attempts
        WHERE upstream IS NOT NULL AND finished_at IS NOT NULL ORDER BY finished_at, id`),
    query<{ paused: boolean }>(`SELECT paused FROM dispatcher_state WHERE id = 1`),
  ]);
  return { pending: p.rows[0].p, paused: !!d.rows[0]?.paused, upstreams: upstreamRows(a.rows) };
}
