// Procedural multi-map PBR textures (albedo / normal / roughness[/height]) generated on offscreen canvases & typed arrays.
import * as THREE from 'three';
import { hash2, hash3, vnoise, fbm, heightToNormal, dataTex, canvasTex, clamp, saturate, smoothstep, lerp, fract, mod, mulberry32 } from './util.js';

const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function pack(w, h) { return { alb: new Uint8Array(w * h * 4), rgh: new Uint8Array(w * h * 4), hgt: new Float32Array(w * h) }; }
function finishMaps(w, h, P, nStrength, { srgb = true } = {}) {
  const nrm = new Uint8Array(heightToNormal(P.hgt, w, h, nStrength).buffer);
  return {
    map: dataTex(P.alb, w, h, { srgb }),
    normalMap: dataTex(nrm, w, h),
    roughnessMap: dataTex(P.rgh, w, h),
  };
}
function setPx(arr, i, r, g, b, a = 255) { arr[i] = clamp(r, 0, 255); arr[i + 1] = clamp(g, 0, 255); arr[i + 2] = clamp(b, 0, 255); arr[i + 3] = a; }

// ------------------------------------------------------------------------------------------
// Fan-pattern pavé (Bogenpflaster). Texture spans TILE x TILE metres, tileable.
// R channel of roughness texture = height (for displacement), G = roughness.
// ------------------------------------------------------------------------------------------
export const COBBLE_TILE = 3.6; // must divide the 36 m loop
export function cobbleTextures(N = 1024) {
  const P = pack(N, N);
  const r = 0.9, T = COBBLE_TILE, mpp = T / N;
  const nI = Math.round(T / (2 * r)), nJ = Math.round(T / r);
  const pal = [
    [152, 145, 134], [162, 153, 140], [144, 138, 130], [170, 160, 144], [138, 130, 120], [158, 148, 132],
    [166, 150, 126], [136, 136, 134], [148, 140, 126], [174, 164, 150],
  ];
  const ringW = 0.112;
  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      const x = (px + 0.5) * mpp, y = (py + 0.5) * mpp;
      // wobble the lattice lookup a little (hand-laid irregularity)
      const wx = (fbm(x * 3.2, y * 3.2, 3, T * 3.2, T * 3.2, 11) - 0.5) * 0.035;
      const wy = (fbm(x * 3.2 + 7, y * 3.2 + 3, 3, T * 3.2, T * 3.2, 12) - 0.5) * 0.035;
      const qx = x + wx, qy = y + wy;
      let cj = 0, ci = 0, cx = 0, cy = 0, found = false;
      const j0 = Math.floor(qy / r);
      for (let j = j0 + 2; j >= j0 - 2 && !found; j--) {
        const off = (mod(j, 2)) * r;
        const i0 = Math.round((qx - off) / (2 * r));
        for (let i = i0 - 1; i <= i0 + 1; i++) {
          const ccx = i * 2 * r + off, ccy = j * r;
          if (Math.hypot(qx - ccx, qy - ccy) < r * 1.0005) { cj = j; ci = i; cx = ccx; cy = ccy; found = true; break; }
        }
      }
      // boundary distance to circles of row above (which occlude this scale)
      let db = 1;
      {
        const j = cj + 1, off = (mod(j, 2)) * r, i0 = Math.round((qx - off) / (2 * r));
        for (let i = i0 - 1; i <= i0 + 1; i++) { const d = Math.hypot(qx - (i * 2 * r + off), qy - j * r) - r; db = Math.min(db, d); }
      }
      const dx = qx - cx, dy = qy - cy;
      const rho = Math.hypot(dx, dy);
      const th = Math.atan2(dy, dx);
      const cellId = mod(ci, nI) * 31 + mod(cj, nJ) * 7;
      let k = Math.floor(rho / ringW);
      let sd, sx, sy, stoneId;
      if (k === 0) {
        sd = rho - ringW * 0.92; stoneId = cellId * 1000; sx = dx; sy = dy;
      } else {
        const rm = (k + 0.5) * ringW;
        const count = Math.max(3, Math.round((Math.PI * 2 * rm) / 0.122));
        const sl = (Math.PI * 2 * rm) / count;
        const ofs = hash2(cellId, k, 3);
        const s = th * rm / sl + ofs;
        const m = Math.floor(s);
        const v = s - m;
        const u = rho / ringW - k;
        sx = (u - 0.5) * ringW; sy = (v - 0.5) * sl;
        // rounded rectangle SDF
        const hx = ringW * 0.5 - 0.003, hy = sl * 0.5 - 0.003, cr = 0.014;
        const ax = Math.abs(sx) - hx + cr, ay = Math.abs(sy) - hy + cr;
        sd = Math.hypot(Math.max(ax, 0), Math.max(ay, 0)) + Math.min(Math.max(ax, ay), 0) - cr;
        stoneId = cellId * 1000 + k * 53 + mod(m, count);
      }
      sd = Math.max(sd, 0.0045 - db);
      // per-stone irregular outline
      sd += (vnoise(x * 60, y * 60, T * 60, T * 60, 5) - 0.5) * 0.007;
      const rs = hash2(stoneId, 17, 9), rs2 = hash2(stoneId, 23, 4), rs3 = hash2(stoneId, 5, 77);
      const mortarW = 0.0052;
      const inside = sd < -mortarW;
      const edge = smoothstep(-mortarW - 0.022, -mortarW, sd); // 0 centre .. 1 edge
      const grain = vnoise(x * 900, y * 900, T * 900, T * 900, 2);
      const grain2 = vnoise(x * 260, y * 260, T * 260, T * 260, 8);
      const idx = (py * N + px) * 4;
      let h, rough, cr, cg, cb;
      if (inside) {
        const dome = Math.pow(saturate((-sd - mortarW) / 0.034), 0.42);
        h = 0.55 + 0.4 * dome * (0.85 + 0.15 * rs2) + (grain2 - 0.5) * 0.05 + (rs3 - 0.5) * 0.06;
        const c = pal[Math.floor(rs * pal.length) % pal.length];
        const tint = 0.92 + 0.14 * rs2;
        const speck = 0.93 + 0.12 * grain + (grain2 - 0.5) * 0.08;
        const worn = 1 + 0.07 * dome - 0.14 * edge;
        cr = c[0] * tint * speck * worn; cg = c[1] * tint * speck * worn; cb = c[2] * tint * speck * worn;
        // occasional mica sparkle / darker mineral flecks
        if (grain > 0.93) { cr *= 0.7; cg *= 0.7; cb *= 0.7; }
        rough = (0.30 + 0.2 * rs3) + edge * 0.3 + (grain - 0.5) * 0.08;
      } else {
        const sand = vnoise(x * 700, y * 700, T * 700, T * 700, 21);
        h = 0.08 + sand * 0.12 + saturate(1 + sd / 0.006) * 0.0;
        const dk = 0.75 + 0.5 * sand;
        cr = 96 * dk; cg = 86 * dk; cb = 72 * dk;
        rough = 0.95;
      }
      // smooth transition height near the mortar edge
      if (inside && sd > -mortarW - 0.003) h = lerp(0.1, h, saturate((-sd - mortarW) / 0.003));
      P.hgt[py * N + px] = h;
      setPx(P.alb, idx, cr, cg, cb);
      setPx(P.rgh, idx, h * 255, saturate(rough) * 255, 0);
    }
  }
  const maps = finishMaps(N, N, P, 3.2);
  return maps;
}

