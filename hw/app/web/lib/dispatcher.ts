// Dispatcher (DESIGN §6) — ฐานข้อมูลเป็นคิวงาน · ทำงานใน process ของ service web
//
// G4 ลำดับ 4 : 1  ทุก worker ล็อกแถวเดียวของ dispatcher_state ด้วย FOR UPDATE ก่อนเลือก
//                 มีงานปกติรอและ urgent_streak ≥ 4 → ปกติ · ไม่เช่นนั้นด่วนก่อน
//                 ในกลุ่มเดียวกันเรียง batches.created_at แล้ว items.id · seq ออกจาก next_seq ใน tx เดียวกัน
// G5 3 ครั้ง       เพิ่ม attempts + แถว attempts ก่อนส่ง HTTP · ไม่สำเร็จและ < 3 → worker เดิมรอ 0.5 s แล้วส่งซ้ำ
//                 ครบ 3 → ERROR · timeout 60 s ต่อครั้ง
// งานค้าง          PROCESSING ที่ lease_until หมดอายุ → หยิบต่อด้วย seq และ attempts เดิม · ครบ 3 แล้ว → ERROR
// paused          หยุดการหยิบ · งานที่ส่งไปแล้วทำจนจบ
// reset           เพิ่มเลขรุ่นในหน่วยความจำก่อนล้างข้อมูล · ผลของคำขอเก่าที่กลับมาทีหลังถูกทิ้ง
//
// ทุกการเขียนผลทำใน tx ที่ถือ FOR SHARE บน dispatcher_state แล้วตรวจเลขรุ่น
// reset (resetAll) ถือ FOR UPDATE บนแถวเดียวกัน จึงไม่มีการเขียนผลเก่าแทรกระหว่างล้างข้อมูล
// และทุก UPDATE มีเงื่อนไข state='PROCESSING' AND attempts=<ครั้งของเรา> กันเขียนทับงานที่ worker อื่นรับช่วงไปแล้ว
import { readFile } from "fs/promises";
import path from "path";
import type { Pool, PoolClient } from "pg";
import { pool as defaultPool } from "./db";
import { initDb } from "../db/init";
import { predict, AI_TIMEOUT_MS, type PredictInput, type PredictResult } from "./ai-client";
import { decide, limits } from "./rules";

export const MAX_ATTEMPTS = 3;
export const URGENT_STREAK_MAX = 4;
export const RETRY_DELAY_MS = 500;
export const DEFAULT_WORKERS = 8;

export interface DispatcherOptions {
  workers?: number;
  /** รอเมื่อไม่มีงาน (ms) · kick() ปลุกทันที */
  pollMs?: number;
  retryDelayMs?: number;
  /** timeout ต่อครั้งของ HTTP */
  timeoutMs?: number;
  /** อายุ lease หลังเริ่มแต่ละครั้ง · ต้องมากกว่า timeoutMs */
  leaseMs?: number;
  pool?: Pool;
  /** แทนที่ตัวเรียก AI ได้ (ใช้ใน test) */
  predictFn?: (inp: PredictInput) => Promise<PredictResult>;
  uploadDir?: string;
  log?: (msg: string) => void;
}

type Cfg = Required<Omit<DispatcherOptions, "log">> & { log: (m: string) => void };

interface Runtime {
  generation: number;
  running: boolean;
  loops: Promise<void>[];
  wakers: Set<() => void>;
  cfg: Cfg | null;
  inflight: number;
}

// globalThis: Next.js อาจโหลดโมดูลนี้หลายสำเนา (instrumentation กับ route handler) ต้องเห็นสถานะเดียวกัน
const G = globalThis as unknown as { __bcDispatcher?: Runtime };
const rt: Runtime = (G.__bcDispatcher ??= {
  generation: 0, running: false, loops: [], wakers: new Set(), cfg: null, inflight: 0,
});

