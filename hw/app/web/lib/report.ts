// G9 · G10 — อัตราปกติรายวัน สีแดง และวันตาม Asia/Bangkok
export interface Counts { ok: number; warn: number; alert: number }

/** อัตราปกติหน่วย 0.1 = floor((2000*ok + den) / (2*den)); null เมื่อ den = 0 */
export function okRateTenths(c: Counts): number | null {
  const den = c.ok + c.warn + c.alert;
  if (den === 0) return null;
  return Math.floor((2000 * c.ok + den) / (2 * den));
}

export function okRateText(c: Counts): string {
  const t = okRateTenths(c);
  return t === null ? "NA" : (t / 10).toFixed(1);
}

export function isRed(c: Counts): boolean {
  const t = okRateTenths(c);
  return t !== null && t < 700;
}

export function alertAttr(c: Counts): "red" | "none" {
  return isRed(c) ? "red" : "none";
}

/** วันที่ YYYY-MM-DD ตามเวลา Asia/Bangkok (UTC+7 ไม่มี DST) */
export function bangkokDay(d: Date | string | number): string {
  const ms = new Date(d).getTime() + 7 * 3600 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** ช่วงเวลา UTC [start,end) ของวันไทย */
export function bangkokDayRange(day: string): { start: Date; end: Date } {
  const start = new Date(Date.parse(day + "T00:00:00Z") - 7 * 3600 * 1000);
  return { start, end: new Date(start.getTime() + 24 * 3600 * 1000) };
}
