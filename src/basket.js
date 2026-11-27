// Front wicker basket with two crusty baguettes, a herb bunch, a leek and apples. Contents jostle on cobbles.
import * as THREE from 'three';
import { Loft, tubeAlong, TAU, loopNoise, mergeGeos, lerp, smoothstep, mulberry32 } from './util.js';
import { patch } from './materials.js';
import { geraniumLeafGeo, ivyLeafGeo } from './foliage.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);

export function buildBasket(T) {
  const group = new THREE.Group();
  const wicker = new THREE.MeshStandardMaterial({ map: T.wicker.map, normalMap: T.wicker.normalMap, roughnessMap: T.wicker.roughnessMap, normalScale: new THREE.Vector2(1.4, 1.4), side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.65 });
  patch(wicker, { rim: 0.25 });
  const H = 0.25, nR = 18, nA = 72;
  const loft = new Loft(nR, nA, { capStart: true, capEnd: false, uRepeat: 1.35, vRepeat: 6 });
  const ringPt = (y, a) => {
    const t = y / H;
    const hx = lerp(0.122, 0.138, t), hz = lerp(0.162, 0.182, t);
    const c = Math.cos(a), s = Math.sin(a);
    const e = 0.4; // superellipse (rounded rectangle)
    const x = Math.sign(c) * Math.pow(Math.abs(c), e) * hx, z = Math.sign(s) * Math.pow(Math.abs(s), e) * hz;
    const bulge = 1 + 0.03 * Math.sin(t * Math.PI);
    return [x * bulge, y, z * bulge];
  };
  for (let i = 0; i < nR; i++) {
    const y = (i / (nR - 1)) * H;
    for (let j = 0; j < nA; j++) { const [x, yy, z] = ringPt(y, (j / nA) * TAU); loft.setRing(i, j, x, yy, z); }
  }
  loft.setPole(0, 0, 0, 0);
  loft.finish();
  const body = new THREE.Mesh(loft.geometry, wicker); body.castShadow = true; body.receiveShadow = true; group.add(body);
  // rolled rim and base ring (braided look via wicker texture on a tube)
  const rimPts = []; for (let j = 0; j < 96; j++) { const [x, , z] = ringPt(H, (j / 96) * TAU); rimPts.push(V(x * 1.02, H + 0.004, z * 1.02)); }
  const rimC = new THREE.CatmullRomCurve3(rimPts, true);
  const rimG = new THREE.TubeGeometry(rimC, 192, 0.0115, 10, true);
  { const uv = rimG.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 60, uv.getY(i) * 0.5); }
  const rim = new THREE.Mesh(rimG, wicker); rim.castShadow = true; group.add(rim);
  const baseG = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts.map((p) => V(p.x * 0.89, 0.004, p.z * 0.89)), true), 160, 0.008, 8, true);
  { const uv = baseG.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 50, uv.getY(i) * 0.5); }
  group.add(new THREE.Mesh(baseG, wicker));
  // little leather strap to the bars
  const strapMat = new THREE.MeshStandardMaterial({ map: T.leather.map, normalMap: T.leather.normalMap, roughness: 0.6 });
  for (const s of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.06, 0.03), strapMat); st.position.set(-0.13, H - 0.01, 0.09 * s); group.add(st); }

  // ---- contents ----
  const contents = new THREE.Group(); group.add(contents);
  const bread = new THREE.MeshPhysicalMaterial({ map: T.baguette.map, normalMap: T.baguette.normalMap, roughnessMap: T.baguette.roughnessMap, roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2), sheen: 0.4, sheenColor: new THREE.Color(1.0, 0.85, 0.6), sheenRoughness: 0.6, envMapIntensity: 0.6 });
  patch(bread, { rim: 0.3, translucency: { color: new THREE.Color(0.9, 0.55, 0.25), amount: 0.08, wrap: 0.05 } });
  const items = [];
  const baguette = (a, b, bend, roll) => {
    const mid = a.clone().lerp(b, 0.5).add(bend);
    const c = new THREE.CatmullRomCurve3([a, a.clone().lerp(mid, 0.5), mid, mid.clone().lerp(b, 0.5), b]);
    const geo = tubeAlong(c, 60, 28, (u) => {
      const e = Math.min(u, 1 - u);
      return 0.031 * Math.pow(Math.min(1, e / 0.11), 0.55) * (1 + 0.04 * Math.sin(u * 31));
    }, { caps: true, ex: 1.12 });
    const m = new THREE.Mesh(geo, bread); m.castShadow = true; m.receiveShadow = true;
    const piv = new THREE.Group(); piv.position.copy(a); m.position.sub(a); piv.add(m);
    piv.rotation.y = roll;
    return piv;
  };
  const b1 = baguette(V(-0.05, 0.035, 0.05), V(0.24, 0.5, -0.19), V(0.01, 0.0, -0.01), 0);
  const b2 = baguette(V(-0.075, 0.035, -0.04), V(0.17, 0.53, 0.17), V(-0.01, 0.0, 0.01), 0);
  contents.add(b1, b2); items.push({ o: b1, k: 1.0, s: 21 }, { o: b2, k: 0.9, s: 22 });
  // paper wrap band around the baguettes (bakery tissue)
  const paper = new THREE.MeshStandardMaterial({ color: 0xf3ead6, roughness: 0.85, side: THREE.DoubleSide });
  patch(paper, { translucency: { color: new THREE.Color(1, 0.95, 0.85), amount: 0.4 } });
  {
    const g = new THREE.CylinderGeometry(0.06, 0.055, 0.12, 24, 4, true);
    const p = g.attributes.position;
    const rr = mulberry32(5);
    for (let i = 0; i < p.count; i++) { const k = 1 + (rr() - 0.5) * 0.08; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals();
    const pw = new THREE.Mesh(g, paper); pw.position.set(0.0, 0.18, 0.0); pw.rotation.set(0.1, 0, -0.45); pw.castShadow = true;
    contents.add(pw); items.push({ o: pw, k: 0.6, s: 23 });
  }
  // herb bunch: stems + leaves (flat-leaf parsley / basil-like)
  const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x4b8a2a, roughness: 0.48, side: THREE.DoubleSide });
  patch(leafMat, { translucency: { color: new THREE.Color(0.5, 0.9, 0.2), amount: 0.6, wrap: 0.05 } });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x5c8a35, roughness: 0.6 });
  {
    const herb = new THREE.Group(); herb.position.set(-0.07, 0.04, 0.1);
    const lg = geraniumLeafGeo();
    const rr = mulberry32(77);
    const stems = [], leaves = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + rr() * 0.4, sp = 0.02 + rr() * 0.05;
      const top = V(Math.cos(a) * sp - 0.01, 0.27 + rr() * 0.08, Math.sin(a) * sp);
      const c = new THREE.CatmullRomCurve3([V(0, 0, 0), V(top.x * 0.3, 0.12, top.z * 0.3), top]);
      stems.push(new THREE.TubeGeometry(c, 8, 0.0022, 5, false));
      for (let l = 0; l < 4; l++) {
        const g = lg.clone(); const s = 0.035 + rr() * 0.025; g.scale(s, s * 1.2, s);
        g.rotateX(-0.6 - rr() * 0.6); g.rotateY(a + (rr() - 0.5) * 1.5);
        const p = c.getPointAt(0.65 + l * 0.11);
        g.translate(p.x, p.y, p.z); leaves.push(g);
      }
    }
    const sm = new THREE.Mesh(mergeGeos(stems), stemMat); sm.castShadow = true; herb.add(sm);
    const lm = new THREE.Mesh(mergeGeos(leaves, true), leafMat); lm.castShadow = true; lm.receiveShadow = true; herb.add(lm);
    // twine
    const tw = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.003, 6, 20).rotateX(Math.PI / 2).translate(0, 0.09, 0), new THREE.MeshStandardMaterial({ color: 0xb79a6a, roughness: 0.9 }));
    herb.add(tw);
    contents.add(herb); items.push({ o: herb, k: 1.6, s: 24 });
  }
  // leek
  {
    const leek = new THREE.Group(); leek.position.set(0.06, 0.04, 0.12); leek.rotation.set(-0.45, 0, -0.25);
    const white = new THREE.MeshPhysicalMaterial({ color: 0xe9eedc, roughness: 0.45, sheen: 0.3, sheenColor: new THREE.Color(1, 1, 1) });
    const shaft = new THREE.Mesh(tubeAlong(new THREE.LineCurve3(V(0, 0, 0), V(0, 0.22, 0)), 12, 16, (u) => 0.019 * (1 - 0.15 * u), { caps: true }), white);
    shaft.castShadow = true; leek.add(shaft);
    const green = new THREE.MeshStandardMaterial({ color: 0x3f6e3a, roughness: 0.4, side: THREE.DoubleSide });
    patch(green, { translucency: { color: new THREE.Color(0.4, 0.8, 0.3), amount: 0.5 } });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.PlaneGeometry(0.03, 0.2, 1, 8); const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) { const y = p.getY(k) + 0.1; p.setZ(k, y * y * (1.6 + i * 0.4) * (i % 2 ? 1 : -1)); p.setX(k, p.getX(k) * (1 - y * 2.5)); p.setY(k, y); }
      g.computeVertexNormals(); g.rotateY(i * 0.8); g.translate(0, 0.21, 0);
      const m = new THREE.Mesh(g, green); m.castShadow = true; leek.add(m);
    }
    contents.add(leek); items.push({ o: leek, k: 1.3, s: 25 });
  }
  // apples
  {
    const appleMat = new THREE.MeshPhysicalMaterial({ color: 0xa3141a, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 1.0 });
    patch(appleMat, { rim: 0.4 });
    const stemM = new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 0.8 });
    const ap = new THREE.LatheGeometry(Array.from({ length: 21 }, (_, i) => { const a = -Math.PI / 2 + (i / 20) * Math.PI; const r = Math.cos(a) * (1 + 0.08 * Math.sin(a)); return new THREE.Vector2(Math.max(0.0001, r * 0.04), Math.sin(a) * 0.036 - (i === 20 || i === 0 ? 0 : 0) - Math.exp(-Math.pow((a - Math.PI / 2) / 0.25, 2)) * 0.008); }), 28);
    for (const [x, y, z] of [[0.06, 0.2, -0.08], [0.0, 0.215, -0.1], [0.075, 0.175, 0.02]]) {
      const a = new THREE.Mesh(ap, appleMat); a.position.set(x, y, z); a.rotation.set(Math.random() * 0 + x * 3, z * 10, y); a.castShadow = true; a.receiveShadow = true;
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.0025, 0.022, 5).translate(0, 0.04, 0), stemM); a.add(s);
      contents.add(a); items.push({ o: a, k: 0.5, s: 30 + x * 10 });
    }
  }
  for (const it of items) { it.r0 = it.o.rotation.clone(); it.p0 = it.o.position.clone(); }
  return {
    group,
    update(t, bump, steer) {
      for (const it of items) {
        const n1 = loopNoise(t, it.s | 0, 23, 29), n2 = loopNoise(t, (it.s | 0) + 7, 37, 43);
        it.o.rotation.set(it.r0.x + (n1 * 0.6 + bump * 0.4) * 0.018 * it.k, it.r0.y + n2 * 0.012 * it.k, it.r0.z + (n2 * 0.6 - bump * 0.3) * 0.022 * it.k - steer * 0.2);
        it.o.position.set(it.p0.x, it.p0.y + Math.max(0, bump) * 0.0025 * it.k, it.p0.z);
      }
    },
  };
}