function makeCfg(o: DispatcherOptions = {}): Cfg {
  const timeoutMs = o.timeoutMs ?? AI_TIMEOUT_MS;
  return {
    workers: o.workers ?? (Number(process.env.DISPATCHER_WORKERS) || DEFAULT_WORKERS),
    pollMs: o.pollMs ?? 200,
    retryDelayMs: o.retryDelayMs ?? RETRY_DELAY_MS,
    timeoutMs,
    leaseMs: Math.max(o.leaseMs ?? timeoutMs + 15_000, timeoutMs + 1_000),
    pool: o.pool ?? defaultPool,
    predictFn: o.predictFn ?? predict,
    uploadDir: o.uploadDir ?? process.env.UPLOAD_DIR ?? "/data/uploads",
    log: o.log ?? ((m) => console.log(`[dispatcher] ${m}`)),
  };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function nap(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); rt.wakers.delete(done); resolve(); };
    const t = setTimeout(done, ms);
    rt.wakers.add(done);
  });
}

// ───────────────────────── สถานะรุ่น (generation) ─────────────────────────

export function currentGeneration(): number {
  return rt.generation;
}

/** เพิ่มเลขรุ่น: ผลของคำขอที่ส่งก่อนหน้านี้ถูกทิ้งทั้งหมด */
export function bumpGeneration(): number {
  return ++rt.generation;
}

/** ปลุก worker ที่รออยู่ (เรียกได้หลังรับชุดใหม่หรือเปิด Dispatcher) */
export function kick(): void {
  for (const w of [...rt.wakers]) w();
}

// ───────────────────────── G4: หยิบงาน ─────────────────────────

export interface Picked {
  id: number;
  seq: number;
  attempts: number;
  urgent: boolean;
  filename: string;
  filePath: string | null;
  recovered: boolean;
  /** เลขรุ่นที่อ่านขณะถือล็อก dispatcher_state */
  gen: number;
}

async function inTx<T>(p: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await p.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    try { await c.query("ROLLBACK"); } catch { /* ignore */ }
    throw e;
  } finally {
    c.release();
  }
}

const ITEM_COLS = `i.id, i.seq, i.attempts, b.urgent, i.filename, i.file_path`;
const toPicked = (r: any, recovered: boolean, gen: number): Picked => ({
  id: r.id, seq: r.seq, attempts: r.attempts, urgent: r.urgent,
  filename: r.filename, filePath: r.file_path, recovered, gen,
});

/**
 * หยิบ 1 รายการตาม G4 (หรือรายการค้างที่ lease หมดอายุ) · คืน null เมื่อไม่มีงานหรือ paused
 * ทั้งหมดอยู่ใน tx เดียวที่ถือ FOR UPDATE บน dispatcher_state จึงไม่มี 2 worker ได้ seq เดียวกัน
 */