// Flagstone sidewalk: courses of rectangular limestone flags, tileable (TILE m).
export const FLAG_TILE = 3.0;
export function flagstoneTextures(N = 1024) {
  const P = pack(N, N), T = FLAG_TILE, mpp = T / N;
  // build course layout deterministically: courses along y with random heights summing to T
  const rnd = mulberry32(42);
  const courses = []; let yy = 0;
  const hs = [0.5, 0.42, 0.58, 0.46, 0.54, 0.5]; // sums to 3.0
  for (const hh of hs) { const row = { y0: yy, y1: yy + hh, cuts: [] }; let xx = rnd() * 0.5; const start = xx; row.cuts.push(xx);
    while (xx < start + T - 0.3) { xx += 0.45 + rnd() * 0.45; if (xx < start + T - 0.25) row.cuts.push(xx); }
    row.start = start; courses.push(row); yy += hh; }
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = (px + 0.5) * mpp, y = (py + 0.5) * mpp;
    const wy = y + (vnoise(x * 6, y * 6, T * 6, T * 6, 3) - 0.5) * 0.008;
    let ci = 0; for (let i = 0; i < courses.length; i++) if (wy >= courses[i].y0 && wy < courses[i].y1) ci = i;
    const c = courses[ci];
    // position in course along x relative to cuts (wrap)
    const cuts = c.cuts; let xr = mod(x - c.start, T) + c.start; let si = 0;
    for (let i = 0; i < cuts.length; i++) if (xr >= cuts[i]) si = i;
    const x0 = cuts[si], x1 = si + 1 < cuts.length ? cuts[si + 1] : c.start + T;
    const dX = Math.min(xr - x0, x1 - xr), dY = Math.min(wy - c.y0, c.y1 - wy);
    const d = Math.min(dX, dY) + (vnoise(x * 80, y * 80, T * 80, T * 80, 9) - 0.5) * 0.004;
    const sid = ci * 100 + si;
    const rs = hash2(sid, 3, 1), rs2 = hash2(sid, 7, 2);
    const idx = (py * N + px) * 4;
    const n1 = fbm(x * 4, y * 4, 4, T * 4, T * 4, 31), n2 = vnoise(x * 400, y * 400, T * 400, T * 400, 5);
    const pit = vnoise(x * 150, y * 150, T * 150, T * 150, 15);
    let h, cr, cg, cb, rough;
    if (d > 0.004) {
      const bevel = smoothstep(0.004, 0.02, d);
      h = 0.6 + 0.3 * bevel + (n1 - 0.5) * 0.15 - (pit > 0.85 ? 0.2 : 0);
      const base = [206, 196, 176].map((v, k) => v * (0.88 + 0.14 * rs) * (k === 2 ? 0.97 + 0.05 * rs2 : 1));
      const m = (0.9 + 0.2 * n1) * (0.95 + 0.08 * n2) * (pit > 0.85 ? 0.8 : 1) * (0.92 + 0.08 * bevel);
      cr = base[0] * m; cg = base[1] * m; cb = base[2] * m;
      // grime stains
      const st = fbm(x * 1.3 + 5, y * 1.3, 3, T * 1.3, T * 1.3, 77);
      const s = smoothstep(0.55, 0.8, st) * 0.18; cr *= 1 - s; cg *= 1 - s; cb *= 1 - s * 1.2;
      rough = 0.62 + 0.2 * n2 + (1 - bevel) * 0.1;
    } else { h = 0.15 + n2 * 0.1; cr = 104 * (0.8 + 0.4 * n2); cg = 96 * (0.8 + 0.4 * n2); cb = 84 * (0.8 + 0.4 * n2); rough = 0.95; }
    P.hgt[py * N + px] = h;
    setPx(P.alb, idx, cr, cg, cb); setPx(P.rgh, idx, h * 255, rough * 255, 0);
  }
  return finishMaps(N, N, P, 2.0);
}

