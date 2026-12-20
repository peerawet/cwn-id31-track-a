// Test Dispatcher กับ PostgreSQL จริงและ mock-ai จริง
// รัน:  DATABASE_URL=postgres://user:pass@127.0.0.1:5432/db npx tsx --test tests/dispatcher.test.ts
// (ฐานข้อมูลนี้ถูกล้างระหว่าง test — ห้ามชี้ไปฐานข้อมูลที่มีข้อมูลจริง)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";

const DB = process.env.DATABASE_URL;
const skip = DB ? false : "ตั้ง DATABASE_URL เพื่อรัน test กับ PostgreSQL จริง";

let D: typeof import("../lib/dispatcher");
let AI: typeof import("../lib/ai-client");
let pool: import("pg").Pool;
let staffId = 0;
const mocks: ChildProcess[] = [];
let hang: http.Server;
let hangUrl = "";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const Q = (sql: string, p: any[] = []) => pool.query(sql, p);

async function waitFor(fn: () => Promise<boolean>, ms = 20_000, what = "condition") {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(50);
  }
  throw new Error(`timeout waiting for ${what}`);
}

async function addBatch(urgent: boolean, names: string[], unit = "U1"): Promise<number[]> {
  const b = await Q(`INSERT INTO batches (user_id, unit, urgent) VALUES ($1,$2,$3) RETURNING id`, [staffId, unit, urgent]);
  const ids: number[] = [];
  for (const n of names) {
    const r = await Q(`INSERT INTO items (batch_id, filename) VALUES ($1,$2) RETURNING id`, [b.rows[0].id, n]);
    ids.push(r.rows[0].id);
  }
  await sleep(5); // created_at ของชุดถัดไปต่างกันแน่
  return ids;
}

const allFinal = async () =>
  (await Q(`SELECT count(*)::int n FROM items WHERE state IN ('QUEUED','PROCESSING')`)).rows[0].n === 0;

async function startMock(port: number, name: string) {
  const p = spawn("python3", [path.resolve(__dirname, "../../mock-ai/server.py")], {
    env: { ...process.env, PORT: String(port), MOCK_DELAY_MS: "30", MOCK_UPSTREAM_NAME: name },
    stdio: "ignore",
  });
  mocks.push(p);
  await waitFor(async () => {
    try { await fetch(`http://127.0.0.1:${port}/`); return true; } catch { return false; }
  }, 5000, `mock ${name}`);
}

const mockPort = 18000 + Math.floor(Math.random() * 1000);

