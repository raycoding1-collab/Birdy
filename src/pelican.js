// Film-grade white pelican. One continuous lofted surface (tail->torso->S-neck->head) rebuilt each frame
// from a torso transform and a stabilised head transform; layered sculpted feathers on IK-solved wing bones;
// IK legs to the pedals with webbed feet; translucent bill + gular pouch; blinking eyes; crest tuft.
import * as THREE from 'three';
import { Loft, TAU, LOOP, clamp, lerp, smoothstep, saturate, loopNoise, solveIK2, mergeGeos, tubeAlong, mulberry32, coastAmount, crUniform, CRSampler } from './util.js';
import { patch } from './materials.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------------------------
// Spine keys (rest pose, bike-lean space): position, half-width, dorsal & ventral extents, head weight
// ---------------------------------------------------------------------------------------------
export const SPINE = [
  //  x       y      w      ht     hb    head
  [-0.600, 1.000, 0.034, 0.022, 0.024, 0],
  [-0.520, 0.992, 0.088, 0.042, 0.062, 0],
  [-0.410, 1.012, 0.152, 0.080, 0.148, 0],
  [-0.290, 1.092, 0.188, 0.094, 0.212, 0],
  [-0.170, 1.200, 0.182, 0.092, 0.218, 0],
  [-0.070, 1.300, 0.142, 0.074, 0.172, 0],
  [-0.004, 1.386, 0.088, 0.056, 0.098, 0.0],
  [ 0.046, 1.462, 0.068, 0.050, 0.066, 0.15],
  [ 0.018, 1.540, 0.062, 0.048, 0.060, 0.45],
  [ 0.030, 1.610, 0.062, 0.050, 0.058, 0.85],
  [ 0.094, 1.656, 0.068, 0.066, 0.054, 1],
  [ 0.160, 1.672, 0.070, 0.070, 0.056, 1],
  [ 0.218, 1.660, 0.046, 0.038, 0.034, 1],
];
const NK = SPINE.length;
export const HIP_C = V(-0.21, 0.935, 0);          // torso pivot
const HEAD_PIVOT = V(SPINE[9][0], SPINE[9][1], 0);
export const PEL = {
  hipL: V(-0.205, 0.955, -0.095), hipR: V(-0.205, 0.955, 0.095),
  shoulderL: V(-0.085, 1.265, -0.148), shoulderR: V(-0.085, 1.265, 0.148),
  thigh: 0.45, shin: 0.37, humerus: 0.25, forearm: 0.27,
};

function catmull1(keys, t) { // keys at uniform params
  const n = keys.length - 1;
  const f = clamp(t, 0, 1) * n; const i = Math.min(n - 1, Math.floor(f)); const u = f - i;
  const p0 = keys[Math.max(0, i - 1)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(n, i + 2)];
  const u2 = u * u, u3 = u2 * u;
  return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
}

// ---------------------------------------------------------------------------------------------
// Feather geometry: root at origin, shaft along +X (length L), vane across Y, top surface normal +Z.
// bend: downward curvature; curl: tight curl (wrap); cup: edge droop; asym: inner vane ratio.
// ---------------------------------------------------------------------------------------------
function featherGeo(L, W, { bend = 0.6, curl = 0, cup = 0.25, asym = 0.15, tip = 0.35, nx = 12, ny = 6, twist = 0 } = {}) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= nx; i++) {
    const t = i / nx, s = t * L;
    // shaft centreline
    let sx, sz, tx, tz;
    if (curl > 0) { const a = s * curl; sx = Math.sin(a) / curl; sz = (Math.cos(a) - 1) / curl; tx = Math.cos(a); tz = -Math.sin(a); }
    else { sx = s; sz = -bend * s * s; const d = Math.hypot(1, 2 * bend * s); tx = 1 / d; tz = -2 * bend * s / d; }
    // outline width
    const wt = t < tip ? 0.55 + 0.45 * Math.sin((t / tip) * Math.PI / 2) : Math.sqrt(Math.max(0, 1 - Math.pow((t - tip) / (1 - tip), 2.2)));
    const wA = W * wt * (1 - asym), wB = W * wt * (1 + asym);
    const tw = twist * t;
    for (let j = 0; j <= ny; j++) {
      const v = (j / ny) * 2 - 1;
      const yy = v < 0 ? v * wB : v * wA;
      const droop = -cup * Math.pow(Math.abs(v), 2) * W * wt - 0.0015 * (1 - Math.abs(v)) * -1;
      // normal of shaft in XZ plane: n = (-tz, tx)
      const nxp = -tz, nzp = tx;
      const ry = yy * Math.cos(tw), rz = yy * Math.sin(tw);
      pos.push(sx + nxp * (droop + rz), ry, sz + nzp * (droop + rz));
      uv.push((v + 1) / 2, t);
    }
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const a = i * (ny + 1) + j, b = a + ny + 1, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// colour a feather geometry: root AO, tip colour
function colourFeather(g, base, tipCol = null, tipFrom = 0.6, aoRoot = 0.55) {
  const n = g.attributes.position.count, uv = g.attributes.uv, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = uv.getY(i), v = Math.abs(uv.getX(i) * 2 - 1);
    const ao = aoRoot + (1 - aoRoot) * smoothstep(0.0, 0.55, t);
    let col = base;
    if (tipCol) { const k = smoothstep(tipFrom, tipFrom + 0.25, t + v * 0.08); col = [lerp(base[0], tipCol[0], k), lerp(base[1], tipCol[1], k), lerp(base[2], tipCol[2], k)]; }
    const edge = 1 - 0.06 * v;
    c[i * 3] = col[0] * ao * edge; c[i * 3 + 1] = col[1] * ao * edge; c[i * 3 + 2] = col[2] * ao * edge;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const basisM = (x, y, z, p) => new THREE.Matrix4().makeBasis(x, y, z).setPosition(p);

// ---------------------------------------------------------------------------------------------
export function pelicanMaterials(T) {
  const featherBody = new THREE.MeshPhysicalMaterial({
    vertexColors: true, map: T.plumage.map, normalMap: T.plumage.normalMap, normalScale: new THREE.Vector2(0.38, 0.38),
    roughness: 0.78, sheen: 1.0, sheenColor: new THREE.Color(1.0, 0.96, 0.9), sheenRoughness: 0.42, envMapIntensity: 0.85,
  });
  patch(featherBody, { rim: 0.85, translucency: { color: new THREE.Color(1.0, 0.82, 0.62), amount: 0.12, wrap: 0.06 } });
  const featherFlight = new THREE.MeshPhysicalMaterial({
    vertexColors: true, map: T.feather.map, normalMap: T.feather.normalMap, normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.66, sheen: 0.9, sheenColor: new THREE.Color(1.0, 0.97, 0.93), sheenRoughness: 0.38, side: THREE.DoubleSide, envMapIntensity: 0.9,
  });
  patch(featherFlight, { rim: 0.8, translucency: { color: new THREE.Color(1.0, 0.85, 0.65), amount: 0.32, wrap: 0.05 } });
  const bill = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.36, clearcoat: 0.45, clearcoatRoughness: 0.28, sheen: 0.25, sheenColor: new THREE.Color(1, 0.8, 0.6), envMapIntensity: 1.0 });
  patch(bill, { rim: 0.5, translucency: { color: new THREE.Color(1.0, 0.42, 0.16), amount: 0.75, wrap: 0.22 } });
  const pouch = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.35, sheen: 0.4, sheenColor: new THREE.Color(1, 0.75, 0.5), side: THREE.DoubleSide, envMapIntensity: 0.9 });
  patch(pouch, { rim: 0.5, translucency: { color: new THREE.Color(1.0, 0.5, 0.18), amount: 1.25, wrap: 0.3 } });
  const skin = new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#f0a273'), normalMap: T.leather.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.52, sheen: 0.35, sheenColor: new THREE.Color(1, 0.8, 0.65), clearcoat: 0.15, clearcoatRoughness: 0.5 });
  patch(skin, { rim: 0.4, translucency: { color: new THREE.Color(1.0, 0.45, 0.25), amount: 0.45, wrap: 0.12 } });
  const web = new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#ee9a6a'), roughness: 0.5, sheen: 0.3, side: THREE.DoubleSide });
  patch(web, { translucency: { color: new THREE.Color(1.0, 0.45, 0.22), amount: 0.9, wrap: 0.2 } });
  const eye = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.06, clearcoat: 1.0, clearcoatRoughness: 0.0, envMapIntensity: 2.2, metalness: 0 });
  const lid = new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#f1b48c'), roughness: 0.45, sheen: 0.3 });
  patch(lid, { translucency: { color: new THREE.Color(1.0, 0.5, 0.3), amount: 0.4 } });
  const claw = new THREE.MeshStandardMaterial({ color: 0x3a2d26, roughness: 0.35 });
  return { featherBody, featherFlight, bill, pouch, skin, web, eye, lid, claw };
}