// Limestone (curbs, door surrounds, plinths) — mottled, pitted, tileable 1m
export function limestoneTextures(N = 512) {
  const P = pack(N, N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = px / N, y = py / N;
    const n1 = fbm(x * 6, y * 6, 5, 6, 6, 3), n2 = vnoise(x * 180, y * 180, 180, 180, 4), pit = vnoise(x * 90, y * 90, 90, 90, 7);
    const h = n1 * 0.5 + n2 * 0.15 - (pit > 0.86 ? 0.25 : 0);
    const m = (0.9 + 0.18 * n1) * (0.96 + 0.06 * n2) * (pit > 0.86 ? 0.82 : 1);
    const idx = (py * N + px) * 4;
    P.hgt[py * N + px] = h;
    setPx(P.alb, idx, 214 * m, 204 * m, 184 * m); setPx(P.rgh, idx, h * 255, (0.7 + 0.15 * n2) * 255, 0);
  }
  return finishMaps(N, N, P, 1.5);
}

// Stucco: neutral light plaster with mottling, trowel undulation & grain (tinted by material colour)
export function stuccoTextures(N = 1024) {
  const P = pack(N, N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = px / N, y = py / N;
    const mott = fbm(x * 3, y * 3, 5, 3, 3, 41);
    const trowel = fbm(x * 7 + fbm(x * 2, y * 2, 2, 2, 2, 5) * 2, y * 5, 3, 7, 5, 43);
    const grain = vnoise(x * 420, y * 420, 420, 420, 44), grain2 = vnoise(x * 130, y * 130, 130, 130, 45);
    const crack = Math.abs(fbm(x * 5, y * 5, 4, 5, 5, 47) - 0.5) < 0.0035 ? 0.35 : 0.0;
    const h = trowel * 0.6 + grain * 0.18 + grain2 * 0.2 - crack * 0.3;
    const m = (0.86 + 0.2 * mott) * (0.95 + 0.07 * grain) * (1 - crack * 0.25);
    const stain = smoothstep(0.6, 0.85, fbm(x * 2 + 9, y * 1.5, 3, 2, 1.5, 49)) * 0.12;
    const idx = (py * N + px) * 4;
    P.hgt[py * N + px] = h;
    setPx(P.alb, idx, 236 * m * (1 - stain), 230 * m * (1 - stain * 1.1), 220 * m * (1 - stain * 1.4));
    setPx(P.rgh, idx, h * 255, (0.82 + 0.12 * grain2) * 255, 0);
  }
  return finishMaps(N, N, P, 1.4);
}

