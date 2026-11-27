// Shared math / procedural helpers. Everything is deterministic (seeded).
import * as THREE from 'three';
import { mulberry32, hash2, hash3, clamp, saturate, lerp, smoothstep, fract, mod, vnoise, fbm, heightToNormal } from './noise.js';
export { mulberry32, hash2, hash3, clamp, saturate, lerp, smoothstep, fract, mod, vnoise, fbm, heightToNormal };

export const LOOP = 12.0;            // seconds — the master loop
export const SPEED = 3.0;            // m/s street travel
export const TRACK = SPEED * LOOP;   // 36 m — street wrap distance
export const WHEEL_REVS = 17;        // integer wheel revolutions per loop
export const WHEEL_R = TRACK / (2 * Math.PI * WHEEL_REVS); // 0.33703 m (tyre outer radius)
export const CRANK_REVS = 11;        // integer crank revolutions per loop (with a coast)
export const LAMP_SPACING = 12;      // 3 lamp posts per loop
export const TAU = Math.PI * 2;

// global seeded RNG (reset by reseed)
let _rng = mulberry32(1234567);
export function reseed(s) { _rng = mulberry32(s); }
export const rand = () => _rng();
export const rrange = (a, b) => a + (b - a) * _rng();
export const rpick = (arr) => arr[Math.floor(_rng() * arr.length) % arr.length];

// smooth periodic 1D noise in time: sum of integer harmonics of the loop (guaranteed loop-safe).
// Phases are cached per (seed, band) so the per-frame cost is a few sin() calls and no allocation.
const _lnCache = new Map();
export function loopNoise(t, seed, hmin = 1, hmax = 6) {
  const key = (seed * 64 + hmin) * 64 + hmax;
  let c = _lnCache.get(key);
  if (!c) {
    const r = mulberry32(seed); const ph = new Float64Array(hmax - hmin + 1), amp = new Float64Array(hmax - hmin + 1); let n = 0;
    for (let h = hmin; h <= hmax; h++) { const a = 1 / h; ph[h - hmin] = r() * TAU; amp[h - hmin] = a; n += a; }
    c = { ph, amp, inv: 1 / n }; _lnCache.set(key, c);
  }
  const w = TAU * t / LOOP; let s = 0;
  for (let i = 0; i < c.ph.length; i++) s += c.amp[i] * Math.sin(w * (hmin + i) + c.ph[i]);
  return s * c.inv;
}