before(async () => {
  if (skip) return;
  process.env.AI_BASE_URL = `http://127.0.0.1:${mockPort}`;
  process.env.AI_API_KEY = "test-not-a-real-key";
  process.env.BUG_MODE = "0";
  ({ pool } = await import("../lib/db"));
  const { initDb } = await import("../db/init");
  await initDb();
  D = await import("../lib/dispatcher");
  AI = await import("../lib/ai-client");
  staffId = (await Q(`SELECT id FROM users WHERE username='staff1'`)).rows[0].id;
  await startMock(mockPort, "mock-ai-0:8101");
  hang = http.createServer(() => { /* ไม่ตอบเลย */ });
  await new Promise<void>((r) => hang.listen(0, "127.0.0.1", () => r()));
  hangUrl = `http://127.0.0.1:${(hang.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  await D.stopDispatcher();
  for (const m of mocks) m.kill();
  hang.closeAllConnections();
  hang.close();
  await pool.end();
});

const FAST = { workers: 8, pollMs: 20, retryDelayMs: 500 };

// ─────────────── G4 ───────────────
test("G4: หยุด → ปกติ 10 ด่วน 5+5 → เปิด · seq 1..20 ตามลำดับ 4:1", { skip }, async () => {
  await D.resetAll();
  await D.setPaused(true);
  await D.startDispatcher(FAST);
  const normal = await addBatch(false, Array.from({ length: 10 }, (_, i) => `r11_w1_p1_n${i + 1}.jpg`));
  const u1 = await addBatch(true, Array.from({ length: 5 }, (_, i) => `r11_w1_p1_ua${i + 1}.jpg`));
  const u2 = await addBatch(true, Array.from({ length: 5 }, (_, i) => `r11_w1_p1_ub${i + 1}.jpg`));
  await sleep(300);
  assert.equal((await Q(`SELECT count(*)::int n FROM items WHERE seq IS NOT NULL`)).rows[0].n, 0, "paused ต้องไม่หยิบ");
  await D.setPaused(false);
  await waitFor(allFinal, 20_000, "ทุกรายการจบ");
  await D.stopDispatcher();

  const rows = (await Q(`SELECT i.id, i.seq, b.urgent, i.state, i.final_status FROM items i JOIN batches b ON b.id=i.batch_id ORDER BY i.seq`)).rows;
  assert.deepEqual(rows.map((r) => r.seq), Array.from({ length: 20 }, (_, i) => i + 1));
  const pattern = rows.map((r) => (r.urgent ? "U" : "N")).join("");
  assert.equal(pattern, "UUUUNUUUUNUUNNNNNNNN");
  // ในกลุ่มเดียวกันเรียงตามเวลาที่รับแล้ว id
  assert.deepEqual(rows.filter((r) => !r.urgent).map((r) => r.id), normal);
  assert.deepEqual(rows.filter((r) => r.urgent).map((r) => r.id), [...u1, ...u2]);
  // ด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3
  const thirdNormalSeq = rows.filter((r) => !r.urgent)[2].seq;
  assert.ok(rows.filter((r) => r.urgent).every((r) => r.seq < thirdNormalSeq));
  assert.ok(rows.every((r) => r.state === "DONE" && r.final_status === "OK"));
});

test("G4: ไม่มีปกติรอ → ด่วนติดกันไม่จำกัด แล้วปกติมาถึงต้องได้คิวทันทีเมื่อ streak ≥ 4", { skip }, async () => {
  await D.resetAll();
  await D.setPaused(true);
  await addBatch(true, ["u1.jpg", "u2.jpg", "u3.jpg", "u4.jpg", "u5.jpg"]);
  await addBatch(true, ["u6.jpg"]);
  // หยิบด้วยมือ 6 ครั้ง (ไม่มีปกติรอ)
  await D.setPaused(false);
  const seqs: Array<[number, boolean]> = [];
  for (let i = 0; i < 6; i++) { const p = await D.pickOne(pool); seqs.push([p!.seq, p!.urgent]); }
  assert.deepEqual(seqs.map((s) => s[1]), [true, true, true, true, true, true]);
  await addBatch(false, ["n1.jpg"]);
  await addBatch(true, ["u7.jpg"]);
  const nxt = await D.pickOne(pool);
  assert.equal(nxt!.urgent, false, "urgent_streak ≥ 4 และมีปกติรอ → ปกติ");
  const nxt2 = await D.pickOne(pool);
  assert.equal(nxt2!.urgent, true);
  assert.equal(await D.pickOne(pool), null);
  await D.resetAll();
});

// ─────────────── seq ไม่ซ้ำแม้ 8 worker ───────────────
test("seq ไม่ซ้ำและต่อเนื่อง เมื่อ 8 worker แย่งหยิบ 200 รายการพร้อมกัน", { skip }, async () => {
  await D.resetAll();
  await D.setPaused(true);
  for (let b = 0; b < 10; b++) await addBatch(b % 3 === 0, Array.from({ length: b % 3 === 0 ? 5 : 30 }, (_, i) => `x${b}_${i}.jpg`));
  const total = (await Q(`SELECT count(*)::int n FROM items`)).rows[0].n;
  await D.setPaused(false);
  const got: number[] = [];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (;;) { const p = await D.pickOne(pool); if (!p) break; got.push(p.seq); }
  }));
  assert.equal(got.length, total);
  assert.equal(new Set(got).size, total, "seq ซ้ำ");
  assert.deepEqual([...got].sort((a, b) => a - b), Array.from({ length: total }, (_, i) => i + 1));
  // ตรวจ G4 จากผลจริง: ขณะยังมีปกติรอ ห้ามด่วนติดกันเกิน 4
  const rows = (await Q(`SELECT i.seq, b.urgent FROM items i JOIN batches b ON b.id=i.batch_id ORDER BY i.seq`)).rows;
  const normalsLeft = (k: number) => rows.slice(k).some((r) => !r.urgent);
  let run = 0;
  rows.forEach((r, k) => {
    run = r.urgent ? run + 1 : 0;
    if (run > 4) assert.ok(!normalsLeft(k), `ด่วนติดกัน ${run} ที่ seq ${r.seq} ขณะมีปกติรอ`);
  });
  await D.resetAll();
});

// ─────────────── G5 ───────────────
test("G5: fail2 สำเร็จครั้งที่ 3 · poison ERROR ที่ 3 ครั้ง · รายการอื่นครบ · X-Request-Id/X-Upstream ตามที่ได้รับ", { skip }, async () => {
  await D.resetAll();
  await D.startDispatcher(FAST);
  const t0 = Date.now();
  await addBatch(false, ["r11_w1_p1_fail2.jpg", "r11_w1_p1_poison.jpg", "r11_w3_p1.jpg", "r38_w1_p1.jpg", "r39_w1_p1.jpg", "r4_w1_p1_a.png"]);
  await waitFor(allFinal, 20_000, "ทุกรายการจบ");
  await D.stopDispatcher();
  const rows = (await Q(`SELECT * FROM items ORDER BY id`)).rows;
  const by = (n: string) => rows.find((r) => r.filename === n)!;
  assert.equal(by("r11_w1_p1_fail2.jpg").state, "DONE");
  assert.equal(by("r11_w1_p1_fail2.jpg").attempts, 3);
  assert.equal(by("r11_w1_p1_fail2.jpg").final_status, "OK");
  assert.equal(by("r11_w1_p1_poison.jpg").state, "ERROR");
  assert.equal(by("r11_w1_p1_poison.jpg").attempts, 3);
  assert.equal(by("r11_w1_p1_poison.jpg").final_status, null);
  assert.equal(by("r11_w3_p1.jpg").original_status, "ALERT");
  assert.equal(by("r38_w1_p1.jpg").original_status, "OK");
  assert.equal(by("r39_w1_p1.jpg").original_status, "INVALID");
  assert.equal(by("r4_w1_p1_a.png").original_status, "ALERT");
  assert.deepEqual(by("r11_w3_p1.jpg").answer, { rbc: 11, wbc: 3, plt: 1 });
  for (const r of rows) {
    assert.ok(r.attempts >= 1 && r.attempts <= 3);
    assert.equal(r.upstream, "mock-ai-0:8101");
    assert.match(r.request_id, /^[0-9a-f]{32}$/);
    assert.equal(r.lease_until, null);
  }
  const at = (await Q(`SELECT item_id, attempt_no, http_status, request_id, upstream, finished_at FROM attempts ORDER BY item_id, attempt_no`)).rows;
  for (const r of rows) {
    const mine = at.filter((a) => a.item_id === r.id);
    assert.deepEqual(mine.map((a) => a.attempt_no), Array.from({ length: r.attempts }, (_, i) => i + 1));
    assert.ok(mine.every((a) => a.finished_at && a.upstream === "mock-ai-0:8101" && /^[0-9a-f]{32}$/.test(a.request_id)));
  }
  assert.deepEqual(at.filter((a) => a.item_id === by("r11_w1_p1_fail2.jpg").id).map((a) => a.http_status), [500, 500, 200]);
  assert.deepEqual(at.filter((a) => a.item_id === by("r11_w1_p1_poison.jpg").id).map((a) => a.http_status), [500, 500, 500]);
  // รอ 0.5 s ระหว่างครั้ง: poison 3 ครั้งใช้อย่างน้อย 1 วินาที
  assert.ok(Date.now() - t0 >= 1000);
});

test("G5: timeout และเชื่อมต่อไม่ได้นับเป็นไม่สำเร็จ ไม่มีครั้งที่ 4", { skip }, async () => {
  await D.resetAll();
  process.env.AI_BASE_URL = hangUrl;
  await D.startDispatcher({ ...FAST, timeoutMs: 300, retryDelayMs: 50 });
  await addBatch(false, ["r11_w1_p1_hang.jpg"]);
  await waitFor(allFinal, 10_000, "timeout ครบ 3");
  await D.stopDispatcher();
  process.env.AI_BASE_URL = "http://127.0.0.1:1"; // ปฏิเสธการเชื่อมต่อ
  await D.startDispatcher({ ...FAST, retryDelayMs: 50 });
  await addBatch(false, ["r11_w1_p1_refused.jpg"]);
  await waitFor(allFinal, 10_000, "refused ครบ 3");
  await D.stopDispatcher();
  process.env.AI_BASE_URL = `http://127.0.0.1:${mockPort}`;
  const rows = (await Q(`SELECT id, state, attempts FROM items`)).rows;
  assert.ok(rows.every((r) => r.state === "ERROR" && r.attempts === 3));
  const at = (await Q(`SELECT count(*)::int n, count(http_status)::int s FROM attempts`)).rows[0];
  assert.deepEqual(at, { n: 6, s: 0 });
});