// Wicker weave: horizontal weavers over/under vertical stakes. One tile = 8 stakes x 16 rows.
export function wickerTextures(N = 512) {
  const P = pack(N, N);
  const stakes = 8, rows = 16;
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = px / N * stakes, y = py / N * rows;
    const row = Math.floor(y), fy = y - row;
    const sx = Math.floor(x), fx = x - sx;
    // weaver: round strand across row, over/under modulation
    const overUnder = Math.cos(Math.PI * (x + row)) ; // +1 over stake, -1 under
    const strand = Math.sin(Math.PI * saturate((fy - 0.06) / 0.88));
    const weaverH = strand * (0.65 + 0.35 * overUnder);
    // stake: vertical round rod visible where weaver dips under
    const stakeProfile = Math.sin(Math.PI * saturate((fx - 0.3) / 0.4));
    const stakeH = stakeProfile * 0.75;
    const isWeaver = weaverH > stakeH * (overUnder < 0 ? 1.15 : 0.0) || fy < 0.06 || fy > 0.94 ? weaverH >= stakeH * (overUnder < 0 ? 1 : 0) : false;
    const fib = vnoise(px * 0.35, py * 6, N * 0.35, N * 6, 3) * 0.5 + vnoise(px * 0.08, py * 1.5, N * 0.08, N * 1.5, 4) * 0.5;
    const tone = hash2(row, 0, 5) * 0.2 + 0.9;
    const idx = (py * N + px) * 4;
    let h, cr, cg, cb, rough;
    if (weaverH >= (overUnder < 0 ? stakeH : 0) && strand > 0.05) {
      h = 0.35 + weaverH * 0.65;
      const sh = 0.55 + 0.45 * strand;
      cr = 196 * tone * sh * (0.86 + 0.28 * fib); cg = 150 * tone * sh * (0.86 + 0.28 * fib); cb = 92 * tone * sh * (0.82 + 0.3 * fib);
      rough = 0.62 - strand * 0.12;
    } else if (stakeProfile > 0.05) {
      h = 0.25 + stakeH * 0.6;
      const sh = 0.5 + 0.5 * stakeProfile;
      cr = 170 * sh; cg = 126 * sh; cb = 76 * sh; rough = 0.66;
    } else { h = 0.0; cr = 46; cg = 30; cb = 18; rough = 0.95; }
    void isWeaver;
    P.hgt[py * N + px] = h;
    setPx(P.alb, idx, cr, cg, cb); setPx(P.rgh, idx, h * 255, rough * 255, 0);
  }
  return finishMaps(N, N, P, 3.5);
}

