#!/usr/bin/env node
// GPU scenes through the web (web in GPU mode on our machine, http://127.0.0.1:3430):
//   node e2e.mjs e2e      --items DIR --ids id1,id2,...  -> gpu-e2e.gif + E2E.md (10 items of ORDER via /submit)
//   node e2e.mjs telemetry --seconds 20 --name gpu-load  -> /telemetry recorded for N seconds -> <name>.gif
// GIF: 10 fps · 960 px wide · <= 20 s · <= 3 MB (ffmpeg). build-stamp is kept in view at the bottom of every scene.
// Test accounts: staff1 (submit) / admin1 (telemetry) (password Hw-test-pass, the test value from the assignment, not a real secret).
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i > 0 ? argv[i + 1] : d; };
const BASE = opt('base', 'http://127.0.0.1:3430');
const OUT = resolve(opt('out', '.'));
const TAG = opt('tag', 'hw-31a-xg9wnl');
mkdirSync(OUT, { recursive: true });
const vdir = join(OUT, '.video'); mkdirSync(vdir, { recursive: true });

function toGif(webm, gif, startS = 0, durS = 20) {
  const pal = gif + '.png';
  const common = ['-ss', String(startS), '-t', String(durS), '-i', webm];
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...common, '-vf', 'fps=10,scale=960:-1:flags=lanczos,palettegen=max_colors=96', pal]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...common, '-i', pal, '-lavfi',
    'fps=10,scale=960:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4', gif]);
  console.log(gif, statSync(gif).size, 'bytes');
}

async function login(page, user) {
  await page.goto(BASE + '/login');
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill('Hw-test-pass');
  await page.getByTestId('login-submit').click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'));
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: vdir, size: { width: 1280, height: 800 } } });
const page = await ctx.newPage();
const t0 = Date.now();

if (cmd === 'e2e') {
  const ids = opt('ids').split(',');
  const dir = resolve(opt('items'));
  const files = ids.map(i => join(dir, readdirSync(dir).find(f => f.startsWith(i + '.')) || i));
  await login(page, 'staff1');
  await page.goto(BASE + '/submit');
  await page.getByTestId('submit-files').setInputFiles(files);
  await page.getByTestId('submit-send').click();
  await page.waitForTimeout(1500);
  await page.goto(BASE + '/results');
  const deadline = Date.now() + 120000;
  let rows = [];
  while (Date.now() < deadline) {
    await page.reload();
    rows = await page.getByTestId('result-row').evaluateAll(els => els.map(e => ({
      item: e.dataset.item, status: e.dataset.status, upstream: e.dataset.upstream, rid: e.dataset.requestId, attempts: e.dataset.attempts })));
    const mine = rows.filter(r => ids.some(i => (r.item || '').startsWith(i)));
    if (mine.length >= ids.length && mine.every(r => r.status && !['QUEUED', 'PROCESSING'].includes(r.status))) { rows = mine; break; }
    await page.waitForTimeout(1500);
  }
  await page.getByTestId('build-stamp').scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500);
  await login(page, 'admin1').catch(() => {});      // only admin1 may open /telemetry (G12)
  await page.goto(BASE + '/telemetry');
  await page.getByTestId('build-stamp').scrollIntoViewIfNeeded();
  await page.waitForTimeout(3000);
  const stamp = await page.getByTestId('build-stamp').innerText();
  const order = ids.map(i => rows.find(r => (r.item || '').startsWith(i)) || { item: i });
  const md = ['# E2E · C1 (' + TAG + ')', '',
    `ส่ง 10 รายการแรกของ ORDER ผ่านหน้า /submit ของเว็บโหมด GPU · ${new Date(t0).toISOString()}`, '',
    '`build-stamp`: ' + stamp.replace(/\s+/g, ' ').trim(), '',
    '| # | id | request_id | x_upstream | สถานะ | attempts |', '|---|---|---|---|---|---|',
    ...order.map((r, k) => `| ${k + 1} | ${ids[k]} | ${r.rid || '-'} | ${r.upstream || '-'} | ${r.status || '-'} | ${r.attempts || '-'} |`), ''];
  writeFileSync(join(OUT, 'E2E.md'), md.join('\n'));
  console.log(md.join('\n'));
} else if (cmd === 'telemetry') {
  const secs = Number(opt('seconds', '20'));
  const end = Date.now() + secs * 1000;
  // telemetry counts only jobs that go through the web: a second (unrecorded) context submits 10 images every 4 s
  let feeder = Promise.resolve();
  if (opt('items')) {
    const dir = resolve(opt('items'));
    const all = readdirSync(dir).filter(f => /\.(jpe?g|png)$/i.test(f)).map(f => join(dir, f));
    const fctx = await browser.newContext();
    const fp = await fctx.newPage();
    await login(fp, 'staff1');
    feeder = (async () => {
      for (let k = 0; Date.now() < end; k++) {
        await fp.goto(BASE + '/submit');
        await fp.getByTestId('submit-files').setInputFiles(Array.from({ length: 10 }, (_, j) => all[(k * 10 + j) % all.length]));
        await fp.getByTestId('submit-send').click();
        await fp.waitForTimeout(4000);
      }
      await fctx.close();
    })().catch(e => console.error('feeder:', e.message));
  }
  await login(page, 'admin1');
  await page.goto(BASE + '/telemetry');
  while (Date.now() < end) { await page.waitForTimeout(2000); await page.reload(); await page.getByTestId('build-stamp').scrollIntoViewIfNeeded(); }
  await feeder;
} else { console.log('usage: e2e | telemetry'); process.exit(2); }

const video = page.video();
await ctx.close(); await browser.close();
const webm = await video.path();
const name = cmd === 'e2e' ? 'gpu-e2e' : opt('name', 'gpu-load');
const total = (Date.now() - t0) / 1000;
toGif(webm, join(OUT, name + '.gif'), Math.max(0, total - 20), 20);
renameSync(webm, join(OUT, name + '.webm'));
