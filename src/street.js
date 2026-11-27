// Sunlit Mediterranean village street — a 36 m tile repeated (seamless at the 12 s loop).
import * as THREE from 'three';
import { Builder, planarUV } from './builder.js';
import { TRACK, SPEED, LAMP_SPACING, rand, rrange, reseed, TAU, mod, smoothstep, clamp, mergeGeos, tubeAlong, roundedBox } from './util.js';
import { patch, G } from './materials.js';
import { COBBLE_TILE, FLAG_TILE, awningTexture, signTextures } from './textures.js';
import { foliageMaterials, geraniumLeafGeo, floretGeo, ivyLeafGeo, InstSet, geraniumClump, ivyPatch } from './foliage.js';

export const ROAD_Z0 = -2.6, ROAD_Z1 = 3.6, CURB_H = 0.14, ZF = -5.0, LAMP_Z = 5.55;
const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const lin = (h) => new THREE.Color(h);

// ---------------------------------------------------------------------------------------------
function streetMaterials(T) {
  const M = {};
  const std = (o) => new THREE.MeshStandardMaterial(o);
  M.stucco = std({ map: T.stucco.map, normalMap: T.stucco.normalMap, roughnessMap: T.stucco.roughnessMap, vertexColors: true, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 0.55 });
  patch(M.stucco, { worldPos: true, fragMap: `
    { float gy = vWPos.y;
      float ao = mix( 0.62, 1.0, smoothstep( 0.0, 1.6, gy ) );
      float splash = 1.0 - 0.18 * ( 1.0 - smoothstep( 0.0, 0.55, gy ) );
      diffuseColor.rgb *= ao * splash; }` });
  M.lime = std({ map: T.lime.map, normalMap: T.lime.normalMap, roughnessMap: T.lime.roughnessMap, vertexColors: true, envMapIntensity: 0.6 });
  M.paint = std({ map: T.paint.map, normalMap: T.paint.normalMap, roughnessMap: T.paint.roughnessMap, vertexColors: true, envMapIntensity: 0.7 });
  M.wood = std({ map: T.wood.map, normalMap: T.wood.normalMap, roughnessMap: T.wood.roughnessMap, vertexColors: true, envMapIntensity: 0.5 });
  M.iron = std({ map: T.iron.map, roughnessMap: T.iron.roughnessMap, normalMap: T.iron.normalMap, color: 0x2a2a2c, metalness: 0.65, roughness: 0.5, vertexColors: true, envMapIntensity: 0.9 });
  M.brass = std({ color: 0xc9973f, metalness: 1.0, roughness: 0.28, vertexColors: true });
  M.zinc = std({ color: 0x8d9296, metalness: 0.85, roughness: 0.42, vertexColors: true });
  M.terracotta = std({ map: T.terracotta.map, normalMap: T.terracotta.normalMap, roughnessMap: T.terracotta.roughnessMap, vertexColors: true, envMapIntensity: 0.5 });
  M.roof = std({ map: T.roof.map, normalMap: T.roof.normalMap, roughnessMap: T.roof.roughnessMap, vertexColors: true, envMapIntensity: 0.5 });
  M.interior = std({ vertexColors: true, roughness: 0.8, envMapIntensity: 0.12 }); M.interior.userData.noShadow = true;
  M.soil = std({ color: 0x3a2a1e, roughness: 1.0, vertexColors: true, envMapIntensity: 0.2 }); M.soil.userData.noShadow = true;
  M.fabric = std({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.4, side: THREE.DoubleSide });
  patch(M.fabric, { translucency: { color: new THREE.Color(1, 0.95, 0.85), amount: 0.35 } });
  M.marble = std({ color: 0xe8e4dc, roughness: 0.25, vertexColors: true });
  M.produce = std({ vertexColors: true, roughness: 0.42, envMapIntensity: 0.8 });
  M.glass = std({ color: 0x080a0d, roughness: 0.04, metalness: 0.0, envMapIntensity: 2.2, transparent: true, opacity: 0.5, vertexColors: true });
  M.glass.blending = THREE.CustomBlending; M.glass.blendSrc = THREE.OneFactor; M.glass.blendDst = THREE.OneMinusSrcAlphaFactor;
  M.glass.userData.noShadow = true;
  M.lampGlass = std({ color: 0x23282a, roughness: 0.08, metalness: 0.2, envMapIntensity: 1.6, vertexColors: true });
  M.flag = std({ map: T.flag.map, normalMap: T.flag.normalMap, roughnessMap: T.flag.roughnessMap, vertexColors: true, envMapIntensity: 0.55 });
  const fol = foliageMaterials(); Object.assign(M, fol);
  // awnings
  M.awnTeal = std({ map: awningTexture('#efe6d2', '#2c7b78'), roughness: 0.92, side: THREE.DoubleSide, vertexColors: true, envMapIntensity: 0.4 });
  M.awnRed = std({ map: awningTexture('#f1e8d6', '#b0342b'), roughness: 0.92, side: THREE.DoubleSide, vertexColors: true, envMapIntensity: 0.4 });
  M.awnGreen = std({ map: awningTexture('#ece6d0', '#4d7a3a', 8), roughness: 0.92, side: THREE.DoubleSide, vertexColors: true, envMapIntensity: 0.4 });
  M.awnOchre = std({ map: awningTexture('#f0e4c8', '#c4862a', 12), roughness: 0.92, side: THREE.DoubleSide, vertexColors: true, envMapIntensity: 0.4 });
  // scalloped valances flutter in the breeze (only the hanging strip below the canopy edge moves)
  const valanceVS = `{
    float wv = smoothstep( 2.27, 1.98, ( modelMatrix * vec4( transformed, 1.0 ) ).y );
    float w = 6.2831853 / 12.0;
    float ph = transformed.x;
    transformed.z += ( sin( w * 11.0 * uTime + ph * 2.1 ) * 0.6 + sin( w * 17.0 * uTime + ph * 3.7 ) * 0.4 ) * 0.016 * wv * ( 0.7 + 0.3 * sin( w * 2.0 * uTime + ph * 0.3 ) );
  }`;
  for (const k of ['awnTeal', 'awnRed', 'awnGreen', 'awnOchre']) patch(M[k], { translucency: { color: new THREE.Color(1, 0.9, 0.75), amount: 0.55, wrap: 0.05 }, vertHead: 'uniform float uTime;\n', vertPre: valanceVS });
  const sign = (key, txt, board, gold) => { const s = signTextures(txt, board, gold); M[key] = std({ map: s.map, roughnessMap: s.mr, metalnessMap: s.mr, roughness: 1, metalness: 1, vertexColors: true }); };
  sign('signBoul', 'BOULANGERIE', '#1f4a44', '#d8b15a');
  sign('signCafe', 'CAFÉ DU MATIN', '#5a1f1c', '#e0be6a');
  sign('signFleurs', 'FLEURS', '#2d4a2a', '#e2c37a');
  sign('signEpic', 'ÉPICERIE FINE', '#233a5c', '#dcb862');
  return M;
}

// ---------------------------------------------------------------------------------------------
// primitive rect builders with UVs from world coords / scale
function rectXY(x0, x1, y0, y1, z, s = 2, flip = false) { // normal +Z (or -Z if flip)
  const g = new THREE.BufferGeometry();
  const p = flip ? [x1, y0, z, x0, y0, z, x0, y1, z, x1, y0, z, x0, y1, z, x1, y1, z] : [x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const n = flip ? -1 : 1; g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(6).fill([0, 0, n]).flat(), 3));
  const uv = []; for (let i = 0; i < 6; i++) uv.push(p[i * 3] / s, p[i * 3 + 1] / s);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