// Baguette crust: u around (0..1, top at 0.25), v along loaf. Diagonal scores (grignes) along the top + flour.
export function baguetteTextures(N = 512) {
  const P = pack(N, N);
  const scores = 5;
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N, v = py / N;
    const top = Math.cos((u - 0.25) * Math.PI * 2); // 1 at the top
    // score coordinate: diagonal bands across the top
    const sv = v * scores - (u - 0.25) * 1.8;
    const si = Math.floor(sv), sf = sv - si;
    const inBand = top > 0.15 && v > 0.07 && v < 0.93;
    const cut = inBand ? Math.max(0, 1 - Math.abs(sf - 0.5) / (0.18 + 0.1 * top)) : 0;
    const blister = vnoise(px * 0.5, py * 0.5, N * 0.5, N * 0.5, 3);
    const blis2 = vnoise(px * 0.15, py * 0.15, N * 0.15, N * 0.15, 6);
    const flour = (vnoise(px * 0.9, py * 0.9, N * 0.9, N * 0.9, 9) > 0.72 ? 1 : 0) * smoothstep(0.2, 0.9, top) + smoothstep(0.75, 0.95, vnoise(px * 0.06, py * 0.06, N * 0.06, N * 0.06, 12)) * 0.6 * saturate(top);
    const ends = smoothstep(0.0, 0.08, v) * smoothstep(1.0, 0.92, v);
    const idx = (py * N + px) * 4;
    // crust colour: deep caramel on the ridges, golden elsewhere, paler underneath
    const bake = saturate(0.55 + 0.45 * top) * (0.85 + 0.3 * blis2);
    let cr = lerp(214, 160, bake), cg = lerp(158, 92, bake), cb = lerp(86, 38, bake);
    let h = 0.5 + (blister - 0.5) * 0.25 + blis2 * 0.15;
    if (cut > 0) {
      // the opened ear: pale crumb-gold in the groove, darker crisp lip on one side
      const lip = smoothstep(0.55, 0.95, cut) ;
      const g = Math.pow(cut, 0.7);
      cr = lerp(cr, 226, g * 0.8); cg = lerp(cg, 182, g * 0.8); cb = lerp(cb, 104, g * 0.8);
      if (sf > 0.62) { cr *= 0.78; cg *= 0.72; cb *= 0.7; }
      h = h - g * 0.45 + (sf < 0.4 ? lip * 0.2 : 0);
    }
    cr = lerp(cr, 238, saturate(flour) * 0.55); cg = lerp(cg, 228, saturate(flour) * 0.55); cb = lerp(cb, 210, saturate(flour) * 0.55);
    cr *= 0.8 + 0.2 * ends; cg *= 0.8 + 0.2 * ends; cb *= 0.8 + 0.2 * ends;
    P.hgt[py * N + px] = h;
    setPx(P.alb, idx, cr, cg, cb); setPx(P.rgh, idx, h * 255, (0.62 + 0.18 * flour - 0.08 * top) * 255, 0);
  }
  return finishMaps(N, N, P, 3.0);
}

// Body plumage normal: soft overlapping feather tips (scale rows) with barb striations.
export function plumageTextures(N = 512) {
  const P = pack(N, N);
  const cols = 10, rows = 14;
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = (px / N) * cols, y = (py / N) * rows;
    let h = 0, best = -1e9, bx = 0;
    for (let dj = -2; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const j = Math.floor(y) + dj, off = mod(j, 2) * 0.5, i = Math.floor(x - off) + di;
      const hi = mod(i, cols), hj = mod(j, rows);
      const cx = i + off + 0.5 + (hash2(hi, hj, 3) - 0.5) * 0.45, cy = j + 0.5 + (hash2(hi, hj, 4) - 0.5) * 0.35;
      const sx = 0.55 + 0.2 * hash2(hi, hj, 5), sy = 1.25 + 0.4 * hash2(hi, hj, 6);
      const ddx = (x - cx) / sx, ddy = (y - cy) / sy;
      const d = Math.hypot(ddx, ddy < 0 ? ddy * 1.15 : ddy * 0.55);
      if (d >= 1) continue;
      const val = -cy * 10 + (1 - d) * 0.5; // lower rows lie on top (shingled downward)
      if (val > best) { best = val; bx = ddx; h = Math.pow(1 - d * d, 0.6) * 0.6 + (ddy < 0 ? 0 : ddy * 0.25); }
    }
    const barb = Math.sin((bx * 9 + y * 2.0) * Math.PI) * 0.025;
    h += barb + vnoise(px * 0.4, py * 0.4, N * 0.4, N * 0.4, 9) * 0.06;
    const idx = (py * N + px) * 4;
    P.hgt[py * N + px] = h;
    const shade = 0.93 + 0.07 * saturate(h);
    setPx(P.alb, idx, 255 * shade, 253 * shade, 249 * shade); setPx(P.rgh, idx, h * 255, (0.8 + 0.08 * (1 - h)) * 255, 0);
  }
  return finishMaps(N, N, P, 1.0);
}

