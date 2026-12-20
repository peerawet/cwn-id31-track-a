// ตัวเรียก NGINX /predict ตาม DESIGN §5 — ใช้โดย Dispatcher เท่านั้น
// ไม่มีค่า key ในไฟล์นี้: อ่าน AI_BASE_URL และ AI_API_KEY จาก env ตอนเรียก
import type { Answer } from "./rules";

export const AI_TIMEOUT_MS = 60_000;

export interface PredictInput {
  filename: string;
  /** ไบต์ของภาพ · โหมดข้อความใช้ข้อความ UTF-8 แทน */
  body: Uint8Array | string;
  attempt: number;
  timeoutMs?: number;
  baseUrl?: string;
  apiKey?: string;
}

export interface PredictResult {
  /** HTTP 200 และแปลงคำตอบได้ */
  ok: boolean;
  /** null เมื่อเชื่อมต่อไม่ได้หรือ timeout */
  httpStatus: number | null;
  /** ค่า header ตามที่ได้รับ ไม่สร้างเอง · null เมื่อไม่มี */
  requestId: string | null;
  upstream: string | null;
  raw: unknown;
  answer: Answer | null;
  error: string | null;
  ms: number;
}

const CLASS_KEY: Record<string, keyof Answer> = { RBC: "rbc", WBC: "wbc", Platelets: "plt" };

/** นับกรอบที่ conf ≥ conf_threshold แยกคลาส · โยน Error เมื่อรูปแบบคำตอบผิด */
export function countBoxes(raw: unknown): Answer {
  if (!raw || typeof raw !== "object") throw new Error("body is not an object");
  const r = raw as { boxes?: unknown; conf_threshold?: unknown };
  if (!Array.isArray(r.boxes)) throw new Error("boxes is not an array");
  const thr = r.conf_threshold;
  if (typeof thr !== "number" || !Number.isFinite(thr)) throw new Error("conf_threshold is not a number");
  const a: Answer = { rbc: 0, wbc: 0, plt: 0 };
  for (const b of r.boxes) {
    if (!b || typeof b !== "object") throw new Error("box is not an object");
    const { cls, conf } = b as { cls?: unknown; conf?: unknown };
    if (typeof cls !== "string" || typeof conf !== "number") throw new Error("box has no cls/conf");
    const k = CLASS_KEY[cls];
    if (k && conf >= thr) a[k] += 1;
  }
  return a;
}

/**
 * แยก X-Upstream ที่มีหลายที่อยู่ (NGINX ย้าย upstream) เช่น "10.0.0.2:8101, 10.0.0.3:8201"
 * หรือ "a:1 : b:2" (internal redirect) · ตัวสุดท้ายคือตัวที่ตอบ ตัวก่อนหน้าถือว่าล้มเหลว (DESIGN §5)
 */
export function splitUpstreams(v: string | null | undefined): { responded: string | null; failed: string[] } {
  const parts = (v ?? "")
    .split(/\s*,\s*|\s+:\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0) return { responded: null, failed: [] };
  return { responded: parts[parts.length - 1], failed: parts.slice(0, -1) };
}

function contentType(filename: string, body: Uint8Array | string): string {
  if (typeof body === "string") return "text/plain; charset=utf-8";
  return /\.png$/i.test(filename) ? "image/png" : "image/jpeg";
}

/** ส่ง 1 ครั้ง · ไม่ลองซ้ำเอง (การลองซ้ำเป็นหน้าที่ของ Dispatcher ตาม G5) */
export async function predict(inp: PredictInput): Promise<PredictResult> {
  const t0 = Date.now();
  const baseUrl = (inp.baseUrl ?? process.env.AI_BASE_URL ?? "http://nginx:8080").replace(/\/+$/, "");
  const apiKey = inp.apiKey ?? process.env.AI_API_KEY ?? "";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), inp.timeoutMs ?? AI_TIMEOUT_MS);
  const res: PredictResult = {
    ok: false, httpStatus: null, requestId: null, upstream: null,
    raw: null, answer: null, error: null, ms: 0,
  };
  try {
    const r = await fetch(`${baseUrl}/predict`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": contentType(inp.filename, inp.body),
        "X-Item-Name": encodeURIComponent(inp.filename),
        "X-Attempt": String(inp.attempt),
      },
      body: inp.body as BodyInit,
      signal: ctl.signal,
    });
    res.httpStatus = r.status;
    res.requestId = r.headers.get("x-request-id");
    res.upstream = r.headers.get("x-upstream");
    const text = await r.text(); // อยู่ใต้ timeout เดียวกัน
    if (r.status !== 200) {
      res.error = `HTTP ${r.status}`;
      try { res.raw = JSON.parse(text); } catch { res.raw = text.slice(0, 500); }
      return res;
    }
    try {
      res.raw = JSON.parse(text);
      res.answer = countBoxes(res.raw);
      res.ok = true;
    } catch (e) {
      res.error = `bad body: ${(e as Error).message}`;
    }
    return res;
  } catch (e) {
    res.error = ctl.signal.aborted ? "timeout" : `connect: ${(e as Error).message}`;
    return res;
  } finally {
    clearTimeout(timer);
    res.ms = Date.now() - t0;
  }
}
