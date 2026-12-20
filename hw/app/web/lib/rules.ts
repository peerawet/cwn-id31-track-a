// กติกา R1–R4 · G3 · G7 · G8 — ฟังก์ชันล้วน ไม่อ่านฐานข้อมูลหรือเวลา
export type Status = "OK" | "WARN" | "ALERT" | "INVALID" | "ERROR";
export interface Answer { rbc: number; wbc: number; plt: number }
export interface Limits {
  wbcAlertMin: number;   // R1: wbc >= ค่านี้ → ALERT
  wbcWarnMin: number;    // R1: wbc >= ค่านี้ (และไม่ถึง ALERT) → WARN
  pltWarnMin: number;    // R2
  rbcWarnMin: number;    // R3: rbcWarnMin <= rbc <= rbcWarnMax → WARN
  rbcWarnMax: number;
  totalMax: number;      // R4: T > ค่านี้ → INVALID
  urgentMaxFiles: number; // G3
}

export const DEFAULT_LIMITS: Limits = {
  wbcAlertMin: 3, wbcWarnMin: 2, pltWarnMin: 4,
  rbcWarnMin: 5, rbcWarnMax: 7, totalMax: 40, urgentMaxFiles: 5,
};

/** จุดเดียวที่อ่าน BUG_MODE */
export function limits(bugMode: string | undefined = process.env.BUG_MODE): Limits {
  if (bugMode === "1") {
    return { ...DEFAULT_LIMITS, wbcAlertMin: 4, totalMax: 39, urgentMaxFiles: 6 };
  }
  return { ...DEFAULT_LIMITS };
}

const DEFAULT_NAME = { rbc: 12, wbc: 1, plt: 1 };

/** โหมดจำลอง: อ่านผลจากชื่อไฟล์ r<rbc>_w<wbc>_p<plt>[ข้อความต่อท้าย] ถ้าไม่ตรงรูปแบบใช้ r12_w1_p1 */
export function toAnswer(name: string): Answer {
  const base = name.split(/[\\/]/).pop() ?? name;
  const m = /^r(\d{1,3})_w(\d{1,3})_p(\d{1,3})(?!\d)/i.exec(base);
  if (!m) return { ...DEFAULT_NAME };
  return { rbc: +m[1], wbc: +m[2], plt: +m[3] };
}

/** ตรวจตามลำดับ INVALID → ALERT → WARN → OK */
export function decide(a: Answer, l: Limits = limits()): Status {
  const t = a.rbc + a.wbc + a.plt;
  if (t === 0 || t > l.totalMax) return "INVALID";
  if (a.wbc >= l.wbcAlertMin || a.rbc < l.rbcWarnMin) return "ALERT";
  if (a.wbc >= l.wbcWarnMin || a.plt >= l.pltWarnMin ||
      (a.rbc >= l.rbcWarnMin && a.rbc <= l.rbcWarnMax)) return "WARN";
  return "OK";
}

/** G3: ชุดด่วนเกินเพดาน → ปฏิเสธทั้งชุด */
export function urgentBatchAllowed(n: number, l: Limits = limits()): boolean {
  return n <= l.urgentMaxFiles;
}

/** G8: เหตุผล ≥ 10 code point หลังตัดช่องว่างหัวท้าย */
export function reasonValid(reason: string): boolean {
  return Array.from((reason ?? "").trim()).length >= 10;
}