test("บันทึก X-Upstream หลายที่อยู่ตามที่ได้รับ และ splitUpstreams แยกให้ telemetry", { skip }, async () => {
  await D.resetAll();
  const upstreams = ["10.0.0.2:8101, 10.0.0.3:8201", "10.0.0.3:8201"];
  let k = 0;
  await D.startDispatcher({
    ...FAST,
    predictFn: async () => ({
      ok: true, httpStatus: 200, requestId: "f".repeat(32), upstream: upstreams[k++ % 2],
      raw: { boxes: [], conf_threshold: 0.25, imgsz: 640 }, answer: { rbc: 11, wbc: 1, plt: 1 }, error: null, ms: 1,
    }),
  });
  await addBatch(false, ["a.jpg"]);
  await waitFor(allFinal, 5000);
  await D.stopDispatcher();
  const r = (await Q(`SELECT upstream, request_id FROM items`)).rows[0];
  assert.equal(r.upstream, "10.0.0.2:8101, 10.0.0.3:8201");
  assert.equal(r.request_id, "f".repeat(32));
  assert.deepEqual(AI.splitUpstreams(r.upstream), { responded: "10.0.0.3:8201", failed: ["10.0.0.2:8101"] });
  assert.deepEqual(AI.splitUpstreams("a:1 : b:2"), { responded: "b:2", failed: ["a:1"] });
  assert.deepEqual(AI.splitUpstreams("mock-ai-1:8201"), { responded: "mock-ai-1:8201", failed: [] });
  assert.deepEqual(AI.splitUpstreams(null), { responded: null, failed: [] });
});

