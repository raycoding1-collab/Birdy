// Texture front-end: builds three.js textures from the compute core. Generation runs on a pool of Web Workers
// (pavé split into row bands) and is cached in IndexedDB, so first load is parallel and later loads are instant.
import * as THREE from 'three';
import { dataTex, canvasTex, vnoise, clamp, lerp } from './util.js';
import { JOBS, COBBLE_N, cobbleTextures, mergeCobble, COBBLE_TILE, FLAG_TILE } from './texcore.js';
export { COBBLE_TILE, FLAG_TILE };

const TEX_VERSION = 'pelican-tex-v3';

function toTextures(raw) {
  if (!raw.alb) return dataTex(raw.nrm, raw.w, raw.h);           // normal-only (flake)
  return { map: dataTex(raw.alb, raw.w, raw.h, { srgb: raw.srgb }), normalMap: dataTex(raw.nrm, raw.w, raw.h), roughnessMap: dataTex(raw.rgh, raw.w, raw.h) };
}

// Striped scalloped awning canvas (vertical stripes across width u; v down slope)
export function awningTexture(c1, c2, stripes = 10) {
  return canvasTex(512, 512, (ctx, w, h) => {
    const sw = w / stripes;
    for (let i = 0; i < stripes; i++) { ctx.fillStyle = i % 2 ? c2 : c1; ctx.fillRect(i * sw, 0, sw + 1, h); }
    const img = ctx.getImageData(0, 0, w, h); const d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const weave = ((x + y) % 2 ? 0.97 : 1.0) * (0.95 + 0.05 * Math.sin(y * 1.7));
      const fade = 1.0 + 0.10 * (1 - y / h);               // sun-bleached top
      const n = 0.94 + 0.08 * vnoise(x * 0.05, y * 0.05, w * 0.05, h * 0.05, 3);
      for (let k = 0; k < 3; k++) d[i + k] = clamp(d[i + k] * weave * n * fade + (fade - 1) * 60, 0, 255);
    }
    ctx.putImageData(img, 0, 0);
  });
}

// Painted shop sign: dark board with gilded serif letters. Returns {map, metalRough}
export function signTextures(text, board = '#1d3b33', gold = '#d9b25c', w = 1024, h = 160) {
  const draw = (ctx, metal) => {
    ctx.fillStyle = metal ? '#000000' : board; ctx.fillRect(0, 0, w, h);
    if (!metal) {
      const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0.18)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = gold; ctx.lineWidth = 5; ctx.strokeRect(14, 14, w - 28, h - 28);
    } else { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.strokeRect(14, 14, w - 28, h - 28); }
    ctx.font = `600 ${Math.floor(h * 0.52)}px "Didot","Bodoni 72","Playfair Display","Georgia","Times New Roman",serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const spaced = text.split('').join(String.fromCharCode(8202));
    if (!metal) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillText(spaced, w / 2 + 3, h / 2 + 5);
      const lg = ctx.createLinearGradient(0, h * 0.25, 0, h * 0.75); lg.addColorStop(0, '#f3d98f'); lg.addColorStop(0.5, gold); lg.addColorStop(1, '#a47a2c');
      ctx.fillStyle = lg;
    } else ctx.fillStyle = '#ffffff';
    ctx.fillText(spaced, w / 2, h / 2 + 2);
  };
  const map = canvasTex(w, h, (ctx) => draw(ctx, false), { repeat: false });
  const mr = canvasTex(w, h, (ctx) => {
    draw(ctx, true);
    // convert: white letters -> metalness(B)=1, roughness(G)=0.3 ; board -> metal 0, rough 0.6
    const img = ctx.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const m = d[i] / 255; d[i] = 0; d[i + 1] = lerp(150, 70, m); d[i + 2] = m * 255; }
    ctx.putImageData(img, 0, 0);
  }, { srgb: false, repeat: false });
  return { map, mr };
}


// ---------------- IndexedDB cache (best effort; the page renders identically without it) ----------------
function idb() {
  return new Promise((res) => {
    try {
      const r = indexedDB.open('pelican-bicycle', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('tex');
      r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
}
async function cacheGet() {
  const db = await idb(); if (!db) return null;
  return new Promise((res) => { try { const q = db.transaction('tex').objectStore('tex').get(TEX_VERSION); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } });
}
async function cachePut(val) {
  const db = await idb(); if (!db) return;
  try { const tx = db.transaction('tex', 'readwrite'); tx.objectStore('tex').put(val, TEX_VERSION); } catch (e) { /* quota / private mode */ }
}

// ---------------- worker pool ----------------
function makePool(n) {
  /* global __TEXWORKER__ */
  const src = typeof __TEXWORKER__ === 'string' ? __TEXWORKER__ : null;
  if (!src || typeof Worker === 'undefined') return null;
  let url;
  try { url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); } catch (e) { return null; }
  const workers = [];
  for (let i = 0; i < n; i++) { try { workers.push(new Worker(url)); } catch (e) { break; } }
  if (!workers.length) return null;
  let id = 0; const pending = new Map(); const idle = [...workers]; const queue = [];
  const pump = () => { while (idle.length && queue.length) { const w = idle.pop(); const job = queue.shift(); w.__job = job; w.postMessage(job.msg); } };
  for (const w of workers) {
    w.onmessage = (e) => { const job = w.__job; idle.push(w); pending.delete(job.msg.id); job.resolve(e.data.result); pump(); };
    w.onerror = (e) => { const job = w.__job; idle.push(w); if (job) { pending.delete(job.msg.id); job.reject(e); } pump(); };
  }
  return {
    run(name, args = []) { return new Promise((resolve, reject) => { const msg = { id: id++, name, args }; const job = { msg, resolve, reject }; pending.set(msg.id, job); queue.push(job); pump(); }); },
    close() { for (const w of workers) w.terminate(); URL.revokeObjectURL(url); },
  };
}

export async function makeAllTextures(onProgress = () => {}) {
  const t0 = performance.now();
  let raws = await cacheGet().catch(() => null);
  let cached = !!raws;
  if (!raws) {
    raws = {};
    const names = Object.keys(JOBS);
    const cores = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4)));
    const pool = makePool(Math.max(2, cores));
    const BANDS = Math.max(2, Math.min(6, cores));
    let done = 0; const total = names.length + BANDS;
    const tick = () => onProgress(++done / total);
    if (pool) {
      const step = Math.ceil(COBBLE_N / BANDS);
      const bandJobs = [];
      for (let b = 0; b < BANDS; b++) bandJobs.push(pool.run('cobbleBand', [COBBLE_N, b * step, Math.min(COBBLE_N, (b + 1) * step)]).then((r) => { tick(); return r; }));
      const jobs = names.map((n) => pool.run(n).then((r) => { raws[n] = r; tick(); }));
      const bands = await Promise.all(bandJobs);
      raws.cobble = await pool.run('mergeCobble', [bands]);
      await Promise.all(jobs);
      pool.close();
    } else {
      // no workers: run inline, yielding between jobs so the loading screen keeps animating
      raws.cobble = cobbleTextures(COBBLE_N); tick();
      for (const n of names) { raws[n] = JOBS[n](); tick(); await new Promise((r) => setTimeout(r, 0)); }
    }
    cachePut(raws);
  }
  const T = {};
  for (const [k, raw] of Object.entries(raws)) T[k] = toTextures(raw);
  T.genMs = performance.now() - t0; T.cached = cached;
  return T;
}