// Allocation-free Catmull-Rom evaluation (matches THREE.CatmullRomCurve3 'catmullrom' and 'centripetal').
// pts: array of Vector3 (reused). Writes position (and unnormalised tangent) into out vectors.
const _e0 = new THREE.Vector3(), _e3 = new THREE.Vector3(), _seg = [null, null, null, null], XYZ = ['x', 'y', 'z'];
function crSeg(pts, i) {
  const l = pts.length;
  _seg[1] = pts[i]; _seg[2] = pts[i + 1];
  _seg[0] = i > 0 ? pts[i - 1] : _e0.subVectors(pts[0], pts[1]).add(pts[0]);
  _seg[3] = i + 2 < l ? pts[i + 2] : _e3.subVectors(pts[l - 1], pts[l - 2]).add(pts[l - 1]);
  return _seg;
}
function hermite(x1, x2, t1, t2, u, d) {
  const c2 = -3 * x1 + 3 * x2 - 2 * t1 - t2, c3 = 2 * x1 - 2 * x2 + t1 + t2;
  return d ? t1 + 2 * c2 * u + 3 * c3 * u * u : x1 + t1 * u + c2 * u * u + c3 * u * u * u;
}
// uniform (tension 0.5) — parameter t in [0,1] over the whole curve, like Curve.getPoint
export function crUniform(pts, t, outP, outT = null) {
  const l = pts.length; let p = (l - 1) * t; let i = Math.floor(p); let u = p - i;
  if (i >= l - 1) { i = l - 2; u = 1; }
  if (i < 0) { i = 0; u = 0; }
  const sg = crSeg(pts, i), p0 = sg[0], p1 = sg[1], p2 = sg[2], p3 = sg[3];
  for (let q = 0; q < 3; q++) {
    const k = XYZ[q];
    const t1 = 0.5 * (p2[k] - p0[k]), t2 = 0.5 * (p3[k] - p1[k]);
    outP[k] = hermite(p1[k], p2[k], t1, t2, u, false);
    if (outT) outT[k] = hermite(p1[k], p2[k], t1, t2, u, true);
  }
  return outP;
}
// centripetal sampling of n rings with ring count per segment proportional to chord length
export class CRSampler {
  constructor(n) { this.n = n; this.P = Array.from({ length: n }, () => new THREE.Vector3()); this.T = Array.from({ length: n }, () => new THREE.Vector3()); }
  sample(pts) {
    const l = pts.length, n = this.n;
    let total = 0; const lens = this.lens || (this.lens = new Float64Array(32));
    for (let i = 0; i < l - 1; i++) { const d = pts[i].distanceTo(pts[i + 1]); lens[i] = d; total += d; }
    let acc = 0, seg = 0;
    for (let r = 0; r < n; r++) {
      const s = (r / (n - 1)) * total;
      while (seg < l - 2 && acc + lens[seg] < s) { acc += lens[seg]; seg++; }
      const u = lens[seg] > 1e-9 ? Math.min(1, Math.max(0, (s - acc) / lens[seg])) : 0;
      const sg = crSeg(pts, seg), p0 = sg[0], p1 = sg[1], p2 = sg[2], p3 = sg[3];
      let dt0 = Math.pow(p0.distanceToSquared(p1), 0.25), dt1 = Math.pow(p1.distanceToSquared(p2), 0.25), dt2 = Math.pow(p2.distanceToSquared(p3), 0.25);
      if (dt1 < 1e-4) dt1 = 1; if (dt0 < 1e-4) dt0 = dt1; if (dt2 < 1e-4) dt2 = dt1;
      const P = this.P[r], T = this.T[r];
      for (let q = 0; q < 3; q++) {
        const k = XYZ[q];
        const x0 = p0[k], x1 = p1[k], x2 = p2[k], x3 = p3[k];
        const t1 = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1;
        const t2 = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1;
        P[k] = hermite(x1, x2, t1, t2, u, false); T[k] = hermite(x1, x2, t1, t2, u, true);
      }
      T.normalize();
    }
    return this;
  }
}