function rectZY(x, z0, z1, y0, y1, nx, s = 2) { // normal +X if nx>0
  const g = new THREE.BufferGeometry();
  const p = nx > 0 ? [x, y0, z1, x, y0, z0, x, y1, z0, x, y0, z1, x, y1, z0, x, y1, z1] : [x, y0, z0, x, y0, z1, x, y1, z1, x, y0, z0, x, y1, z1, x, y1, z0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(6).fill([Math.sign(nx), 0, 0]).flat(), 3));
  const uv = []; for (let i = 0; i < 6; i++) uv.push(p[i * 3 + 2] / s, p[i * 3 + 1] / s);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
function rectXZ(x0, x1, z0, z1, y, ny, s = 2) { // normal +Y if ny>0
  const g = new THREE.BufferGeometry();
  const p = ny > 0 ? [x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z1, x1, y, z0, x0, y, z0] : [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(6).fill([0, Math.sign(ny), 0]).flat(), 3));
  const uv = []; for (let i = 0; i < 6; i++) uv.push(p[i * 3] / s, p[i * 3 + 2] / s);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
const boxAt = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, uvs = 1) => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  planarUV(g, uvs);
  return g;
};
const bevBox = (w, h, d, x, y, z, r = 0.008, rx = 0, ry = 0, rz = 0, uvs = 1) => {
  const g = roundedBox(w, h, d, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  planarUV(g, uvs);
  return g;
};
function lathe(profile, seg = 24) { return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg); }

// ---------------------------------------------------------------------------------------------
// facade wall with rectangular openings (partition into cells), reveals with depth AO
function facadeWall(B, x0, x1, H, openings, tint) {
  const xs = new Set([x0, x1]), ys = new Set([0, H]);
  for (const o of openings) { xs.add(o.x0); xs.add(o.x1); ys.add(o.y0); ys.add(o.y1); }
  const X = [...xs].sort((a, b) => a - b), Y = [...ys].sort((a, b) => a - b);
  const aoY = (y) => 0.86 + 0.14 * smoothstep(0, 2.5, y);
  for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Y.length - 1; j++) {
    const cx = (X[i] + X[i + 1]) / 2, cy = (Y[j] + Y[j + 1]) / 2;
    if (openings.some((o) => cx > o.x0 && cx < o.x1 && cy > o.y0 && cy < o.y1)) continue;
    B.add('stucco', rectXY(X[i], X[i + 1], Y[j], Y[j + 1], ZF), (x, y) => tint.map((c) => c * aoY(y)));
  }
  for (const o of openings) {
    const d = o.depth, z0 = ZF, z1 = ZF - d;
    const ao = (x, y, z) => { const f = (z0 - z) / d; return tint.map((c) => c * (1 - 0.45 * f) * 0.92); };
    B.add('stucco', rectZY(o.x0, z1, z0, o.y0, o.y1, 1), ao);
    B.add('stucco', rectZY(o.x1, z1, z0, o.y0, o.y1, -1), ao);
    B.add('stucco', rectXZ(o.x0, o.x1, z1, z0, o.y1, -1), (x, y, z) => ao(x, y, z).map((c) => c * 0.8));
    if (o.y0 > 0.01) B.add(o.sillMat || 'lime', rectXZ(o.x0, o.x1, z1, z0, o.y0, 1), [0.95, 0.93, 0.9]);
  }
}

// paneled door (raised panels) — front at zFront, facing +Z
function panelDoor(B, cx, w, h, zFront, color, { glassTop = false } = {}) {
  const t = 0.055;
  B.add('paint', bevBox(w, h, t, cx, h / 2, zFront - t / 2, 0.006), color);
  const cols = 2, rows = glassTop ? 2 : 3;
  const mx = 0.1, my = 0.12, gap = 0.08;
  const pw = (w - 2 * mx - (cols - 1) * gap) / cols;
  const ph = (h - 2 * my - (rows - 1) * gap - (glassTop ? 0 : 0)) / rows;
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const px = cx - w / 2 + mx + pw / 2 + c * (pw + gap);
    let py = my + ph / 2 + r * (ph + gap), hh = ph;
    if (glassTop && r === rows - 1) {
      B.add('glass', rectXY(px - pw / 2, px + pw / 2, py - hh / 2, py + hh / 2, zFront + 0.002), [1, 1, 1]);
      B.add('paint', bevBox(pw + 0.04, 0.03, 0.02, px, py - hh / 2, zFront + 0.01, 0.006), color);
      continue;
    }
    // recessed field + raised moulding
    B.add('paint', bevBox(pw, hh, 0.016, px, py, zFront + 0.004, 0.006), color.map((v) => v * 0.93));
    B.add('paint', bevBox(pw * 0.72, hh * 0.78, 0.022, px, py, zFront + 0.009, 0.01), color);
  }
  // brass knob + plate
  B.add('brass', new THREE.SphereGeometry(0.03, 16, 12).translate(cx + w / 2 - 0.1, 1.05, zFront + 0.045), [1, 1, 1]);
  B.add('brass', bevBox(0.05, 0.2, 0.012, cx + w / 2 - 0.1, 1.05, zFront + 0.008, 0.004), [1, 1, 1]);
  B.add('brass', bevBox(0.26, 0.05, 0.01, cx, 1.35, zFront + 0.008, 0.004), [1, 1, 1]);
}

// louvered shutter leaf with individual slats; local frame: leaf spans x in [0,w], y in [0,h], front +Z
function shutterLeaf(B, w, h, color, matrix) {
  const pieces = [];
  const st = 0.05, th = 0.032;
  pieces.push(bevBox(st, h, th, st / 2, h / 2, 0, 0.005), bevBox(st, h, th, w - st / 2, h / 2, 0, 0.005));
  pieces.push(bevBox(w, 0.07, th, w / 2, 0.035, 0, 0.005), bevBox(w, 0.07, th, w / 2, h - 0.035, 0, 0.005), bevBox(w, 0.06, th, w / 2, h * 0.45, 0, 0.005));
  const spacing = 0.04;
  for (let y = 0.09; y < h - 0.08; y += spacing) {
    if (Math.abs(y - h * 0.45) < 0.045) continue;
    pieces.push(boxAt(w - 2 * st + 0.01, 0.048, 0.007, w / 2, y, 0, -0.75, 0, 0));
  }
  for (const p of pieces) B.add('paint', p, color, matrix);
}