// ─────────────── งานค้าง ───────────────
test("งานค้าง: PROCESSING ที่ lease หมดอายุถูกหยิบต่อด้วย seq และ attempts เดิม · ครบ 3 แล้วเป็น ERROR", { skip }, async () => {
  await D.resetAll();
  await D.setPaused(true);
  const [a, b, c, d] = await addBatch(false, ["r11_w2_p1_crash1.jpg", "r11_w1_p1_crash3.jpg", "r11_w1_p1_live.jpg", "r11_w1_p1_crash0.jpg"]);
  // จำลองเว็บตายกลางงาน
  await Q(`UPDATE items SET state='PROCESSING', seq=7, attempts=1, lease_until=now()-interval '1 second' WHERE id=$1`, [a]);
  await Q(`INSERT INTO attempts (item_id, attempt_no) VALUES ($1, 1)`, [a]);
  await Q(`UPDATE items SET state='PROCESSING', seq=8, attempts=3, lease_until=now()-interval '1 second' WHERE id=$1`, [b]);
  await Q(`UPDATE items SET state='PROCESSING', seq=9, attempts=1, lease_until=now()+interval '1 hour' WHERE id=$1`, [c]);
  await Q(`UPDATE items SET state='PROCESSING', seq=10, attempts=0, lease_until=now()-interval '1 second' WHERE id=$1`, [d]);
  await Q(`UPDATE dispatcher_state SET next_seq=11, paused=false`);
  await D.startDispatcher(FAST);
  await waitFor(async () => (await Q(`SELECT count(*)::int n FROM items WHERE state IN ('DONE','ERROR')`)).rows[0].n === 3, 10_000);
  await sleep(200);
  await D.stopDispatcher();
  const rows = Object.fromEntries((await Q(`SELECT * FROM items`)).rows.map((r) => [r.id, r]));
  assert.equal(rows[a].state, "DONE");
  assert.equal(rows[a].seq, 7);
  assert.equal(rows[a].attempts, 2);
  assert.equal(rows[a].final_status, "WARN");
  assert.equal(rows[b].state, "ERROR");
  assert.equal(rows[b].attempts, 3);
  assert.equal(rows[c].state, "PROCESSING", "lease ยังไม่หมดต้องไม่ถูกแย่ง");
  assert.equal(rows[d].state, "DONE");
  assert.equal(rows[d].seq, 10);
  assert.equal(rows[d].attempts, 1);
  assert.equal((await Q(`SELECT next_seq FROM dispatcher_state`)).rows[0].next_seq, 11, "งานค้างไม่ออก seq ใหม่");
  await D.resetAll();
});

