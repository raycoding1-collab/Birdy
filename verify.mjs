// Visual verification: renders deterministic frames in headless Chromium via window.renderAt(t)
// usage: node verify.mjs [outDir] [--only name1,name2] [--w 1920 --h 1080]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const outDir = resolve(args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a)) || 'verify_frames');
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const only = opt('only', null)?.split(',');
const W = +opt('w', 1920), H = +opt('h', 1080);
mkdirSync(outDir, { recursive: true });

export const VIEWS = [
  { name: '1_side_hero', t: 1.25, preset: 'side' },
  { name: '2_side_lamppost', t: 'lamp', preset: 'side' },
  { name: '3_closeup_head_grip', t: 2.6, view: { pos: [-2.45, 1.52, 2.15], target: [-0.1, 1.3, 0.05], focusPoint: [-0.15, 1.6, -0.02], focal: 58, fstop: 4.0 } },
  { name: '4_feet_pedals_contact', t: 3.3, view: { pos: [0.05, 0.26, 2.3], target: [0.1, 0.24, 0], focusPoint: [0.08, 0.2, 0.17], focal: 55, fstop: 4.0 } },
  { name: '5_wide_storefront_dof', t: 6.0, view: { pos: [-7.5, 1.6, 6.8], target: [0.6, 1.5, -3.2], focusPoint: [0, 1.1, 0], focal: 40, fstop: 2.2 } },
  { name: '6_hero34', t: 4.2, preset: 'hero' },
  { name: '7_closeup_preset', t: 8.3, preset: 'close' },
  { name: '8_swallows_side', t: 5.18, preset: 'side' },
  { name: '9_swallows_debug', t: 5.05, view: { pos: [3.2, 1.7, 1.2], target: [1.2, 2.05, -3.4], focusPoint: [1.5, 2.0, -3.4], focal: 50, fstop: 8 } },
];

const server = createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/' || p === '/index.html') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(readFileSync('index.html')); }
  else { res.writeHead(404); res.end(); }
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const t0 = Date.now();
await page.goto(`http://localhost:${port}/?capture=1`);
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000 });
const err = await page.evaluate(() => window.__error);
if (err) { console.error('PAGE ERROR', err); }
console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
// find a time where a lamp post is centred in the side view
for (const v of VIEWS) {
  if (only && !only.includes(v.name)) continue;
  let t = v.t;
  if (t === 'lamp') t = await page.evaluate(() => {
    // lamp world x = envOffset + k*36 + lampX; camera x ~ -0.42 -> choose t with a lamp at x ~ -0.2 (in front of the bike)
    const T = 36, S = 3;
    for (let f = 0; f < 720; f++) { const tt = f / 60; const off = ((S * tt) % T) - T; for (const lx of [5, 17, 29]) for (let k = -2; k <= 2; k++) { const x = off + k * T + lx; if (Math.abs(x - -0.75) < 0.026) return tt; } }
    return 2.0;
  });
  const s = Date.now();
  await page.evaluate(({ t, v }) => window.renderAt(t, v.view ? { view: v.view } : { preset: v.preset }), { t, v });
  const rt = Date.now() - s;
  console.log(`${v.name}  t=${(+t).toFixed(3)}  render ${rt} ms`);
  await page.screenshot({ path: `${outDir}/${v.name}.png` });
}
if (logs.length) console.log(logs.slice(0, 40).join('\n'));
await browser.close();
server.close();