// ---------------------------------------------------------------------------------------------
export function buildPelican(T) {
  const M = pelicanMaterials(T);
  const group = new THREE.Group(); group.name = 'pelican';
  const NR = 168, NA = 56;

  // ---------- body loft ----------
  const body = new Loft(NR, NA, { capStart: true, capEnd: true, colors: true, uRepeat: 9, vRepeat: 7 });
  const bodyMesh = new THREE.Mesh(body.geometry, M.featherBody);
  bodyMesh.castShadow = true; bodyMesh.receiveShadow = true; bodyMesh.frustumCulled = false;
  group.add(bodyMesh);
  const keyW = SPINE.map((k) => k[2]), keyHt = SPINE.map((k) => k[3]), keyHb = SPINE.map((k) => k[4]), keyHead = SPINE.map((k) => k[5]);
  // static vertex colours: cream (belly) -> white (back), AO in neck/body crease, peach facial skin, yellow breast patch
  const ringT = (i) => i / (NR - 1);
  const eyeT = 0.935, eyePhi = 0.30;
  for (let i = 0; i < NR; i++) {
    const t = ringT(i);
    for (let j = 0; j < NA; j++) {
      const phi = (j / NA) * TAU;
      const dors = Math.sin(phi); // +1 dorsal, -1 ventral
      let r = 0.955, g = 0.945, b = 0.925;
      // warm cream underneath
      const cream = smoothstep(0.2, -0.9, dors) * (1 - smoothstep(0.62, 0.8, t)) * 0.9;
      r -= 0.025 * cream; g -= 0.05 * cream; b -= 0.1 * cream;
      // pale yellow breast patch at the neck base
      const bp = Math.exp(-Math.pow((t - 0.43) / 0.06, 2)) * smoothstep(-0.2, -0.9, dors);
      r -= 0.0 * bp; g -= 0.04 * bp; b -= 0.17 * bp;
      // ambient occlusion: under-belly and throat crease
      const ao = 1 - 0.16 * smoothstep(-0.3, -1.0, dors) * (1 - smoothstep(0.5, 0.75, t)) - 0.08 * Math.exp(-Math.pow((t - 0.46) / 0.035, 2)) * smoothstep(0.2, -0.8, dors);
      // bare peach facial skin around the eye and lores
      const lat = Math.cos(phi);
      const dEye = Math.hypot((t - eyeT) / 0.035, (Math.abs(Math.atan2(dors, Math.abs(lat))) - eyePhi) / 0.42);
      const lore = smoothstep(0.955, 0.985, t) * smoothstep(-0.5, 0.2, dors) * (1 - smoothstep(0.5, 0.95, dors));
      const face = Math.max(smoothstep(1.25, 0.55, dEye), lore * 0.9);
      r = lerp(r, 0.96, face); g = lerp(g, 0.70, face); b = lerp(b, 0.50, face);
      // slightly greyish tail tip
      const tail = smoothstep(0.06, 0.0, t) * 0.08;
      body.setColor(i, j, r * ao - tail, g * ao - tail, b * ao - tail);
    }
  }
  const tmpCurvePts = Array.from({ length: NK }, () => new THREE.Vector3());
  const qTorso = new THREE.Quaternion(), qHead = new THREE.Quaternion(), qTmp = new THREE.Quaternion();
  const mTorso = new THREE.Matrix4(), mHead = new THREE.Matrix4();
  const restPts = SPINE.map((k) => V(k[0], k[1], 0));
  const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _c = new THREE.Vector3();
  const zAxis = V(0, 0, 1);
  function rebuildBody() {
    for (let k = 0; k < NK; k++) {
      const w = keyHead[k];
      _a.copy(restPts[k]).applyMatrix4(mTorso);
      _c.copy(restPts[k]).applyMatrix4(mHead);
      tmpCurvePts[k].copy(_a).lerp(_c, w);
    }
    for (let i = 0; i < NR; i++) {
      const t = ringT(i);
      crUniform(tmpCurvePts, t, _p, _t); _t.normalize();
      const hw = saturate(catmull1(keyHead, t));
      qTmp.copy(qTorso).slerp(qHead, hw);
      _b.copy(zAxis).applyQuaternion(qTmp);
      _b.addScaledVector(_t, -_b.dot(_t)).normalize();
      _n.crossVectors(_b, _t).normalize();
      const w = Math.max(0.004, catmull1(keyW, t)), ht = Math.max(0.003, catmull1(keyHt, t)), hb = Math.max(0.003, catmull1(keyHb, t));
      const A = (ht + hb) / 2, Cc = (ht - hb) / 2;
      // end rounding (tail tip & face)
      const endS = Math.min(1, Math.sqrt(Math.max(0, t / 0.012))), endE = Math.min(1, Math.sqrt(Math.max(0, (1 - t) / 0.018)));
      const ends = Math.min(endS, endE) * 0.9 + 0.1 * Math.min(endS, endE) ** 0.25;
      for (let j = 0; j < NA; j++) {
        const phi = (j / NA) * TAU;
        const cp = Math.cos(phi), sp = Math.sin(phi);
        const lat = w * cp * (1 + 0.06 * sp) * ends;
        const nn = (A * sp + Cc * sp * sp) * ends;
        body.setRing(i, j, _p.x + _b.x * lat + _n.x * nn, _p.y + _b.y * lat + _n.y * nn, _p.z + _b.z * lat + _n.z * nn);
      }
    }
    crUniform(tmpCurvePts, 0, _p, _t); _t.normalize();
    body.setPole(0, _p.x - _t.x * 0.004, _p.y - _t.y * 0.004, _p.z - _t.z * 0.004);
    crUniform(tmpCurvePts, 1, _p, _t); _t.normalize();
    body.setPole(1, _p.x + _t.x * 0.004, _p.y + _t.y * 0.004, _p.z + _t.z * 0.004);
    body.finish(false);
  }

  // ---------- head group: bill, pouch, eyes, lids, crest ----------
  const head = new THREE.Group(); group.add(head); head.matrixAutoUpdate = false;
  const billBase = V(0.198, 1.654, 0); // in rest (lean) space; head group uses rest-space coordinates
  const billDir = V(Math.cos(-0.30), Math.sin(-0.30), 0);
  const billLen = 0.44;
  let pouch = null;
  // upper mandible
  {
    const nR = 90, nA = 36;
    const L = new Loft(nR, nA, { capStart: false, capEnd: true, colors: true });
    for (let i = 0; i < nR; i++) {
      const s = i / (nR - 1);
      // centreline with gentle arch and hooked nail
      const x = s * billLen;
      let y = 0.006 * Math.sin(s * Math.PI) - smoothstep(0.9, 1.0, s) * 0.014;
      const w = lerp(0.047, 0.024, smoothstep(0, 0.75, s)) * (s > 0.86 ? 1 - smoothstep(0.86, 1.0, s) * 0.55 : 1);
      const th = lerp(0.03, 0.008, smoothstep(0.0, 0.6, s)) + smoothstep(0.88, 0.97, s) * 0.008 * (1 - smoothstep(0.97, 1, s));
      const bot = lerp(0.008, 0.003, s);
      const hook = smoothstep(0.93, 1.0, s);
      for (let j = 0; j < nA; j++) {
        const a = (j / nA) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const z = w * Math.sign(ca) * Math.pow(Math.abs(ca), 0.75);
        const top = sa > 0 ? th * Math.pow(sa, 0.65) + 0.0025 * Math.exp(-Math.pow(z / 0.005, 2)) * (1 - s * 0.6) : -bot * Math.pow(-sa, 0.8);
        const yy = y + top - hook * 0.006 * (1 - Math.abs(ca));
        const p = V(x, yy, z).applyAxisAngle(V(0, 0, 1), -0.30).add(billBase);
        L.setRing(i, j, p.x, p.y, p.z);
        // colour: peach-orange, rosier margins, bright nail
        const marg = smoothstep(0.6, 0.95, Math.abs(ca)) * 0.8;
        const nail = smoothstep(0.9, 0.97, s);
        let r = 0.95, g = lerp(0.37, 0.27, marg), b = lerp(0.15, 0.11, marg);
        r = lerp(r, 0.86, nail); g = lerp(g, 0.2, nail); b = lerp(b, 0.07, nail);
        const culm = Math.exp(-Math.pow(z / 0.007, 2)) * (sa > 0 ? 1 : 0) * 0.06;
        L.setColor(i, j, r + culm * 0.2, g + culm, b + culm * 0.5);
      }
    }
    const tipP = V(billLen + 0.004, -0.017, 0).applyAxisAngle(V(0, 0, 1), -0.30).add(billBase);
    L.setPole(1, tipP.x, tipP.y, tipP.z);
    L.finish();
    const m = new THREE.Mesh(L.geometry, M.bill); m.castShadow = true; m.receiveShadow = true; head.add(m);
  }
  // lower mandible rami + gular pouch (one closed loft hanging under the upper bill)
  {
    const nR = 80, nA = 40;
    const L = new Loft(nR, nA, { capStart: true, capEnd: true, colors: true });
    const x0 = -0.06; // starts back inside the head/throat
    for (let i = 0; i < nR; i++) {
      const s = i / (nR - 1);
      const x = lerp(x0, billLen * 0.97, s);
      const sb = saturate(x / billLen);
      const tuck = smoothstep(x0, 0.03, x); // 0 deep in the throat -> 1 at the gape
      const w = lerp(0.045, 0.02, smoothstep(0.1, 1.0, sb)) * (1 - smoothstep(0.93, 1.0, s) * 0.7) * lerp(0.55, 1, tuck);
      // pouch depth: deepest ~30% along the bill, sagging membrane
      const depthRaw = 0.014 + 0.07 * Math.sin(Math.PI * Math.pow(saturate((x - x0) / (billLen * 0.97 - x0)), 0.75)) * (1 - smoothstep(0.75, 1.0, s));
      const depth = depthRaw * lerp(0.35, 1, tuck);
      const yc = -0.011 - 0.003 * sb + (1 - tuck) * 0.012;
      for (let j = 0; j < nA; j++) {
        const a = (j / nA) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const z = w * ca * (sa < 0 ? 1 - 0.25 * Math.pow(-sa, 2) : 1);
        const yy = yc + (sa > 0 ? 0.004 * sa : depth * sa * (1 + 0.15 * Math.sin(x * 70) * 0.0));
        const p = V(x, yy, z).applyAxisAngle(V(0, 0, 1), -0.30).add(billBase);
        L.setRing(i, j, p.x, p.y, p.z);
        // pouch peach with yellowish base, rami edges rosier
        const ramus = smoothstep(0.75, 1.0, Math.abs(ca)) * (sa > -0.4 ? 1 : 0);
        const base = smoothstep(0.15, -0.05, sb);
        L.setColor(i, j, lerp(0.97, 0.93, ramus), lerp(0.46, 0.32, ramus) + base * 0.08, lerp(0.17, 0.12, ramus) - base * 0.04);
      }
    }
    {
      const a = V(x0 - 0.004, -0.012, 0).applyAxisAngle(V(0, 0, 1), -0.30).add(billBase);
      const b = V(billLen * 0.975, -0.016, 0).applyAxisAngle(V(0, 0, 1), -0.30).add(billBase);
      L.setPole(0, a.x, a.y, a.z); L.setPole(1, b.x, b.y, b.z);
    }
    L.finish();
    const m = new THREE.Mesh(L.geometry, M.pouch); m.castShadow = true; m.receiveShadow = true; head.add(m);
    m.matrixAutoUpdate = false;
    // sag weights for secondary jiggle: the hanging membrane moves, the rami (top) stay put
    const sag = new Float32Array(L.pos.length / 3);
    for (let i = 0; i < nR; i++) {
      const s = i / (nR - 1), along = Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.15)), 0.8);
      for (let j = 0; j <= nA; j++) { const a = ((j % nA) / nA) * TAU, sa = Math.sin(a); sag[i * (nA + 1) + j] = sa < 0 ? Math.pow(-sa, 1.4) * along : 0; }
    }
    pouch = { loft: L, mesh: m, base: L.pos.slice(), sag, pivot: V(-0.004, -0.008, 0).applyAxisAngle(V(0, 0, 1), -0.30).add(billBase) };
  }
  // eyes (on head side near bill base), lids, orbital ring
  const eyes = [];
  const eyeGeo = new THREE.SphereGeometry(0.0115, 28, 20);
  {
    const p = eyeGeo.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i) / 0.0115; // +z = outward (gaze)
      const pupil = smoothstep(0.86, 0.9, z), iris = smoothstep(0.5, 0.62, z);
      const col = [lerp(0.08, 0.20, iris) * (1 - pupil) + 0.01 * pupil, lerp(0.05, 0.08, iris) * (1 - pupil) + 0.008 * pupil, lerp(0.04, 0.05, iris) * (1 - pupil) + 0.008 * pupil];
      c[i * 3] = col[0]; c[i * 3 + 1] = col[1]; c[i * 3 + 2] = col[2];
    }
    eyeGeo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  const lidGeo = new THREE.SphereGeometry(0.0128, 28, 12, 0, TAU, 0, Math.PI / 2);
  const ringGeo = new THREE.TorusGeometry(0.0123, 0.0024, 8, 32);
  // eye placement is resolved after the first body build (rest pose)
  for (const side of [-1, 1]) {
    const e = new THREE.Group(); head.add(e);
    const ball = new THREE.Mesh(eyeGeo, M.eye); e.add(ball);
    const up = new THREE.Mesh(lidGeo, M.lid), lo = new THREE.Mesh(lidGeo, M.lid);
    const upP = new THREE.Group(), loP = new THREE.Group(); e.add(upP, loP); upP.add(up); loP.add(lo);
    up.rotation.x = 0; lo.rotation.x = Math.PI; // hemispheres: up covers +y, lo covers -y
    const ring = new THREE.Mesh(ringGeo, M.lid); e.add(ring);
    eyes.push({ side, g: e, upP, loP, ring, ball });
  }
  // crest tuft: tapered curved strands at the nape
  const crest = new THREE.Group(); head.add(crest);
  {
    const rr = mulberry32(31);
    const strands = [];
    for (let k = 0; k < 26; k++) {
      const a = (rr() - 0.5) * 1.8, len = 0.05 + rr() * 0.07;
      const pts = [];
      for (let q = 0; q <= 6; q++) { const u = q / 6; pts.push(V(-u * len, u * len * 0.25 - u * u * len * 0.45, Math.sin(a) * u * len * 0.5)); }
      const g = tubeAlong(new THREE.CatmullRomCurve3(pts), 10, 5, (u) => 0.0038 * (1 - u * 0.85), { caps: true });
      g.translate(0, (rr() - 0.5) * 0.01, Math.sin(a) * 0.012);
      strands.push(g);
    }
    const cm = new THREE.Mesh(mergeGeos(strands, true), M.featherBody); cm.castShadow = true;
    crest.add(cm);
    crest.position.set(SPINE[10][0] - 0.03, SPINE[10][1] + 0.04, 0);
  }

  // ---------- tail fan (torso space) ----------
  const tailG = new THREE.Group(); tailG.matrixAutoUpdate = false; group.add(tailG);
  const tailFeathers = [];
  {
    const root = V(-0.54, 1.004, 0);
    const n = 12;
    for (let k = 0; k < n; k++) {
      const f = (k / (n - 1)) * 2 - 1;
      const fan = f * 0.95;
      const len = 0.15 - Math.abs(f) * 0.03;
      const g = colourFeather(featherGeo(len, 0.05, { bend: 1.4, cup: 0.36, asym: 0.05, tip: 0.2 }), [0.94, 0.93, 0.9], [0.86, 0.84, 0.82], 0.75, 0.6);
      const m = new THREE.Mesh(g, M.featherFlight); m.castShadow = true; m.receiveShadow = true;
      const piv = new THREE.Group(); piv.position.copy(root).add(V(0, Math.abs(f) * -0.006 + 0.002 * (1 - Math.abs(f)), f * 0.03));
      // shaft points back (-X) fanning in z, slightly raised
      const dir = V(-Math.cos(fan), 0.2 + 0.06 * (1 - Math.abs(f)), Math.sin(fan) * 0.9).normalize();
      const nrm = V(0, 1, 0).sub(dir.clone().multiplyScalar(dir.y)).normalize();
      const yv = new THREE.Vector3().crossVectors(nrm, dir);
      piv.matrix.copy(basisM(dir, yv, nrm, piv.position)); piv.matrixAutoUpdate = false;
      piv.userData.rest = piv.matrix.clone();
      piv.add(m);
      tailG.add(piv);
      tailFeathers.push({ piv, f, seed: 100 + k });
    }
    // upper tail coverts
    for (let k = 0; k < 7; k++) {
      const f = (k / 6) * 2 - 1;
      const g = colourFeather(featherGeo(0.1, 0.034, { bend: 1.4, cup: 0.35, tip: 0.25 }), [0.95, 0.94, 0.92], null, 0.8, 0.7);
      const m = new THREE.Mesh(g, M.featherFlight); m.castShadow = true;
      const dir = V(-Math.cos(f * 0.6), 0.42, Math.sin(f * 0.6)).normalize();
      const nrm = V(0, 1, 0).sub(dir.clone().multiplyScalar(dir.y)).normalize();
      const p = V(-0.5, 1.03, f * 0.04);
      m.matrix.copy(basisM(dir, new THREE.Vector3().crossVectors(nrm, dir), nrm, p)); m.matrixAutoUpdate = false;
      tailG.add(m);
    }
  }

  // ---------- wings ----------
  const wings = [];
  for (const side of [-1, 1]) wings.push(buildWing(M, side));
  for (const w of wings) group.add(w.group);

  // ---------- legs & feet ----------
  const legs = [];
  for (const side of [-1, 1]) legs.push(buildLeg(M, side));
  for (const l of legs) group.add(l.group);

  // ---------- pose evaluation ----------
  const st = { roll: 0, yaw: 0 };
  const _eu = new THREE.Euler(), _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
  const CHEST = V(-0.2, 1.12, 0);
  function poseTorso(t, bike) {
    const ca = bike.crankAngle;
    const pump = 1 - coastAmount(t);
    const bob = 0.0045 * Math.cos(2 * ca) * pump + 0.0008 * bike.bump;
    const roll = 0.03 * Math.sin(ca) * pump + 0.006 * loopNoise(t, 41, 1, 3);
    const pitch = 0.012 * Math.cos(2 * ca + 0.4) * pump - 0.01 * coastAmount(t) + 0.006 * loopNoise(t, 42, 1, 2);
    const yaw = -0.02 * Math.sin(ca) * pump;
    st.roll = roll;
    qTorso.setFromEuler(_eu.set(roll, yaw, pitch, 'YXZ'));
    // calm breathing: 4 breaths per loop, girth expands more than height
    const br = 0.0065 * Math.sin(TAU * 4 * t / LOOP + 0.3);
    _m1.makeTranslation(CHEST.x, CHEST.y, 0).multiply(_m2.makeScale(1 + br, 1 + br * 0.35, 1 + br)).multiply(_m2.makeTranslation(-CHEST.x, -CHEST.y, 0));
    mTorso.makeTranslation(-HIP_C.x, -HIP_C.y, 0).multiply(_m1);
    mTorso.premultiply(_m2.makeRotationFromQuaternion(qTorso));
    mTorso.premultiply(_m2.makeTranslation(HIP_C.x, HIP_C.y + bob, 0));
  }
  // glance envelope: smootherstep rise with a gentle overshoot-and-settle, softer release
  function glance(t, a, b, r) {
    const ss = (x) => x * x * x * (x * (x * 6 - 15) + 10);
    const x = saturate((t - (a - r)) / r), y = saturate((t - b) / (r * 1.25));
    const rise = ss(x) + 0.09 * Math.sin(Math.PI * x) * x * x;
    const fall = ss(y) + 0.05 * Math.sin(Math.PI * y) * y;
    return rise * (1 - fall);
  }
  function headYaw(t) { return -0.30 * glance(t, 3.5, 5.0, 0.62) + 0.27 * glance(t, 7.7, 9.0, 0.58) + 0.03 * loopNoise(t, 51, 1, 3); }
  function poseHead(t, bike) {
    // stabilised: head keeps world-level orientation; only 22% of the torso bob reaches it
    const torsoPivot = _v1.copy(HEAD_PIVOT).applyMatrix4(mTorso);
    const p = _v2.copy(HEAD_PIVOT).lerp(torsoPivot, 0.22);
    const gS = glance(t, 3.5, 5.0, 0.62), gC = glance(t, 7.7, 9.0, 0.58);
    const yaw = headYaw(t);
    const pitch = -0.04 * gS + 0.035 * gC + 0.015 * loopNoise(t, 52, 2, 5) + 0.02;
    const roll = -bike.lean * 0.9 + 0.012 * loopNoise(t, 53, 1, 3) + 0.05 * gC;
    st.yaw = yaw;
    qHead.setFromEuler(_eu.set(roll, yaw, pitch, 'YXZ'));
    mHead.makeTranslation(-HEAD_PIVOT.x, -HEAD_PIVOT.y, 0);
    mHead.premultiply(_m2.makeRotationFromQuaternion(qHead));
    mHead.premultiply(_m2.makeTranslation(p.x, p.y, p.z));
    head.matrix.copy(mHead); head.matrixWorldNeedsUpdate = true;
  }
  // eye saccades: [time, forward gaze, pitch]; quick 70 ms darts, loop-periodic (last == first)
  const SACC = [[0.0, 0.16, 0.0], [1.15, 0.04, 0.04], [2.4, 0.22, -0.02], [3.55, -0.04, 0.03], [4.65, 0.12, 0.0], [6.0, 0.2, -0.03], [7.72, 0.0, 0.025], [9.15, 0.2, 0.0], [10.3, 0.09, 0.04], [11.25, 0.16, 0.0]];
  function gaze(t) {
    let g = SACC[SACC.length - 1][1], pt = SACC[SACC.length - 1][2];
    for (let i = 0; i < SACC.length; i++) {
      const prev = SACC[(i + SACC.length - 1) % SACC.length], cur = SACC[i];
      const k = smoothstep(cur[0], cur[0] + 0.07, t);
      if (t >= cur[0]) { g = lerp(prev[1], cur[1], k); pt = lerp(prev[2], cur[2], k); }
    }
    return [g, pt];
  }
  function blink(t) {
    const times = [2.1, 6.25, 6.55, 10.4];
    let c = 0;
    for (const b of times) { const d = t - b; if (d > -0.06 && d < 0.16) c = Math.max(c, d < 0 ? 1 + d / 0.06 : d < 0.04 ? 1 : 1 - (d - 0.04) / 0.12); }
    return smoothstep(0, 1, c);
  }

  // place eyes from rest pose body
  mTorso.identity(); mHead.identity(); qTorso.identity(); qHead.identity();
  rebuildBody();
  {
    const i = Math.round(eyeT * (NR - 1));
    for (const e of eyes) {
      const phi = e.side > 0 ? eyePhi : Math.PI - eyePhi;
      const j = Math.round((phi / TAU) * NA) % NA;
      const k = (i * (NA + 1) + j) * 3;
      const p = V(body.pos[k], body.pos[k + 1], body.pos[k + 2]);
      const n = V(body.nrm[k], body.nrm[k + 1], body.nrm[k + 2]).normalize();
      e.g.position.copy(p).addScaledVector(n, -0.0042);
      // orient: local +Z (gaze) along outward normal, local +Y up
      const zA = n.clone(), yA = V(0, 1, 0).sub(zA.clone().multiplyScalar(zA.y)).normalize(), xA = new THREE.Vector3().crossVectors(yA, zA);
      e.g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, zA));
      e.ring.position.z = 0.0058;
    }
  }

  const tmpM = new THREE.Matrix4(), tmpM2 = new THREE.Matrix4();
  const TAIL_ROOT = V(-0.54, 1.004, 0);
  function update(t, bike) {
    poseTorso(t, bike);
    poseHead(t, bike);
    rebuildBody();
    // tail: counter-balances the torso roll (rudder-like), slight lift on the down-beat
    const tYaw = -st.roll * 1.7 + 0.03 * loopNoise(t, 91, 2, 5), tPitch = 0.02 * Math.cos(2 * bike.crankAngle) * (1 - coastAmount(t)) + 0.015 * loopNoise(t, 92, 3, 7);
    tmpM.makeTranslation(TAIL_ROOT.x, TAIL_ROOT.y, 0).multiply(tmpM2.makeRotationY(tYaw)).multiply(tmpM2.makeRotationZ(tPitch)).multiply(tmpM2.makeTranslation(-TAIL_ROOT.x, -TAIL_ROOT.y, 0));
    tailG.matrix.multiplyMatrices(mTorso, tmpM); tailG.matrixWorldNeedsUpdate = true;
    // tail flutter
    for (const tf of tailFeathers) {
      const fl = loopNoise(t, tf.seed, 19, 27) * 0.05 + loopNoise(t, tf.seed + 50, 2, 4) * 0.04;
      tmpM.makeRotationY(fl * 0.4).multiply(tmpM2.makeRotationZ(fl));
      tf.piv.matrix.copy(tf.piv.userData.rest).multiply(tmpM);
    }
    // gular pouch: soft-body jiggle (pedal pumping, cobbles, lag behind head turns) + a little greeting "smile"
    {
      const ca = bike.crankAngle, pump = 1 - coastAmount(t);
      const yawRate = (headYaw(t + 0.02) - headYaw(t - 0.02)) / 0.04;
      const jy = 0.0034 * Math.sin(2 * ca - 1.1) * pump + 0.0024 * loopNoise(t, 81, 25, 31) + 0.0012 * loopNoise(t, 82, 3, 6);
      const jz = 0.0018 * Math.sin(ca - 0.7) * pump + 0.001 * loopNoise(t, 83, 4, 8) - 0.0045 * yawRate;
      const L = pouch.loft, P = L.pos, B = pouch.base, W = pouch.sag;
      for (let v = 0, n = W.length; v < n; v++) { const w = W[v]; const k = v * 3; P[k] = B[k]; P[k + 1] = B[k + 1] + jy * w; P[k + 2] = B[k + 2] + jz * w; }
      L.finish(false);
      const open = 0.06 * glance(t, 8.05, 8.55, 0.16) + 0.012 * glance(t, 4.2, 4.5, 0.12);
      const pv = pouch.pivot;
      pouch.mesh.matrix.makeTranslation(pv.x, pv.y, pv.z).multiply(tmpM2.makeRotationZ(-open)).multiply(tmpM.makeTranslation(-pv.x, -pv.y, -pv.z));
      pouch.mesh.matrixWorldNeedsUpdate = true;
    }
    // eye saccades (eyes on the sides: +gaze turns each eye toward the bill)
    {
      const [g, pt] = gaze(t);
      for (const e of eyes) e.ball.rotation.set(-pt, g * e.side, 0);
    }
    // crest sway
    crest.rotation.set(loopNoise(t, 61, 7, 12) * 0.08, loopNoise(t, 62, 5, 9) * 0.1, loopNoise(t, 63, 9, 15) * 0.1 - 0.05);
    // blink
    const bl = blink(t);
    for (const e of eyes) {
      e.upP.rotation.x = lerp(-1.32, 0.02, bl);
      e.loP.rotation.x = lerp(1.25, -0.02, bl);
    }
    // wings
    for (let k = 0; k < 2; k++) wings[k].update(t, mTorso, bike.gripFrames[k]);
    // legs
    for (let k = 0; k < 2; k++) legs[k].update(t, mTorso, bike.pedalFrames[k]);
  }
  update(0, { crankAngle: 0, bump: 0, lean: 0, gripFrames: [new THREE.Matrix4(), new THREE.Matrix4()], pedalFrames: [new THREE.Matrix4(), new THREE.Matrix4()] });
  return { group, update, materials: M, wings, legs, head, body };
}

