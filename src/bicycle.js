// Vintage cherry-red step-through cruiser. Local frame: +X forward, +Y up, +Z = rider's right.
// Drivetrain is placed on the camera-facing (-Z) side.
import * as THREE from 'three';
import { WHEEL_R, SPEED, TAU, LOOP, crankRevs, coastAmount, COAST, loopNoise, Loft, tubeAlong, mergeGeos, roundedBox, mod, clamp, lerp, smoothstep, TRACK, mergeStaticChildren } from './util.js';
import { patch, G } from './materials.js';
import { buildBasket } from './basket.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
export const BELL_TIMES = [8.34, 8.56];
export const BIKE = {
  R: WHEEL_R,
  rear: V(-0.56, WHEEL_R, 0), front: V(0.56, WHEEL_R, 0),
  bb: V(-0.07, 0.285, 0),
  headBottom: V(0.405, 0.60, 0),
  steerAxis: V(-Math.cos(69 * Math.PI / 180), Math.sin(69 * Math.PI / 180), 0).normalize(),
  seatDir: V(-Math.cos(72 * Math.PI / 180), Math.sin(72 * Math.PI / 180), 0).normalize(),
  crank: 0.165, pedalZ: 0.168,
};
BIKE.headTop = BIKE.headBottom.clone().addScaledVector(BIKE.steerAxis, 0.16);
BIKE.seatCluster = BIKE.bb.clone().addScaledVector(BIKE.seatDir, 0.47);
BIKE.saddleClamp = BIKE.bb.clone().addScaledVector(BIKE.seatDir, 0.585);

function lathe(profile, seg = 32) { return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg); }
const axisZ = (g) => { g.rotateX(Math.PI / 2); return g; }; // lathe Y axis -> Z axis

function tube(points, r, seg = 48, rad = 12, closed = false) {
  const c = new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  return new THREE.TubeGeometry(c, seg, r, rad, closed);
}
function taperTube(points, rFn, seg = 48, rad = 14) {
  const c = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return tubeAlong(c, seg, rad, rFn, { caps: true });
}
function cylBetween(a, b, r, seg = 10, r2 = r) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r2, r, d.length(), seg, 1, false);
  g.translate(0, d.length() / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
  g.applyQuaternion(q); g.translate(a.x, a.y, a.z);
  return g;
}

export function bikeMaterials(T) {
  const paint = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#b3101e'), metalness: 0.35, roughness: 0.34, clearcoat: 1.0, clearcoatRoughness: 0.08,
    normalMap: T.flake, normalScale: new THREE.Vector2(0.18, 0.18), envMapIntensity: 1.25,
  });
  patch(paint, { rim: 0.5 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe9eaec, metalness: 1.0, roughness: 0.11, envMapIntensity: 1.35 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, metalness: 0.85, roughness: 0.38 });
  const tyre = new THREE.MeshStandardMaterial({ map: T.tyre.map, normalMap: T.tyre.normalMap, roughnessMap: T.tyre.roughnessMap, roughness: 1, envMapIntensity: 0.6 });
  const leather = new THREE.MeshPhysicalMaterial({ map: T.leather.map, normalMap: T.leather.normalMap, roughnessMap: T.leather.roughnessMap, roughness: 1, sheen: 0.35, sheenColor: new THREE.Color(0.6, 0.4, 0.25), sheenRoughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.45, envMapIntensity: 0.8 });
  const grip = new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#9e1520'), roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.4, sheen: 0.3, sheenColor: new THREE.Color(1, 0.5, 0.5) });
  const brass = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d9a64e'), metalness: 1.0, roughness: 0.2, envMapIntensity: 1.3 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
  const cream = new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#efe6cf'), roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
  return { paint, chrome, darkMetal, tyre, leather, grip, brass, rubber, cream };
}