export function canvasTex(w, h, fill, { srgb = true, repeat = true, aniso = 8, mips = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  fill(ctx, w, h, c);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  return t;
}
export function dataTex(rgba, w, h, { srgb = false, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------------------------------
// Loft: a continuous tube surface with wrap-around shared normals (no seams, no creases).
// rings: nRings x (nRad + 1) vertices (last column duplicates first for UVs); optional poles.
// ------------------------------------------------------------------------------------------
export class Loft {
  constructor(nRings, nRad, { capStart = true, capEnd = true, uRepeat = 1, vRepeat = 1, colors = false } = {}) {
    this.nRings = nRings; this.nRad = nRad; this.capStart = capStart; this.capEnd = capEnd;
    const cols = nRad + 1;
    this.cols = cols;
    const nv = nRings * cols + (capStart ? 1 : 0) + (capEnd ? 1 : 0);
    this.pos = new Float32Array(nv * 3);
    this.nrm = new Float32Array(nv * 3);
    this.uv = new Float32Array(nv * 2);
    this.col = colors ? new Float32Array(nv * 3) : null;
    const idx = [];
    for (let i = 0; i < nRings - 1; i++) {
      for (let j = 0; j < nRad; j++) {
        const a = i * cols + j, b = (i + 1) * cols + j, c = i * cols + j + 1, d = (i + 1) * cols + j + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    this.poleS = capStart ? nRings * cols : -1;
    this.poleE = capEnd ? nRings * cols + (capStart ? 1 : 0) : -1;
    if (capStart) for (let j = 0; j < nRad; j++) idx.push(this.poleS, j, j + 1);
    if (capEnd) { const o = (nRings - 1) * cols; for (let j = 0; j < nRad; j++) idx.push(this.poleE, o + j + 1, o + j); }
    for (let i = 0; i < nRings; i++) for (let j = 0; j < cols; j++) {
      const k = i * cols + j; this.uv[k * 2] = (j / nRad) * vRepeat; this.uv[k * 2 + 1] = (i / (nRings - 1)) * uRepeat;
    }
    if (capStart) { this.uv[this.poleS * 2] = 0.5 * vRepeat; this.uv[this.poleS * 2 + 1] = 0; }
    if (capEnd) { this.uv[this.poleE * 2] = 0.5 * vRepeat; this.uv[this.poleE * 2 + 1] = uRepeat; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    if (colors) g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setIndex(idx);
    this.geometry = g;
  }
  setRing(i, j, x, y, z) { const k = (i * this.cols + j) * 3; this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; }
  setColor(i, j, r, g, b) { const k = (i * this.cols + j) * 3; this.col[k] = r; this.col[k + 1] = g; this.col[k + 2] = b; }
  setPole(which, x, y, z) { const k = (which === 0 ? this.poleS : this.poleE) * 3; this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; }
  // call after all rings set; duplicates seam column and computes smooth normals by central differences
  finish(updateBounds = true) {
    const { nRings, nRad, cols, pos, nrm } = this;
    for (let i = 0; i < nRings; i++) {
      const a = (i * cols) * 3, b = (i * cols + nRad) * 3;
      pos[b] = pos[a]; pos[b + 1] = pos[a + 1]; pos[b + 2] = pos[a + 2];
      if (this.col) { this.col[b] = this.col[a]; this.col[b + 1] = this.col[a + 1]; this.col[b + 2] = this.col[a + 2]; }
    }
    const P = (i, j) => ((i * cols + ((j + nRad) % nRad)) * 3);
    for (let i = 0; i < nRings; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(nRings - 1, i + 1);
      for (let j = 0; j < nRad; j++) {
        const pa = P(i0, j), pb = P(i1, j), pc = P(i, j - 1), pd = P(i, j + 1);
        let ux = pos[pb] - pos[pa], uy = pos[pb + 1] - pos[pa + 1], uz = pos[pb + 2] - pos[pa + 2];
        const vx = pos[pd] - pos[pc], vy = pos[pd + 1] - pos[pc + 1], vz = pos[pd + 2] - pos[pc + 2];
        // degenerate (pole-adjacent) fallback: use the ring tangent with next ring
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        let l = Math.hypot(nx, ny, nz);
        if (l < 1e-12) { nx = 0; ny = 1; nz = 0; l = 1; }
        const k = (i * cols + j) * 3;
        nrm[k] = nx / l; nrm[k + 1] = ny / l; nrm[k + 2] = nz / l;
      }
      const a = (i * cols) * 3, b = (i * cols + nRad) * 3;
      nrm[b] = nrm[a]; nrm[b + 1] = nrm[a + 1]; nrm[b + 2] = nrm[a + 2];
    }
    const pole = (pk, ring, sign) => {
      // pole normal: average of ring normals pushed along axis
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < nRad; j++) { const k = (ring * cols + j) * 3; cx += pos[k]; cy += pos[k + 1]; cz += pos[k + 2]; }
      cx /= nRad; cy /= nRad; cz /= nRad;
      let dx = pos[pk * 3] - cx, dy = pos[pk * 3 + 1] - cy, dz = pos[pk * 3 + 2] - cz;
      const l = Math.hypot(dx, dy, dz) || 1;
      nrm[pk * 3] = dx / l; nrm[pk * 3 + 1] = dy / l; nrm[pk * 3 + 2] = dz / l;
      if (this.col) { const k = (ring * cols) * 3; this.col[pk * 3] = this.col[k]; this.col[pk * 3 + 1] = this.col[k + 1]; this.col[pk * 3 + 2] = this.col[k + 2]; }
    };
    if (this.capStart) pole(this.poleS, 0, -1);
    if (this.capEnd) pole(this.poleE, nRings - 1, 1);
    const g = this.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
    if (this.col) g.attributes.color.needsUpdate = true;
    if (updateBounds) { g.computeBoundingSphere(); g.computeBoundingBox(); }
  }
}

// Build a static tube along a curve with radius function r(u) and optional elliptical scale
export function tubeAlong(curve, nRings, nRad, rFn, { caps = true, ex = 1, upHint = null, colorFn = null, uRepeat = 1, vRepeat = 1 } = {}) {
  const loft = new Loft(nRings, nRad, { capStart: caps, capEnd: caps, colors: !!colorFn, uRepeat, vRepeat });
  const frames = frameAlong(curve, nRings, upHint);
  for (let i = 0; i < nRings; i++) {
    const u = i / (nRings - 1);
    const { p, n, b } = frames[i];
    const r = rFn(u);
    for (let j = 0; j < nRad; j++) {
      const a = (j / nRad) * TAU;
      const cx = Math.cos(a) * r * ex, cy = Math.sin(a) * r;
      loft.setRing(i, j, p.x + b.x * cx + n.x * cy, p.y + b.y * cx + n.y * cy, p.z + b.z * cx + n.z * cy);
      if (colorFn) { const c = colorFn(u, a); loft.setColor(i, j, c[0], c[1], c[2]); }
    }
  }
  if (caps) {
    const p0 = frames[0].p, t0 = frames[0].t, p1 = frames[nRings - 1].p, t1 = frames[nRings - 1].t;
    const r0 = rFn(0) * 0.5, r1 = rFn(1) * 0.5;
    loft.setPole(0, p0.x - t0.x * r0, p0.y - t0.y * r0, p0.z - t0.z * r0);
    loft.setPole(1, p1.x + t1.x * r1, p1.y + t1.y * r1, p1.z + t1.z * r1);
  }
  loft.finish();
  return loft.geometry;
}

// rotation-minimizing frames along a curve. Returns [{p,t,n,b}] with n = b x t (dorsal), b lateral
const _v = new THREE.Vector3();
export function frameAlong(curve, n, upHint = null) {
  const out = [];
  let prevB = null;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const p = curve.getPointAt(u);
    const t = curve.getTangentAt(u).normalize();
    let b;
    if (!prevB) {
      const up = upHint ? upHint.clone() : (Math.abs(t.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0));
      b = new THREE.Vector3().crossVectors(t, up).normalize();
    } else {
      b = prevB.clone().sub(_v.copy(t).multiplyScalar(prevB.dot(t))).normalize();
    }
    const nn = new THREE.Vector3().crossVectors(b, t).normalize();
    out.push({ p, t, n: nn, b });
    prevB = b;
  }
  return out;
}

// 2-bone IK: root a, target c, lengths l1,l2, pole direction hint. Writes the joint position (no allocations).
const _ikD = new THREE.Vector3(), _ikP = new THREE.Vector3();
export function solveIK2(a, c, l1, l2, pole, outJoint) {
  const d = _ikD.subVectors(c, a);
  let dist = d.length();
  const maxR = (l1 + l2) * 0.9995, minR = Math.abs(l1 - l2) * 1.001 + 1e-4;
  const clamped = dist > maxR || dist < minR;
  dist = clamp(dist, minR, maxR);
  d.normalize();
  const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const pp = _ikP.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  outJoint.copy(a).addScaledVector(d, l1 * cosA).addScaledVector(pp, l1 * sinA);
  return clamped;
}

// Merge helper that tolerates missing attributes (adds uv / color if absent)
export function normalizeGeo(g, color = null) {
  if (g.index) g = g.toNonIndexed();
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (color) {
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = color[0]; c[i * 3 + 1] = color[1]; c[i * 3 + 2] = color[2]; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}

export function mergeGeos(list, withColor = false) {
  // simple non-indexed merge (position, normal, uv, [color])
  let total = 0;
  const gs = list.map((g) => { const ng = normalizeGeo(g, withColor && !g.attributes.color ? [1, 1, 1] : null); total += ng.attributes.position.count; return ng; });
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3), uv = new Float32Array(total * 2), col = withColor ? new Float32Array(total * 3) : null;
  let o = 0;
  for (const g of gs) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nrm.set(g.attributes.normal.array, o * 3);
    uv.set(g.attributes.uv.array, o * 2);
    if (col) col.set(g.attributes.color.array, o * 3);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}

// apply matrix to a geometry clone
export function xf(g, m) { const c = g.clone(); c.applyMatrix4(m); return c; }
export function mat(pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1], order = 'XYZ') {
  const m = new THREE.Matrix4();
  m.compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], order)), new THREE.Vector3(...scl));
  return m;
}