export async function pickOne(p: Pool = defaultPool, leaseMs = AI_TIMEOUT_MS + 15_000): Promise<Picked | null> {
  return inTx(p, async (c) => {
    const st = await c.query(
      `SELECT paused, next_seq, urgent_streak FROM dispatcher_state WHERE id = 1 FOR UPDATE`,
    );
    if (!st.rowCount || st.rows[0].paused) return null;
    const gen = rt.generation; // reset เพิ่มเลขรุ่นก่อนรอล็อกนี้ จึงอ่านหลังได้ล็อก
    const { next_seq: nextSeq, urgent_streak: streak } = st.rows[0];

    // 1) งานค้าง: seq และ attempts เดิม ไม่แตะ next_seq / urgent_streak
    const stale = await c.query(
      `SELECT ${ITEM_COLS} FROM items i JOIN batches b ON b.id = i.batch_id
        WHERE i.state = 'PROCESSING' AND i.lease_until < now()
        ORDER BY i.seq NULLS LAST, i.id LIMIT 1 FOR UPDATE OF i SKIP LOCKED`,
    );
    if (stale.rowCount) {
      await c.query(
        `UPDATE items SET lease_until = now() + make_interval(secs => $2::double precision / 1000) WHERE id = $1`,
        [stale.rows[0].id, leaseMs],
      );
      return toPicked(stale.rows[0], true, gen);
    }

    // 2) งานใหม่ตาม G4
    const pickFrom = async (urgent: boolean) => {
      const r = await c.query(
        `SELECT ${ITEM_COLS} FROM items i JOIN batches b ON b.id = i.batch_id
          WHERE i.state = 'QUEUED' AND b.urgent = $1
          ORDER BY b.created_at, i.id LIMIT 1 FOR UPDATE OF i SKIP LOCKED`,
        [urgent],
      );
      return r.rows[0] ?? null;
    };
    const hasNormal = (
      await c.query(
        `SELECT EXISTS (SELECT 1 FROM items i JOIN batches b ON b.id = i.batch_id
                         WHERE i.state = 'QUEUED' AND NOT b.urgent) AS x`,
      )
    ).rows[0].x as boolean;

    let row: any = null;
    if (hasNormal && streak >= URGENT_STREAK_MAX) {
      row = await pickFrom(false); // ด่วนครบ 4 ติดกันขณะปกติรอ → ต้องเป็นปกติ
    } else {
      row = (await pickFrom(true)) ?? (hasNormal ? await pickFrom(false) : null);
    }
    if (!row) return null;

    await c.query(
      `UPDATE items SET state = 'PROCESSING', seq = $2,
              lease_until = now() + make_interval(secs => $3::double precision / 1000)
        WHERE id = $1`,
      [row.id, nextSeq, leaseMs],
    );
    await c.query(
      `UPDATE dispatcher_state SET next_seq = next_seq + 1,
              urgent_streak = CASE WHEN $1 THEN urgent_streak + 1 ELSE 0 END
        WHERE id = 1`,
      [row.urgent],
    );
    return toPicked({ ...row, seq: nextSeq }, false, gen);
  });
}

// ───────────────────────── G5: ส่งและบันทึก ─────────────────────────

/** tx ที่ล็อก dispatcher_state แบบ SHARE แล้วตรวจเลขรุ่น · คืน null เมื่อรุ่นเปลี่ยน (ผลถูกทิ้ง) */
async function guarded<T>(p: Pool, gen: number, fn: (c: PoolClient) => Promise<T>): Promise<T | null> {
  if (gen !== rt.generation) return null;
  return inTx(p, async (c) => {
    await c.query(`SELECT 1 FROM dispatcher_state WHERE id = 1 FOR SHARE`);
    if (gen !== rt.generation) return null;
    return fn(c);
  });
}

async function loadBody(cfg: Cfg, it: Picked): Promise<Uint8Array | string> {
  if (!it.filePath) return it.filename; // โหมดข้อความ: ส่งข้อความเป็นตัวคำขอ
  const fp = path.isAbsolute(it.filePath) ? it.filePath : path.join(cfg.uploadDir, it.filePath);
  return new Uint8Array(await readFile(fp));
}

async function markError(p: Pool, gen: number, id: number, attempts: number) {
  await guarded(p, gen, (c) =>
    c.query(
      `UPDATE items SET state = 'ERROR', lease_until = NULL
        WHERE id = $1 AND state = 'PROCESSING' AND attempts = $2`,
      [id, attempts],
    ),
  );
}

export type Outcome = "DONE" | "ERROR" | "LOST" | "STALE";

/**
 * ประมวลผล 1 รายการจนจบ (สูงสุด 3 ครั้งรวมครั้งที่ทำไปก่อนกู้)
 * DONE/ERROR = เขียนผลแล้ว · LOST = รายการถูก worker อื่นรับช่วงหรือถูกลบ · STALE = เลขรุ่นเปลี่ยน ผลถูกทิ้ง
 */
export function processItem(it: Picked, opts: DispatcherOptions = {}): Promise<Outcome> {
  return processWith(makeCfg(opts), it);
}

