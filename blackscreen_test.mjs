// Black-screen regression test (node blackscreen_test.mjs [root] [outDir] [live,cine]): phone viewport, context loss/restore, loss without restore (hot swap),
// rotation/resize storm, fullscreen toggles, cinema video stall. Fails if any shot is black.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, statSync, mkdirSync, writeFileSync, createReadStream } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] || '.');
const out = resolve(process.argv[3] || '.dbg/black');
mkdirSync(out, { recursive: true });
const server = createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  if (p === '/') p = '/index.html';
  const f = root + p;
  let st; try { st = statSync(f); } catch (e) { res.writeHead(404); res.end(); return; }
  const type = p.endsWith('.html') ? 'text/html' : p.endsWith('.mp4') ? 'video/mp4' : 'application/octet-stream';
  const range = req.headers.range;
  if (process.env.XORIGIN && p.endsWith('.mp4') && !req.headers.host.startsWith('127.')) { res.writeHead(301, { location: `http://127.0.0.1:${port}${p}` }); res.end(); return; }
  const xo = process.env.XORIGIN && p.endsWith('.mp4');   // mimic raw.githubusercontent.com: other origin, octet-stream, nosniff, ACAO *
  const hdr = xo ? { 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' } : {};
  const ctype = xo ? 'application/octet-stream' : type;
  if (range) {
    const [a, b] = range.replace('bytes=', '').split('-');
    const s = +a, e = b ? +b : st.size - 1;
    res.writeHead(206, { ...hdr, 'content-type': ctype, 'accept-ranges': 'bytes', 'content-range': `bytes ${s}-${e}/${st.size}`, 'content-length': e - s + 1 });
    createReadStream(f, { start: s, end: e }).pipe(res);
  } else { res.writeHead(200, { ...hdr, 'content-type': ctype, 'accept-ranges': 'bytes', 'content-length': st.size }); createReadStream(f).pipe(res); }
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const meter = await (await browser.newContext()).newPage();
async function lum(buf) {
  return meter.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = 96; c.height = Math.round(96 * img.height / img.width);
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data; let s = 0, s2 = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; s += y; s2 += y * y; n++; }
    const m = s / n; return { mean: +m.toFixed(1), sd: +Math.sqrt(s2 / n - m * m).toFixed(1) };
  }, buf.toString('base64'));
}
const results = [];
let failed = false;
async function shot(page, name, note = '') {
  const buf = await page.screenshot();
  writeFileSync(`${out}/${name}.png`, buf);
  const l = await lum(buf);
  const gpu = await page.evaluate(() => window.__gpu && window.__gpu()).catch(() => null);
  const cine = await page.evaluate(() => { const c = window.__cine && window.__cine(); return c && { on: c.on, cur: c.cur, broken: c.broken }; }).catch(() => null);
  const ok = l.mean > 25 && l.sd > 8;   // a real image: bright enough and with structure (not a flat black/grey sheet)
  if (!ok) failed = true;
  const line = `${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(22)} mean ${String(l.mean).padStart(5)} sd ${String(l.sd).padStart(5)}  gpu ${JSON.stringify(gpu && { lost: gpu.lost, swaps: gpu.swaps, canvas: gpu.canvasVisible })} cine ${JSON.stringify(cine)} ${note}`;
  console.log(line); results.push(line);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(hash, vp) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log('[pageerror]', e.message); failed = true; });
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text()); });
  await page.goto(`http://localhost:${port}/${hash}`);
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000 });
  await page.evaluate(() => document.getElementById('intro').click());
  await page.waitForFunction(() => !document.getElementById('intro'), null, { timeout: 15000 }).catch(() => console.log('  (intro still up)'));
  return page;
}

const PORTRAIT = { width: 390, height: 844 }, LAND = { width: 844, height: 390 };
const only = process.argv[4] ? process.argv[4].split(',') : null;
const want = (k) => !only || only.includes(k);

if (want('live')) {
  const page = await open('#live', PORTRAIT);
  await wait(3000); await shot(page, '01_live_portrait');
  // fullscreen toggle twice (the reported trigger)
  await page.evaluate(() => document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}));
  await wait(1500); await shot(page, '02_fullscreen');
  await page.evaluate(() => document.exitFullscreen && document.exitFullscreen().catch(() => {}));
  await wait(1500); await shot(page, '03_fullscreen_exit');
  // 1) context lost, browser restores it
  await page.evaluate(() => window.__loseContext());
  await wait(600); await shot(page, '04_lost_fallback', '(native loop / hint while lost)');
  await page.evaluate(() => window.__restoreContext());
  await wait(4000); await shot(page, '05_restored');
  // 2) context lost and never restored -> hot swap after 2.5 s
  await page.evaluate(() => window.__loseContext());
  await wait(800); await shot(page, '06_lost_norestore');
  await page.waitForFunction(() => window.__gpu().swaps >= 1 && !window.__gpu().lost, null, { timeout: 30000 }).catch(() => console.log('  (no hot swap?)'));
  await wait(3000); await shot(page, '07_hotswapped');
  // 3) rotation / resize storm (URL bar show/hide, fullscreen, rotation all at once)
  for (let i = 0; i < 14; i++) { await page.setViewportSize(i % 2 ? LAND : { width: 390, height: 844 - (i % 3) * 60 }); await wait(40 + (i % 4) * 30); }
  await page.setViewportSize(LAND);
  await wait(3500); await shot(page, '08_storm_landscape');
  await page.setViewportSize(PORTRAIT);
  await wait(3500); await shot(page, '09_back_portrait');
  // 4) loss during rotation
  await page.evaluate(() => window.__loseContext());
  await page.setViewportSize(LAND); await wait(400);
  await shot(page, '10_lost_rotating');
  await page.evaluate(() => window.__restoreContext());
  await wait(4000); await shot(page, '11_restored_landscape');
  await page.context().close();
}

if (want('cine')) {
  const page = await open('#cinema', PORTRAIT);
  await page.waitForFunction(() => window.__cine().on, null, { timeout: 60000 }).catch(() => console.log('  (cinema never started)'));
  await wait(1500); await shot(page, '12_cinema');
  // a browser that pauses the video and refuses to resume it (power saver, decoder reclaimed)
  await page.evaluate(() => {
    HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException('blocked', 'NotAllowedError')); };
    for (const v of document.querySelectorAll('video')) v.pause();
  });
  for (let i = 0; i < 10; i++) { await wait(250); console.log('   t+' + (i + 1) * 250, JSON.stringify(await page.evaluate(() => { const c = window.__cine(); return { on: c.on, cur: c.cur, cool: c.cool, t: +c.curTime.toFixed(2) }; }))); }
  await shot(page, '13_cinema_stalled', '(must fall back to live)');
  const t1 = await page.evaluate(() => window.__cine().curTime); await wait(1000); const t2 = await page.evaluate(() => window.__cine().curTime);
  for (let i = 0; i < 6; i++) { await wait(1000); console.log('   later', JSON.stringify(await page.evaluate(() => { const c = window.__cine(); return { on: c.on, cur: c.cur, cool: c.cool, t: +c.curTime.toFixed(2) }; }))); }
  console.log('   live clock advancing after stall:', (t2 - t1).toFixed(2), 's per 1 s');
  if (!(t2 - t1 > 0.5)) failed = true;
  await page.context().close();
}
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
writeFileSync(`${out}/results.txt`, results.join('\n') + '\n' + (failed ? 'FAIL' : 'PASS') + '\n');
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
