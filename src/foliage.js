// Sculpted foliage: geranium leaves (scalloped, zonal ring), 5-petal florets, ivy leaves. Instanced.
import * as THREE from 'three';
import { rand, rrange, TAU, clamp } from './util.js';
import { patch } from './materials.js';

function cupped(shapeGeo, cup = 0.3, curl = 0.0) {
  const p = shapeGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const r2 = x * x + y * y;
    p.setZ(i, r2 * cup - y * y * curl);
  }
  shapeGeo.computeVertexNormals();
  return shapeGeo;
}

export function geraniumLeafGeo() {
  const s = new THREE.Shape();
  const N = 22;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * TAU;
    const scal = 1 + 0.08 * Math.cos(a * 9) + 0.04 * Math.cos(a * 18);
    const notch = 1 - 0.25 * Math.exp(-Math.pow((((a - Math.PI * 1.5) + Math.PI) % TAU - Math.PI) / 0.25, 2));
    const r = 0.5 * scal * notch;
    const x = Math.cos(a) * r, y = Math.sin(a) * r + 0.15;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  const g = new THREE.ShapeGeometry(s, 1);
  cupped(g, 0.35);
  // colour attribute: zonal darker ring
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i) - 0.15) / 0.5;
    const ring = Math.exp(-Math.pow((r - 0.55) / 0.12, 2));
    const v = 1 - ring * 0.45 - (1 - r) * 0.1;
    c[i * 3] = v; c[i * 3 + 1] = v; c[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export function floretGeo() {
  const s = new THREE.Shape();
  const N = 20;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * TAU;
    const petal = Math.pow(Math.abs(Math.cos(a * 2.5)), 0.6);
    const r = 0.18 + 0.32 * petal;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  const g = new THREE.ShapeGeometry(s, 1);
  cupped(g, 0.9);
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i)) / 0.5;
    const v = 0.7 + 0.3 * Math.min(1, r * 1.6);
    c[i * 3] = v; c[i * 3 + 1] = v * (r < 0.25 ? 1.3 : 1); c[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export function ivyLeafGeo() {
  const s = new THREE.Shape();
  const N = 26;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * TAU;
    // 5-lobed ivy: lobes at top, sides and lower sides
    const lobes = 0.62 + 0.38 * Math.pow(Math.abs(Math.cos((a - Math.PI / 2) * 2.5)), 1.6);
    const base = 1 - 0.3 * Math.exp(-Math.pow((((a - Math.PI * 1.5) + Math.PI) % TAU - Math.PI) / 0.3, 2));
    const r = 0.5 * lobes * base;
    const x = Math.cos(a) * r, y = Math.sin(a) * r + 0.12;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  const g = new THREE.ShapeGeometry(s, 1);
  cupped(g, 0.18, 0.1);
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) - 0.12;
    const vein = Math.exp(-Math.pow(x / 0.02, 2)) * (y > -0.1 ? 1 : 0) * 0.4;
    const v = 0.85 + vein + 0.1 * Math.hypot(x, y);
    c[i * 3] = v; c[i * 3 + 1] = v; c[i * 3 + 2] = v * 0.9;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// breeze: instanced leaves rock about their base, phase from the instance position; integer harmonics of the 12 s loop
const windVS = (amp, flex) => `
#ifdef USE_INSTANCING
{ vec3 ip = instanceMatrix[3].xyz;
  float ph = dot( ip, vec3( 1.7, 0.9, 2.3 ) ) * 3.1;
  float w = 6.2831853 / 12.0;
  float gust = 0.55 + 0.45 * sin( w * uTime + ip.x * 0.17 ) * sin( w * 2.0 * uTime + 1.3 );
  float sw = sin( w * 9.0 * uTime + ph ) * 0.62 + sin( w * 14.0 * uTime + ph * 1.73 ) * 0.38;
  float r = length( transformed.xy );
  transformed.z += sw * gust * ${amp.toFixed(3)} * r;
  transformed.x += sw * gust * ${(amp * flex).toFixed(3)} * r * r;
}
#endif`;
export function foliageMaterials() {
  const leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.7 });
  patch(leaf, { translucency: { color: new THREE.Color(0.55, 0.85, 0.25), amount: 0.55, wrap: 0.05 }, vertHead: 'uniform float uTime;\n', vertPre: windVS(0.16, 0.4) });
  const flower = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  patch(flower, { translucency: { color: new THREE.Color(1.0, 0.35, 0.25), amount: 0.7, wrap: 0.1 }, vertHead: 'uniform float uTime;\n', vertPre: windVS(0.3, 0.5) });
  const ivy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.9 });
  patch(ivy, { translucency: { color: new THREE.Color(0.45, 0.8, 0.2), amount: 0.45, wrap: 0.05 }, vertHead: 'uniform float uTime;\n', vertPre: windVS(0.12, 0.3) });
  return { leaf, flower, ivy };
}

