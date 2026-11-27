// Geometry bucket builder: collect pieces per material key (with vertex colours), merge into meshes.
import * as THREE from 'three';
import { mergeGeos, roundedBox } from './util.js';

export class Builder {
  constructor() { this.buckets = new Map(); }
  add(key, geo, color = [1, 1, 1], matrix = null) {
    let g = geo;
    if (matrix) { g = geo.clone(); g.applyMatrix4(matrix); }
    if (g.index) g = g.toNonIndexed();
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    if (typeof color === 'function') {
      const p = g.attributes.position;
      for (let i = 0; i < n; i++) { const cc = color(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = cc[0]; c[i * 3 + 1] = cc[1]; c[i * 3 + 2] = cc[2]; }
    } else for (let i = 0; i < n; i++) { c[i * 3] = color[0]; c[i * 3 + 1] = color[1]; c[i * 3 + 2] = color[2]; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    if (!this.buckets.has(key)) this.buckets.set(key, []);
    this.buckets.get(key).push(g);
    return g;
  }
  box(key, w, h, d, pos, color, rot = [0, 0, 0], uvScale = null, bevel = 0) {
    const g = bevel > 0 ? roundedBox(w, h, d, bevel, 1) : new THREE.BoxGeometry(w, h, d);
    if (uvScale) worldBoxUV(g, w, h, d, uvScale);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1));
    if (uvScale) { const g2 = g.clone(); g2.applyMatrix4(m); planarUV(g2, uvScale); return this.add(key, g2, color); }
    return this.add(key, g, color, m);
  }
  build(materials, { castShadow = true, receiveShadow = true, group = new THREE.Group() } = {}) {
    for (const [key, list] of this.buckets) {
      const mat = materials[key];
      if (!mat) { console.warn('no material', key); continue; }
      const geo = mergeGeos(list, true);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = castShadow && !mat.userData.noShadow; mesh.receiveShadow = receiveShadow;
      mesh.name = key;
      group.add(mesh);
    }
    return group;
  }
}

// world-ish planar UVs by dominant normal axis (for tileable materials)
export function planarUV(g, scale = 1) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / scale; uv[i * 2 + 1] = v / scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
function worldBoxUV() { /* handled by planarUV after transform */ }

export function quad(w, h) { return new THREE.PlaneGeometry(w, h); }