// upper-floor French window: frame, glass panes, curtains, interior, open shutters, optional window box
function frenchWindow(B, F, cx, y0, w, h, shutterCol, { box = false, closed = false, tint }) {
  const o = { x0: cx - w / 2, x1: cx + w / 2, y0, y1: y0 + h, depth: 0.24 };
  const zb = ZF - o.depth;
  // interior backdrop
  B.add('interior', rectXY(o.x0 - 0.3, o.x1 + 0.3, y0 - 0.3, y0 + h + 0.3, zb - 1.2), [0.07, 0.06, 0.055]);
  B.add('interior', rectXZ(o.x0 - 0.3, o.x1 + 0.3, zb - 1.2, zb, y0 - 0.3, 1), [0.10, 0.08, 0.065]);
  // curtains (light fabric, partially drawn)
  const cw = w * 0.32;
  B.add('fabric', rectXY(o.x0 + 0.04, o.x0 + 0.04 + cw, y0 + 0.05, y0 + h - 0.05, zb - 0.08), [0.62, 0.58, 0.52]);
  B.add('fabric', rectXY(o.x1 - 0.04 - cw, o.x1 - 0.04, y0 + 0.05, y0 + h - 0.05, zb - 0.08), [0.62, 0.58, 0.52]);
  // frame & mullions (white painted)
  const white = [0.92, 0.91, 0.88], fz = zb + 0.05;
  B.add('paint', bevBox(w, 0.06, 0.06, cx, y0 + 0.03, fz, 0.006), white);
  B.add('paint', bevBox(w, 0.06, 0.06, cx, y0 + h - 0.03, fz, 0.006), white);
  B.add('paint', bevBox(0.06, h, 0.06, o.x0 + 0.03, y0 + h / 2, fz, 0.006), white);
  B.add('paint', bevBox(0.06, h, 0.06, o.x1 - 0.03, y0 + h / 2, fz, 0.006), white);
  B.add('paint', bevBox(0.07, h, 0.06, cx, y0 + h / 2, fz, 0.006), white);
  for (let k = 1; k < 3; k++) B.add('paint', bevBox(w - 0.1, 0.03, 0.04, cx, y0 + (h * k) / 3, fz, 0.005), white);
  B.add('glass', rectXY(o.x0 + 0.05, o.x1 - 0.05, y0 + 0.05, y0 + h - 0.05, fz + 0.01), [1, 1, 1]);
  // stone sill & lintel
  B.add('lime', bevBox(w + 0.22, 0.07, 0.3, cx, y0 - 0.035, ZF + 0.02, 0.01), [0.95, 0.93, 0.88]);
  B.add('lime', bevBox(w + 0.16, 0.14, 0.05, cx, y0 + h + 0.07, ZF + 0.02, 0.008), [0.93, 0.91, 0.86]);
  // shutters
  if (closed) {
    shutterLeaf(B, w / 2, h, shutterCol, new THREE.Matrix4().makeTranslation(o.x0, y0, ZF - 0.06));
    shutterLeaf(B, w / 2, h, shutterCol, new THREE.Matrix4().makeTranslation(cx, y0, ZF - 0.06));
  } else {
    const lw = w / 2 + 0.03;
    // left leaf folded open against wall (hinge at x0), slightly ajar
    const mL = new THREE.Matrix4().makeTranslation(o.x0 - 0.02, y0, ZF + 0.03).multiply(new THREE.Matrix4().makeRotationY(Math.PI + 0.12));
    shutterLeaf(B, lw, h, shutterCol, mL);
    const mR = new THREE.Matrix4().makeTranslation(o.x1 + 0.02, y0, ZF + 0.03).multiply(new THREE.Matrix4().makeRotationY(-0.12));
    shutterLeaf(B, lw, h, shutterCol, mR);
    // hinge pins
    B.add('iron', boxAt(0.012, 0.05, 0.03, o.x0 - 0.02, y0 + 0.25, ZF + 0.02), [1, 1, 1]);
    B.add('iron', boxAt(0.012, 0.05, 0.03, o.x1 + 0.02, y0 + 0.25, ZF + 0.02), [1, 1, 1]);
  }
  if (box) {
    B.add('paint', bevBox(w * 0.92, 0.18, 0.2, cx, y0 + 0.02, ZF + 0.2, 0.01), [0.24, 0.4, 0.5]);
    B.add('soil', boxAt(w * 0.86, 0.02, 0.16, cx, y0 + 0.1, ZF + 0.2), [1, 1, 1]);
    F.geran.push({ c: new THREE.Vector3(cx - w * 0.2, y0 + 0.1, ZF + 0.2), r: 0.18 }, { c: new THREE.Vector3(cx + w * 0.2, y0 + 0.1, ZF + 0.2), r: 0.18 });
  }
  return o;
}

function awning(B, matKey, x0, x1, yTop, out = 1.35, drop = 0.5) {
  // sloped canvas with gentle sag + scalloped valance
  const nx = 24, nz = 10, w = x1 - x0;
  const g = new THREE.PlaneGeometry(1, 1, nx, nz);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = 0.5 - p.getY(i); // v: 0 at wall, 1 at outer edge
    const sag = Math.sin(Math.PI * v) * 0.035 * (0.6 + 0.4 * Math.abs(Math.sin(u * Math.PI * 3)));
    p.setXYZ(i, x0 + u * w, yTop - v * drop - sag, ZF + 0.02 + v * out);
    uv.setXY(i, u * w / 1.6, 1 - v);
  }
  g.computeVertexNormals();
  B.add(matKey, g, [1, 1, 1]);
  // valance with scallops
  const sc = Math.max(4, Math.round(w / 0.32));
  const s = new THREE.Shape();
  const vh = 0.24;
  s.moveTo(0, 0);
  for (let k = 0; k < sc; k++) {
    const a = (k / sc) * w, b = ((k + 1) / sc) * w;
    s.absarc((a + b) / 2, -vh * 0.62, (b - a) / 2, Math.PI, 0, true);
  }
  s.lineTo(w, 0); s.lineTo(0, 0);
  const vg = new THREE.ShapeGeometry(s, 8);
  const vp = vg.attributes.position, vuv = vg.attributes.uv;
  for (let i = 0; i < vp.count; i++) { const x = vp.getX(i), y = vp.getY(i); vuv.setXY(i, x / 1.6, 0.1 + y); vp.setXYZ(i, x0 + x, yTop - drop + y - 0.01, ZF + 0.02 + out + 0.004); }
  vg.computeVertexNormals();
  B.add(matKey, vg, [0.97, 0.97, 0.97]);
  // iron arms
  for (const ax of [x0 + 0.04, x1 - 0.04]) {
    const c = new THREE.LineCurve3(new THREE.Vector3(ax, yTop - 0.75, ZF), new THREE.Vector3(ax, yTop - drop - 0.02, ZF + out - 0.02));
    B.add('iron', new THREE.TubeGeometry(c, 4, 0.012, 6, false), [1, 1, 1]);
  }
  B.add('iron', new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(x0, yTop - drop - 0.005, ZF + out), new THREE.Vector3(x1, yTop - drop - 0.005, ZF + out)), 4, 0.012, 6, false), [1, 1, 1]);
}

function planter(B, F, x, z, r = 0.24, h = 0.4, y = CURB_H) {
  const prof = [[0.0, 0], [r * 0.7, 0], [r * 0.72, 0.03], [r * 0.92, h * 0.85], [r * 1.04, h * 0.87], [r * 1.06, h], [r * 0.96, h], [r * 0.93, h * 0.9]];
  const g = lathe(prof, 28); g.translate(x, y, z);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i));
  B.add('terracotta', g, [1, 1, 1]);
  B.add('soil', new THREE.CircleGeometry(r * 0.93, 20).rotateX(-Math.PI / 2).translate(x, y + h * 0.88, z), [1, 1, 1]);
  F.geran.push({ c: new THREE.Vector3(x, y + h * 0.88, z), r: r * 1.15, big: true });
}