// ------------------------------------------------------------------------------------------------
function wheelGroup(M, rear) {
  const R = WHEEL_R;
  const g = new THREE.Group();
  const spin = new THREE.Group(); g.add(spin);
  // tyre: balloon cross-section, lathe around axle
  const ar = 0.0265, az = 0.029, Rt = R - ar;
  const prof = [];
  for (let i = 0; i <= 30; i++) { const ph = -2.45 + (i / 30) * 4.9; prof.push([Rt + ar * Math.cos(ph), az * Math.sin(ph)]); }
  const tyreG = axisZ(lathe(prof, 160));
  const tm = new THREE.Mesh(tyreG, M.tyre); tm.castShadow = true; tm.receiveShadow = true; spin.add(tm);
  // rim
  const rim = axisZ(lathe([[0.268, -0.012], [0.274, -0.018], [0.292, -0.019], [0.296, -0.014], [0.293, -0.008], [0.293, 0.008], [0.296, 0.014], [0.292, 0.019], [0.274, 0.018], [0.268, 0.012], [0.266, 0.0], [0.268, -0.012]], 128));
  const rm = new THREE.Mesh(rim, M.chrome); rm.castShadow = true; rm.receiveShadow = true; spin.add(rm);
  // hub
  const hr = rear ? 0.024 : 0.016, fl = rear ? 0.031 : 0.028, fz = rear ? 0.034 : 0.03;
  const hub = axisZ(lathe([[0.006, -0.07], [0.009, -0.07], [0.009, -0.05], [hr * 0.8, -0.048], [hr, -fz - 0.004], [fl, -fz - 0.002], [fl, -fz + 0.003], [hr, -fz + 0.006], [hr * 0.85, 0], [hr, fz - 0.006], [fl, fz - 0.003], [fl, fz + 0.002], [hr, fz + 0.004], [hr * 0.8, 0.048], [0.009, 0.05], [0.009, 0.07], [0.006, 0.07]], 32));
  const hm = new THREE.Mesh(hub, M.chrome); hm.castShadow = true; spin.add(hm);
  // spokes: 36, 3-cross, two flanges
  const spokes = [];
  for (let side = 0; side < 2; side++) for (let i = 0; i < 18; i++) {
    const zf = side ? fz : -fz;
    const ha = (i / 18) * TAU + (side ? Math.PI / 18 : 0);
    const dir = i % 2 ? 1 : -1;
    const ra = ha + dir * (3 * TAU / 18) * 0.92;
    const a = V(Math.cos(ha) * (fl - 0.003), Math.sin(ha) * (fl - 0.003), zf);
    const b = V(Math.cos(ra) * 0.27, Math.sin(ra) * 0.27, side ? 0.004 : -0.004);
    spokes.push(cylBetween(a, b, 0.00115, 5));
    // nipple
    const nb = V(Math.cos(ra) * 0.272, Math.sin(ra) * 0.272, side ? 0.004 : -0.004);
    spokes.push(cylBetween(b, nb.clone().multiplyScalar(1.02), 0.0022, 6));
  }
  const sp = new THREE.Mesh(mergeGeos(spokes), M.chrome); sp.castShadow = true; sp.receiveShadow = true; spin.add(sp);
  // valve
  const valve = cylBetween(V(0.262, 0, 0), V(0.29, 0, 0), 0.003, 8);
  const vm = new THREE.Mesh(valve, M.chrome); spin.add(vm);
  // axle nuts (static)
  for (const z of [-0.075, 0.075]) { const n = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 6).rotateX(Math.PI / 2).translate(0, 0, z), M.chrome); g.add(n); }
  g.userData.spin = spin;
  return g;
}

function fenderGeo(Rf, a0, a1, halfW = 0.042, segs = 80) {
  // cross-section: shallow arc with rolled bead edges; swept around the axle
  const prof = [];
  const m = 16;
  for (let j = 0; j <= m; j++) {
    const s = -1 + (2 * j) / m;
    const z = s * halfW;
    const r = Rf - (s * s) * 0.016 - (Math.abs(s) > 0.92 ? (Math.abs(s) - 0.92) * 0.12 : 0);
    prof.push([r, z]);
  }
  const pos = [], nrm = [], uv = [], idx = [];
  const n = prof.length;
  for (let i = 0; i <= segs; i++) {
    const a = a0 + (a1 - a0) * (i / segs);
    for (let j = 0; j < n; j++) { const [r, z] = prof[j]; pos.push(Math.cos(a) * r, Math.sin(a) * r, z); uv.push(i / segs, j / (n - 1)); }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + n, c = a + 1, d = b + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function chainringGeo(rPitch, teeth, thick = 0.004, holes = true) {
  const s = new THREE.Shape();
  const N = teeth * 6;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * TAU;
    const tp = (i % 6) / 6;
    const tooth = Math.max(0, 1 - Math.abs(tp - 0.5) * 3.2);
    const r = rPitch - 0.003 + tooth * 0.0065;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  // decorative cut-outs (5 teardrops) -> holes
  for (let k = 0; k < (holes ? 5 : 0); k++) {
    const a = (k / 5) * TAU + 0.3, h = new THREE.Path();
    const c = rPitch * 0.62;
    for (let i = 0; i <= 24; i++) {
      const t = (i / 24) * TAU;
      const rr = rPitch * 0.2 * (1 - 0.35 * Math.cos(t));
      const lx = Math.cos(t) * rr * 0.9, ly = Math.sin(t) * rr * 0.6;
      const x = Math.cos(a) * (c + lx) - Math.sin(a) * ly, y = Math.sin(a) * (c + lx) + Math.cos(a) * ly;
      if (i === 0) h.moveTo(x, y); else h.lineTo(x, y);
    }
    s.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0008, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -thick / 2);
  return g;
}

function crankArmGeo(len) {
  const s = new THREE.Shape();
  const r0 = 0.019, r1 = 0.012;
  s.absarc(0, 0, r0, Math.PI / 2, -Math.PI / 2, false);
  s.lineTo(len, -r1); s.absarc(len, 0, r1, -Math.PI / 2, Math.PI / 2, false); s.lineTo(0, r0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 16 });
  g.translate(0, 0, -0.006);
  return g;
}

function pedalGroup(M) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(roundedBox(0.105, 0.022, 0.072, 0.006), M.darkMetal); body.castShadow = true; g.add(body);
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) {
    const blk = new THREE.Mesh(roundedBox(0.04, 0.012, 0.07, 0.004), M.rubber); blk.position.set(sx * 0.026, sy * 0.014, 0); blk.castShadow = true; g.add(blk);
  }
  const cage = new THREE.Mesh(roundedBox(0.11, 0.03, 0.006, 0.002), M.chrome); cage.position.z = 0.038; g.add(cage);
  const cage2 = cage.clone(); cage2.position.z = -0.038; g.add(cage2);
  return g;
}