async function processWith(cfg: Cfg, it: Picked): Promise<Outcome> {
  const p = cfg.pool;
  const gen = it.gen;
  let attempts = it.attempts;

  if (attempts >= MAX_ATTEMPTS) {
    await markError(p, gen, it.id, attempts);
    return gen === rt.generation ? "ERROR" : "STALE";
  }

  while (attempts < MAX_ATTEMPTS) {
    // ก่อนส่ง: เพิ่ม attempts + แถว attempts + ต่อ lease
    const started = await guarded(p, gen, async (c) => {
      const u = await c.query(
        `UPDATE items SET attempts = attempts + 1,
                lease_until = now() + make_interval(secs => $3::double precision / 1000)
          WHERE id = $1 AND state = 'PROCESSING' AND attempts = $2 AND attempts < ${MAX_ATTEMPTS}
          RETURNING attempts`,
        [it.id, attempts, cfg.leaseMs],
      );
      if (!u.rowCount) return { lost: true as const };
      const a = await c.query(
        `INSERT INTO attempts (item_id, attempt_no, sent_at) VALUES ($1, $2, now()) RETURNING id`,
        [it.id, u.rows[0].attempts],
      );
      return { lost: false as const, attemptNo: u.rows[0].attempts as number, attemptId: a.rows[0].id as number };
    });
    if (started === null) return "STALE";
    if (started.lost) return "LOST";
    attempts = started.attemptNo;

    let res: PredictResult;
    try {
      const body = await loadBody(cfg, it);
      res = await cfg.predictFn({ filename: it.filename, body, attempt: attempts, timeoutMs: cfg.timeoutMs });
    } catch (e) {
      res = {
        ok: false, httpStatus: null, requestId: null, upstream: null, raw: null, answer: null,
        error: `local: ${(e as Error).message}`, ms: 0,
      };
    }

    const status = res.ok && res.answer ? decide(res.answer, limits()) : null;
    const lastTry = attempts >= MAX_ATTEMPTS;
    const written = await guarded(p, gen, async (c) => {
      await c.query(
        `UPDATE attempts SET http_status = $2, request_id = $3, upstream = $4, finished_at = now() WHERE id = $1`,
        [started.attemptId, res.httpStatus, res.requestId, res.upstream],
      );
      let u;
      if (status) {
        u = await c.query(
          `UPDATE items SET state = 'DONE', raw = $3::jsonb, answer = $4::jsonb,
                  original_status = COALESCE(original_status, $5), final_status = COALESCE(final_status, $5),
                  upstream = COALESCE($6, upstream), request_id = COALESCE($7, request_id), lease_until = NULL
            WHERE id = $1 AND state = 'PROCESSING' AND attempts = $2`,
          [it.id, attempts, JSON.stringify(res.raw), JSON.stringify(res.answer), status, res.upstream, res.requestId],
        );
      } else {
        u = await c.query(
          `UPDATE items SET upstream = COALESCE($3, upstream), request_id = COALESCE($4, request_id),
                  raw = COALESCE($6::jsonb, raw),
                  state = CASE WHEN $5 THEN 'ERROR' ELSE state END,
                  lease_until = CASE WHEN $5 THEN NULL ELSE lease_until END
            WHERE id = $1 AND state = 'PROCESSING' AND attempts = $2`,
          [it.id, attempts, res.upstream, res.requestId, lastTry,
           res.raw == null ? null : JSON.stringify({ error: res.error, http_status: res.httpStatus, body: res.raw })],
        );
      }
      return u.rowCount ?? 0;
    });
    if (written === null) return "STALE";
    if (written === 0) return "LOST";
    if (status) return "DONE";
    if (lastTry) return "ERROR";
    cfg.log(`item ${it.id} attempt ${attempts} failed (${res.error}); retry in ${cfg.retryDelayMs} ms`);
    await sleep(cfg.retryDelayMs);
  }
  return "ERROR";
}

// ───────────────────────── วงรอบ worker ─────────────────────────