function bench(B, x, z, len = 1.7) {
  const y = CURB_H;
  const seatH = 0.45;
  for (let i = 0; i < 4; i++) B.add('wood', bevBox(len, 0.032, 0.085, x, y + seatH, z - 0.17 + i * 0.1, 0.008, 0, 0, 0, 0.6), [1, 1, 1]);
  for (let i = 0; i < 3; i++) B.add('wood', bevBox(len, 0.085, 0.03, x, y + seatH + 0.17 + i * 0.12, z - 0.27 - i * 0.025, 0.008, -0.2, 0, 0, 0.6), [1, 1, 1]);
  for (const sx of [-len / 2 + 0.12, len / 2 - 0.12]) {
    const pts = [new THREE.Vector3(sx + x, y, z + 0.2), new THREE.Vector3(sx + x, y + 0.2, z + 0.12), new THREE.Vector3(sx + x, y + seatH - 0.02, z + 0.02),
      new THREE.Vector3(sx + x, y + seatH - 0.02, z - 0.2), new THREE.Vector3(sx + x, y + 0.9, z - 0.36)];
    B.add('iron', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.022, 8, false), [1, 1, 1]);
    const pts2 = [new THREE.Vector3(sx + x, y, z - 0.25), new THREE.Vector3(sx + x, y + 0.25, z - 0.18), new THREE.Vector3(sx + x, y + seatH - 0.02, z - 0.05)];
    B.add('iron', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts2), 12, 0.02, 8, false), [1, 1, 1]);
    // scrolled armrest
    const arm = []; for (let k = 0; k <= 16; k++) { const a = k / 16; arm.push(new THREE.Vector3(sx + x, y + seatH + 0.18 + Math.sin(a * Math.PI) * 0.04, z + 0.12 - a * 0.36)); }
    arm.push(new THREE.Vector3(sx + x, y + seatH + 0.1, z + 0.16));
    B.add('iron', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arm), 20, 0.016, 8, false), [1, 1, 1]);
    B.add('iron', boxAt(0.05, 0.02, 0.1, sx + x, y + 0.01, z + 0.2), [1, 1, 1]);
    B.add('iron', boxAt(0.05, 0.02, 0.1, sx + x, y + 0.01, z - 0.25), [1, 1, 1]);
  }
}

function bistroSet(B, x, z) {
  const y = CURB_H;
  B.add('marble', new THREE.CylinderGeometry(0.3, 0.3, 0.025, 32).translate(x, y + 0.74, z), [1, 1, 1]);
  B.add('iron', lathe([[0.0, 0], [0.22, 0], [0.22, 0.02], [0.05, 0.06], [0.025, 0.12], [0.022, 0.7], [0.08, 0.72], [0.0, 0.73]], 20).translate(x, y, z), [1, 1, 1]);
  for (const [dx, rot] of [[-0.52, 0.4], [0.52, -0.3 + Math.PI]]) {
    const cx = x + dx, cz = z + 0.05;
    B.add('wood', new THREE.CylinderGeometry(0.2, 0.2, 0.03, 24).translate(cx, y + 0.46, cz), [0.9, 0.75, 0.55]);
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + Math.PI / 4;
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(cx + Math.cos(a) * 0.2, y, cz + Math.sin(a) * 0.2), new THREE.Vector3(cx + Math.cos(a) * 0.15, y + 0.3, cz + Math.sin(a) * 0.15), new THREE.Vector3(cx + Math.cos(a) * 0.16, y + 0.45, cz + Math.sin(a) * 0.16)]);
      B.add('iron', new THREE.TubeGeometry(c, 8, 0.011, 6, false), [1, 1, 1]);
    }
    const back = []; for (let k = 0; k <= 12; k++) { const a = rot + (k / 12 - 0.5) * 2.2; back.push(new THREE.Vector3(cx + Math.cos(a) * 0.19, y + 0.47 + Math.sin((k / 12) * Math.PI) * 0.4, cz + Math.sin(a) * 0.19)); }
    B.add('iron', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(back), 24, 0.012, 6, false), [1, 1, 1]);
  }
  // espresso cups
  for (const dx of [-0.1, 0.12]) {
    B.add('marble', lathe([[0, 0], [0.03, 0], [0.035, 0.05], [0.032, 0.05], [0.0, 0.01]], 16).translate(x + dx, y + 0.755, z + 0.05), [1, 1, 1]);
    B.add('marble', new THREE.CylinderGeometry(0.06, 0.05, 0.006, 20).translate(x + dx, y + 0.755, z + 0.05), [1, 1, 1]);
  }
}

function crates(B, F, x, z) {
  const y = CURB_H;
  const cols = [[0.95, 0.45, 0.05], [0.85, 0.08, 0.06], [0.95, 0.82, 0.2], [0.35, 0.55, 0.12]];
  const spots = [[-0.4, 0, 0], [0.12, 0, 1], [-0.15, 0.3, 2], [0.4, 0.3, 3]];
  for (const [dx, dy, ci] of spots) {
    const cx = x + dx, cy = y + dy + (dy > 0 ? 0.05 : 0), cz = z + (dy > 0 ? -0.15 : 0.12);
    const W = 0.5, H = 0.26, D = 0.34;
    for (let s = 0; s < 3; s++) {
      B.add('wood', bevBox(W, 0.06, 0.012, cx, cy + 0.04 + s * 0.09, cz + D / 2, 0.003, 0, 0, 0, 0.6), [1, 1, 1]);
      B.add('wood', bevBox(W, 0.06, 0.012, cx, cy + 0.04 + s * 0.09, cz - D / 2, 0.003, 0, 0, 0, 0.6), [1, 1, 1]);
      B.add('wood', bevBox(0.012, 0.06, D, cx - W / 2, cy + 0.04 + s * 0.09, cz, 0.003, 0, 0, 0, 0.6), [1, 1, 1]);
      B.add('wood', bevBox(0.012, 0.06, D, cx + W / 2, cy + 0.04 + s * 0.09, cz, 0.003, 0, 0, 0, 0.6), [1, 1, 1]);
    }
    B.add('wood', boxAt(W, 0.012, D, cx, cy + 0.01, cz, 0, 0, 0, 0.6), [0.8, 0.8, 0.8]);
    for (let i = 0; i < 14; i++) {
      const c = cols[ci], k = rrange(0.85, 1.1);
      F.produce.push({ p: new THREE.Vector3(cx + rrange(-0.19, 0.19), cy + H - 0.02 + rrange(0, 0.05), cz + rrange(-0.12, 0.12)), r: ci === 3 ? 0.055 : 0.04, c: new THREE.Color(c[0] * k, c[1] * k, c[2] * k) });
    }
  }
}

function flowerBuckets(B, F, x, z) {
  const y = CURB_H;
  const pals = [[[0.95, 0.85, 0.2]], [[0.95, 0.5, 0.65]], [[0.95, 0.95, 0.92]], [[0.55, 0.3, 0.75]], [[0.95, 0.35, 0.1]]];
  for (let i = 0; i < 5; i++) {
    const bx = x + (i - 2) * 0.32, bz = z + (i % 2) * 0.1, h = 0.32 + (i % 3) * 0.06;
    B.add('zinc', lathe([[0, 0], [0.12, 0], [0.15, h], [0.155, h], [0.0, h * 0.9]], 20).translate(bx, y + (i % 2 ? 0 : 0.05), bz), [1, 1, 1]);
    F.bouquets.push({ c: new THREE.Vector3(bx, y + h + 0.04 + (i % 2 ? 0 : 0.05), bz), r: 0.15, pal: pals[i] });
  }
}