function saddleGeo() {
  const nR = 40, nA = 32;
  const loft = new Loft(nR, nA, { capStart: true, capEnd: true });
  for (let i = 0; i < nR; i++) {
    const u = i / (nR - 1); // 0 rear -> 1 nose
    const x = -0.135 + u * 0.285;
    const w = lerp(0.125, 0.034, smoothstep(0.25, 0.95, u)) * (u < 0.05 ? Math.sqrt(u / 0.05) * 0.4 + 0.6 : 1);
    const th = 0.026 * (u > 0.96 ? Math.sqrt((1 - u) / 0.04) : 1) * (u < 0.03 ? Math.sqrt(u / 0.03) * 0.5 + 0.5 : 1);
    const yc = 0.0 + 0.012 * Math.cos(u * Math.PI * 1.1) - 0.006 * u;
    for (let j = 0; j < nA; j++) {
      const a = (j / nA) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      const se = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
      const zz = se(ca, 0.6) * w, yy = se(sa, 0.8) * th + (sa > 0 ? -Math.abs(ca) * 0.008 * (1 - u) : 0);
      loft.setRing(i, j, x, yc + yy, zz);
    }
  }
  loft.setPole(0, -0.137, 0.012, 0); loft.setPole(1, 0.152, 0.003, 0);
  loft.finish();
  // custom UVs: u along length, v folds around (stitches near side edges)
  const uv = loft.uv;
  for (let i = 0; i < nR; i++) for (let j = 0; j <= nA; j++) {
    const a = (j / nA) * TAU; const k = i * (nA + 1) + j;
    const v = a <= Math.PI ? a / Math.PI : (TAU - a) / Math.PI;
    uv[k * 2] = i / (nR - 1) * 2.0; uv[k * 2 + 1] = v;
  }
  loft.geometry.attributes.uv.needsUpdate = true;
  return loft.geometry;
}