// ---------------------------------------------------------------------------------------------
// Wing: shoulder (torso) -> elbow -> wrist (on the handlebar grip). Leading-edge covert loft rebuilt
// every frame; feathers rigidly bound to humerus / forearm / hand frames.
// ---------------------------------------------------------------------------------------------
const armThick = (u) => lerp(0.046, 0.023, smoothstep(0, 1, u));
function buildWing(M, side) {
  const group = new THREE.Group();
  const S0 = side < 0 ? PEL.shoulderL : PEL.shoulderR;
  const L1 = PEL.humerus, L2 = PEL.forearm;
  const pole = V(-0.55, 0.32, 0.78 * side).normalize();
  const arm = new Loft(40, 20, { capStart: true, capEnd: true, uRepeat: 1.3, vRepeat: 1, colors: true });
  for (let i = 0; i < 40; i++) for (let j = 0; j < 20; j++) { const a = (j / 20) * TAU; const k = 0.93 + 0.05 * Math.sin(a); arm.setColor(i, j, 0.96 * k, 0.955 * k, 0.94 * k); }
  const armMesh = new THREE.Mesh(arm.geometry, M.featherBody); armMesh.castShadow = true; armMesh.receiveShadow = true; armMesh.frustumCulled = false;
  group.add(armMesh);
  // bone groups
  const bones = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
  for (const b of bones) { b.matrixAutoUpdate = false; group.add(b); }
  const S = new THREE.Vector3(), E = new THREE.Vector3(), W = new THREE.Vector3();
  const frames = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()];
  const out = V(0, 0, side);
  const gc = new THREE.Vector3(), gx = new THREE.Vector3(), gy = new THREE.Vector3(), hz = new THREE.Vector3(), wn = new THREE.Vector3();
  const tx = new THREE.Vector3(), ty = new THREE.Vector3(), tz = new THREE.Vector3(), ta = new THREE.Vector3();
  const mk = (a, b, m) => {
    tx.subVectors(b, a).normalize();
    tz.copy(wn).addScaledVector(tx, -wn.dot(tx)).normalize();
    ty.crossVectors(tz, tx);
    m.makeBasis(tx, ty, tz).setPosition(a);
  };
  function solve(mTorso, grip) {
    S.copy(S0).applyMatrix4(mTorso);
    gc.setFromMatrixPosition(grip);
    gx.setFromMatrixColumn(grip, 0); // along grip (backwards)
    gy.setFromMatrixColumn(grip, 1); // up
    W.copy(gc).addScaledVector(gy, 0.024).addScaledVector(gx, -0.012);
    solveIK2(S, W, L1, L2, pole, E);
    wn.subVectors(E, S).cross(ta.subVectors(W, S)).normalize().multiplyScalar(side);
    mk(S, E, frames[0]); mk(E, W, frames[1]);
    // hand frame from grip: x along grip, y up, z outward (away from bike)
    hz.setFromMatrixColumn(grip, 2).multiplyScalar(side < 0 ? -1 : 1);
    frames[2].makeBasis(gx, gy, hz).setPosition(gc);
  }
  // rest pose (bike at rest): approximate grip frame for building
  const restGrip = new THREE.Matrix4();
  {
    const dir = V(-0.993, 0.028, 0.12 * side).normalize();
    const up = V(0, 1, 0).sub(dir.clone().multiplyScalar(dir.y)).normalize();
    restGrip.makeBasis(dir, up, new THREE.Vector3().crossVectors(dir, up)).setPosition(V(0.101, 0.885, 0.284 * side));
  }
  solve(new THREE.Matrix4(), restGrip);
  const restInv = frames.map((f) => f.clone().invert());
  const restS = S.clone(), restE = E.clone(), restW = W.clone();
  // ---- feather layout (rest pose, lean space) ----
  const pieces = [[], [], []];
  const rr = mulberry32(side > 0 ? 7 : 8);
  const armCurve = new THREE.CatmullRomCurve3([restS.clone(), restS.clone().lerp(restE, 0.5).addScaledVector(pole, 0.01), restE.clone(), restE.clone().lerp(restW, 0.5), restW.clone()]);
  const lenArm = armCurve.getLength();
  const addFeather = (bone, g, root, dir, nrm) => {
    const d = dir.clone().normalize();
    const nn = nrm.clone().sub(d.clone().multiplyScalar(nrm.dot(d))).normalize();
    const y = new THREE.Vector3().crossVectors(nn, d);
    const m = basisM(d, y, nn, root);
    g.applyMatrix4(m);
    g.applyMatrix4(restInv[bone]);
    pieces[bone].push(g);
  };
  const boneAt = (u) => (u < 0.47 ? 0 : 1);
  const offAt = (u) => armThick(u) * 0.9;
  // hanging direction: down & back, outward normal
  const hangDir = (u, back = 0.5) => V(-back, -1, 0).normalize();
  // secondaries + tertials (long, hang from the arm like a cape along the body side)
  const nSec = 15;
  for (let k = 0; k < nSec; k++) {
    const u = 0.18 + (k / (nSec - 1)) * 0.74;
    const root = armCurve.getPointAt(u);
    const tan = armCurve.getTangentAt(u);
    const len = 0.2 + 0.05 * Math.sin(u * Math.PI) - (u > 0.85 ? (u - 0.85) * 0.4 : 0);
    const dir = hangDir(u, 0.55 + 0.25 * (1 - u)).addScaledVector(tan, -0.25).normalize();
    const nrm = out.clone().addScaledVector(V(0, 0.2, 0), 1).normalize();
    const g = colourFeather(featherGeo(len, 0.032, { bend: 0.9, cup: 0.22, asym: 0.25, tip: 0.3 }), [0.95, 0.94, 0.91], u > 0.55 ? [0.36, 0.35, 0.36] : [0.9, 0.88, 0.86], 0.72, 0.55);
    root.addScaledVector(out, offAt(u) * 0.6 + 0.004 + k * 0.0011).addScaledVector(V(0, -1, 0), 0.045);
    addFeather(boneAt(u), g, root, dir, nrm);
  }
  // greater + median + lesser coverts (shingled rows)
  const rows = [
    { n: 16, len: 0.125, w: 0.038, drop: 0.04, off: 0.004 }, { n: 18, len: 0.088, w: 0.034, drop: 0.014, off: 0.01 },
    { n: 20, len: 0.062, w: 0.03, drop: -0.01, off: 0.015 }, { n: 22, len: 0.046, w: 0.026, drop: -0.03, off: 0.012 },
  ];
  for (const row of rows) for (let k = 0; k < row.n; k++) {
    const u = 0.08 + (k / (row.n - 1)) * 0.86;
    const root = armCurve.getPointAt(u);
    const tan = armCurve.getTangentAt(u);
    const dir = hangDir(u, 0.7).addScaledVector(tan, -0.35).normalize();
    const nrm = out.clone().addScaledVector(V(0, 0.35, 0), 1).normalize();
    const g = colourFeather(featherGeo(row.len * (0.92 + rr() * 0.16), row.w, { bend: 1.9, cup: 0.42, asym: 0.1, tip: 0.42 }), [0.96, 0.95, 0.93], null, 0.8, 0.72);
    root.addScaledVector(out, offAt(u) + row.off + k * 0.0004).addScaledVector(V(0, -1, 0), row.drop);
    addFeather(boneAt(u), g, root, dir, nrm);
  }
  // scapulars (shoulder cape feathers lying over the humerus toward the back)
  for (let k = 0; k < 7; k++) {
    const u = 0.02 + k * 0.05;
    const root = armCurve.getPointAt(u).add(V(0, 0.02, 0));
    const dir = V(-1, -0.25, 0.1 * side).normalize();
    const g = colourFeather(featherGeo(0.13, 0.034, { bend: 1.4, cup: 0.3, tip: 0.3 }), [0.96, 0.95, 0.93], null, 0.8, 0.7);
    root.addScaledVector(out, 0.03 + k * 0.002);
    addFeather(0, g, root, dir, out.clone().add(V(0, 0.6, 0)).normalize());
  }
  // hand: "finger" primaries curling around the grip + long dark primaries trailing down
  const handPieces = [];
  for (let k = 0; k < 5; k++) {
    const ax = -0.042 + k * 0.021;
    const g = colourFeather(featherGeo(0.105, 0.012, { curl: 1 / 0.026, cup: 0.15, asym: 0.1, tip: 0.25, nx: 16 }), [0.95, 0.94, 0.92], [0.34, 0.33, 0.34], 0.7, 0.75);
    // local: shaft +X -> outward (hand z), normal +Z -> up (hand y)
    const m = new THREE.Matrix4().makeBasis(V(0, 0, 1), V(-1, 0, 0), V(0, 1, 0)).setPosition(V(ax, 0.0215, -0.004));
    g.applyMatrix4(m); handPieces.push(g);
  }
  for (let k = 0; k < 5; k++) {
    const g = colourFeather(featherGeo(0.2 - k * 0.012, 0.026, { bend: 1.1, cup: 0.2, asym: 0.3, tip: 0.3 }), [0.92, 0.91, 0.89], [0.12, 0.12, 0.13], 0.42, 0.65);
    const a = -1.1 - k * 0.12;
    const dir = V(Math.cos(a) * 0.55, Math.sin(a), 0.25).normalize(); // hand-local: x along grip (back), y up, z out
    const nrm = V(0, 0.15, 1).normalize();
    const d = dir.clone(), nn = nrm.clone().sub(d.clone().multiplyScalar(nrm.dot(d))).normalize();
    g.applyMatrix4(basisM(d, new THREE.Vector3().crossVectors(nn, d), nn, V(-0.03 + k * 0.006, 0.018, 0.028 + k * 0.003)));
    handPieces.push(g);
  }
  const boneMeshes = [];
  for (let b = 0; b < 2; b++) {
    const geo = mergeGeos(pieces[b], true);
    const m = new THREE.Mesh(geo, M.featherFlight); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    bones[b].add(m); boneMeshes.push(m);
  }
  const handMesh = new THREE.Mesh(mergeGeos(handPieces, true), M.featherFlight); handMesh.castShadow = true; handMesh.receiveShadow = true; handMesh.frustumCulled = false;
  bones[2].add(handMesh);
  // carpal knob
  const knobG = new THREE.SphereGeometry(0.024, 18, 14); knobG.setAttribute('color', new THREE.BufferAttribute(new Float32Array(knobG.attributes.position.count * 3).fill(0.95), 3));
  const knob = new THREE.Mesh(knobG, M.featherBody); knob.scale.set(1.3, 1, 1); knob.position.set(-0.012, 0.022, 0.004); knob.castShadow = true;
  bones[2].add(knob);
  const armS = new CRSampler(40), armPts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const ab = new THREE.Vector3(), ah = new THREE.Vector3();
  function rebuildArm() {
    armPts[0].copy(S); armPts[1].copy(S).lerp(E, 0.5); armPts[2].copy(E); armPts[3].copy(E).lerp(W, 0.5); armPts[4].copy(W);
    armS.sample(armPts);
    const n = wn;
    for (let i = 0; i < 40; i++) {
      const u = i / 39;
      const p = armS.P[i], tmpTan = armS.T[i];
      const b = ab.copy(n).addScaledVector(tmpTan, -n.dot(tmpTan)).normalize();  // wing-plane normal (outward)
      const h = ah.crossVectors(b, tmpTan).normalize();                          // in-plane
      const endK = Math.min(1, Math.sqrt(Math.min(u, 1 - u) / 0.04) + 0.15);
      const thick = armThick(u) * endK;
      const chord = lerp(0.054, 0.028, u) * endK;
      for (let j = 0; j < 20; j++) {
        const a = (j / 20) * TAU, sa = Math.sin(a);
        const x = Math.cos(a) * thick, y = sa * chord - chord * 0.05;
        arm.setRing(i, j, p.x + b.x * x + h.x * y, p.y + b.y * x + h.y * y, p.z + b.z * x + h.z * y);
      }
    }
    { const t0 = armS.T[0]; arm.setPole(0, S.x - t0.x * 0.01, S.y - t0.y * 0.01, S.z - t0.z * 0.01); }
    { const t1 = armS.T[39]; arm.setPole(1, W.x + t1.x * 0.01, W.y + t1.y * 0.01, W.z + t1.z * 0.01); }
    arm.finish(false);
  }
  return {
    group, S, E, W,
    update(t, mTorso, grip) {
      solve(mTorso, grip);
      for (let b = 0; b < 3; b++) { bones[b].matrix.copy(frames[b]); bones[b].matrixWorldNeedsUpdate = true; }
      // wingtip flutter on long primaries (hand) — small rotation about grip axis
      const fl = loopNoise(t, 70 + side, 17, 25) * 0.035 + loopNoise(t, 72 + side, 2, 4) * 0.02;
      handMesh.rotation.set(fl, 0, 0);
      rebuildArm();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Leg: hip (torso) -> knee -> ankle (on pedal). Feathered thigh + bare shin rebuilt each frame;
// webbed foot rigid in the pedal frame (so it can never detach).
// ---------------------------------------------------------------------------------------------
function buildLeg(M, side) {
  const group = new THREE.Group();
  const H0 = side < 0 ? PEL.hipL : PEL.hipR;
  const L1 = PEL.thigh, L2 = PEL.shin;
  const pole = V(1, 0.05, 0.22 * side).normalize();
  const thigh = new Loft(30, 18, { capStart: true, capEnd: true, uRepeat: 2, vRepeat: 3, colors: true });
  for (let i = 0; i < 30; i++) for (let j = 0; j < 18; j++) { const u = i / 29; const k = 0.9 + 0.08 * u; thigh.setColor(i, j, 0.95 * k, 0.94 * k, 0.92 * k); }
  const thighMesh = new THREE.Mesh(thigh.geometry, M.featherBody); thighMesh.castShadow = true; thighMesh.receiveShadow = true; thighMesh.frustumCulled = false;
  const shin = new Loft(40, 14, { capStart: true, capEnd: true, uRepeat: 6, vRepeat: 2 });
  const shinMesh = new THREE.Mesh(shin.geometry, M.skin); shinMesh.castShadow = true; shinMesh.receiveShadow = true; shinMesh.frustumCulled = false;
  group.add(thighMesh, shinMesh);
  const fringeGeo = colourFeather(featherGeo(0.075, 0.03, { bend: 1.6, cup: 0.4, tip: 0.25 }), [0.95, 0.94, 0.92], null, 0.8, 0.7);
  const fringeIM = new THREE.InstancedMesh(fringeGeo, M.featherFlight, 11); fringeIM.castShadow = true; fringeIM.receiveShadow = true; fringeIM.frustumCulled = false; group.add(fringeIM);
  const fringe = { length: 11 };
  // foot (pedal-local): toes over the pedal, webbing between, claws
  const foot = new THREE.Group(); foot.matrixAutoUpdate = false; group.add(foot);
  const footBase = V(-0.012, 0.031, 0);
  const ANKLE = V(-0.035, 0.062, 0);
  {
    const toes = [], webs = [], claws = [];
    const spread = [-0.5, -0.17, 0.17, 0.5].map((a) => a * (side < 0 ? -1 : 1) * -1);
    const lens = [0.085, 0.118, 0.126, 0.108];
    const curves = [];
    for (let k = 0; k < 4; k++) {
      const a = spread[k], L = lens[k];
      const pts = [];
      for (let q = 0; q <= 8; q++) {
        const u = q / 8; const x = u * L;
        const overEdge = Math.max(0, x - 0.075);
        pts.push(V(footBase.x - 0.01 + Math.cos(a) * x, footBase.y - 0.003 * u - overEdge * overEdge * 5.5, footBase.z + Math.sin(a) * x * (1 - 0.2 * Math.max(0, x - 0.07) / 0.06)));
      }
      const c = new THREE.CatmullRomCurve3(pts);
      curves.push(c);
      toes.push(tubeAlong(c, 18, 10, (u) => lerp(0.0105, 0.0052, u) * (1 + 0.1 * Math.sin(u * 34)), { caps: true, ex: 1.15 }));
      const tip = c.getPointAt(1), tt = c.getTangentAt(1);
      const cg = new THREE.ConeGeometry(0.0045, 0.016, 8); cg.translate(0, 0.007, 0);
      cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), tt.clone().add(V(0, -0.6, 0)).normalize())); cg.translate(tip.x, tip.y, tip.z);
      claws.push(cg);
    }
    for (let k = 0; k < 3; k++) {
      const cA = curves[k], cB = curves[k + 1];
      const nu = 12, nv = 6, pos = [], idx = [];
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const a = cA.getPointAt(Math.min(1, u * 0.96)), b = cB.getPointAt(Math.min(1, u * 0.96));
        for (let j = 0; j <= nv; j++) {
          const v = j / nv;
          const scallop = Math.sin(v * Math.PI) * 0.22 * smoothstep(0.55, 1.0, u);
          const uu = Math.max(0, u - scallop);
          const pa = cA.getPointAt(uu * 0.96), pb = cB.getPointAt(uu * 0.96);
          const p = pa.clone().lerp(pb, v); p.y -= Math.sin(v * Math.PI) * 0.0015;
          pos.push(p.x, p.y, p.z);
        }
      }
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      webs.push(g);
    }
    // foot pad / heel
    const pad = new THREE.SphereGeometry(0.022, 16, 12); pad.scale(1.3, 0.6, 1.1); pad.translate(footBase.x - 0.004, footBase.y + 0.002, footBase.z);
    toes.push(pad);
    const tm = new THREE.Mesh(mergeGeos(toes), M.skin); tm.castShadow = true; tm.receiveShadow = true; foot.add(tm);
    const wm = new THREE.Mesh(mergeGeos(webs), M.web); wm.castShadow = true; wm.receiveShadow = true; foot.add(wm);
    const cm = new THREE.Mesh(mergeGeos(claws), M.claw); cm.castShadow = true; foot.add(cm);
  }
  const H = new THREE.Vector3(), K = new THREE.Vector3(), A = new THREE.Vector3(), FB = new THREE.Vector3();
  const thighPts = Array.from({ length: 4 }, () => new THREE.Vector3()), shinPts = Array.from({ length: 5 }, () => new THREE.Vector3());
  const fx = new THREE.Vector3(), fe1 = new THREE.Vector3(), fe2 = new THREE.Vector3(), fb = new THREE.Vector3(), fr = new THREE.Vector3(), fro = new THREE.Vector3();
  const fd = new THREE.Vector3(), fn = new THREE.Vector3(), fy = new THREE.Vector3(), fM = new THREE.Matrix4(), UP = V(0, 1, 0), XA = V(1, 0, 0);
  const thighR = (u, o) => { const r = lerp(0.08, 0.05, smoothstep(0, 1, u)) + smoothstep(0.8, 1.0, u) * 0.012; o[0] = r; o[1] = r * 0.94; return o; };
  const shinR = (u, o) => {
    const kneeB = Math.exp(-Math.pow((u - 0.22) / 0.08, 2)) * 0.006, ank = Math.exp(-Math.pow((u - 0.82) / 0.05, 2)) * 0.004;
    const r = lerp(0.034, 0.022, smoothstep(0.1, 0.8, u)) + kneeB * 1.3 + ank; o[0] = r; o[1] = r * 1.1; return o;
  };
  let lastClamp = false;
  const samplers = new Map(), tb = new THREE.Vector3(), tn = new THREE.Vector3(), Z = V(0, 0, 1), RR = [0, 0];
  const trig = new Map();
  function buildTube(loft, pts, rFn, nRad) {
    const n = loft.nRings;
    let smp = samplers.get(loft); if (!smp) { smp = new CRSampler(n); samplers.set(loft, smp); }
    let tr = trig.get(nRad); if (!tr) { tr = new Float64Array(nRad * 2); for (let j = 0; j < nRad; j++) { tr[j * 2] = Math.cos((j / nRad) * TAU); tr[j * 2 + 1] = Math.sin((j / nRad) * TAU); } trig.set(nRad, tr); }
    smp.sample(pts);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const p = smp.P[i], tt = smp.T[i];
      if (i === 0) { tb.crossVectors(tt, Z).normalize(); if (tb.lengthSq() < 0.5) tb.set(1, 0, 0); }
      else tb.addScaledVector(tt, -tb.dot(tt)).normalize();
      tn.crossVectors(tb, tt).normalize();
      const r = rFn(u, RR);
      for (let j = 0; j < nRad; j++) {
        const x = tr[j * 2] * r[0], y = tr[j * 2 + 1] * r[1];
        loft.setRing(i, j, p.x + tb.x * x + tn.x * y, p.y + tb.y * x + tn.y * y, p.z + tb.z * x + tn.z * y);
      }
    }
    const p0 = smp.P[0], t0 = smp.T[0], p1 = smp.P[n - 1], t1 = smp.T[n - 1];
    const r0 = rFn(0, RR)[0] * 0.6, r1 = rFn(1, RR)[0] * 0.6;
    loft.setPole(0, p0.x - t0.x * r0, p0.y - t0.y * r0, p0.z - t0.z * r0);
    loft.setPole(1, p1.x + t1.x * r1, p1.y + t1.y * r1, p1.z + t1.z * r1);
    loft.finish(false);
  }
  return {
    group, H, K, A,
    get clamped() { return lastClamp; },
    update(t, mTorso, pedal) {
      H.copy(H0).applyMatrix4(mTorso);
      A.copy(ANKLE).applyMatrix4(pedal);
      FB.copy(footBase).applyMatrix4(pedal);
      lastClamp = solveIK2(H, A, L1, L2, pole, K);
      foot.matrix.copy(pedal); foot.matrixWorldNeedsUpdate = true;
      // feathered thigh ("trousers"): from inside the body to just above the knee, fringe flare at the end
      thighPts[0].copy(H).lerp(K, -0.15); thighPts[1].copy(H).lerp(K, 0.3); thighPts[2].copy(H).lerp(K, 0.62); thighPts[3].copy(H).lerp(K, 0.96);
      buildTube(thigh, thighPts, thighR, 18);
      // fringe: feathers pointing down the leg around the thigh end
      {
        const ax = fx.subVectors(K, H).normalize();
        const ref = Math.abs(ax.y) < 0.9 ? UP : XA;
        const e1 = fe1.crossVectors(ax, ref).normalize(), e2 = fe2.crossVectors(ax, e1);
        const base = fb.copy(H).lerp(K, 0.8);
        for (let k = 0; k < fringe.length; k++) {
          const a = (k / fringe.length) * TAU + 0.3 * side;
          const radial = fr.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
          const root = fro.copy(base).addScaledVector(radial, 0.052);
          const dir = fd.copy(ax).addScaledVector(radial, 0.25).normalize();
          const nrm = fn.copy(radial).addScaledVector(dir, -radial.dot(dir)).normalize();
          fy.crossVectors(nrm, dir);
          fM.makeBasis(dir, fy, nrm).setPosition(root);
          fringeIM.setMatrixAt(k, fM);
        }
        fringeIM.instanceMatrix.needsUpdate = true;
      }
      // bare shin: from mid-thigh through knee, ankle and down into the foot base (continuous)
      shinPts[0].copy(H).lerp(K, 0.55); shinPts[1].copy(K); shinPts[2].copy(K).lerp(A, 0.5); shinPts[3].copy(A); shinPts[4].copy(FB);
      buildTube(shin, shinPts, shinR, 14);
    },
  };
}
