// Barn swallows darting across the street: lofted bodies, scythe wings that flap/glide, forked tails.
// Each flight lives inside the 12 s loop (hidden at t = 0/12), so the loop stays seamless.
import * as THREE from 'three';
import { Loft, TAU, lerp, smoothstep, mergeGeos } from './util.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);

function swallowBody() {
  const nR = 26, nA = 16;
  const L = new Loft(nR, nA, { capStart: true, capEnd: true, colors: true });
  for (let i = 0; i < nR; i++) {
    const u = i / (nR - 1);                    // 0 = beak, 1 = tail base
    const x = lerp(0.085, -0.075, u);
    const r = 0.0215 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.05 + 0.04)), 0.62) * (u < 0.18 ? 0.8 + u : 1);
    for (let j = 0; j < nA; j++) {
      const a = (j / nA) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      L.setRing(i, j, x, sa * r * 0.92 + (u < 0.2 ? 0.004 : 0), ca * r);
      // glossy steel-blue back, rusty throat, cream belly
      const belly = smoothstep(0.1, -0.6, sa);
      const throat = u < 0.28 && sa < 0.2 ? smoothstep(0.28, 0.12, u) : 0;
      const c = [lerp(0.03, 0.86, belly), lerp(0.045, 0.8, belly), lerp(0.09, 0.7, belly)];
      L.setColor(i, j, lerp(c[0], 0.55, throat), lerp(c[1], 0.16, throat), lerp(c[2], 0.07, throat));
    }
  }
  L.setPole(0, 0.092, 0.004, 0); L.setPole(1, -0.079, 0, 0);
  L.finish();
  return L.geometry;
}
function swallowWing(side) {
  // scythe-shaped wing, root at origin, span along +Z*side
  const s = new THREE.Shape();
  const pts = [];
  for (let i = 0; i <= 20; i++) { const u = i / 20; pts.push([0.012 - u * 0.03 - u * u * 0.05, u * 0.17]); }           // leading edge sweeps back
  for (let i = 20; i >= 0; i--) { const u = i / 20; pts.push([-0.03 - u * 0.045 - u * u * 0.03 + Math.sin(u * Math.PI) * 0.008, u * 0.165 * (u > 0.95 ? 1 : 1)]); }
  s.moveTo(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
  const g = new THREE.ShapeGeometry(s, 2);
  g.rotateX(Math.PI / 2); // shape y -> world z
  if (side < 0) g.scale(1, 1, -1);
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { p.setY(i, Math.abs(p.getZ(i)) * Math.abs(p.getZ(i)) * -0.6); c[i * 3] = 0.035; c[i * 3 + 1] = 0.05; c[i * 3 + 2] = 0.1; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}
function swallowTail() {
  const s = new THREE.Shape();
  s.moveTo(0, 0.012); s.lineTo(-0.095, 0.03); s.lineTo(-0.035, 0.0); s.lineTo(-0.095, -0.03); s.lineTo(0, -0.012); s.lineTo(0, 0.012);
  const g = new THREE.ShapeGeometry(s); g.rotateX(Math.PI / 2); g.translate(-0.07, 0.002, 0);
  const c = new Float32Array(g.attributes.position.count * 3).fill(0.04); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// flight plans: start time, duration, from/to x, height, depth, phase
const FLIGHTS = [
  { t0: 4.55, dur: 1.4, x0: 8.5, x1: -10, y: 2.25, z: -1.5, amp: 0.2, ph: 0.0 },
  { t0: 4.7, dur: 1.35, x0: 8.5, x1: -10, y: 2.5, z: -2.1, amp: 0.16, ph: 1.7 },
  { t0: 10.05, dur: 1.3, x0: -9.5, x1: 9.5, y: 2.4, z: -1.9, amp: 0.24, ph: 3.1 },
];

export function buildSwallows() {
  const group = new THREE.Group(); group.name = 'swallows';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 1.0 });
  const bodyG = mergeGeos([swallowBody(), swallowTail()], true), wL = swallowWing(-1), wR = swallowWing(1);
  const birds = FLIGHTS.map((f) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(bodyG, mat); body.castShadow = true;
    const l = new THREE.Mesh(wL, mat), r = new THREE.Mesh(wR, mat); l.castShadow = r.castShadow = true;
    l.position.set(0.02, 0.012, -0.012); r.position.set(0.02, 0.012, 0.012);
    g.add(body, l, r); g.visible = false; group.add(g);
    return { f, g, l, r };
  });
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  const pos = (f, u, out) => out.set(lerp(f.x0, f.x1, u), f.y + Math.sin(u * Math.PI * 2.2 + f.ph) * f.amp - Math.sin(u * Math.PI) * 0.25, f.z + Math.sin(u * Math.PI * 1.3 + f.ph) * 0.6);
  return {
    group,
    update(t) {
      for (const b of birds) {
        const u = (t - b.f.t0) / b.f.dur;
        if (u <= 0 || u >= 1) { b.g.visible = false; continue; }
        b.g.visible = true;
        pos(b.f, u, p); pos(b.f, Math.min(1, u + 0.01), q);
        b.g.position.copy(p);
        const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
        const yaw = Math.atan2(-dz, dx), pitch = Math.atan2(dy, Math.hypot(dx, dz));
        const bank = -Math.cos(u * Math.PI * 1.3 + b.f.ph) * 0.6 * Math.sign(b.f.x1 - b.f.x0);
        b.g.rotation.set(bank, yaw, pitch, 'YZX');
        // bursts of rapid flaps, then a swept glide
        const lt = (t - b.f.t0);
        const burst = smoothstep(0.0, 0.08, Math.sin(lt * TAU * 0.9 + b.f.ph) + 0.15);
        const flap = Math.sin(lt * TAU * 9.5 + b.f.ph) * 0.95 * burst + (1 - burst) * -0.12;
        b.l.rotation.x = flap; b.r.rotation.x = -flap;
      }
    },
  };
}
