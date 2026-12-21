#!/usr/bin/env node
/* Playwright e2e runner · 1 Test Case = 1 browser context = 1 video -> evidence/gif/TC-*.gif
 *
 *   NODE_PATH=<dir with playwright> node test/e2e/run.cjs [TC-ID ...]
 *
 * env: BASE (http://127.0.0.1:3430) · NGINX (http://127.0.0.1:8080) · TEST_KEY (hw-test-key) · TRACK_FILE (test/e2e/track.json)
 *      OUT (test/e2e/out) · GIF_DIR (evidence/gif) · NOGIF=1 (no GIF: bug hunt) · DOCKER · COMPOSE_PROJECT · LOGDIR (app/logs)
 * Writes OUT/results.json (one entry per TC: id, title, result PASS|FAIL, detail, seconds, gif).
 * Setup data goes through the API (reset, pause, bulk submit); every check that the TC is about is read from the real page.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HW = path.resolve(__dirname, '..', '..');
const BASE = process.env.BASE || 'http://127.0.0.1:3430';
const NGINX = process.env.NGINX || 'http://127.0.0.1:8080';
const TEST_KEY = process.env.TEST_KEY || 'hw-test-key';
const PW = 'Hw-test-pass';
const T = JSON.parse(fs.readFileSync(process.env.TRACK_FILE || path.join(__dirname, 'track.json'), 'utf8'));
const OUT = process.env.OUT || path.join(__dirname, 'out');
const GIF_DIR = process.env.GIF_DIR || path.join(HW, 'evidence', 'gif');
const NOGIF = process.env.NOGIF === '1';
const LOGDIR = process.env.LOGDIR || path.join(HW, 'app', 'logs');
const DOCKER = process.env.DOCKER || 'docker';
const PROJECT = process.env.COMPOSE_PROJECT || '';
const VW = 960, VH = 600;
const FINAL = new Set(['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR']);
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64');

const sleep = ms => new Promise(r => setTimeout(r, ms));
class Fail extends Error {}
const check = (c, msg) => { if (!c) throw new Fail(msg); };
const jpg = (size) => size ? Buffer.concat([JPEG, Buffer.alloc(size - JPEG.length)]) : JPEG;
const file = (name, size) => ({ name, mimeType: /\.png$/i.test(name) ? 'image/png' : 'image/jpeg', buffer: jpg(size) });

// ---------------------------------------------------------------- API helpers (setup only)
const jar = {};
async function cookieOf(user) {
  if (jar[user]) return jar[user];
  const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user, password: PW }) });
  check(r.status === 200, `login ${user} -> ${r.status}`);
  jar[user] = r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  return jar[user];
}
async function api(method, p, { user, json, headers = {}, form } = {}) {
  const h = { ...headers };
  if (user) h.Cookie = await cookieOf(user);
  let body;
  if (json) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  return fetch(BASE + p, { method, headers: h, body, redirect: 'manual' });
}
const reset = async () => { const r = await api('POST', '/api/test/reset', { headers: { 'X-Test-Key': TEST_KEY } }); check(r.ok, 'reset ' + r.status); };
const pause = async (p) => { const r = await api('POST', '/api/test/dispatcher', { headers: { 'X-Test-Key': TEST_KEY }, json: { paused: p } }); check(r.ok, 'dispatcher ' + r.status); };
async function apiSubmit(user, names, urgent = false) {
  const fd = new FormData();
  for (const n of names) fd.append('files', new Blob([jpg()], { type: 'image/jpeg' }), n);
  if (urgent) fd.append('urgent', '1');
  const r = await api('POST', '/api/submit', { user, form: fd });
  check(r.status === 201, `api submit ${names.length} as ${user} -> ${r.status} ${(await r.text()).slice(0, 120)}`);
}
function attrs(tag) { const o = {}; for (const m of tag.matchAll(/data-([a-z-]+)="([^"]*)"/g)) o[m[1]] = m[2]; return o; }
async function apiRows(user = 'reviewer1') {
  const r = await api('GET', '/results', { user });
  const html = await r.text();
  return html.split('<tr').slice(1).filter(c => c.includes('data-testid="result-row"')).map(c => {
    const o = attrs(c.slice(0, c.indexOf('>'))); const m = c.match(/href="\/results\/([^"]+)"/); if (m) o.id = m[1]; return o; });
}
async function apiWaitFinal(n, timeout = 120000) {
  const t0 = Date.now();
  for (;;) {
    const rs = await apiRows();
    if (rs.length >= n && rs.every(x => FINAL.has(x.status))) return rs;
    check(Date.now() - t0 < timeout, `wait final: ${rs.length}/${n} rows`);
    await sleep(500);
  }
}
const names = (base, n, tag) => Array.from({ length: n }, (_, i) => base.replace(/(\.\w+)$/, `_${tag}${String(i + 1).padStart(3, '0')}$1`));

// ---------------------------------------------------------------- page helpers
async function asUser(ctx, user) { await ctx.clearCookies(); const c = await cookieOf(user);
  await ctx.addCookies(c.split('; ').map(kv => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: kv.slice(i + 1), url: BASE }; })); }
async function uiLogin(page, user, pw = PW) {
  await page.goto(BASE + '/login');
  await page.fill('[data-testid=login-username]', user);
  await page.fill('[data-testid=login-password]', pw);
  await page.click('[data-testid=login-submit]');
}
async function uiSubmit(page, files, urgent = false) {
  if (!page.url().endsWith('/submit')) await page.goto(BASE + '/submit');
  await page.setInputFiles('[data-testid=submit-files]', files);
  if (urgent) await page.check('[data-testid=submit-urgent]');
  const [resp] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/submit') && r.request().method() === 'POST'),
    page.click('[data-testid=submit-send]')]);
  await sleep(300);
  const err = (await page.textContent('[data-testid=submit-error]') || '').trim();
  return { status: resp.status(), retryAfter: resp.headers()['retry-after'] || null, err };
}
async function pageRows(page) {
  return page.$$eval('[data-testid=result-row]', els => els.map(e => {
    const o = {}; for (const a of e.attributes) if (a.name.startsWith('data-')) o[a.name.slice(5)] = a.value; return o; }));
}
async function waitRows(page, n, timeout = 90000) {
  const t0 = Date.now();
  if (!page.url().includes('/results')) await page.goto(BASE + '/results');
  for (;;) {
    const rs = await pageRows(page);
    if (rs.length >= n && rs.every(x => FINAL.has(x.status))) return rs;
    check(Date.now() - t0 < timeout, `results page: ${rs.length}/${n} rows final after ${timeout / 1000}s`);
    await sleep(700);
  }
}
async function note(page, text) {   // on-screen line of what was measured (shows in the GIF)
  await page.evaluate(t => { let d = document.getElementById('__tcnote'); if (!d) { d = document.createElement('div'); d.id = '__tcnote';
    d.style.cssText = 'position:fixed;left:8px;bottom:34px;z-index:2147483647;max-width:930px;background:#111c;color:#ff0;font:13px monospace;padding:4px 8px;border-radius:4px;white-space:pre-wrap';
    document.body.appendChild(d); } d.textContent = t; }, text).catch(() => {});
  await sleep(900);
}
async function showText(page, title, text) {
  await page.setContent(`<html><body style="font:14px monospace;padding:16px"><h3>${title}</h3><pre style="white-space:pre-wrap">${text.replace(/</g, '&lt;')}</pre></body></html>`);
  await sleep(1500);
}
const reportRows = async (page) => page.$$eval('[data-testid=report-row]', els => els.map(e => {
  const o = {}; for (const a of e.attributes) if (a.name.startsWith('data-')) o[a.name.slice(5)] = a.value; return o; }));
function compose(...args) { const a = ['compose']; if (PROJECT) a.push('-p', PROJECT); execFileSync(DOCKER, [...a, ...args], { stdio: 'pipe', cwd: '/mnt/c' }); }

// ---------------------------------------------------------------- Test Cases
const R = T.rules;
const TC = [];
const add = (id, title, fn) => TC.push({ id, title, fn });

for (const c of T.ruleCases) add(c.id, `${c.rule}: ${c.file} -> ${c.expect}`, async (page, ctx) => {
  await asUser(ctx, 'staff1');
  const s = await uiSubmit(page, [file(c.file)]);
  check(s.status === 201, `submit -> ${s.status} ${s.err}`);
  await asUser(ctx, 'reviewer1');
  const rs = await waitRows(page, 1);
  const row = rs.find(x => x.item === c.file);
  check(row, `no result-row data-item=${c.file}`);
  await note(page, `${c.id}: data-item=${row.item} data-status=${row.status} (expect ${c.expect})`);
  check(row.status === c.expect, `data-status=${row.status} expected ${c.expect}`);
  return `data-status=${row.status}`;
});

add('TC-AUTH-1', 'ล็อกอินครบ 4 บัญชี แต่ละบทบาทไปหน้าแรกของตัวเอง', async (page, ctx) => {
  const land = { staff1: '/submit', staff2: '/submit', reviewer1: '/results', admin1: '/telemetry' }, got = [];
  for (const u of Object.keys(land)) {
    await ctx.clearCookies(); await uiLogin(page, u);
    await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 15000 });
    const p = new URL(page.url()).pathname; got.push(`${u}->${p}`);
    await note(page, got.join(' · '));
    check(p === land[u], `${u} landed on ${p}, expected ${land[u]}`);
  }
  return got.join(' · ');
});
add('TC-AUTH-2', 'รหัสผ่านผิด: แสดง login-error และอยู่หน้า /login', async (page, ctx) => {
  await uiLogin(page, 'staff1', 'wrong-pass-1');
  await page.waitForFunction(() => (document.querySelector('[data-testid=login-error]')?.textContent || '').trim().length > 0, null, { timeout: 10000 });
  const e = (await page.textContent('[data-testid=login-error]')).trim(); const p = new URL(page.url()).pathname;
  const r = await page.request.get(BASE + '/submit', { maxRedirects: 0 });
  await note(page, `login-error="${e}" · url=${p} · GET /submit without session -> ${r.status()}`);
  check(p === '/login', 'left /login'); check([302, 303, 307, 308, 401, 403].includes(r.status()), `/submit without session -> ${r.status()}`);
  return `login-error="${e}" · /submit -> ${r.status()}`;
});
add('TC-G1-1', 'G1: ชุดว่าง (0 รายการ) ถูกปฏิเสธ ไม่มีแถวใหม่', async (page, ctx) => {
  await asUser(ctx, 'staff1'); await page.goto(BASE + '/submit');
  const [resp] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/submit')), page.click('[data-testid=submit-send]')]);
  await sleep(400); const e = (await page.textContent('[data-testid=submit-error]')).trim();
  const n = (await apiRows()).length; await note(page, `HTTP ${resp.status()} · submit-error="${e}" · rows=${n}`);
  check(resp.status() === 400 && e && n === 0, `status ${resp.status()} err="${e}" rows=${n}`);
  return `400 · rows 0`;
});
add('TC-G1-2', 'G1 · NFR-09: ชุด 30 รายการรับครบและได้สถานะสุดท้ายครบภายใน 60 วินาที', async (page, ctx) => {
  await asUser(ctx, 'staff1');
  const s = await uiSubmit(page, names(R.ok, 30, 'b').map(n => file(n)));
  check(s.status === 201, `submit 30 -> ${s.status} ${s.err}`);
  const t0 = Date.now(); await asUser(ctx, 'reviewer1'); const rs = await waitRows(page, 30, 60000); const secs = (Date.now() - t0) / 1000;
  await note(page, `30 รายการ -> 201 · result-row=${rs.length} ได้สถานะสุดท้ายครบใน ${secs.toFixed(1)} วินาที (NFR-09 ≤ 60)`);
  check(rs.length === 30 && secs <= 60, `rows ${rs.length} in ${secs}s`); return `201 · 30 rows final in ${secs.toFixed(1)}s`;
});
add('TC-G1-3', 'G1: ชุด 31 รายการ ถูกปฏิเสธทั้งชุด', async (page, ctx) => {
  await asUser(ctx, 'staff1');
  const s = await uiSubmit(page, names(R.ok, 31, 'c').map(n => file(n)));
  const n = (await apiRows()).length; await note(page, `31 รายการ -> HTTP ${s.status} · submit-error="${s.err}" · rows=${n}`);
  check(s.status === 400 && s.err && n === 0, `status ${s.status} rows ${n}`); return `400 · rows 0`;
});
add('TC-G1-4', 'G1: ชุด 1 · 2 · 29 รายการรับ', async (page, ctx) => {
  await asUser(ctx, 'staff1'); const out = [];
  for (const [n, tag] of [[1, 'h'], [2, 'i'], [29, 'j']]) { await page.goto(BASE + '/submit'); const s = await uiSubmit(page, names(R.ok, n, tag).map(x => file(x))); out.push(`${n} -> ${s.status}`); await note(page, out.join(' · ')); }
  const rows = (await apiRows()).length; await note(page, out.join(' · ') + ` · rows=${rows}`);
  check(out.every(x => x.endsWith('201')) && rows === 32, out.join(' ') + ' rows ' + rows); return out.join(' · ') + ' · rows 32';
});
add('TC-G2-1', 'G2: 5,242,879 และ 5,242,880 ไบต์รับ · 5,242,881 ไบต์ปฏิเสธ', async (page, ctx) => {
  await asUser(ctx, 'staff1');
  const z = await uiSubmit(page, [file(R.ok.replace(/(\.\w+)$/, '_5mbm1$1'), 5 * 1024 * 1024 - 1)]);
  await page.goto(BASE + '/submit');
  const a = await uiSubmit(page, [file(R.ok.replace(/(\.\w+)$/, '_5mb$1'), 5 * 1024 * 1024)]);
  await page.goto(BASE + '/submit');
  const b = await uiSubmit(page, [file(R.ok.replace(/(\.\w+)$/, '_5mb1$1'), 5 * 1024 * 1024 + 1)]);
  const n = (await apiRows()).length; await note(page, `5242879 B -> ${z.status} · 5242880 B -> ${a.status} · 5242881 B -> ${b.status} "${b.err}" · rows=${n}`);
  check(z.status === 201 && a.status === 201 && b.status === 400 && n === 2, `-1 ${z.status} · 5MiB ${a.status} · +1 ${b.status} · rows ${n}`);
  return `5242879 B 201 · 5242880 B 201 · 5242881 B 400 · rows 2`;
});
add('TC-G2-2', 'G2: ชุดที่มีไฟล์ .txt ปนถูกปฏิเสธทั้งชุด ไม่บันทึกรายการดี', async (page, ctx) => {
  await asUser(ctx, 'staff1'); await page.goto(BASE + '/submit');
  await page.$eval('[data-testid=submit-files]', el => el.removeAttribute('accept'));
  const s = await uiSubmit(page, [file(R.ok), file(R.warn), { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }]);
  const n = (await apiRows()).length; await note(page, `2 ภาพ + note.txt -> HTTP ${s.status} "${s.err}" · rows=${n}`);
  check(s.status === 400 && n === 0, `status ${s.status} rows ${n}`); return `400 · rows 0`;
});
add('TC-G2-3', 'G2: ภาพจริงที่เป็นนามสกุล .gif ถูกปฏิเสธทั้งชุด', async (page, ctx) => {
  await asUser(ctx, 'staff1'); await page.goto(BASE + '/submit');
  await page.$eval('[data-testid=submit-files]', el => el.removeAttribute('accept'));
  const s = await uiSubmit(page, [file(R.ok), { name: R.ok.replace(/\.\w+$/, '.gif'), mimeType: 'image/gif', buffer: Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64') }]);
  const n = (await apiRows()).length; await note(page, `${R.ok} + ${R.ok.replace(/\.\w+$/, '.gif')} (GIF 1×1 ถอดรหัสได้ 42 ไบต์) -> HTTP ${s.status} "${s.err}" · rows=${n}`);
  check(s.status === 400 && n === 0, `status ${s.status} rows ${n}`); return `400 · rows 0`;
});
add('TC-G3-1', 'G3: ชุดด่วน 4 และ 5 รายการรับ (data-urgent=true) · 6 รายการปฏิเสธ', async (page, ctx) => {
  await asUser(ctx, 'staff1');
  const q = await uiSubmit(page, names(R.ok, 4, 't').map(n => file(n)), true);
  await page.goto(BASE + '/submit');
  const a = await uiSubmit(page, names(R.ok, 5, 'u').map(n => file(n)), true);
  await page.goto(BASE + '/submit');
  const b = await uiSubmit(page, names(R.ok, 6, 'v').map(n => file(n)), true);
  await asUser(ctx, 'reviewer1'); const rs = await waitRows(page, 9);
  const urg = rs.filter(x => x.urgent === 'true').length;
  await note(page, `ด่วน 4 -> ${q.status} · ด่วน 5 -> ${a.status} · ด่วน 6 -> ${b.status} "${b.err}" · rows=${rs.length} data-urgent=true ${urg}`);
  check(q.status === 201 && a.status === 201 && b.status === 400 && rs.length === 9 && urg === 9, `4:${q.status} 5:${a.status} 6:${b.status} rows ${rs.length} urgent ${urg}`);
  return `4 -> 201 · 5 -> 201 · 6 -> 400 · urgent rows 9`;
});
add('TC-G4-1', 'G4: หยุด Dispatcher ส่งปกติ 10 + ด่วน 5 + 5 แล้วเปิด · ลำดับ data-seq ตาม 4 : 1', async (page, ctx) => {
  await pause(true); await asUser(ctx, 'staff1');
  await uiSubmit(page, names(R.ok, 10, 'n').map(n => file(n)));
  await page.goto(BASE + '/submit'); await uiSubmit(page, names(R.ok, 5, 'u').map(n => file(n)), true);
  await page.goto(BASE + '/submit'); await uiSubmit(page, names(R.ok, 5, 'w').map(n => file(n)), true);
  await pause(false); await asUser(ctx, 'reviewer1'); const rs = await waitRows(page, 20);
  const seq = rs.filter(x => x.seq).sort((a, b) => +a.seq - +b.seq).map(x => x.urgent === 'true' ? 'U' : 'N').join('');
  let run = 0, bad = false, normalsLeft = 10;
  for (const ch of seq) { if (ch === 'U') { run++; if (run > 4 && normalsLeft > 0) bad = true; } else { run = 0; normalsLeft--; } }
  const third = seq.split('').reduce((acc, ch, i) => (ch === 'N' && acc.n++ === 2 && acc.i < 0 ? { ...acc, i } : acc), { n: 0, i: -1 }).i;
  const lastU = seq.lastIndexOf('U');
  const order = rs.filter(x => x.seq).sort((a, b) => +a.seq - +b.seq).map(x => x.item);
  const fifo = (tag) => { const g = order.filter(n => n.includes('_' + tag)); return g.every((n, i) => i === 0 || n > g[i - 1]); };
  const fifoOk = fifo('n') && order.filter(n => /_[uw]\d{3}\.\w+$/.test(n)).every((n, i, g) => i === 0 || n.replace('_u', '_a') > g[i - 1].replace('_u', '_a'));
  await note(page, `ลำดับตาม data-seq = ${seq} · ด่วนติดกันเกิน 4 ขณะปกติรอ: ${bad} · ด่วนตัวสุดท้ายก่อนปกติตัวที่ 3: ${lastU < third} · FIFO ในกลุ่มด่วนและกลุ่มปกติ: ${fifoOk}`);
  check(seq.length === 20 && !bad && lastU < third && fifoOk, `seq=${seq} fifo=${fifoOk} order=${order.join(',')}`); return `seq ${seq} · FIFO ${fifoOk}`;
});
add('TC-G5-1', 'G5: fail2 ลองซ้ำแล้วได้ผลปกติ data-attempts=3', async (page, ctx) => {
  await asUser(ctx, 'staff1'); const f = R.ok.replace(/(\.\w+)$/, '_fail2$1');
  await uiSubmit(page, [file(f), file(R.ok)]);
  await asUser(ctx, 'reviewer1'); const rs = await waitRows(page, 2, 60000); const r = rs.find(x => x.item === f); const o = rs.find(x => x.item === R.ok);
  await note(page, `${f}: data-status=${r.status} data-attempts=${r.attempts} · ${R.ok}: ${o.status} attempts ${o.attempts}`);
  check(r.status === 'OK' && r.attempts === '3' && o.status === 'OK' && o.attempts === '1', `fail2 ${r.status}/${r.attempts} other ${o.status}/${o.attempts}`); return `fail2 OK attempts 3 · อีกรายการ OK attempts 1`;
});
add('TC-G5-2', 'G5: poison ได้ ERROR data-attempts=3 · กดส่งใหม่ได้รายการใหม่', async (page, ctx) => {
  await asUser(ctx, 'staff1'); const f = R.ok.replace(/(\.\w+)$/, '_poison$1');
  await uiSubmit(page, [file(f)]);
  const rs = await waitRows(page, 1, 60000); const r = rs.find(x => x.item === f);
  check(r.status === 'ERROR' && r.attempts === '3', `status ${r.status} attempts ${r.attempts}`);
  await note(page, `${f}: ERROR attempts=${r.attempts} -> กด "ส่งใหม่"`);
  await page.click('[data-testid=resubmit]');
  const t0 = Date.now(); let n = 0; while (Date.now() - t0 < 15000) { n = (await pageRows(page)).length; if (n >= 2) break; await sleep(500); }
  await note(page, `poison: ERROR attempts=3 · หลังกดส่งใหม่ result-row = ${n}`);
  check(n === 2, `rows after resubmit ${n}`); return `ERROR attempts 3 · resubmit -> 2 rows`;
});
add('TC-G6-1', 'G6: ค้าง 200 แล้วชุดปกติ 1 รายการได้ 429 + Retry-After 60 · ชุดด่วนยังรับ', async (page, ctx) => {
  await pause(true);
  for (let b = 0; b < 7; b++) await apiSubmit('staff1', names(R.ok, b < 6 ? 30 : 20, 'q' + b));
  await asUser(ctx, 'staff1');
  const a = await uiSubmit(page, [file(R.ok.replace(/(\.\w+)$/, '_x201$1'))]);
  await page.goto(BASE + '/submit'); const u = await uiSubmit(page, names(R.ok, 5, 'z').map(n => file(n)), true);
  await asUser(ctx, 'admin1'); await page.goto(BASE + '/telemetry');
  const pend = (await page.textContent('[data-testid=telemetry-pending]')).trim();
  await note(page, `ปกติ 200 ค้าง -> +1: HTTP ${a.status} Retry-After=${a.retryAfter} "${a.err}" · ด่วน 5 -> ${u.status} · telemetry-pending=${pend}`);
  await pause(false);
  check(a.status === 429 && a.retryAfter === '60' && /60/.test(a.err) && u.status === 201 && pend === '200', `+1 ${a.status}/${a.retryAfter} urgent ${u.status} pending ${pend}`);
  return `429 Retry-After 60 · urgent 201 · pending 200`;
});
add('TC-G6-2', 'G6: ค้าง 200 · ชุดปกติ 8 → Retry-After 60 · 9 → 120 · 17 → 180 และ submit-error บอกวินาที', async (page, ctx) => {
  await pause(true);
  for (let b = 0; b < 7; b++) await apiSubmit('staff1', names(R.ok, b < 6 ? 30 : 20, 'q' + b));
  await asUser(ctx, 'staff1');
  const a = await uiSubmit(page, names(R.ok, 8, 'e').map(n => file(n)));
  await page.goto(BASE + '/submit'); const b = await uiSubmit(page, names(R.ok, 9, 'f').map(n => file(n)));
  await page.goto(BASE + '/submit'); const c = await uiSubmit(page, names(R.ok, 17, 'g').map(n => file(n)));
  const n = (await apiRows()).length;
  await note(page, `200 + 8 -> ${a.status} Retry-After=${a.retryAfter} "${a.err}"\n200 + 9 -> ${b.status} Retry-After=${b.retryAfter} "${b.err}"\n200 + 17 -> ${c.status} Retry-After=${c.retryAfter} · rows=${n}`);
  await pause(false);
  check(a.status === 429 && a.retryAfter === '60' && /60/.test(a.err) && b.status === 429 && b.retryAfter === '120' && /120/.test(b.err) && c.status === 429 && c.retryAfter === '180' && n === 200,
    `${a.status}/${a.retryAfter} ${b.status}/${b.retryAfter} ${c.status}/${c.retryAfter} rows ${n}`);
  return `+8 429/60 · +9 429/120 · +17 429/180 · rows 200`;
});
add('TC-G6-3', 'G6: ค้าง 180 + ชุด 19 = 199 รับ · + 1 = 200 รับ · + 1 = 201 ปฏิเสธ', async (page, ctx) => {
  await pause(true);
  for (let b = 0; b < 6; b++) await apiSubmit('staff1', names(R.ok, 30, 'q' + b));
  await asUser(ctx, 'staff1');
  const a = await uiSubmit(page, names(R.ok, 19, 'r').map(n => file(n)));
  await page.goto(BASE + '/submit'); const b = await uiSubmit(page, [file(R.ok.replace(/(\.\w+)$/, '_s200$1'))]);
  await page.goto(BASE + '/submit'); const c = await uiSubmit(page, [file(R.ok.replace(/(\.\w+)$/, '_s201$1'))]);
  const n = (await apiRows()).length;
  await note(page, `180 + 19 = 199 -> ${a.status} · 199 + 1 = 200 -> ${b.status} · 200 + 1 -> ${c.status} Retry-After=${c.retryAfter} · rows=${n}`);
  await pause(false);
  check(a.status === 201 && b.status === 201 && c.status === 429 && n === 200, `${a.status} ${b.status} ${c.status} rows ${n}`);
  return `199 -> 201 · 200 -> 201 · 201 -> 429 · rows 200`;
});
add('TC-G8-2', 'G8: นับเหตุผลเป็น Unicode code point (อีโมจินอก BMP 9 ตัวปฏิเสธ · 10 ตัวรับ)', async (page, ctx) => {
  await apiSubmit('staff1', [R.warn]); await apiWaitFinal(1);
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/results');
  await page.click('[data-testid=override-open]'); await page.selectOption('[data-testid=override-status]', 'OK');
  const e9 = '\u{1F9EA}'.repeat(9), e10 = '\u{1F9EA}'.repeat(10);
  await page.fill('[data-testid=override-reason]', e9); await page.click('[data-testid=override-submit]');
  await page.waitForFunction(() => (document.querySelector('[data-testid=override-error]')?.textContent || '').trim().length > 0, null, { timeout: 8000 });
  const err = (await page.textContent('[data-testid=override-error]')).trim();
  await page.fill('[data-testid=override-reason]', e10); await page.click('[data-testid=override-submit]');
  const t0 = Date.now(); let r; while (Date.now() - t0 < 10000) { r = (await pageRows(page))[0]; if (r.status === 'OK') break; await sleep(500); }
  await note(page, `อีโมจิ 9 ตัว (9 code point · UTF-16 ${e9.length} หน่วย): "${err}" · 10 ตัว: data-status=${r.status} data-original-status=${r['original-status']}`);
  check(err && r.status === 'OK' && r['original-status'] === 'WARN', `err "${err}" ${r.status}`); return `9 code point ปฏิเสธ · 10 รับ`;
});
add('TC-G8-1', 'G8: staff ไม่มีปุ่มแก้ผล · เหตุผล 9 และ 9+ช่องว่างหัวท้ายปฏิเสธ · 10 และ 11 code point รับ สถานะเดิมยังอยู่', async (page, ctx) => {
  await apiSubmit('staff1', [R.warn, R.warn.replace(/(\.\w+)$/, '_b$1')]); await apiWaitFinal(2);
  await asUser(ctx, 'staff1'); await page.goto(BASE + '/results'); await sleep(800);
  const sBtn = await page.locator('[data-testid=override-open]').count();
  await note(page, `staff1: override-open = ${sBtn}`);
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/results');
  await page.click('[data-testid=override-open]'); await page.selectOption('[data-testid=override-status]', 'OK');
  await page.fill('[data-testid=override-reason]', '123456789'); await page.click('[data-testid=override-submit]');
  await page.waitForFunction(() => (document.querySelector('[data-testid=override-error]')?.textContent || '').trim().length > 0, null, { timeout: 8000 });
  const e9 = (await page.textContent('[data-testid=override-error]')).trim();
  await page.evaluate(() => { document.querySelector('[data-testid=override-error]').textContent = ''; });
  await page.fill('[data-testid=override-reason]', '   123456789   '); await page.click('[data-testid=override-submit]');
  await page.waitForFunction(() => (document.querySelector('[data-testid=override-error]')?.textContent || '').trim().length > 0, null, { timeout: 8000 });
  const e9s = (await page.textContent('[data-testid=override-error]')).trim();
  await page.fill('[data-testid=override-reason]', '1234567890'); await page.click('[data-testid=override-submit]');
  const waitOk = async (cnt) => { const t0 = Date.now(); let rs; while (Date.now() - t0 < 10000) { rs = await pageRows(page); if (rs.filter(x => x.status === 'OK').length >= cnt) break; await sleep(500); } return rs; };
  await waitOk(1);
  await page.click('[data-testid=result-row][data-status=WARN] [data-testid=override-open]'); await page.selectOption('[data-testid=override-status]', 'OK');
  await page.fill('[data-testid=override-reason]', '12345678901'); await page.click('[data-testid=override-submit]');
  const rs = await waitOk(2); const okRows = rs.filter(x => x.status === 'OK' && x['original-status'] === 'WARN').length;
  await note(page, `staff1 override-open=${sBtn} · 9 ตัว: "${e9}" · "   123456789   ": "${e9s}"\n10 ตัว และ 11 ตัว: แถว data-status=OK data-original-status=WARN = ${okRows}/2`);
  check(sBtn === 0 && e9 && e9s && okRows === 2, `staff btn ${sBtn} e9 "${e9}" e9s "${e9s}" ok rows ${okRows}`);
  return `9 และ 9+ช่องว่าง ปฏิเสธ · 10 และ 11 รับ · OK/WARN 2 แถว`;
});
async function reportCase(page, ctx, ok, warn, expRate, expAlert, extra = 0) {
  const nm = [...names(R.ok, ok, 'k'), ...names(R.warn, warn, 'w')];
  for (let i = 0; i < nm.length; i += 30) await apiSubmit('staff1', nm.slice(i, i + 30));
  if (extra) await apiSubmit('staff1', names(R.invalid, extra, 'i'));
  await apiWaitFinal(nm.length + extra);
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/report'); await sleep(800);
  const u1 = (await reportRows(page)).find(x => x.unit === 'U1');
  await note(page, `U1: OK ${ok} · WARN ${warn}${extra ? ' · INVALID ' + extra : ''} -> data-ok-rate=${u1['ok-rate']} data-alert=${u1.alert} (expect ${expRate}/${expAlert})`);
  check(u1['ok-rate'] === expRate && u1.alert === expAlert, `${u1['ok-rate']}/${u1.alert}`);
  return `ok-rate ${u1['ok-rate']} · ${u1.alert}`;
}
const G = T.report;   // edges of G10 for this problem (red when ok rate < G.thr)
const gt = (k, x) => `${x[0]} OK + ${x[1]} WARN${x[2] ? ' + ' + x[2] + ' INVALID' : ''} = ${x[3]} ${x[4] === 'red' ? 'แดง' : 'ไม่แดง'}`;
add('TC-G9-1', `G9 · G10: ${gt(0, G.g91)} (เกณฑ์ < ${G.thr} · ไม่นับ INVALID)`, (p, c) => reportCase(p, c, G.g91[0], G.g91[1], G.g91[3], G.g91[4], G.g91[2]));
add('TC-G10-1', `G10: ${gt(0, G.g101)}`, (p, c) => reportCase(p, c, G.g101[0], G.g101[1], G.g101[3], G.g101[4], G.g101[2]));
add('TC-G9-2', 'G9: อัตราปกติใช้สถานะหลังแก้ผล (1 OK + 1 WARN = 50.0 -> แก้ WARN เป็น OK = 100.0)', async (page, ctx) => {
  await apiSubmit('staff1', [R.ok, R.warn]); await apiWaitFinal(2);
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/report'); await sleep(600);
  const before = (await reportRows(page)).find(x => x.unit === 'U1')['ok-rate'];
  await note(page, `ก่อนแก้: U1 data-ok-rate=${before}`);
  await page.goto(BASE + '/results');
  const btn = page.locator(`[data-testid=result-row][data-status=WARN] [data-testid=override-open]`);
  await btn.first().click(); await page.selectOption('[data-testid=override-status]', 'OK');
  await page.fill('[data-testid=override-reason]', 'แก้หลังตรวจภาพซ้ำ'); await page.click('[data-testid=override-submit]'); await sleep(1200);
  await page.goto(BASE + '/report'); await sleep(600);
  const after = (await reportRows(page)).find(x => x.unit === 'U1')['ok-rate'];
  await note(page, `ก่อนแก้ ${before} -> หลังแก้ ${after}`);
  check(before === '50.0' && after === '100.0', `${before} -> ${after}`); return `${before} -> ${after}`;
});
async function twoUnits(page, ctx, u1, u2) {
  const mk = (spec, tag) => [...names(R.ok, spec.ok || 0, tag + 'k'), ...names(R.warn, spec.warn || 0, tag + 'w'), ...names(R.invalid, spec.invalid || 0, tag + 'i')];
  const a = mk(u1, 'a'), b = mk(u2, 'b');
  for (let i = 0; i < a.length; i += 30) await apiSubmit('staff1', a.slice(i, i + 30));
  for (let i = 0; i < b.length; i += 30) await apiSubmit('staff2', b.slice(i, i + 30));
  await apiWaitFinal(a.length + b.length);
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/report'); await sleep(800);
  const rr = await reportRows(page); const g = u => rr.find(x => x.unit === u);
  await note(page, `U1 ${JSON.stringify(u1)} -> ${g('U1')['ok-rate']} ${g('U1').alert} (expect ${u1.rate} ${u1.alert})\nU2 ${JSON.stringify(u2)} -> ${g('U2')['ok-rate']} ${g('U2').alert} (expect ${u2.rate} ${u2.alert})`);
  check(g('U1')['ok-rate'] === u1.rate && g('U1').alert === u1.alert && g('U2')['ok-rate'] === u2.rate && g('U2').alert === u2.alert,
    `U1 ${g('U1')['ok-rate']}/${g('U1').alert} U2 ${g('U2')['ok-rate']}/${g('U2').alert}`);
  return `U1 ${g('U1')['ok-rate']} ${g('U1').alert} · U2 ${g('U2')['ok-rate']} ${g('U2').alert}`;
}
add('TC-G9-3', 'G9: ปัดครึ่งขึ้น เศษต่ำกว่าครึ่ง 1/3 = 33.3 (U1) · สูงกว่าครึ่ง 2/3 = 66.7 (U2) ทั้งคู่แดง', (p, c) =>
  twoUnits(p, c, { ok: 1, warn: 2, rate: '33.3', alert: 'red' }, { ok: 2, warn: 1, rate: '66.7', alert: 'red' }));
add('TC-G9-4', 'G9: ครึ่งพอดี 1/16 = 6.3 (U1 แดง) · ตัวหาร 0 (U2 มีแต่ INVALID) = NA ไม่แดง', (p, c) =>
  twoUnits(p, c, { ok: 1, warn: 15, rate: '6.3', alert: 'red' }, { invalid: 1, rate: 'NA', alert: 'none' }));
add('TC-G10-2', `G10: ${gt(0, G.g102)}`, (p, c) => reportCase(p, c, G.g102[0], G.g102[1], G.g102[3], G.g102[4], G.g102[2]));
add('TC-G9-5', 'G9: วันของรายการตาม Asia/Bangkok (16:59:59Z -> วันเดิม · 17:00:00Z -> วันถัดไป) · unit test ของ lib/report.ts', async (page, ctx) => {
  let out = '';
  try { out = execFileSync(process.execPath, ['--experimental-strip-types', '--test', '--test-name-pattern=ขอบวัน', 'tests/rules.test.ts'],
    { cwd: path.join(HW, 'app', 'web'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { out = (e.stdout || '') + (e.stderr || ''); }
  const src = fs.readFileSync(path.join(HW, 'app', 'web', 'tests', 'rules.test.ts'), 'utf8').split('\n').filter(l => /bangkokDay\(/.test(l)).join('\n');
  const pass = /# pass [1-9]/.test(out) && /# fail 0/.test(out);
  await showText(page, 'TC-G9-5 · node --test tests/rules.test.ts (ขอบวัน Asia/Bangkok)', src + '\n\n' + out.split('\n').filter(l => /^(ok|not ok|# (tests|pass|fail))/.test(l)).join('\n'));
  check(pass, 'unit test ขอบวัน ไม่ผ่าน'); return 'unit test ขอบวัน Asia/Bangkok ผ่าน';
});
add('TC-G11-2', 'G11 · FR-14: เลือกวันที่อื่นใน report-date แล้ว CSV เป็นของวันที่เลือก', async (page, ctx) => {
  await apiSubmit('staff1', [R.ok, R.warn]); await apiWaitFinal(2);
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/report'); await sleep(500);
  const today = await page.inputValue('[data-testid=report-date]');
  const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); const y = d.toISOString().slice(0, 10);
  await page.fill('[data-testid=report-date]', y); await sleep(1500);
  const rows = await reportRows(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=report-export-csv]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^\uFEFF/, '').trim(); const lines = csv.split(/\r?\n/).slice(1);
  await showText(page, `TC-G11-2 · วันนี้ ${today} · เลือก ${y} · ${dl.suggestedFilename()}`, csv + `\n\nreport-row: ${rows.map(r => r.unit + ' total=' + r.total).join(' · ')}`);
  check(lines.length >= 1 && lines.every(l => l.startsWith(y + ',')) && rows.every(r => r.total === '0'), `csv ${csv.replace(/\n/g, ' | ')}`);
  return `CSV วันที่ ${y} · total 0 ทุกหน่วย`;
});
add('TC-G11-1', 'G11: CSV คอลัมน์ตามลำดับและตัวเลขตรงกับ report-row', async (page, ctx) => {
  await apiSubmit('staff1', [R.ok, R.warn, R.alert]); await apiSubmit('staff2', [R.ok]); await apiWaitFinal(4);
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/report'); await sleep(600);
  const rows = await reportRows(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=report-export-csv]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^\uFEFF/, '').trim();
  const [head, ...lines] = csv.split(/\r?\n/);
  const want = 'date,unit,total,ok,warn,alert,invalid,error,ok_rate';
  const mism = [];
  for (const l of lines) { const v = l.split(','); const r = rows.find(x => x.unit === v[1]);
    if (!r || r.total !== v[2] || r['n-ok'] !== v[3] || r['n-warn'] !== v[4] || r['n-alert'] !== v[5] || r['n-invalid'] !== v[6] || r['n-error'] !== v[7] || r['ok-rate'] !== v[8]) mism.push(l); }
  await showText(page, 'TC-G11-1 · ' + dl.suggestedFilename(), csv + `\n\nheader ตรง: ${head === want} · แถวที่ไม่ตรง report-row: ${mism.length}`);
  check(head === want && lines.length === rows.length && mism.length === 0, `head "${head}" lines ${lines.length} rows ${rows.length} mism ${mism.length}`);
  return `header ตรง · ${lines.length} แถวตรง report-row`;
});
add('TC-G12-1', 'G12: staff2 เห็นเฉพาะ U2 และเปิดภาพของ U1 ไม่ได้', async (page, ctx) => {
  await apiSubmit('staff1', [R.ok, R.warn]); await apiSubmit('staff2', [R.alert]); await apiWaitFinal(3);
  const u1 = (await apiRows()).find(x => x.unit === 'U1');
  const u1id = u1.id;
  await asUser(ctx, 'staff2'); await page.goto(BASE + '/results'); await sleep(800);
  const rs = await pageRows(page); const img = await page.request.get(`${BASE}/api/items/${u1id}/image`);
  await note(page, `staff2: rows=${rs.length} units=${[...new Set(rs.map(x => x.unit))]} · ภาพของ U1 -> ${img.status()}`);
  check(rs.length === 1 && rs.every(x => x.unit === 'U2') && img.status() === 403, `rows ${rs.length} img ${img.status()}`);
  return `rows 1 (U2) · image U1 403`;
});
add('TC-G12-2', 'G12: สิทธิ์ตามบทบาท (staff /telemetry · admin /submit /results · admin แก้ผล · reviewer /submit)', async (page, ctx) => {
  await apiSubmit('staff1', [R.warn]); await apiWaitFinal(1); const id = (await apiRows())[0].id;
  const out = [];
  const tryPage = async (u, p) => { await asUser(ctx, u); await page.goto(BASE + p); const at = new URL(page.url()).pathname; out.push(`${u} ${p} -> ${at}`); await note(page, out.join('\n')); return at !== p; };
  const ok = [await tryPage('staff1', '/telemetry'), await tryPage('admin1', '/submit'), await tryPage('admin1', '/results'), await tryPage('reviewer1', '/submit')];
  await asUser(ctx, 'admin1');
  const ov = await page.request.post(`${BASE}/api/items/${id}/override`, { data: { to_status: 'OK', reason: 'ผู้ดูแลระบบลองแก้ผล' } });
  out.push(`admin1 POST override -> ${ov.status()}`); await note(page, out.join('\n'));
  check(ok.every(Boolean) && ov.status() === 403, out.join(' · ')); return out.join(' · ');
});
add('TC-TEL-1', 'ส่ง 30 รายการ: /telemetry มี upstream 2 แถว data-count > 0 · nginx_access.log มี 2 upstream', async (page, ctx) => {
  const logf = path.join(LOGDIR, 'nginx_access.log'); const off = fs.existsSync(logf) ? fs.statSync(logf).size : 0;
  await asUser(ctx, 'staff1'); await uiSubmit(page, names(R.ok, 30, 't').map(n => file(n)));
  await apiWaitFinal(30); await asUser(ctx, 'admin1'); await page.goto(BASE + '/telemetry'); await sleep(800);
  const ups = await page.$$eval('[data-testid=upstream-row]', els => els.map(e => `${e.dataset.upstream} state=${e.dataset.state} count=${e.dataset.count}`));
  let inLog = [];
  if (fs.existsSync(logf)) { const fd = fs.openSync(logf, 'r'); const buf = Buffer.alloc(fs.statSync(logf).size - off); fs.readSync(fd, buf, 0, buf.length, off); fs.closeSync(fd);
    inLog = [...new Set(buf.toString().split('\n').filter(Boolean).map(l => l.split('|')[2]))]; }
  await note(page, `upstream-row: ${ups.join(' · ')}\nnginx_access.log (บรรทัดใหม่) upstream: ${inLog.join(' , ')}`);
  const counts = ups.map(s => +s.split('count=')[1]);
  check(ups.length === 2 && counts.every(c => c > 0) && inLog.filter(Boolean).length >= 2, `${ups.join(' · ')} log ${inLog}`);
  return `${ups.join(' · ')} · log ${inLog.join(',')}`;
});
add('TC-FO-1', 'หยุด mock-ai-1 รอ 10 วินาที ส่ง 20 รายการ ได้สถานะสุดท้ายที่ไม่ใช่ ERROR ครบ 20', async (page, ctx) => {
  await asUser(ctx, 'staff1');
  try {
    const s = await uiSubmit(page, names(R.ok, 20, 'f').map(n => file(n)));
    check(s.status === 201, `submit ${s.status}`);
    await asUser(ctx, 'reviewer1'); const rs = await waitRows(page, 20, 60000);
    const err = rs.filter(x => x.status === 'ERROR').length;
    await asUser(ctx, 'admin1'); await page.goto(BASE + '/telemetry'); await sleep(600);
    const ups = await page.$$eval('[data-testid=upstream-row]', els => els.map(e => `${e.dataset.upstream} ${e.dataset.state} ${e.dataset.count}`));
    await note(page, `mock-ai-1 หยุดอยู่ · 20 รายการ ERROR=${err} · upstream: ${ups.join(' · ')}`);
    check(rs.length === 20 && err === 0, `rows ${rs.length} ERROR ${err}`); return `20 final · ERROR 0 · ${ups.join(' · ')}`;
  } finally { compose('start', 'mock-ai-1'); await sleep(3000); }
}, true);
add('TC-STAMP-1', 'build-stamp ท้ายทุกหน้า: STUDENT_TAG · mock · commit · เวลา UTC', async (page, ctx) => {
  const seen = [];
  for (const [u, p] of [[null, '/login'], ['staff1', '/submit'], ['reviewer1', '/results'], ['reviewer1', '/report'], ['admin1', '/telemetry']]) {
    if (u) await asUser(ctx, u); else await ctx.clearCookies();
    await page.goto(BASE + p); const s = (await page.textContent('[data-testid=build-stamp]')).trim();
    seen.push(`${p}: ${s}`); await note(page, seen.join('\n'));
    check(s.includes(T.tag) && /mock/.test(s) && /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/.test(s) && s.includes(process.env.COMMIT || ''), `${p} stamp "${s}"`);
  }
  return seen.length + ' หน้ามี build-stamp ครบ';
});
add('TC-API-1', '/api/health 200 {"status":"ok"} · API ทดสอบต้องมี X-Test-Key', async (page, ctx) => {
  const h = await page.request.get(BASE + '/api/health'); const hb = await h.text();
  const n1 = await page.request.post(BASE + '/api/test/reset'); const n2 = await page.request.post(BASE + '/api/test/reset', { headers: { 'X-Test-Key': 'wrong' } });
  const y = await page.request.post(BASE + '/api/test/reset', { headers: { 'X-Test-Key': TEST_KEY } });
  await showText(page, 'TC-API-1', `GET /api/health -> ${h.status()} ${hb}\nPOST /api/test/reset (ไม่มี key) -> ${n1.status()}\nPOST /api/test/reset (key ผิด) -> ${n2.status()}\nPOST /api/test/reset (key ถูก) -> ${y.status()}`);
  check(h.status() === 200 && JSON.parse(hb).status === 'ok' && n1.status() >= 400 && n2.status() >= 400 && y.status() === 200, `${h.status()} ${n1.status()} ${n2.status()} ${y.status()}`);
  return `health 200 · reset no key ${n1.status()} · wrong ${n2.status()} · ok ${y.status()}`;
});
add('TC-SEC-1', 'NGINX: ไม่มี key / key ผิด ได้ 401 · key ถูกได้ 200 พร้อม X-Request-Id และ X-Upstream', async (page, ctx) => {
  const req = (key) => page.request.fetch(NGINX + T.nginx.path, { method: 'POST', headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}), ...T.nginx.headers }, data: T.nginx.bodyKind === 'jpeg' ? jpg() : JSON.stringify(T.nginx.body) });
  const a = await req(null), b = await req('wrong-key'), c = await req('mock-api-key');
  const rid = c.headers()['x-request-id'] || '', up = c.headers()['x-upstream'] || '';
  await showText(page, 'TC-SEC-1', `ไม่มี key -> ${a.status()}\nkey ผิด -> ${b.status()}\nkey โหมดจำลอง -> ${c.status()} X-Request-Id=${rid} X-Upstream=${up}`);
  check(a.status() === 401 && b.status() === 401 && c.status() === 200 && /^[0-9a-f]{32}$/.test(rid) && /:\d+$/.test(up), `${a.status()} ${b.status()} ${c.status()} ${rid} ${up}`);
  return `401 · 401 · 200 rid ${rid}`;
});
add('TC-RES-1', '/results แสดง 300 รายการในหน้าเดียว รายการใหม่อยู่บน', async (page, ctx) => {
  for (let b = 0; b < 10; b++) { await apiSubmit('staff1', names(R.ok, 30, 'p' + b)); await apiWaitFinal((b + 1) * 30, 60000); }  // stay under the G6 cap of 200
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/results'); await sleep(800);
  const rs = await pageRows(page); await page.mouse.wheel(0, 40000); await sleep(800);
  await note(page, `result-row=${rs.length} · แถวบนสุด=${rs[0].item} · แถวล่างสุด=${rs[rs.length - 1].item}`);
  check(rs.length === 300 && /_p9/.test(rs[0].item) && /_p0/.test(rs[rs.length - 1].item), `rows ${rs.length} top ${rs[0].item}`);
  return `300 rows · top ${rs[0].item}`;
});
add('TC-HIST-1', 'เก็บผลดิบ สถานะเดิม และประวัติการแก้ (หน้ารายละเอียดของรายการ)', async (page, ctx) => {
  await apiSubmit('staff1', [R.warn]); await apiWaitFinal(1);
  await asUser(ctx, 'reviewer1'); await page.goto(BASE + '/results');
  await page.click('[data-testid=override-open]'); await page.selectOption('[data-testid=override-status]', 'OK');
  await page.fill('[data-testid=override-reason]', 'ประวัติ: ตรวจภาพซ้ำแล้ว'); await page.click('[data-testid=override-submit]'); await sleep(1200);
  const href = await page.$eval('[data-testid=result-row] a[href^="/results/"]', a => a.getAttribute('href')).catch(() => null);
  check(href, 'no link to item detail in result-row');
  await page.goto(BASE + href); await sleep(800); const body = await page.textContent('body');
  const img = await page.request.get(`${BASE}/api/items/${href.split('/').pop()}/image`);
  const hasRaw = T.rawMarker.some(m => body.includes(m)), hasHist = body.includes('ประวัติ: ตรวจภาพซ้ำแล้ว') && body.includes('reviewer1'), hasOrig = body.includes('WARN');
  await note(page, `หน้า ${href}: ผลดิบ (${T.rawMarker.join('/')})=${hasRaw} · สถานะเดิม WARN=${hasOrig} · ประวัติ (เหตุผล+ผู้แก้)=${hasHist} · ภาพต้นฉบับ ${img.status()} ${img.headers()['content-type']}`);
  check(hasRaw && hasHist && hasOrig && img.status() === 200 && /^image\//.test(img.headers()['content-type'] || ''), `raw ${hasRaw} hist ${hasHist} orig ${hasOrig} img ${img.status()}`);
  return `raw · original WARN · history · image ${img.status()}`;
});

// ---------------------------------------------------------------- run
function gifOf(webm, gif, seconds) {
  const speed = seconds > 19.5 ? `setpts=PTS*${(19.5 / seconds).toFixed(4)},` : '';
  for (const colors of [128, 64, 32]) {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf',
      `${speed}fps=10,scale=960:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=${colors}:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, '-t', '20', gif]);
    if (fs.statSync(gif).size <= 3 * 1024 * 1024) break;
  }
  return fs.statSync(gif).size;
}
(async () => {
  const only = process.argv.slice(2);
  fs.mkdirSync(OUT, { recursive: true }); if (!NOGIF) fs.mkdirSync(GIF_DIR, { recursive: true });
  const resFile = path.join(OUT, 'results.json');
  const results = fs.existsSync(resFile) && only.length ? JSON.parse(fs.readFileSync(resFile, 'utf8')) : {};
  const browser = await chromium.launch();
  for (const tc of TC) {
    if (only.length && !only.includes(tc.id)) continue;
    const vdir = path.join(OUT, 'video', tc.id); fs.rmSync(vdir, { recursive: true, force: true });
    let res = 'PASS', detail = '', t0;
    try {
      await reset(); for (const k in jar) delete jar[k];
      if (tc.id === 'TC-FO-1') { compose('stop', 'mock-ai-1'); await sleep(10000); }
      const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, acceptDownloads: true,
        ...(NOGIF ? {} : { recordVideo: { dir: vdir, size: { width: VW, height: VH } } }) });
      await ctx.addInitScript(([id, title]) => {
        const mk = () => { if (document.getElementById('__tc')) return; const d = document.createElement('div'); d.id = '__tc';
          d.style.cssText = 'position:fixed;right:6px;top:6px;z-index:2147483647;background:#0b3d91;color:#fff;font:12px monospace;padding:4px 8px;border-radius:4px;max-width:560px';
          document.body.appendChild(d); const tick = () => { d.textContent = id + ' · ' + title + ' · ' + new Date().toISOString().slice(11, 19) + 'Z'; }; tick(); setInterval(tick, 500); };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mk); else mk();
      }, [tc.id, tc.title.slice(0, 70)]);
      const page = await ctx.newPage(); t0 = Date.now();
      try { detail = await tc.fn(page, ctx); } catch (e) { res = 'FAIL'; detail = (e instanceof Fail ? '' : 'SCRIPT: ') + e.message.split('\n')[0]; await note(page, 'FAIL: ' + detail); }
      const secs = (Date.now() - t0) / 1000; const video = page.video(); await ctx.close();
      let gif = null, bytes = 0;
      if (!NOGIF && video) { gif = path.join(GIF_DIR, `${tc.id}.gif`); bytes = gifOf(await video.path(), gif, secs); gif = path.relative(HW, gif);
        if (bytes > 3 * 1024 * 1024) { res = 'FAIL'; detail = `SCRIPT: GIF ${bytes} B เกิน 3 MB · ` + detail; } }
      results[tc.id] = { id: tc.id, title: tc.title, result: res, detail, seconds: +secs.toFixed(1), gif, gif_bytes: bytes, at_utc: new Date().toISOString() };
    } catch (e) { results[tc.id] = { id: tc.id, title: tc.title, result: 'FAIL', detail: 'SETUP: ' + e.message.split('\n')[0], seconds: 0, gif: null, at_utc: new Date().toISOString() }; }
    fs.rmSync(vdir, { recursive: true, force: true });
    const r = results[tc.id]; console.log(`${r.result.padEnd(4)} ${tc.id.padEnd(11)} ${r.seconds}s ${r.detail}`);
    fs.writeFileSync(resFile, JSON.stringify(results, null, 1));
  }
  await browser.close();
  const all = Object.values(results); console.log(`\n${all.filter(r => r.result === 'PASS').length}/${all.length} PASS`);
})();