function shopInterior(B, kind, x0, x1, y0, y1, zb) {
  const D = 2.2, z1 = zb - D;
  const dk = [0.09, 0.075, 0.06];
  B.add('interior', rectXY(x0 - 0.4, x1 + 0.4, 0, y1 + 0.4, z1), dk);
  B.add('interior', rectXZ(x0 - 0.4, x1 + 0.4, z1, zb, 0.02, 1), [0.16, 0.12, 0.09]);
  B.add('interior', rectZY(x0 - 0.4, z1, zb, 0, y1 + 0.4, 1), dk);
  B.add('interior', rectZY(x1 + 0.4, z1, zb, 0, y1 + 0.4, -1), dk);
  B.add('interior', rectXZ(x0 - 0.4, x1 + 0.4, z1, zb, y1 + 0.4, -1), [0.05, 0.045, 0.04]);
  // shelves along back wall
  const shelfC = [0.35, 0.24, 0.15];
  for (const sy of [0.95, 1.35, 1.75, 2.15]) {
    B.add('interior', boxAt(x1 - x0 + 0.6, 0.03, 0.35, (x0 + x1) / 2, sy, z1 + 0.18), shelfC);
    const n = Math.floor((x1 - x0) / 0.14);
    for (let i = 0; i < n; i++) {
      const ix = x0 - 0.2 + i * 0.15 + rrange(-0.02, 0.02);
      if (kind === 'boulangerie') {
        const g = new THREE.SphereGeometry(0.06, 12, 8); g.scale(1.3, 0.6, 1);
        B.add('interior', g.translate(ix, sy + 0.04, z1 + 0.15), [0.55 * rrange(0.8, 1.1), 0.32, 0.12]);
      } else if (kind === 'cafe') {
        const h = rrange(0.22, 0.3);
        B.add('interior', new THREE.CylinderGeometry(0.03, 0.035, h, 10).translate(ix, sy + h / 2 + 0.015, z1 + 0.15), [rrange(0.1, 0.4), rrange(0.15, 0.35), rrange(0.05, 0.15)]);
      } else if (kind === 'fleurs') {
        B.add('interior', new THREE.CylinderGeometry(0.05, 0.04, 0.1, 10).translate(ix, sy + 0.065, z1 + 0.15), [0.45, 0.2, 0.1]);
        B.add('interior', new THREE.SphereGeometry(0.06, 8, 6).translate(ix, sy + 0.17, z1 + 0.15), [rrange(0.3, 0.6), rrange(0.05, 0.4), rrange(0.1, 0.4)]);
      } else {
        const h = rrange(0.1, 0.18);
        B.add('interior', new THREE.CylinderGeometry(0.045, 0.045, h, 12).translate(ix, sy + h / 2 + 0.015, z1 + 0.15), [rrange(0.3, 0.6), rrange(0.15, 0.4), rrange(0.05, 0.2)]);
      }
    }
  }
  // counter
  B.add('interior', boxAt((x1 - x0) * 0.5, 0.9, 0.5, (x0 + x1) / 2 + 0.3, 0.45, zb - 1.1), [0.22, 0.14, 0.09]);
  if (kind === 'boulangerie' || kind === 'cafe') {
    // window display: baskets of bread / pastries close to glass (sunlit)
    for (let i = 0; i < 6; i++) {
      const g = new THREE.CapsuleGeometry(0.035, 0.22, 4, 10); g.rotateZ(Math.PI / 2 + rrange(-0.3, 0.3)); g.rotateY(rrange(-0.4, 0.4));
      B.add('interior', g.translate(x0 + 0.3 + i * (x1 - x0 - 0.6) / 5, y0 + 0.08, zb - 0.25), [0.62, 0.38, 0.14]);
    }
  }
}

// ---------------------------------------------------------------------------------------------
const C = {
  cream: hex('#efe3c8'), ochre: hex('#e2b56f'), blush: hex('#e9b49a'), white: hex('#efe9dc'), ochre2: hex('#d9a15c'), pink: hex('#e7a993'), sand: hex('#e8d2a8'),
  teal: hex('#3f8f8a'), teal2: hex('#4a9a93'), cobalt: hex('#2c4f9e'), terra: hex('#c8642f'), green: hex('#2f5a44'), burgundy: hex('#6b2a2a'), navy: hex('#2a3d60'), sage: hex('#7d9a7a'),
};

const BUILDINGS = [
  { w: 6.5, tint: C.cream, kind: 'boulangerie', sign: 'signBoul', awn: 'awnTeal', front: C.teal, door: C.teal2, shutter: C.cobalt, floors: 3 },
  { w: 5.5, tint: C.ochre, kind: 'residence', door: C.teal, shutter: C.terra, floors: 3, ivy: true, bench: true },
  { w: 7.0, tint: C.blush, kind: 'cafe', sign: 'signCafe', awn: 'awnRed', front: C.burgundy, door: C.teal, shutter: C.teal, floors: 3, bistro: true },
  { w: 5.0, tint: C.white, kind: 'fleurs', sign: 'signFleurs', awn: 'awnGreen', front: C.green, door: C.teal2, shutter: C.sage, floors: 2, buckets: true },
  { w: 6.0, tint: C.ochre2, kind: 'epicerie', sign: 'signEpic', awn: 'awnOchre', front: C.navy, door: C.teal, shutter: C.terra, floors: 3, crates: true },
  { w: 6.0, tint: C.pink, kind: 'residence2', door: C.cobalt, shutter: C.cobalt, floors: 3, ivy: true, planters: 2 },
];