// Single flight feather vane: u across (0..1, rachis at 0.5), v base->tip. barbs angle toward the tip.
export function featherTextures(N = 256) {
  const W = N, H = N * 2;
  const P = { alb: new Uint8Array(W * H * 4), rgh: new Uint8Array(W * H * 4), hgt: new Float32Array(W * H) };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const u = (px + 0.5) / W, v = (py + 0.5) / H;
    const side = u - 0.5, a = Math.abs(side);
    const rach = Math.max(0, 1 - a / 0.025);
    const barbCoord = v * 90 - a * 55;                     // barbs sweep toward tip
    const barb = 0.5 + 0.5 * Math.sin(barbCoord * Math.PI * 2);
    const split = vnoise(v * 18, a * 6 + (side > 0 ? 9 : 0), 18, 6, 3) > 0.8 ? 1 : 0; // occasional vane splits
    const splitLine = split * Math.max(0, 1 - Math.abs(fract(barbCoord / 9) - 0.5) / 0.05);
    let h = rach * 0.8 + barb * 0.12 * (1 - rach) - splitLine * 0.25 + (1 - a * 2) * 0.25;
    const idx = (py * W + px) * 4;
    P.hgt[py * W + px] = h;
    const t = 0.9 + 0.1 * barb;
    setPx(P.alb, idx, 255 * t * (1 - rach * 0.06), 253 * t * (1 - rach * 0.06), 248 * t * (1 - rach * 0.1));
    setPx(P.rgh, idx, h * 255, (0.72 - rach * 0.2) * 255, 0);
  }
  return finishMaps(W, H, P, 2.2);
}

// Tyre: u around (1024), v across profile (128). Whitewall bands + diamond tread.
export function tyreTextures() {
  const W = 1024, H = 128;
  const P = { alb: new Uint8Array(W * H * 4), rgh: new Uint8Array(W * H * 4), hgt: new Float32Array(W * H) };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const u = px / W, v = py / H;
    const idx = (py * W + px) * 4;
    const tread = v > 0.33 && v < 0.67;
    const ww = (v > 0.1 && v < 0.22) || (v > 0.78 && v < 0.9);
    const n = vnoise(px * 0.8, py * 0.8, W * 0.8, H * 0.8, 3);
    let h = 0.5, cr = 26, cg = 24, cb = 23, rough = 0.82;
    if (tread) {
      const tv = (v - 0.5) / 0.17; // -1..1
      const along = u * 220;
      const chevron = fract(along + Math.abs(tv) * 1.4);
      const groove = (chevron < 0.18 ? 1 : 0) | (Math.abs(tv) < 0.07 ? 1 : 0);
      h = groove ? 0.15 : 0.75 + n * 0.1;
      cr = cg = cb = groove ? 16 : 30 + n * 6; rough = groove ? 0.95 : 0.78;
    } else if (ww) {
      const edge = Math.min(Math.abs(v - 0.1), Math.abs(v - 0.22), Math.abs(v - 0.78), Math.abs(v - 0.9));
      const soft = smoothstep(0.0, 0.012, edge);
      cr = lerp(30, 226, soft) * (0.96 + 0.06 * n); cg = lerp(28, 218, soft) * (0.96 + 0.06 * n); cb = lerp(26, 196, soft) * (0.96 + 0.06 * n);
      rough = 0.55; h = 0.55;
    } else { h = 0.5 + n * 0.05; cr = cg = cb = 28 + n * 8; }
    // fine sidewall ribs
    if (!tread) h += Math.sin(v * 220) * 0.02;
    P.hgt[py * W + px] = h;
    setPx(P.alb, idx, cr, cg, cb); setPx(P.rgh, idx, h * 255, rough * 255, 0);
  }
  return finishMaps(W, H, P, 2.5);
}