test("งานค้างจริง: worker ล้มกลางคำขอ (ไม่มีคำตอบ) แล้ว Dispatcher ใหม่หยิบต่อหลัง lease หมด", { skip }, async () => {
  await D.resetAll();
  // Dispatcher รุ่นแรก: timeout ยาว lease สั้นสุด (timeout + 1 s) และคำขอไม่กลับ → จำลองโดยไม่รอให้จบ
  let release!: () => void;
  const stuck = new Promise<void>((r) => (release = r));
  await D.startDispatcher({
    workers: 1, pollMs: 20, timeoutMs: 200, leaseMs: 1200,
    predictFn: async (inp) => { await stuck; return { ok: false, httpStatus: null, requestId: null, upstream: null, raw: null, answer: null, error: "crashed", ms: 0 }; },
  });
  const [id] = await addBatch(false, ["r11_w1_p1_x.jpg"]);
  await waitFor(async () => (await Q(`SELECT attempts FROM items WHERE id=$1`, [id])).rows[0].attempts === 1, 5000);
  // "เว็บตาย": ผลของ worker เดิมต้องถูกทิ้ง (เลขรุ่นใน process ใหม่ไม่ตรง) — จำลองด้วย bumpGeneration
  D.bumpGeneration();
  release();
  await D.stopDispatcher();
  const before = (await Q(`SELECT state, attempts, seq FROM items WHERE id=$1`, [id])).rows[0];
  assert.deepEqual(before, { state: "PROCESSING", attempts: 1, seq: 1 });
  await D.startDispatcher(FAST);
  await waitFor(allFinal, 10_000, "หยิบต่อหลัง lease หมด");
  await D.stopDispatcher();
  const r = (await Q(`SELECT state, attempts, seq, final_status FROM items WHERE id=$1`, [id])).rows[0];
  assert.deepEqual(r, { state: "DONE", attempts: 2, seq: 1, final_status: "OK" });
});