// Collects instance transforms + colours
export class InstSet {
  constructor() { this.m = []; this.c = []; }
  push(matrix, color) { this.m.push(matrix.clone()); this.c.push(color.clone ? color.clone() : new THREE.Color(...color)); }
  chunks(geo, mat, size = 6) {
    const groups = new Map();
    const p = new THREE.Vector3();
    for (let i = 0; i < this.m.length; i++) { p.setFromMatrixPosition(this.m[i]); const k = Math.floor(p.x / size); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    const out = [];
    for (const idxs of groups.values()) {
      const sub = new InstSet(); for (const i of idxs) { sub.m.push(this.m[i]); sub.c.push(this.c[i]); }
      out.push(sub.mesh(geo, mat));
    }
    return out;
  }
  mesh(geo, mat, { cast = true } = {}) {
    const n = Math.max(1, this.m.length);
    const im = new THREE.InstancedMesh(geo, mat, n);
    for (let i = 0; i < this.m.length; i++) { im.setMatrixAt(i, this.m[i]); im.setColorAt(i, this.c[i]); }
    if (!this.m.length) im.count = 0;
    im.castShadow = cast; im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    return im;
  }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
function place(set, pos, normal, size, spin, color) {
  // orient leaf +Z (shape normal) toward `normal`, random spin
  _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
  const sp = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spin);
  _q.multiply(sp);
  _s.set(size, size, size);
  _m.compose(pos, _q, _s);
  set.push(_m, color);
}

// geranium clump: dome of leaves + umbels of scarlet florets. centre = soil centre, radius of clump
export function geraniumClump(leaves, flowers, center, radius, { umbels = 5, height = 0.22, palette = null } = {}) {
  const nLeaves = Math.round(26 * (radius / 0.25) ** 1.5) + 8;
  for (let i = 0; i < nLeaves; i++) {
    const a = rand() * TAU, rr = Math.sqrt(rand()) * radius;
    const h = (1 - (rr / radius) ** 2) * height * 0.6 + rand() * 0.05;
    const p = new THREE.Vector3(center.x + Math.cos(a) * rr, center.y + h + 0.02, center.z + Math.sin(a) * rr);
    const out = new THREE.Vector3(Math.cos(a) * rr / radius * 0.9, 1.0, Math.sin(a) * rr / radius * 0.9).add(new THREE.Vector3(rrange(-0.3, 0.3), 0, rrange(-0.3, 0.3)));
    const g = rrange(0.75, 1.05);
    place(leaves, p, out, rrange(0.07, 0.11), rand() * TAU, new THREE.Color(0.16 * g, 0.36 * g, 0.10 * g));
  }
  const pal = palette || [[0.85, 0.03, 0.03], [0.78, 0.02, 0.05], [0.92, 0.10, 0.06]];
  for (let u = 0; u < umbels; u++) {
    const a = rand() * TAU, rr = Math.sqrt(rand()) * radius * 0.75;
    const uc = new THREE.Vector3(center.x + Math.cos(a) * rr, center.y + height * rrange(0.75, 1.1) + 0.03, center.z + Math.sin(a) * rr);
    const base = pal[Math.floor(rand() * pal.length) % pal.length];
    const nf = 14 + Math.floor(rand() * 8);
    for (let f = 0; f < nf; f++) {
      // florets on a sphere cap
      const fa = rand() * TAU, fe = Math.acos(1 - rand() * 0.9);
      const dir = new THREE.Vector3(Math.sin(fe) * Math.cos(fa), Math.cos(fe), Math.sin(fe) * Math.sin(fa));
      const p = uc.clone().addScaledVector(dir, 0.04);
      const k = rrange(0.85, 1.1);
      place(flowers, p, dir, rrange(0.024, 0.032), rand() * TAU, new THREE.Color(base[0] * k, base[1] * k, base[2] * k));
    }
  }
}

// ivy patch climbing a wall plane z = wallZ (facing +Z), starting at base x positions
export function ivyPatch(set, vinesOut, x0, x1, yTop, wallZ, density = 1) {
  const vines = Math.round((x1 - x0) * 3 * density) + 2;
  for (let v = 0; v < vines; v++) {
    let x = rrange(x0, x1), y = 0.15, dir = rrange(-0.3, 0.3);
    const pts = [];
    const top = yTop * rrange(0.55, 1.0);
    while (y < top) {
      pts.push(new THREE.Vector3(x, y, wallZ + 0.012));
      dir = clamp(dir + rrange(-0.35, 0.35), -0.8, 0.8);
      x += dir * 0.06; y += 0.07;
      if (x < x0 - 0.3) dir = 0.5; if (x > x1 + 0.3) dir = -0.5;
      // leaves along the vine, denser lower down
      const n = 2 + Math.floor(rand() * 2);
      for (let i = 0; i < n; i++) {
        const p = new THREE.Vector3(x + rrange(-0.07, 0.07), y + rrange(-0.04, 0.04), wallZ + rrange(0.025, 0.09));
        const nn = new THREE.Vector3(rrange(-0.35, 0.35), rrange(-0.1, 0.45), 1);
        const g = rrange(0.7, 1.1), yel = rand() < 0.1 ? 0.12 : 0;
        place(set, p, nn, rrange(0.06, 0.1), Math.PI + rrange(-0.6, 0.6), new THREE.Color((0.10 + yel) * g, 0.27 * g, 0.07 * g));
      }
    }
    if (pts.length > 2) vinesOut.push(pts);
  }
}