// Rounded box: 3x3x3 segmented box whose inner grid lines sit at (half - r), corners pushed onto a radius-r round.
// Low vertex count, narrow bevel strips that catch light like real milled / painted edges.
export function roundedBox(w, h, d, r = 0.01) {
  r = Math.max(1e-4, Math.min(r, w / 2.05, h / 2.05, d / 2.05));
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3);
  const p = g.attributes.position, nrm = g.attributes.normal;
  const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  const remap = (v, half, inner) => (Math.abs(v) < half * 0.999 ? Math.sign(v) * inner : v);
  const v = new THREE.Vector3(), c = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.set(remap(v.x, w / 2, hw), remap(v.y, h / 2, hh), remap(v.z, d / 2, hd));
    c.set(clamp(v.x, -hw, hw), clamp(v.y, -hh, hh), clamp(v.z, -hd, hd));
    dir.subVectors(v, c);
    if (dir.lengthSq() < 1e-14) { p.setXYZ(i, v.x, v.y, v.z); continue; }
    dir.normalize();
    v.copy(c).addScaledVector(dir, r);
    p.setXYZ(i, v.x, v.y, v.z);
    nrm.setXYZ(i, dir.x, dir.y, dir.z);
  }
  return g;
}

// time helpers for the coast: crank phase (revolutions) with a smooth coasting window
const COAST_START = 7.2, COAST_LEN = 2.1, COAST_RAMP = 0.7;
function coastWindow(t) {
  // 0..1 plateau window with smooth ramps (C1), periodic over LOOP
  const a = COAST_START, b = COAST_START + COAST_LEN;
  if (t < a - COAST_RAMP || t > b + COAST_RAMP) return 0;
  if (t < a) return smoothstep(a - COAST_RAMP, a, t);
  if (t > b) return 1 - smoothstep(b, b + COAST_RAMP, t);
  return 1;
}
// numerically integrated table of crank revolutions (deterministic, built once)
const CR_N = 12000;
const crankTable = (() => {
  const w = new Float64Array(CR_N + 1);
  let integ = 0;
  const dt = LOOP / CR_N;
  const raw = new Float64Array(CR_N + 1);
  for (let i = 0; i <= CR_N; i++) {
    const t = i * dt;
    raw[i] = integ;
    integ += (1 - coastWindow(t + dt * 0.5)) * dt;
  }
  const A = CRANK_REVS / integ;
  for (let i = 0; i <= CR_N; i++) w[i] = raw[i] * A;
  return { w, A };
})();
export function crankRevs(t) {
  const lt = mod(t, LOOP);
  const f = (lt / LOOP) * CR_N; const i = Math.floor(f); const fr = f - i;
  const base = Math.floor(t / LOOP) * CRANK_REVS;
  return base + lerp(crankTable.w[i], crankTable.w[Math.min(CR_N, i + 1)], fr);
}
export function crankRate(t) { return crankTable.A * (1 - coastWindow(mod(t, LOOP))); } // revs per second
export function coastAmount(t) { return coastWindow(mod(t, LOOP)); }
export const COAST = { start: COAST_START, len: COAST_LEN, ramp: COAST_RAMP };

// Merge a group's direct, non-instanced Mesh children that share a material (keeps sub-groups untouched).
export function mergeStaticChildren(group, keep = []) {
  const byMat = new Map();
  for (const c of [...group.children]) {
    if (!c.isMesh || c.isInstancedMesh || c.isSkinnedMesh || keep.includes(c) || c.children.length || !c.visible) continue;
    const key = c.material.uuid + (c.castShadow ? 'c' : 'n');
    if (!byMat.has(key)) byMat.set(key, []);
    byMat.get(key).push(c);
  }
  for (const list of byMat.values()) {
    if (list.length < 2) continue;
    const geos = list.map((m) => { m.updateMatrix(); const g = m.geometry.clone(); g.applyMatrix4(m.matrix); return g; });
    const hasColor = list.every((m) => m.geometry.attributes.color);
    const merged = new THREE.Mesh(mergeGeos(geos, hasColor), list[0].material);
    merged.castShadow = list[0].castShadow; merged.receiveShadow = true;
    for (const m of list) group.remove(m);
    group.add(merged);
  }
}