// ------------------------------------------------------------------------------------------------
export function buildBicycle(T) {
  const M = bikeMaterials(T);
  const root = new THREE.Group(); root.name = 'bikeRoot';
  const lean = new THREE.Group(); root.add(lean);
  const B = BIKE;
  const add = (geo, mat, parent = lean, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m; };

  // --- frame tubes (red) ---
  const tubes = [];
  const rFn = (r0, r1) => (u) => lerp(r0, r1, u);
  tubes.push(taperTube([V(0.392, 0.665), V(0.30, 0.565), V(0.16, 0.42), V(0.03, 0.315), V(-0.055, 0.288)], rFn(0.0215, 0.02), 64));
  tubes.push(taperTube([V(0.37, 0.725), V(0.25, 0.625), V(0.09, 0.505), V(-0.06, 0.45), V(-0.148, 0.515)], rFn(0.0165, 0.0155), 64));
  tubes.push(taperTube([B.bb.clone(), B.bb.clone().addScaledVector(B.seatDir, 0.24), B.seatCluster.clone()], rFn(0.018, 0.0165), 24));
  // chainstays & seatstays (both sides)
  for (const s of [-1, 1]) {
    tubes.push(taperTube([V(-0.09, 0.282, 0.032 * s), V(-0.3, 0.31, 0.058 * s), V(-0.545, B.rear.y, 0.066 * s)], rFn(0.0115, 0.0085), 32, 10));
    tubes.push(taperTube([B.seatCluster.clone().add(V(-0.01, -0.012, 0.022 * s)), V(-0.36, 0.56, 0.05 * s), V(-0.545, B.rear.y + 0.01, 0.066 * s)], rFn(0.0102, 0.0078), 32, 10));
  }
  // head tube
  tubes.push(cylBetween(B.headBottom.clone().addScaledVector(B.steerAxis, -0.005), B.headTop, 0.0205, 20));
  tubes.push(lathe([[0, 0], [0.033, 0], [0.033, 0.028], [0.022, 0.036], [0, 0.036]], 24).translate(0, -0.018, 0).applyMatrix4(new THREE.Matrix4().makeTranslation(B.bb.x, B.bb.y, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))));
  const frame = add(mergeGeos(tubes), M.paint);
  frame.name = 'frame';
  // head badge (brass)
  { const g = new THREE.SphereGeometry(0.03, 20, 12, 0, TAU, 0, 0.6); g.scale(0.55, 0.9, 0.55); g.rotateZ(-Math.PI / 2 + 0.36); g.translate(B.headBottom.x + 0.006 + B.steerAxis.x * 0.08 + 0.016, B.headBottom.y + B.steerAxis.y * 0.08, 0); add(g, M.brass); }
  // headset cups
  add(cylBetween(B.headTop, B.headTop.clone().addScaledVector(B.steerAxis, 0.018), 0.024, 20), M.chrome);
  add(cylBetween(B.headBottom.clone().addScaledVector(B.steerAxis, -0.022), B.headBottom.clone().addScaledVector(B.steerAxis, -0.004), 0.024, 20), M.chrome);
  // seat post + saddle
  add(cylBetween(B.seatCluster.clone().addScaledVector(B.seatDir, -0.02), B.saddleClamp, 0.0125, 16), M.chrome);
  add(cylBetween(B.seatCluster.clone().addScaledVector(B.seatDir, -0.012), B.seatCluster.clone().addScaledVector(B.seatDir, 0.012), 0.019, 16), M.chrome);
  const saddle = new THREE.Group(); saddle.position.copy(B.saddleClamp).add(V(0.0, 0.058, 0)); saddle.rotation.z = -0.03; lean.add(saddle);
  add(saddleGeo(), M.leather, saddle);
  // rivets on saddle back
  for (let k = -3; k <= 3; k++) { const a = k * 0.33; const rv = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 10, 6), M.brass); rv.position.set(-0.13 + Math.abs(Math.sin(a)) * 0.012, 0.004, Math.sin(a) * 0.1); saddle.add(rv); }
  // saddle springs + rails
  for (const s of [-1, 1]) {
    const pts = []; for (let i = 0; i <= 90; i++) { const t = i / 90; const a = t * TAU * 5; pts.push(V(-0.1 + Math.cos(a) * 0.017, -0.075 + t * 0.06, s * 0.06 + Math.sin(a) * 0.017)); }
    add(tube(pts, 0.0028, 180, 6), M.chrome, saddle);
    add(tube([V(-0.1, -0.076, s * 0.06), V(-0.02, -0.06, s * 0.03), V(0.06, -0.04, s * 0.012), V(0.13, -0.02, 0)], 0.0035, 24, 6), M.chrome, saddle);
  }
  add(roundedBox(0.04, 0.02, 0.05, 0.005).translate(0.0, -0.058, 0), M.chrome, saddle);
  add(cylBetween(V(-0.1, -0.078, -0.07), V(-0.1, -0.078, 0.07), 0.004, 8), M.chrome, saddle);
  add(cylBetween(V(-0.1, -0.078, 0.0), V(0.0, -0.058, 0.0), 0.005, 8), M.chrome, saddle);

  // --- rear wheel, fender, rack ---
  const rearW = wheelGroup(M, true); rearW.position.copy(B.rear); lean.add(rearW);
  const rf = add(fenderGeo(WHEEL_R + 0.03, 0.55, Math.PI + 0.62), M.paint); rf.position.copy(B.rear);
  { // pinstripe on fender crown (cream)
    const ps = fenderGeo(WHEEL_R + 0.0302, 0.6, Math.PI + 0.55, 0.004, 80); const m = add(ps, M.cream); m.position.copy(B.rear); m.castShadow = false;
  }
  const stays = [];
  for (const s of [-1, 1]) {
    for (const a of [2.55, 3.45]) stays.push(cylBetween(V(B.rear.x, B.rear.y, 0.07 * s), V(B.rear.x + Math.cos(a) * (WHEEL_R + 0.022), B.rear.y + Math.sin(a) * (WHEEL_R + 0.022), 0.043 * s), 0.0028, 6));
  }
  // rack
  const ry = 0.742;
  for (const s of [-1, 1]) {
    stays.push(tube([V(-0.37, ry, 0.075 * s), V(-0.6, ry, 0.078 * s), V(-0.82, ry, 0.078 * s), V(-0.86, ry - 0.02, 0.07 * s)], 0.0055, 32, 8));
    stays.push(cylBetween(V(-0.815, ry - 0.005, 0.078 * s), V(B.rear.x - 0.015, B.rear.y + 0.005, 0.072 * s), 0.0048, 8));
    stays.push(cylBetween(V(-0.66, ry - 0.005, 0.078 * s), V(B.rear.x + 0.01, B.rear.y + 0.005, 0.072 * s), 0.0045, 8));
    stays.push(cylBetween(V(-0.37, ry, 0.075 * s), V(-0.26, 0.69, 0.035 * s), 0.0045, 8));
  }
  for (const x of [-0.42, -0.52, -0.62, -0.72, -0.8]) stays.push(cylBetween(V(x, ry + 0.004, -0.078), V(x, ry + 0.004, 0.078), 0.0035, 6));
  stays.push(tube([V(-0.86, ry - 0.02, -0.07), V(-0.875, ry - 0.022, 0), V(-0.86, ry - 0.02, 0.07)], 0.0055, 12, 8));
  // front fender stays (attached in steering group below)
  add(mergeGeos(stays), M.chrome);
  // rear reflector
  { const rr = new THREE.Mesh(roundedBox(0.012, 0.05, 0.035, 0.004), new THREE.MeshStandardMaterial({ color: 0x8a0a0a, roughness: 0.25, emissive: 0x200000 })); rr.position.set(B.rear.x - Math.cos(0.45) * 0.36, B.rear.y + Math.sin(0.45) * 0.36, 0); rr.rotation.z = -0.5; lean.add(rr); }
  // kickstand (folded) on camera side
  add(tube([V(-0.13, 0.27, -0.05), V(-0.28, 0.29, -0.07), V(-0.42, 0.315, -0.075)], 0.007, 16, 8), M.chrome);

  // --- crankset ---
  const crank = new THREE.Group(); crank.position.copy(B.bb); lean.add(crank);
  const chainCfg = chainSetup();
  const ring = add(chainringGeo(chainCfg.r1, 40), M.chrome, crank); ring.position.z = -0.062;
  const spider = add(lathe([[0.0, -0.004], [0.03, -0.004], [0.03, 0.004], [0.0, 0.004]], 24), M.chrome, crank); spider.rotation.x = Math.PI / 2; spider.position.z = -0.064;
  const armL = add(crankArmGeo(B.crank), M.chrome, crank); armL.position.z = -0.112;
  const armR = add(crankArmGeo(B.crank), M.chrome, crank); armR.position.z = 0.112; armR.rotation.z = Math.PI;
  add(cylBetween(V(0, 0, -0.12), V(0, 0, 0.12), 0.009, 12), M.chrome, crank);
  for (const s of [-1, 1]) add(cylBetween(V(s * B.crank * (s > 0 ? 1 : 1), 0, 0), V(0, 0, 0), 0.0001, 3), M.chrome, crank).visible = false;
  const pedals = [pedalGroup(M), pedalGroup(M)];
  for (const p of pedals) lean.add(p);
  // spindles (tiny)
  // --- chain ---
  const chain = buildChain(M, chainCfg); lean.add(chain.mesh);
  const cog = add(chainringGeo(chainCfg.r2, 18, 0.004, false), M.darkMetal); cog.position.set(B.rear.x, B.rear.y, -0.062); // 18-fold symmetric: seamless at the loop

  // --- steering group (fork, front wheel, fender, stem, bars, basket) ---
  const steer = new THREE.Group(); steer.position.copy(B.headBottom); lean.add(steer);
  const toS = (v) => v.clone().sub(B.headBottom);
  const fork = [];
  const crownC = B.headBottom.clone().addScaledVector(B.steerAxis, -0.03);
  fork.push(roundedBox(0.05, 0.03, 0.13, 0.012).applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.atan2(B.steerAxis.y, B.steerAxis.x) - Math.PI / 2)).translate(crownC.x, crownC.y, 0));
  for (const s of [-1, 1]) {
    const top = crownC.clone().add(V(0.0, 0, 0.05 * s));
    const midP = top.clone().addScaledVector(B.steerAxis, -0.17);
    const lowP = top.clone().addScaledVector(B.steerAxis, -0.25).add(V(0.025, 0, 0.004 * s));
    fork.push(taperTube([top, midP, lowP, B.front.clone().add(V(-0.004, 0.004, 0.058 * s))], rFn(0.0135, 0.0095), 40, 12));
  }
  fork.push(cylBetween(B.headTop, B.headTop.clone().addScaledVector(B.steerAxis, 0.02), 0.012, 12));
  const forkM = add(mergeGeos(fork).translate(-B.headBottom.x, -B.headBottom.y, 0), M.paint, steer);
  const frontW = wheelGroup(M, false); frontW.position.copy(toS(B.front)); steer.add(frontW);
  const ff = add(fenderGeo(WHEEL_R + 0.03, -0.35, Math.PI - 0.15), M.paint, steer); ff.position.copy(toS(B.front));
  { const ps = fenderGeo(WHEEL_R + 0.0302, -0.3, Math.PI - 0.2, 0.004, 80); const m = add(ps, M.cream, steer); m.position.copy(toS(B.front)); m.castShadow = false; }
  const fstays = [];
  for (const s of [-1, 1]) for (const a of [0.15, 2.7]) fstays.push(cylBetween(V(B.front.x, B.front.y, 0.068 * s), V(B.front.x + Math.cos(a) * (WHEEL_R + 0.022), B.front.y + Math.sin(a) * (WHEEL_R + 0.022), 0.043 * s), 0.0028, 6));
  // stem + swept-back bars
  const stemTop = B.headTop.clone().addScaledVector(B.steerAxis, 0.07);
  const clamp = stemTop.clone().add(V(0.035, 0.004, 0));
  fstays.push(cylBetween(B.headTop.clone().addScaledVector(B.steerAxis, 0.01), stemTop, 0.0115, 14));
  fstays.push(cylBetween(stemTop.clone().add(V(-0.008, 0, 0)), clamp, 0.012, 14));
  fstays.push(cylBetween(clamp.clone().add(V(0, 0, -0.025)), clamp.clone().add(V(0, 0, 0.025)), 0.0165, 16));
  const barPts = [];
  const half = [[0.0, 0.0, 0.0], [0.0, 0.004, 0.07], [-0.012, 0.014, 0.135], [-0.05, 0.033, 0.195], [-0.11, 0.052, 0.245], [-0.18, 0.064, 0.275], [-0.25, 0.068, 0.288], [-0.32, 0.068, 0.292]];
  for (let i = half.length - 1; i > 0; i--) barPts.push(V(clamp.x + half[i][0], clamp.y + half[i][1], -half[i][2]));
  for (let i = 0; i < half.length; i++) barPts.push(V(clamp.x + half[i][0], clamp.y + half[i][1], half[i][2]));
  const barCurve = new THREE.CatmullRomCurve3(barPts, false, 'centripetal');
  fstays.push(new THREE.TubeGeometry(barCurve, 120, 0.011, 12, false));
  add(mergeGeos(fstays).translate(-B.headBottom.x, -B.headBottom.y, 0), M.chrome, steer);
  // grips (frames exported for wing IK): along the last segment on each side
  const grips = [];
  for (const s of [-1, 1]) {
    const pA = V(clamp.x - 0.18, clamp.y + 0.064, 0.275 * s), pB = V(clamp.x - 0.32, clamp.y + 0.068, 0.292 * s);
    const dir = pB.clone().sub(pA).normalize();
    const gprof = []; for (let i = 0; i <= 24; i++) { const t = i / 24; gprof.push([0.0155 + 0.0018 * Math.cos(t * TAU * 6) * (t > 0.08 && t < 0.92 ? 1 : 0) + (t > 0.94 ? 0.004 : 0), t * 0.125]); }
    gprof.push([0.0, 0.125]); gprof.unshift([0.0118, 0.0]);
    const gg = lathe(gprof, 24);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir);
    gg.applyQuaternion(q);
    const start = pA.clone().addScaledVector(dir, 0.012);
    gg.translate(start.x - B.headBottom.x, start.y - B.headBottom.y, start.z);
    add(gg, M.grip, steer);
    const mid = start.clone().addScaledVector(dir, 0.065);
    const upv = V(0, 1, 0).sub(dir.clone().multiplyScalar(dir.y)).normalize();
    const local = new THREE.Matrix4().makeBasis(dir, upv, new THREE.Vector3().crossVectors(dir, upv)).setPosition(toS(mid));
    grips.push({ side: s, center: toS(mid), dir: dir.clone(), local });
  }
  // brass bell on camera-side bar (lever animated: two greeting "dings" while the pelican glances at the camera)
  let bellLever = null;
  {
    const bp = barCurve.getPointAt(0.24);
    const bell = new THREE.Group(); bell.position.copy(toS(bp)).add(V(0, 0.026, 0)); steer.add(bell);
    add(lathe([[0.0, 0.0], [0.031, 0.0], [0.032, 0.004], [0.029, 0.014], [0.02, 0.024], [0.008, 0.029], [0.0, 0.03]], 32), M.brass, bell);
    add(new THREE.SphereGeometry(0.004, 8, 6).translate(0, 0.032, 0), M.brass, bell);
    bellLever = new THREE.Group(); bellLever.position.set(0.008, 0.004, -0.012); bell.add(bellLever);
    const lv = add(roundedBox(0.03, 0.004, 0.008, 0.0015).translate(0.014, 0, 0), M.chrome, bellLever); lv.castShadow = true;
    add(new THREE.SphereGeometry(0.0042, 10, 8).translate(0.029, 0.001, 0), M.chrome, bellLever);
    add(cylBetween(V(0, -0.026, 0), V(0, 0, 0), 0.004, 8), M.chrome, bell);
  }
  // basket mount + basket
  const basket = buildBasket(T);
  basket.group.position.copy(toS(V(0.575, 0.785, 0)));
  steer.add(basket.group);
  {
    const mounts = [];
    for (const s of [-1, 1]) {
      mounts.push(cylBetween(toS(V(0.43, 0.83, 0.09 * s)), toS(clamp.clone().add(V(0.0, 0.0, 0.06 * s))), 0.004, 6));
      mounts.push(cylBetween(toS(V(0.6, 0.77, 0.12 * s)), toS(B.front.clone().add(V(0, 0, 0.068 * s))), 0.0038, 6));
    }
    mounts.push(cylBetween(toS(V(0.44, 0.775, -0.15)), toS(V(0.44, 0.775, 0.15)), 0.004, 6));
    mounts.push(cylBetween(toS(V(0.70, 0.775, -0.15)), toS(V(0.70, 0.775, 0.15)), 0.004, 6));
    add(mergeGeos(mounts), M.chrome, steer);
  }

  // merge rigid parts per material to cut draw calls
  mergeStaticChildren(lean, [cog]); mergeStaticChildren(saddle); mergeStaticChildren(steer); mergeStaticChildren(crank);
  for (const w of [rearW, frontW]) { mergeStaticChildren(w.userData.spin); mergeStaticChildren(w); }
  for (const p of pedals) mergeStaticChildren(p);
  steer.traverse((o) => { if (o.isGroup && o !== steer && o !== frontW && o !== frontW.userData.spin && o !== basket.group) mergeStaticChildren(o); });
  // contact shadows (handled in road shader through G.uContact)
  const state = { crankAngle: 0, steer: 0, lean: 0, wheelAngle: 0, pedalFrames: [new THREE.Matrix4(), new THREE.Matrix4()], gripFrames: [new THREE.Matrix4(), new THREE.Matrix4()], bump: 0 };
  const coastMid = COAST.start + COAST.len / 2;
  // phase offset so pedals are level (horizontal) while coasting
  const crankOffset = -crankRevs(coastMid) * TAU;

  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3();
  function update(t, opts = {}) {
    const dist = SPEED * t;
    const wheelAngle = -mod(dist / WHEEL_R, TAU); // no-slip (wrapped: exact at the loop)
    rearW.userData.spin.rotation.z = wheelAngle;
    frontW.userData.spin.rotation.z = wheelAngle;
    const revs = crankRevs(t);
    const ca = -mod(revs, 1) * TAU + crankOffset; // clockwise when viewed from +Z (wrapped)
    crank.rotation.z = ca;
    // chain travel follows the crank (integer links per revolution)
    const travel = -ca * chainCfg.r1;
    chain.update(travel);
    cog.rotation.z = -travel / chainCfg.r2;
    // rhythmic sway: bike rolls slightly away from the down-stroking leg; micro steering leads it
    const pedalPhase = ca; // radians
    const coast = coastAmount(t);
    const pump = 1 - coast;
    const cob = (loopNoise(t, 11, 31, 36) * 0.6 + loopNoise(t, 12, 47, 52) * 0.4);
    state.bump = cob;
    const leanA = (0.011 * Math.sin(pedalPhase) * pump + 0.004 * loopNoise(t, 3, 1, 3));
    const steerA = (0.02 * Math.sin(pedalPhase + 0.6) * pump + 0.012 * loopNoise(t, 5, 1, 4)) * (opts.steerScale ?? 1);
    lean.rotation.x = leanA;
    lean.position.y = 0.0012 * cob; // cobble micro vibration
    steer.setRotationFromAxisAngle(B.steerAxis, steerA);
    // pedals: positions on crank, platform pitch (ankling) per foot
    for (let k = 0; k < 2; k++) {
      const a = ca + (k === 0 ? 0 : Math.PI);
      const z = k === 0 ? -B.pedalZ : B.pedalZ; // k=0: camera-side (left) foot
      const px = B.bb.x + Math.cos(a) * B.crank, py = B.bb.y + Math.sin(a) * B.crank;
      const pitch = -0.08 - 0.13 * Math.cos(a + Math.PI / 2) * (0.4 + 0.6 * pump) + 0.06 * Math.sin(a) * pump;
      pedals[k].position.set(px, py, z);
      pedals[k].rotation.set(0, 0, pitch);
      pedals[k].updateMatrix();
      state.pedalFrames[k].copy(pedals[k].matrix); // in lean space
    }
    // grip frames (lean space)
    steer.updateMatrix();
    for (let k = 0; k < 2; k++) state.gripFrames[k].multiplyMatrices(steer.matrix, grips[k].local); // k=0: -Z side
    state.crankAngle = ca; state.steer = steerA; state.lean = leanA; state.wheelAngle = wheelAngle;
    basket.update(t, cob, steerA);
    // bell lever flicks (sound synced in audio.js at the same times)
    { let f = 0; for (const tb of BELL_TIMES) { const d = t - tb; if (d > -0.04 && d < 0.18) f = Math.max(f, d < 0 ? 1 + d / 0.04 : Math.exp(-d * 22)); } bellLever.rotation.y = -0.7 * f; }
    return state;
  }
  return { root, lean, steer, update, state, materials: M, basket, grips, wheels: [rearW, frontW] };
}