function buildBuilding(Bd, F, spec, x0) {
  const B = Bd;
  const w = spec.w, x1 = x0 + w;
  const GH = 3.7, FH = 3.05;
  const H = GH + (spec.floors - 1) * FH + 0.4;
  const openings = [];
  const shop = !!spec.sign;
  let doorX, doorW = 1.12, doorH = 2.62;
  if (shop) {
    // shopfront: big window + door
    const winW = Math.min(3.2, w - 2.8);
    const wx0 = x0 + 0.75, wx1 = wx0 + winW;
    doorX = wx1 + 0.45 + doorW / 2;
    openings.push({ x0: wx0, x1: wx1, y0: 0.62, y1: 2.85, depth: 0.32, sillMat: 'paint' });
    openings.push({ x0: doorX - doorW / 2, x1: doorX + doorW / 2, y0: 0, y1: doorH + 0.25, depth: 0.36 });
    // wooden devanture (shopfront frame) proud of wall
    const fz = ZF + 0.07, fc = spec.front;
    const fx0 = x0 + 0.42, fx1 = Math.min(x1 - 0.35, doorX + doorW / 2 + 0.33);
    B.add('paint', bevBox(0.26, 3.3, 0.14, fx0 + 0.13, 1.65, fz, 0.01), fc);
    B.add('paint', bevBox(0.26, 3.3, 0.14, fx1 - 0.13, 1.65, fz, 0.01), fc);
    B.add('paint', bevBox(0.18, 3.0, 0.1, wx1 + 0.22, 1.5, fz - 0.02, 0.01), fc);
    // pilaster capitals
    B.add('paint', bevBox(0.34, 0.1, 0.18, fx0 + 0.13, 3.3, fz + 0.01, 0.01), fc.map((v) => v * 0.9));
    B.add('paint', bevBox(0.34, 0.1, 0.18, fx1 - 0.13, 3.3, fz + 0.01, 0.01), fc.map((v) => v * 0.9));
    // stallriser panel under window
    B.add('paint', bevBox(winW + 0.1, 0.6, 0.1, (wx0 + wx1) / 2, 0.31, fz - 0.02, 0.01), fc);
    B.add('paint', bevBox(winW * 0.86, 0.4, 0.03, (wx0 + wx1) / 2, 0.31, fz + 0.04, 0.01), fc.map((v) => v * 1.08));
    // fascia + sign
    B.add('paint', bevBox(fx1 - fx0, 0.62, 0.16, (fx0 + fx1) / 2, 3.05, fz, 0.01), fc);
    B.add('paint', bevBox(fx1 - fx0 + 0.1, 0.08, 0.24, (fx0 + fx1) / 2, 3.4, fz + 0.03, 0.01), fc.map((v) => v * 0.85));
    const sg = rectXY((fx0 + fx1) / 2 - (fx1 - fx0) * 0.42, (fx0 + fx1) / 2 + (fx1 - fx0) * 0.42, 2.8, 3.3, fz + 0.082, 1);
    const suv = sg.attributes.uv, sp = sg.attributes.position;
    for (let i = 0; i < suv.count; i++) suv.setXY(i, (sp.getX(i) - ((fx0 + fx1) / 2 - (fx1 - fx0) * 0.42)) / ((fx1 - fx0) * 0.84), (sp.getY(i) - 2.8) / 0.5);
    B.add(spec.sign, sg, [1, 1, 1]);
    // window glazing: mullions + glass + interior
    const zb = ZF - 0.32 + 0.05;
    B.add('paint', bevBox(0.05, 2.23, 0.06, (wx0 + wx1) / 2, 1.735, zb, 0.006), fc);
    B.add('paint', bevBox(winW, 0.05, 0.06, (wx0 + wx1) / 2, 2.45, zb, 0.006), fc);
    B.add('glass', rectXY(wx0, wx1, 0.62, 2.85, zb + 0.01), [1, 1, 1]);
    shopInterior(B, spec.kind, wx0, wx1, 0.62, 2.85, zb);
    awning(B, spec.awn, fx0 + 0.05, fx1 - 0.05, 2.78, 1.35, 0.52);
  } else {
    doorX = x0 + 1.3;
    doorW = 1.2; doorH = 2.72;
    openings.push({ x0: doorX - doorW / 2, x1: doorX + doorW / 2, y0: 0, y1: doorH + 0.3, depth: 0.34 });
    // ground-floor window with closed terracotta/cobalt louvered shutters
    const wx = x0 + w - 1.6;
    openings.push(frenchWindow(B, F, wx, 0.95, 1.1, 1.75, spec.shutter, { closed: true }));
    // limestone door surround with keystone
    const s = [0.95, 0.93, 0.88];
    B.add('lime', bevBox(0.2, doorH + 0.3, 0.07, doorX - doorW / 2 - 0.1, (doorH + 0.3) / 2, ZF + 0.03, 0.01), s);
    B.add('lime', bevBox(0.2, doorH + 0.3, 0.07, doorX + doorW / 2 + 0.1, (doorH + 0.3) / 2, ZF + 0.03, 0.01), s);
    B.add('lime', bevBox(doorW + 0.5, 0.22, 0.08, doorX, doorH + 0.41, ZF + 0.035, 0.01), s);
    B.add('lime', bevBox(0.18, 0.3, 0.1, doorX, doorH + 0.42, ZF + 0.05, 0.01), [0.97, 0.95, 0.9]);
    // house number plaque
    B.add('paint', bevBox(0.16, 0.12, 0.012, doorX + doorW / 2 + 0.35, 1.75, ZF + 0.006, 0.004), [0.2, 0.35, 0.7]);
  }
  // door in recess (+ transom glass)
  {
    const zf = ZF - (shop ? 0.36 : 0.34) + 0.06;
    panelDoor(B, doorX, doorW - 0.02, doorH, zf, spec.door, { glassTop: shop });
    B.add('glass', rectXY(doorX - doorW / 2 + 0.05, doorX + doorW / 2 - 0.05, doorH + 0.04, doorH + 0.24, zf - 0.04), [1, 1, 1]);
    B.add('paint', bevBox(doorW, 0.05, 0.06, doorX, doorH + 0.02, zf - 0.02, 0.006), spec.door);
    for (let k = -2; k <= 2; k++) B.add('paint', bevBox(0.02, 0.2, 0.02, doorX + k * 0.18, doorH + 0.14, zf - 0.03, 0.004, 0, 0, k * 0.25), spec.door);
    B.add('interior', rectXY(doorX - doorW / 2, doorX + doorW / 2, doorH, doorH + 0.3, zf - 0.6), [0.05, 0.045, 0.04]);
    // stone threshold step
    B.add('lime', bevBox(doorW + 0.1, 0.12, 0.45, doorX, CURB_H + 0.06, ZF + 0.1, 0.012), [0.9, 0.88, 0.83]);
  }
  // upper floors
  const nWin = Math.max(2, Math.floor(w / 2.1));
  for (let f = 1; f < spec.floors; f++) {
    const y0 = GH + (f - 1) * FH + 0.75;
    for (let i = 0; i < nWin; i++) {
      const cx = x0 + (w / nWin) * (i + 0.5);
      openings.push(frenchWindow(B, F, cx, y0, 1.0, 1.75, spec.shutter, { box: (f === 1 && (i + spec.w * 3) % 2 < 1) || spec.kind === 'residence2' && f === 1 }));
    }
  }
  facadeWall(B, x0, x1, H, openings, spec.tint);
  // plinth band (breaks at doors)
  const doors = openings.filter((o) => o.y0 === 0);
  let px = x0;
  const segs = [];
  for (const d of doors.sort((a, b) => a.x0 - b.x0)) { segs.push([px, d.x0]); px = d.x1; }
  segs.push([px, x1]);
  for (const [a, b] of segs) if (b - a > 0.05) B.add('lime', bevBox(b - a, 0.5, 0.06, (a + b) / 2, 0.25, ZF + 0.025, 0.012), [0.86, 0.83, 0.78]);
  // string course + cornice + eave + roof
  B.add('lime', bevBox(w, 0.12, 0.1, x0 + w / 2, GH, ZF + 0.04, 0.01), [0.93, 0.9, 0.84]);
  B.add('lime', bevBox(w, 0.22, 0.28, x0 + w / 2, H - 0.11, ZF + 0.1, 0.02), [0.92, 0.89, 0.83]);
  B.add('lime', bevBox(w, 0.08, 0.4, x0 + w / 2, H + 0.02, ZF + 0.16, 0.01), [0.9, 0.87, 0.8]);
  {
    const g = new THREE.PlaneGeometry(w + 0.02, 5.2, 1, 1);
    g.rotateX(-Math.PI / 2 + 0.42); g.translate(x0 + w / 2, H + 1.05, ZF - 2.0);
    planarUV(g, 1);
    const uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) - x0) / 1.4, (p.getZ(i) - ZF) / 1.1);
    B.add('roof', g, [1, 1, 1]);
    B.add('stucco', rectZY(x0 + 0.001, ZF - 6, ZF, 0, H + 2.2, -1), spec.tint.map((v) => v * 0.8));
  }
  // downpipe at the right edge
  B.add('zinc', new THREE.CylinderGeometry(0.045, 0.045, H, 10).translate(x1 - 0.08, H / 2, ZF + 0.07), [1, 1, 1]);
  // street furniture
  if (spec.ivy) ivyPatch(F.ivy, F.vines, doorX - doorW / 2 - 0.85, doorX - doorW / 2 - 0.15, GH + 1.6, ZF, 1.4);
  if (spec.ivy) ivyPatch(F.ivy, F.vines, doorX + doorW / 2 + 0.15, doorX + doorW / 2 + 0.55, GH - 0.4, ZF, 0.9);
  if (spec.bench) { bench(B, x0 + w - 1.6, ZF + 0.55); planter(B, F, x0 + w - 0.4, ZF + 0.45, 0.26, 0.44); }
  if (spec.bistro) bistroSet(B, doorX + 1.6, ZF + 1.0);
  if (spec.buckets) flowerBuckets(B, F, x0 + 1.9, ZF + 0.45);
  if (spec.crates) crates(B, F, x0 + 2.0, ZF + 0.5);
  if (shop || spec.planters) { planter(B, F, doorX - doorW / 2 - 0.35, ZF + 0.42, 0.22, 0.4); planter(B, F, doorX + doorW / 2 + 0.35, ZF + 0.42, 0.22, 0.4); }
  if (spec.kind === 'boulangerie') { bench(B, x0 + 2.2, ZF + 0.55, 1.5); }
  return { x0, x1, H };
}

