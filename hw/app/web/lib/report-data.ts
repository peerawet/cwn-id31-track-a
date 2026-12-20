// รายงานรายวันแยกหน่วยงาน — ใช้ร่วมกันโดยหน้า /report และ /api/report (JSON กับ CSV) ตัวเลขจึงตรงกันเสมอ
import { query } from "./db";
import { alertAttr, bangkokDayRange, okRateText } from "./report";

export const UNITS = ["U1", "U2"];

export interface ReportRow {
  date: string; unit: string; total: number;
  ok: number; warn: number; alert: number; invalid: number; error: number;
  ok_rate: string; alert_attr: "red" | "none";
}

export function validDay(d: string): boolean {
  const t = Date.parse(d + "T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

export async function dailyReport(date: string): Promise<ReportRow[]> {
  const { start, end } = bangkokDayRange(date);
  const r = await query<{ unit: string; st: string; n: string }>(
    `SELECT b.unit, CASE WHEN i.state = 'ERROR' THEN 'ERROR' ELSE i.final_status END AS st, count(*) AS n
       FROM items i JOIN batches b ON b.id = i.batch_id
      WHERE b.created_at >= $1 AND b.created_at < $2
        AND (i.state = 'ERROR' OR (i.state = 'DONE' AND i.final_status IS NOT NULL))
      GROUP BY 1, 2`,
    [start, end],
  );
  const units = [...new Set([...UNITS, ...r.rows.map((x) => x.unit)])].sort();
  return units.map((unit) => {
    const c = { ok: 0, warn: 0, alert: 0, invalid: 0, error: 0 };
    for (const x of r.rows) if (x.unit === unit) c[x.st.toLowerCase() as keyof typeof c] += Number(x.n);
    return {
      date, unit, total: c.ok + c.warn + c.alert + c.invalid + c.error, ...c,
      ok_rate: okRateText(c), alert_attr: alertAttr(c),
    };
  });
}