async function workerLoop(idx: number, cfg: Cfg) {
  while (rt.running) {
    let it: Picked | null = null;
    try {
      it = await pickOne(cfg.pool, cfg.leaseMs);
    } catch (e) {
      cfg.log(`worker ${idx} pick failed: ${(e as Error).message}`);
      await nap(1000);
      continue;
    }
    if (!it) {
      await nap(cfg.pollMs);
      continue;
    }
    rt.inflight++;
    try {
      const o = await processWith(cfg, it);
      if (o !== "DONE") cfg.log(`item ${it.id} seq ${it.seq} → ${o}`);
    } catch (e) {
      // lease ยังอยู่ · หมดอายุแล้วจะถูกหยิบต่อด้วย attempts เดิม
      cfg.log(`worker ${idx} item ${it.id} failed: ${(e as Error).message}`);
      await nap(1000);
    } finally {
      rt.inflight--;
    }
  }
}

/** เริ่ม Dispatcher (เรียกซ้ำได้ ไม่เริ่มซ้อน) · ปกติเรียกจาก instrumentation.ts */
export async function startDispatcher(opts: DispatcherOptions = {}): Promise<void> {
  if (rt.running) return;
  rt.running = true;
  const cfg = (rt.cfg = makeCfg(opts));
  try {
    if (!opts.pool) await initDb();
  } catch (e) {
    rt.running = false;
    rt.cfg = null;
    throw e;
  }
  rt.loops = Array.from({ length: cfg.workers }, (_, i) => workerLoop(i, cfg));
  cfg.log(`started ${cfg.workers} workers (timeout ${cfg.timeoutMs} ms, lease ${cfg.leaseMs} ms)`);
}

/** หยุดวงรอบ (รอให้งานที่กำลังทำจบ) · ใช้ใน test และตอนปิด process */
export async function stopDispatcher(): Promise<void> {
  rt.running = false;
  kick();
  await Promise.all(rt.loops);
  rt.loops = [];
  rt.cfg = null;
}

export function dispatcherRunning(): boolean {
  return rt.running;
}

// ───────────────────────── API ทดสอบ (DESIGN §9.3) ─────────────────────────

/** POST /api/test/dispatcher {"paused": bool} */
export async function setPaused(paused: boolean, p: Pool = rt.cfg?.pool ?? defaultPool): Promise<void> {
  await p.query(`UPDATE dispatcher_state SET paused = $1 WHERE id = 1`, [paused]);
  if (!paused) kick();
}

export async function isPaused(p: Pool = rt.cfg?.pool ?? defaultPool): Promise<boolean> {
  const r = await p.query(`SELECT paused FROM dispatcher_state WHERE id = 1`);
  return !!r.rows[0]?.paused;
}

/**
 * POST /api/test/reset: หยุดการหยิบ ล้างรายการ ผล การแก้ และชุดทั้งหมด (คงบัญชีผู้ใช้)
 * ตั้ง Dispatcher เป็นทำงาน และ next_seq = 1 (data-seq เริ่มใหม่ที่ 1) · เพิ่มเลขรุ่นก่อนล้าง
 * ผลของคำขอที่ยังไม่กลับจึงถูกทิ้ง · ใช้ DELETE ไม่ RESTART IDENTITY เพื่อไม่ให้ id เก่าซ้ำกับรายการใหม่
 */
export async function resetAll(p: Pool = rt.cfg?.pool ?? defaultPool): Promise<void> {
  bumpGeneration();
  await inTx(p, async (c) => {
    // FOR UPDATE: รอการหยิบ/การเขียนผลที่ค้างอยู่ให้จบ แล้วกันรายการใหม่ระหว่างล้าง
    await c.query(`SELECT 1 FROM dispatcher_state WHERE id = 1 FOR UPDATE`);
    await c.query(`DELETE FROM overrides`);
    await c.query(`DELETE FROM attempts`);
    await c.query(`UPDATE items SET resubmit_of = NULL WHERE resubmit_of IS NOT NULL`);
    await c.query(`DELETE FROM items`);
    await c.query(`DELETE FROM batches`);
    await c.query(`UPDATE dispatcher_state SET paused = FALSE, next_seq = 1, urgent_streak = 0 WHERE id = 1`);
  });
  kick();
}

/** จำนวนรายการที่ worker กำลังทำ (ใช้แสดงผล/ตรวจระหว่าง test) */
export function inflightCount(): number {
  return rt.inflight;
}
