// Offline master render: steps the scene deterministically through window.renderAt(t) in headless
// Chromium (Playwright), saves every frame losslessly, then encodes with ffmpeg (libx264 CRF 15, 60 fps)
// and muxes the procedurally synthesised 12 s soundscape. Resumable (existing frames are skipped).
//
//   node render_video.mjs                       # 720 frames, 1920x1080, 2-subframe 180° shutter
//   node render_video.mjs --subframes 3 --out my.mp4
//   node render_video.mjs --frames 120 --start 0 --no-encode
//   node render_video.mjs --encode-only          # re-encode existing frames
//
// Flags: --width --height --frames --start --subframes --shutter (0..1 of a frame) --crf --preset
//        --out --frames-dir --gpu (use the host GPU instead of SwiftShader) --keep-frames
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const has = (k) => args.includes('--' + k);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const ASPECT = opt('aspect', 'landscape');
const W = +opt('width', ASPECT === 'portrait' ? 1080 : 1920), H = +opt('height', ASPECT === 'portrait' ? 1920 : 1080);
const CLEAN = opt('clean-dir', null) ? resolve(dirname(fileURLToPath(import.meta.url)), opt('clean-dir')) : null; // also save grain-free frames
const GRAIN = !has('no-grain');
const FPS = 60, LOOP = 12;
const TOTAL = +opt('frames', LOOP * FPS), START = +opt('start', 0);
const SUB = +opt('subframes', 2), SHUTTER = +opt('shutter', 0.5);
const CRF = opt('crf', '15'), PRESET = opt('preset', 'slow');
const OUT = resolve(here, opt('out', 'pelican_bicycle_60fps.mp4'));
const FRAMES = resolve(here, opt('frames-dir', 'frames'));
const pad = (n) => String(n).padStart(4, '0');

async function loadPlaywright() {
  try { return await import('playwright'); } catch (e) { /* fall through to global install */ }
  const req = createRequire(import.meta.url);
  for (const p of [process.env.PLAYWRIGHT_PATH, '/opt/node22/lib/node_modules/playwright', '/usr/local/lib/node_modules/playwright', '/usr/lib/node_modules/playwright'].filter(Boolean)) {
    try { return req(p); } catch (e) { /* next */ }
  }
  throw new Error('playwright not found: npm i -D playwright');
}

async function renderFrames() {
  mkdirSync(FRAMES, { recursive: true });
  if (CLEAN) mkdirSync(CLEAN, { recursive: true });
  const { chromium } = await loadPlaywright();
  const html = readFileSync(resolve(here, 'index.html'));
  const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); }).listen(0);
  const port = server.address().port;
  const launchArgs = has('gpu') ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=default'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  const browser = await chromium.launch({ args: launchArgs });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(`http://localhost:${port}/?capture=1`);
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 900000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  // soundscape (seamless 12 s loop) for muxing
  const wav = await page.evaluate(() => window.renderAudioWav());
  writeFileSync(resolve(FRAMES, 'audio.wav'), Buffer.from(wav, 'base64'));
  const t0 = Date.now(); let done = 0;
  for (let f = START; f < START + TOTAL; f++) {
    const file = resolve(FRAMES, `f_${pad(f)}.png`);
    const cfile = CLEAN ? resolve(CLEAN, `f_${pad(f)}.png`) : null;
    const ok = (p) => !p || (existsSync(p) && statSync(p).size > 1000);
    if (ok(file) && ok(cfile)) continue;
    const t = f / FPS; // exact frame-locked time: frame f of 720 -> t in [0, 12)
    await page.evaluate(({ t, s, sh, g }) => window.renderAt(t, { preset: 'side', subframes: s, shutter: sh, grain: g }), { t, s: SUB, sh: SHUTTER, g: GRAIN });
    await page.screenshot({ path: file, type: 'png' });
    if (cfile) { await page.evaluate(() => window.regrade({ grain: false })); await page.screenshot({ path: cfile, type: 'png' }); }
    done++;
    const el = (Date.now() - t0) / 1000, per = el / done, left = (START + TOTAL - f - 1) * per;
    if (done % 5 === 0 || f === START + TOTAL - 1) console.log(`frame ${f + 1}/${START + TOTAL}  ${per.toFixed(2)} s/frame  ETA ${(left / 60).toFixed(1)} min`);
  }
  await browser.close(); server.close();
}

function encode() {
  const audio = resolve(FRAMES, 'audio.wav');
  const a = ['-y', '-framerate', String(FPS), '-start_number', '0', '-i', resolve(FRAMES, 'f_%04d.png')];
  if (existsSync(audio)) a.push('-i', audio);
  a.push('-frames:v', String(LOOP * FPS),
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', PRESET, '-crf', CRF, '-profile:v', 'high', '-tune', 'film',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-r', String(FPS), '-fps_mode', 'cfr');
  if (existsSync(audio)) a.push('-c:a', 'aac', '-b:a', '256k', '-t', String(LOOP));
  a.push('-movflags', '+faststart', OUT);
  console.log('ffmpeg', a.join(' '));
  execFileSync('ffmpeg', a, { stdio: 'inherit' });
}

function verify() {
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=r_frame_rate,avg_frame_rate,nb_read_frames,width,height,codec_name,pix_fmt', '-show_entries', 'format=duration', '-of', 'json', OUT]).toString();
  const j = JSON.parse(probe); const s = j.streams[0];
  console.log(`video: ${s.codec_name} ${s.width}x${s.height} ${s.pix_fmt}  r=${s.r_frame_rate} avg=${s.avg_frame_rate}  frames=${s.nb_read_frames}  duration=${j.format.duration}s`);
  // seamless loop check: similarity of the wrap pair (719 -> 0) vs ordinary consecutive pairs
  const run = (a, b) => {
    const out = execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "${resolve(FRAMES, `f_${pad(a)}.png`)}" -i "${resolve(FRAMES, `f_${pad(b)}.png`)}" -lavfi ssim -f null - 2>&1 | grep -o 'All:[0-9.]*'`]).toString().trim();
    return parseFloat(out.split(':')[1]);
  };
  const N = LOOP * FPS;
  const wrap = run(N - 1, 0), pairs = [[0, 1], [359, 360], [718, 719]].map(([a, b]) => run(a, b));
  console.log(`SSIM wrap(719->0)=${wrap.toFixed(4)}  consecutive=${pairs.map((p) => p.toFixed(4)).join(', ')}  -> ${wrap >= Math.min(...pairs) - 0.02 ? 'SEAMLESS' : 'CHECK SEAM'}`);
}

if (!has('encode-only')) await renderFrames();
if (!has('no-encode')) { encode(); verify(); if (!has('keep-frames') && has('clean')) rmSync(FRAMES, { recursive: true, force: true }); }