// Leather: pebbled grain, darkened edges, stitch dots near v edges (v across saddle 0..1)
export function leatherTextures(N = 512) {
  const P = pack(N, N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N, v = py / N;
    let cell = 1e9; // cellular grain
    const gx = u * 70, gy = v * 70;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ci = Math.floor(gx) + di, cj = Math.floor(gy) + dj;
      const fx = ci + hash2(mod(ci, 70), mod(cj, 70), 1), fy = cj + hash2(mod(ci, 70), mod(cj, 70), 2);
      cell = Math.min(cell, Math.hypot(gx - fx, gy - fy));
    }
    const mott = fbm(u * 5, v * 5, 4, 5, 5, 9);
    const edge = Math.min(v, 1 - v);
    const stitchRow = Math.abs(edge - 0.06) < 0.012;
    const stitch = stitchRow && fract(u * 60) < 0.55;
    let h = saturate(cell) * 0.4 + mott * 0.2 - (stitchRow ? 0.2 : 0) + (stitch ? 0.35 : 0);
    const dark = smoothstep(0.12, 0.0, edge) * 0.35;
    let cr = 120 * (0.8 + 0.35 * mott) * (1 - dark), cg = 72 * (0.8 + 0.35 * mott) * (1 - dark), cb = 40 * (0.8 + 0.3 * mott) * (1 - dark);
    if (stitch) { cr = 196; cg = 170; cb = 128; }
    const idx = (py * N + px) * 4;
    P.hgt[py * N + px] = h;
    setPx(P.alb, idx, cr, cg, cb); setPx(P.rgh, idx, h * 255, (0.42 + 0.25 * saturate(cell) + (stitch ? 0.3 : 0)) * 255, 0);
  }
  return finishMaps(N, N, P, 1.6);
}

// Painted wood (doors, shutters): neutral pale paint over grain, chips (multiply with material colour)
export function paintedWoodTextures(N = 512) {
  const P = pack(N, N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N, v = py / N;
    const grain = fbm(u * 40, v * 3, 4, 40, 3, 5);
    const rings = 0.5 + 0.5 * Math.sin((u * 30 + grain * 6) * Math.PI * 2);
    const chip = fbm(u * 26, v * 26, 4, 26, 26, 13) > 0.78 && vnoise(u * 90, v * 90, 90, 90, 14) > 0.45;
    const idx = (py * N + px) * 4;
    let h = rings * 0.15 + grain * 0.2 + (chip ? -0.25 : 0);
    let c = 0.88 + 0.08 * rings + 0.05 * grain;
    if (chip) { setPx(P.alb, idx, 205 * c, 190 * c, 170 * c); } else setPx(P.alb, idx, 240 * c, 238 * c, 236 * c);
    P.hgt[py * N + px] = h;
    setPx(P.rgh, idx, h * 255, (chip ? 0.85 : 0.55 + 0.15 * grain) * 255, 0);
  }
  return finishMaps(N, N, P, 1.2);
}

// Weathered bare wood (bench slats)
export function bareWoodTextures(N = 512) {
  const P = pack(N, N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N, v = py / N;
    const grain = fbm(u * 3, v * 60, 4, 3, 60, 7);
    const lines = 0.5 + 0.5 * Math.sin((v * 45 + grain * 5) * Math.PI * 2);
    const knot = fbm(u * 6, v * 6, 3, 6, 6, 9);
    const c = 0.75 + 0.2 * lines + 0.15 * grain - (knot > 0.75 ? 0.25 : 0);
    const idx = (py * N + px) * 4;
    P.hgt[py * N + px] = lines * 0.3 + grain * 0.3;
    setPx(P.alb, idx, 148 * c, 112 * c, 76 * c);
    setPx(P.rgh, idx, 0, (0.7 + 0.15 * lines) * 255, 0);
  }
  return finishMaps(N, N, P, 1.8);
}