// chain path around chainring (BB) and cog (rear axle), exact integer link count
function chainSetup() {
  const pitch0 = 0.0127, T1 = 40, T2 = 18;
  const C1 = new THREE.Vector2(BIKE.bb.x, BIKE.bb.y), C2 = new THREE.Vector2(BIKE.rear.x, BIKE.rear.y);
  let sp = pitch0, r1, r2, L, N, path;
  for (let it = 0; it < 6; it++) {
    r1 = (T1 * sp) / TAU; r2 = (T2 * sp) / TAU;
    path = chainPath(C1, C2, r1, r2);
    L = path.length; N = Math.round(L / pitch0); sp = L / N;
  }
  return { r1, r2, L, N, spacing: sp, path, C1, C2 };
}
function chainPath(C1, C2, r1, r2) {
  const d = C2.clone().sub(C1), dl = d.length(), e = d.clone().divideScalar(dl), ep = new THREE.Vector2(-e.y, e.x);
  const s = (r1 - r2) / dl, c = Math.sqrt(1 - s * s);
  const nU = e.clone().multiplyScalar(s).add(ep.clone().multiplyScalar(c));   // upper normal
  const nL = e.clone().multiplyScalar(s).sub(ep.clone().multiplyScalar(c));   // lower normal
  const P1u = C1.clone().addScaledVector(nU, r1), P2u = C2.clone().addScaledVector(nU, r2);
  const P1l = C1.clone().addScaledVector(nL, r1), P2l = C2.clone().addScaledVector(nL, r2);
  const aU = Math.atan2(nU.y, nU.x), aL = Math.atan2(nL.y, nL.x);
  // segments: top run (P1u -> P2u), cog wrap (aU -> aL going around the back), bottom run (P2l -> P1l), ring wrap (aL -> aU around front)
  const segs = [];
  segs.push({ type: 'line', a: P1u, b: P2u, len: P1u.distanceTo(P2u) });
  let cogSweep = mod(aL - aU, TAU); // ccw from aU to aL (around the back = +x side? check orientation)
  // the cog wrap goes away from C1, i.e. through angle of (C2-C1) direction
  const eAng = Math.atan2(e.y, e.x);
  const passes = (a0, sweep, target) => mod(target - a0, TAU) < sweep;
  if (!passes(aU, cogSweep, eAng)) cogSweep = -(TAU - cogSweep);
  segs.push({ type: 'arc', c: C2, r: r2, a0: aU, sweep: cogSweep, len: Math.abs(cogSweep) * r2 });
  segs.push({ type: 'line', a: P2l, b: P1l, len: P2l.distanceTo(P1l) });
  let ringSweep = mod(aU - aL, TAU);
  if (!passes(aL, ringSweep, eAng + Math.PI)) ringSweep = -(TAU - ringSweep);
  segs.push({ type: 'arc', c: C1, r: r1, a0: aL, sweep: ringSweep, len: Math.abs(ringSweep) * r1 });
  const length = segs.reduce((s, g) => s + g.len, 0);
  const at = (sv, out) => {
    sv = mod(sv, length);
    for (const g of segs) {
      if (sv <= g.len) {
        if (g.type === 'line') { out.copy(g.a).lerp(g.b, sv / g.len); }
        else { const a = g.a0 + Math.sign(g.sweep) * (sv / g.r); out.set(g.c.x + Math.cos(a) * g.r, g.c.y + Math.sin(a) * g.r); }
        return out;
      }
      sv -= g.len;
    }
    return out;
  };
  return { segs, length, at };
}