// ---------------------------------------------------------------------------------------------
function lampGeometry() {
  const parts = [];
  // base
  parts.push(lathe([[0, 0], [0.17, 0], [0.17, 0.05], [0.15, 0.07], [0.15, 0.14], [0.12, 0.17], [0.11, 0.3], [0.13, 0.33], [0.09, 0.38], [0.075, 0.5], [0.0, 0.5]], 24));
  // fluted column (radius modulation)
  const col = new THREE.CylinderGeometry(0.058, 0.07, 3.0, 32, 30, true);
  { const p = col.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); const a = Math.atan2(z, x); const k = 1 + 0.06 * Math.cos(a * 12); p.setX(i, x * k); p.setZ(i, z * k); } col.computeVertexNormals(); }
  col.translate(0, 2.0, 0); parts.push(col);
  parts.push(lathe([[0, 0], [0.09, 0], [0.09, 0.03], [0.07, 0.05], [0.07, 0.1], [0.1, 0.12], [0.1, 0.14], [0, 0.14]], 20).translate(0, 1.05, 0));
  parts.push(lathe([[0, 0], [0.085, 0], [0.11, 0.05], [0.07, 0.1], [0.06, 0.25], [0.09, 0.3], [0.0, 0.3]], 20).translate(0, 3.45, 0));
  // scroll brackets
  for (let s = 0; s < 4; s++) {
    const a = s * Math.PI / 2; const pts = [];
    for (let k = 0; k <= 24; k++) { const t = k / 24; const r = 0.06 + t * 0.2 - Math.max(0, t - 0.7) * 0.5; const yy = 3.2 + t * 0.5 + Math.sin(t * Math.PI) * 0.05; const sp = Math.max(0, t - 0.75) * 4; pts.push(new THREE.Vector3(Math.cos(a) * r, yy - sp * 0.06, Math.sin(a) * r)); }
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.012, 6, false));
  }
  // lantern: hexagonal cage
  const ly = 3.75;
  parts.push(new THREE.CylinderGeometry(0.11, 0.08, 0.06, 6).translate(0, ly, 0));
  for (let s = 0; s < 6; s++) { const a = s * Math.PI / 3; const g = new THREE.CylinderGeometry(0.008, 0.008, 0.42, 6); g.rotateZ(-0.12); g.translate(0.15, 0.21, 0); g.rotateY(a); g.translate(0, ly + 0.03, 0); parts.push(g); }
  parts.push(new THREE.CylinderGeometry(0.05, 0.24, 0.16, 6).translate(0, ly + 0.5, 0));
  parts.push(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 6).translate(0, ly + 0.42, 0));
  parts.push(new THREE.SphereGeometry(0.04, 12, 8).translate(0, ly + 0.62, 0));
  parts.push(new THREE.ConeGeometry(0.02, 0.14, 8).translate(0, ly + 0.72, 0));
  const glass = new THREE.CylinderGeometry(0.2, 0.135, 0.4, 6, 1, true).translate(0, ly + 0.23, 0);
  return { iron: mergeGeos(parts), glass };
}

// ---------------------------------------------------------------------------------------------
export function buildStreet(T, scene) {
  reseed(9001);
  const M = streetMaterials(T);
  const env = new THREE.Group(); env.name = 'env';
  scene.add(env);
  // --- one tile (local x in [0, TRACK)) ---
  const tileMeshes = []; // [{geo, mat, cast}]
  const F = { geran: [], ivy: new InstSet(), vines: [], produce: [], bouquets: [] };
  let x = 0;
  const bldgInfo = [];
  for (const spec of BUILDINGS) {
    const B = new Builder();
    const info = buildBuilding(B, F, spec, x);
    const grp = B.build(M);
    for (const m of grp.children) tileMeshes.push({ geo: m.geometry, mat: m.material, cast: m.castShadow, name: spec.kind + ':' + m.name });
    bldgInfo.push(info);
    x += spec.w;
  }
  // sidewalks, curbs, parapet (static per tile)
  {
    const B = new Builder();
    const sw = rectXZ(0, TRACK, ZF - 0.3, ROAD_Z0 - 0.25, CURB_H, 1, FLAG_TILE);
    B.add('flag', sw, [1, 1, 1]);
    const sw2 = rectXZ(0, TRACK, ROAD_Z1 + 0.25, 13.4, CURB_H, 1, FLAG_TILE);
    B.add('flag', sw2, [0.97, 0.97, 0.97]);
    // curb blocks with rounded top
    for (const side of [0, 1]) {
      let cx = 0; let k = 0;
      while (cx < TRACK - 0.01) {
        const len = Math.min(TRACK - cx, 1.2);
        const z = side ? ROAD_Z1 + 0.125 : ROAD_Z0 - 0.125;
        const g = roundedBox(len - 0.006, CURB_H + 0.12, 0.25, 0.025);
        g.translate(cx + len / 2, (CURB_H + 0.12) / 2 - 0.12, z);
        planarUV(g, 0.9);
        const t = 0.9 + 0.12 * ((k * 7919) % 13) / 13;
        B.add('lime', g, [t, t * 0.985, t * 0.96]);
        cx += len; k++;
      }
    }
    // near-side planters along the far edge of the little square (behind the side camera)
    for (let i = 0; i < 4; i++) planter(B, F, 2 + i * 9, 12.4, 0.26, 0.44);
    const grp = B.build(M);
    for (const m of grp.children) tileMeshes.push({ geo: m.geometry, mat: m.material, cast: m.castShadow, name: 'ground:' + m.name });
  }
  // lamps (foreground parallax): 3 per tile at LAMP_SPACING
  const lamp = lampGeometry();
  const lampMeshes = [];
  for (let i = 0; i < TRACK / LAMP_SPACING; i++) lampMeshes.push(i * LAMP_SPACING + 5.0);
  // foliage instances
  const leafGeo = geraniumLeafGeo(), florGeo = floretGeo(), ivyGeo = ivyLeafGeo();
  const leaves = new InstSet(), flowers = new InstSet();
  for (const g of F.geran) geraniumClump(leaves, flowers, g.c, g.r, { umbels: g.big ? 6 : 3, height: g.big ? 0.26 : 0.16 });
  for (const b of F.bouquets) geraniumClump(leaves, flowers, b.c, b.r, { umbels: 5, height: 0.12, palette: b.pal });
  const instChunks = [...leaves.chunks(leafGeo, M.leaf), ...flowers.chunks(florGeo, M.flower), ...F.ivy.chunks(ivyGeo, M.ivy)];
  // vines
  const vineGeos = F.vines.map((pts) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.006, 5, false));
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.9 });
  const vineGeo = vineGeos.length ? mergeGeos(vineGeos) : null;
  // produce
  const prod = new InstSet();
  for (const p of F.produce) prod.push(new THREE.Matrix4().compose(p.p, new THREE.Quaternion(), new THREE.Vector3(p.r, p.r * 0.95, p.r)), p.c);
  instChunks.push(...prod.chunks(new THREE.SphereGeometry(1, 12, 8), M.produce));

  const lampIronMat = M.iron, lampGlassMat = M.lampGlass;
  const tiles = [];
  for (let k = -2; k <= 2; k++) {
    const tg = new THREE.Group(); tg.position.x = k * TRACK;
    for (const tm of tileMeshes) { const m = new THREE.Mesh(tm.geo, tm.mat); m.castShadow = tm.cast; m.receiveShadow = true; m.name = tm.name; tg.add(m); }
    for (const im of instChunks) {
      const c = new THREE.InstancedMesh(im.geometry, im.material, im.count);
      c.instanceMatrix = im.instanceMatrix; c.instanceColor = im.instanceColor; c.castShadow = true; c.receiveShadow = true;
      c.boundingSphere = im.boundingSphere; tg.add(c);
    }
    if (vineGeo) { const vm = new THREE.Mesh(vineGeo, vineMat); vm.castShadow = true; vm.receiveShadow = true; tg.add(vm); }
    for (const lx of lampMeshes) {
      const li = new THREE.Mesh(lamp.iron, lampIronMat); li.position.set(lx, CURB_H, LAMP_Z); li.castShadow = true; li.receiveShadow = true; li.name = 'lamp';
      const lg = new THREE.Mesh(lamp.glass, lampGlassMat); lg.position.copy(li.position); lg.castShadow = false;
      tg.add(li, lg);
    }
    env.add(tg);
    tiles.push(tg);
  }
  // near-side buildings (behind the side camera; seen in orbit / hero views) — mirrored copy, no shadows
  const nearGrp = new THREE.Group(); nearGrp.name = 'nearSide';
  for (let k = -1; k <= 1; k++) {
    const tg = new THREE.Group();
    for (const tm of tileMeshes) if (!tm.name.startsWith('ground')) { const m = new THREE.Mesh(tm.geo, tm.mat); m.castShadow = false; m.receiveShadow = true; tg.add(m); }
    tg.rotation.y = Math.PI; tg.position.set(k * TRACK + TRACK * 0.5, 0, 2 * ZF + 0.0);
    tg.position.z = ZF - 8.2 + 0.0; // so far facade at z = -ZF+... computed below
    nearGrp.add(tg);
  }
  // after rotation by PI, local z=ZF maps to -ZF; translate so facade sits at z = 13.2
  for (const tg of nearGrp.children) tg.position.z = 13.2 + ZF;
  env.add(nearGrp);

  // --- fixed road (UV scrolled + displaced near the bike) ---
  const road = buildRoad(T);
  scene.add(road);

  return {
    env, road, materials: M, bldgInfo,
    update(t) {
      const d = SPEED * t;
      env.position.x = mod(d, TRACK) - TRACK;
      const s = mod(d, COBBLE_TILE) / COBBLE_TILE;
      for (const tx of [T.cobble.map, T.cobble.normalMap, T.cobble.roughnessMap]) tx.offset.x = -s;
      G.uRoadScroll.value = d;
    },
  };
}