// Terracotta: mottled orange clay with white efflorescence low on the pot (v=0 bottom)
export function terracottaTextures(N = 512) {
  const P = pack(N, N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N, v = py / N;
    const m = fbm(u * 6, v * 6, 4, 6, 6, 21), g = vnoise(u * 200, v * 200, 200, 200, 22);
    const eff = smoothstep(0.45, 0.0, v) * smoothstep(0.45, 0.75, fbm(u * 10, v * 10, 3, 10, 10, 23));
    const moss = smoothstep(0.18, 0.0, v) * smoothstep(0.6, 0.8, fbm(u * 14, v * 14, 3, 14, 14, 24));
    let cr = 186 * (0.85 + 0.25 * m) * (0.95 + 0.08 * g), cg = 96 * (0.85 + 0.25 * m), cb = 58 * (0.85 + 0.25 * m);
    cr = lerp(cr, 222, eff * 0.6); cg = lerp(cg, 210, eff * 0.6); cb = lerp(cb, 192, eff * 0.6);
    cr = lerp(cr, 70, moss); cg = lerp(cg, 84, moss); cb = lerp(cb, 40, moss);
    const idx = (py * N + px) * 4;
    P.hgt[py * N + px] = m * 0.4 + g * 0.15;
    setPx(P.alb, idx, cr, cg, cb); setPx(P.rgh, idx, 0, (0.82 + 0.1 * g) * 255, 0);
  }
  return finishMaps(N, N, P, 1.2);
}

// Canal roof tiles: rows of half-cylinders (u across, v down slope), 8 tiles x 6 courses
export function roofTileTextures(N = 512) {
  const P = pack(N, N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N * 8, v = py / N * 6;
    const ti = Math.floor(u), fu = u - ti, cj = Math.floor(v), fv = v - cj;
    const cyl = Math.sin(Math.PI * fu);
    const lap = smoothstep(0.0, 0.12, fv);
    const rs = hash2(mod(ti, 8), mod(cj, 6), 3);
    const n = fbm(px / N * 12, py / N * 12, 3, 12, 12, 5);
    const h = cyl * 0.7 * (0.5 + 0.5 * lap) + n * 0.1;
    const shade = (0.55 + 0.45 * cyl) * (0.7 + 0.3 * lap);
    const lichen = smoothstep(0.66, 0.8, fbm(px / N * 20, py / N * 20, 3, 20, 20, 9));
    let cr = 178 * (0.82 + 0.3 * rs) * shade * (0.9 + 0.2 * n), cg = 86 * (0.8 + 0.3 * rs) * shade, cb = 52 * (0.8 + 0.3 * rs) * shade;
    cr = lerp(cr, 160, lichen * 0.5); cg = lerp(cg, 150, lichen * 0.5); cb = lerp(cb, 110, lichen * 0.5);
    const idx = (py * N + px) * 4;
    P.hgt[py * N + px] = h;
    setPx(P.alb, idx, cr, cg, cb); setPx(P.rgh, idx, 0, 0.8 * 255, 0);
  }
  return finishMaps(N, N, P, 2.5);
}

// fine metallic flake normal (bike paint)
export function flakeNormal(N = 256) {
  const h = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) h[i] = hash2(i % N, Math.floor(i / N), 99);
  return dataTex(new Uint8Array(heightToNormal(h, N, N, 0.6).buffer), N, N);
}

// generic mottled grime / dirt for iron etc. (roughness variation)
export function ironTextures(N = 256) {
  const P = pack(N, N);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const u = px / N, v = py / N;
    const n = fbm(u * 8, v * 8, 4, 8, 8, 61), g = vnoise(u * 120, v * 120, 120, 120, 62);
    const rust = smoothstep(0.62, 0.78, n);
    const idx = (py * N + px) * 4;
    P.hgt[py * N + px] = n * 0.5 + g * 0.2;
    setPx(P.alb, idx, lerp(34, 92, rust) * (0.9 + 0.2 * g), lerp(34, 56, rust) * (0.9 + 0.2 * g), lerp(36, 34, rust));
    setPx(P.rgh, idx, 0, (0.55 + 0.3 * rust + 0.1 * g) * 255, 0);
  }
  return finishMaps(N, N, P, 1.0);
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

export function makeAllTextures() {
  const t0 = performance.now();
  const T = {
    cobble: cobbleTextures(1536),
    flag: flagstoneTextures(1024),
    lime: limestoneTextures(512),
    stucco: stuccoTextures(1024),
    wicker: wickerTextures(512),
    baguette: baguetteTextures(512),
    plumage: plumageTextures(512),
    feather: featherTextures(256),
    tyre: tyreTextures(),
    leather: leatherTextures(512),
    paint: paintedWoodTextures(512),
    wood: bareWoodTextures(512),
    terracotta: terracottaTextures(512),
    roof: roofTileTextures(512),
    iron: ironTextures(256),
    flake: flakeNormal(256),
  };
  T.genMs = performance.now() - t0;
  return T;
}