// ─────────────── reset ───────────────
test("reset: ผลของคำขอเก่าที่กลับมาทีหลังไม่เขียนทับ แม้ id ใหม่ซ้ำ id เก่า · seq เริ่มที่ 1", { skip }, async () => {
  await D.resetAll();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let calls = 0;
  const predictFn = async (inp: import("../lib/ai-client").PredictInput) => {
      calls++;
      await gate;
      const old = inp.filename.includes("_old");
      return {
        ok: true, httpStatus: 200, requestId: (old ? "a" : "b").repeat(32), upstream: old ? "old:1" : "new:2",
        raw: { name: inp.filename }, answer: old ? { rbc: 0, wbc: 9, plt: 0 } : { rbc: 11, wbc: 1, plt: 1 },
        error: null, ms: 1,
      };
  };
  await D.startDispatcher({ ...FAST, predictFn });
  const [oldId] = await addBatch(false, ["r11_w1_p1_old.jpg"]);
  await waitFor(async () => calls === 1, 5000, "คำขอเก่าออกไปแล้ว");
  await D.resetAll();
  await D.setPaused(true);
  // จำลองกรณีเลวร้ายสุด: id ใหม่ซ้ำ id เก่า (เช่น reset ใช้ RESTART IDENTITY)
  const b = await Q(`INSERT INTO batches (user_id, unit, urgent) VALUES ($1,'U1',false) RETURNING id`, [staffId]);
  await Q(`INSERT INTO items (id, batch_id, filename) VALUES ($1,$2,'r11_w1_p1_new.jpg')`, [oldId, b.rows[0].id]);
  release(); // คำขอเก่ากลับมา
  await sleep(500);
  const r = (await Q(`SELECT state, attempts, raw, upstream, final_status, seq FROM items WHERE id=$1`, [oldId])).rows[0];
  assert.deepEqual(r, { state: "QUEUED", attempts: 0, raw: null, upstream: null, final_status: null, seq: null });
  assert.equal((await Q(`SELECT count(*)::int n FROM attempts`)).rows[0].n, 0);
  const st = (await Q(`SELECT next_seq, urgent_streak FROM dispatcher_state`)).rows[0];
  assert.deepEqual(st, { next_seq: 1, urgent_streak: 0 });
  await D.stopDispatcher();
  // หลัง reset รายการใหม่ได้ seq 1
  await D.startDispatcher({ ...FAST, predictFn });
  await D.setPaused(false);
  await waitFor(allFinal, 10_000);
  await D.stopDispatcher();
  const n = (await Q(`SELECT state, seq, raw, upstream, request_id, final_status FROM items WHERE id=$1`, [oldId])).rows[0];
  assert.deepEqual(n, {
    state: "DONE", seq: 1, raw: { name: "r11_w1_p1_new.jpg" }, upstream: "new:2", request_id: "b".repeat(32), final_status: "OK",
  });
  assert.equal((await Q(`SELECT count(*)::int n FROM attempts WHERE item_id=$1`, [oldId])).rows[0].n, 1);
  await D.resetAll();
});

test("countBoxes นับเฉพาะ conf ≥ conf_threshold และแยกคลาส", { skip: false }, async () => {
  const { countBoxes } = await import("../lib/ai-client");
  const raw = {
    conf_threshold: 0.3, imgsz: 640,
    boxes: [
      { cls: "RBC", conf: 0.3, xyxy: [0, 0, 1, 1] }, { cls: "RBC", conf: 0.29, xyxy: [0, 0, 1, 1] },
      { cls: "WBC", conf: 0.9, xyxy: [0, 0, 1, 1] }, { cls: "Platelets", conf: 0.5, xyxy: [0, 0, 1, 1] },
      { cls: "Other", conf: 0.9, xyxy: [0, 0, 1, 1] },
    ],
  };
  assert.deepEqual(countBoxes(raw), { rbc: 1, wbc: 1, plt: 1 });
  assert.throws(() => countBoxes({ boxes: [] }));
  assert.throws(() => countBoxes("x"));
});