function buildRoad(T) {
  // nonuniform grid: dense (1.6 cm) around the bike, coarser away; displaced in the vertex shader
  const xs = [];
  { let x = -70; while (x < 70) { xs.push(x); const ax = Math.abs(x); const step = ax < 2.6 ? 0.02 : ax < 7 ? 0.02 + (ax - 2.6) * 0.025 : ax < 20 ? 0.13 + (ax - 7) * 0.035 : 0.7; x += step; } xs.push(70); }
  const zs = [];
  { let z = ROAD_Z0; while (z < ROAD_Z1) { zs.push(z); const az = Math.abs(z - 0.0); const step = az < 1.3 ? 0.02 : 0.02 + (az - 1.3) * 0.04; z += Math.min(step, 0.14); } zs.push(ROAD_Z1); }
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), nrm = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    pos[k * 3] = xs[i]; pos[k * 3 + 1] = 0; pos[k * 3 + 2] = zs[j];
    nrm[k * 3 + 1] = 1;
    uv[k * 2] = xs[i] / COBBLE_TILE; uv[k * 2 + 1] = -zs[j] / COBBLE_TILE;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let o = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ map: T.cobble.map, normalMap: T.cobble.normalMap, roughnessMap: T.cobble.roughnessMap, normalScale: new THREE.Vector2(1.0, 1.0), envMapIntensity: 0.7 });
  patch(mat, {
    worldPos: true,
    vertHead: 'uniform sampler2D roughnessMap;\n',
    vertPre: `{
      float hh = texture2D( roughnessMap, vRoughnessMapUv ).r;
      float fade = 1.0 - smoothstep( 4.0, 6.5, abs( position.x ) );
      float edge = smoothstep( ${(ROAD_Z0).toFixed(2)}, ${(ROAD_Z0 + 0.2).toFixed(2)}, position.z ) * ( 1.0 - smoothstep( ${(ROAD_Z1 - 0.2).toFixed(2)}, ${ROAD_Z1.toFixed(2)}, position.z ) );
      transformed.y += ( mix( 0.62, hh, fade ) - 0.88 ) * 0.024 * mix( 0.6, 1.0, edge );
      // gentle road camber
      transformed.y += 0.035 * ( 1.0 - pow( ( position.z - 0.5 ) / 3.1, 2.0 ) ) - 0.035;
    }`,
    uniforms: { uContact: G.uContact, uRoadScroll: G.uRoadScroll },
    fragHead: 'uniform vec4 uContact[3]; uniform float uRoadScroll;\n' + `
      float rh( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      float rn( vec2 p, float per ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); vec2 i1 = i + 1.0; i.x = mod( i.x, per ); i1.x = mod( i1.x, per );
        return mix( mix( rh( i ), rh( vec2( i1.x, i.y ) ), f.x ), mix( rh( vec2( i.x, i1.y ) ), rh( i1 ), f.x ), f.y ); }`,
    fragMap: `{
      // large-scale variation (loop-periodic along x: period 36 m) + contact occlusion under tyres
      float lx = vWPos.x - uRoadScroll;
      float px = mod( lx, ${TRACK.toFixed(1)} ) / ${TRACK.toFixed(1)} * 12.0;
      float n = rn( vec2( px, vWPos.z * 0.35 ), 12.0 ) * 0.6 + rn( vec2( px * 3.0, vWPos.z * 1.1 ), 36.0 ) * 0.4;
      diffuseColor.rgb *= 0.9 + 0.2 * n;
      // darker grime near curbs, slight central wheel polish
      float curb = smoothstep( ${(ROAD_Z0 + 0.7).toFixed(2)}, ${ROAD_Z0.toFixed(2)}, vWPos.z ) + smoothstep( ${(ROAD_Z1 - 0.7).toFixed(2)}, ${ROAD_Z1.toFixed(2)}, vWPos.z );
      diffuseColor.rgb *= 1.0 - 0.22 * curb;
      float occ = 1.0;
      for ( int i = 0; i < 3; i ++ ) {
        vec4 c = uContact[ i ];
        vec2 d = ( vWPos.xz - c.xy ) / vec2( c.z, c.z * 0.55 );
        occ *= 1.0 - c.w * exp( - dot( d, d ) );
      }
      diffuseColor.rgb *= occ;
    }`,
  });
  // contact occlusion must also dim specular/indirect: apply to the outgoing light via the map hook above (diffuse) is enough visually.
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true; mesh.castShadow = false;
  mesh.name = 'road';
  mesh.frustumCulled = false;
  return mesh;
}