function buildChain(M, cfg) {
  // one link: two side plates (figure-8 shape) + roller, spanning one spacing along +X
  const sp = cfg.spacing;
  const s = new THREE.Shape();
  const rr = 0.0045, w = 0.0032;
  s.absarc(0, 0, rr, Math.PI / 2, Math.PI * 1.5, false);
  s.quadraticCurveTo(sp / 2, -w, sp, -rr);
  s.absarc(sp, 0, rr, -Math.PI / 2, Math.PI / 2, false);
  s.quadraticCurveTo(sp / 2, w, 0, rr);
  const plate = new THREE.ExtrudeGeometry(s, { depth: 0.0011, bevelEnabled: false, curveSegments: 6 });
  const parts = [plate.clone().translate(0, 0, 0.0032), plate.clone().translate(0, 0, -0.0043)];
  parts.push(new THREE.CylinderGeometry(0.0033, 0.0033, 0.0062, 8).rotateX(Math.PI / 2));
  const geo = mergeGeos(parts);
  const mat = new THREE.MeshStandardMaterial({ color: 0x4a4a4e, metalness: 0.9, roughness: 0.36 });
  const im = new THREE.InstancedMesh(geo, mat, cfg.N);
  im.castShadow = true; im.receiveShadow = true;
  im.frustumCulled = false;
  const zc = -0.062;
  const a = new THREE.Vector2(), b = new THREE.Vector2();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), ax = new THREE.Vector3(0, 0, 1);
  return {
    mesh: im,
    update(travel) {
      for (let k = 0; k < cfg.N; k++) {
        const s0 = k * sp + travel;
        cfg.path.at(s0, a); cfg.path.at(s0 + sp, b);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        q.setFromAxisAngle(ax, ang); pos.set(a.x, a.y, zc);
        m.compose(pos, q, one); im.setMatrixAt(k, m);
      }
      im.instanceMatrix.needsUpdate = true;
    },
  };
}
