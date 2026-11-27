// A Pelican Riding a Bicycle — real-time Three.js short. Entry point.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { installChunks, G } from './materials.js';
import { Post } from './post.js';
import { makeSky, makeEnvironment, makeLights, SUN_DIR } from './env.js';
import { makeAllTextures } from './textures.js';
import { buildStreet } from './street.js';
import { buildBicycle } from './bicycle.js';
import { buildPelican } from './pelican.js';
import { buildSwallows } from './birds.js';
import { LOOP, TAU, mod, reseed, loopNoise, smoothstep, lerp } from './util.js';
import { createUI } from './ui.js';
import { Soundscape } from './audio.js';
import { Recorder } from './recorder.js';

installChunks();
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const FPS = 60;
reseed(20251127);

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true, stencil: false });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = true;
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(new THREE.Color(0.86, 0.80, 0.72), 45, 260);
const camera = new THREE.PerspectiveCamera(20, 16 / 9, 0.12, 700);
camera.filmGauge = 36;
const post = new Post(renderer, { msaa: params.has('msaa') ? +params.get('msaa') : 4 });

const status = (msg) => { const el = document.getElementById('loading-msg'); if (el) el.textContent = msg; };

let world = null;
const loadTimes = {}; let _lt = performance.now();
const mark = (k) => { const n = performance.now(); loadTimes[k] = Math.round(n - _lt); _lt = n; };
window.__loadTimes = loadTimes;
async function build() {
  status('Weaving procedural textures…');
  await new Promise((r) => setTimeout(r, 30));
  mark('boot');
  const T = await makeAllTextures((p) => status(`Weaving procedural textures… ${Math.round(p * 100)}%`));
  mark(T.cached ? 'textures(cached)' : 'textures');
  status('Lighting the morning street…');
  await new Promise((r) => setTimeout(r, 10));
  scene.environment = makeEnvironment(renderer); mark('environment');
  scene.environmentIntensity = 0.42;
  scene.add(makeSky(false));
  const lights = makeLights(scene);
  status('Laying cobblestones & building storefronts…');
  await new Promise((r) => setTimeout(r, 10));
  const street = buildStreet(T, scene); mark('street');
  status('Polishing the cherry-red cruiser…');
  await new Promise((r) => setTimeout(r, 10));
  const bike = buildBicycle(T); mark('bicycle');
  bike.root.rotation.y = Math.PI; // ride right -> left
  scene.add(bike.root);
  status('Preening the pelican…');
  await new Promise((r) => setTimeout(r, 10));
  const pelican = buildPelican(T); mark('pelican');
  bike.lean.add(pelican.group);
  const birds = buildSwallows(); scene.add(birds.group);
  world = { T, lights, street, bike, pelican, birds };
  // compile everything up front
  scene.traverse((o) => { if (o.isMesh) o.updateMatrixWorld(); });
  return world;
}

// ------------------------------------------------------------------------------------------------
// Camera presets (world space; bike fixed at origin, heading -X, street scrolls)
// ------------------------------------------------------------------------------------------------
const W = (x, y, z) => new THREE.Vector3(x, y, z);
const PRESETS = {
  side: { focal: 80, fstop: 1.2 },
  hero: { focal: 62, fstop: 1.8 },
  close: { focal: 92, fstop: 2.0 },
  orbit: { focal: 50, fstop: 2.8 },
};
const view = { preset: 'side', custom: null, focusPoint: W(0, 1.1, 0) };
let controls = null;
const breath = (t, s, a = 1) => loopNoise(t, s, 1, 3) * a;
const REF_ASPECT = 16 / 9;
const PORTRAIT = { side: { cover: 0.6, dy: 0.85, dx: 0.28 }, hero: { cover: 0.66, dy: 0.32, dx: 0.0 }, close: { cover: 0.72, dy: 0.06, dx: 0.0 } };
const _dv = new THREE.Vector3();
function applyCamera(t) {
  const p = view.custom || PRESETS[view.preset];
  let pos, tgt, focusP;
  const k = TAU / LOOP;
  if (view.custom) {
    pos = W(...view.custom.pos); tgt = W(...view.custom.target); focusP = view.custom.focusPoint ? W(...view.custom.focusPoint) : tgt.clone();
  } else if (view.preset === 'side') {
    const bx = 0.07 * Math.sin(k * t + 0.4) + 0.018 * Math.sin(3 * k * t + 1.1);
    const by = 0.012 * Math.sin(2 * k * t + 0.2) + 0.004 * Math.sin(5 * k * t);
    pos = W(-0.4 + bx, 0.86 + by, 9.7 + 0.04 * Math.sin(k * t + 2.0));
    tgt = W(-0.4 + bx * 0.85, 0.96 + by * 0.6, 0);
    focusP = W(-0.05, 1.15, -0.05);
  } else if (view.preset === 'hero') {
    const bx = 0.05 * Math.sin(k * t + 1.0), by = 0.01 * Math.sin(2 * k * t);
    pos = W(-5.1 + bx, 1.18 + by, 5.5);
    tgt = W(-0.05, 1.08 + by * 0.5, 0.05);
    focusP = W(-0.12, 1.4, -0.12);
  } else if (view.preset === 'close') {
    const bx = 0.015 * Math.sin(k * t + 0.5), by = 0.008 * Math.sin(2 * k * t + 0.3);
    pos = W(-2.3 + bx, 1.6 + by, 2.5);
    tgt = W(-0.14, 1.44 + by * 0.4, 0.0);
    focusP = W(-0.16, 1.62, -0.06);
  } else {
    // orbit: controls own the camera
    pos = camera.position.clone(); tgt = controls ? controls.target.clone() : W(0, 1, 0); focusP = W(-0.05, 1.2, 0);
  }
  if (!view.custom && view.preset !== 'orbit') {
    // Aspect-aware framing (same lens, same look). The 36 mm gauge maps to the long side, so:
    //  - landscape: horizontal coverage is constant; ultra-wide screens dolly out to keep the rider's height in frame
    //  - portrait: horizontal coverage shrinks with the aspect; dolly out to a tighter target width (rider fills the
    //    width) and aim higher so the extra height shows the storefronts above.
    const a = camera.aspect, P = PORTRAIT[view.preset];
    const pk = 1 - smoothstep(0.75, 1.2, a);                 // 0 landscape .. 1 portrait
    const cover = lerp(1, P.cover, pk);                      // target horizontal coverage vs 16:9 framing
    const F = a >= 1 ? Math.max(cover, a / REF_ASPECT) : cover / a;
    const dir = _dv.subVectors(pos, tgt);
    tgt.x = lerp(tgt.x, tgt.x + P.dx, pk); tgt.y += P.dy * pk;
    pos = tgt.clone().addScaledVector(dir, F);
  }
  if (view.preset !== 'orbit' || view.custom) {
    camera.position.copy(pos); camera.up.set(0, 1, 0); camera.lookAt(tgt);
    if (!view.custom && view.preset === 'side') camera.rotateZ(0.0015 * Math.sin(k * 2 * t + 0.7));
  }
  camera.setFocalLength(p.focal || 50);
  camera.updateMatrixWorld();
  post.params.focus = camera.position.distanceTo(focusP);
  post.params.fstop = p.fstop || 2.0;
  post.params.focal = (p.focal || 50) / 1000;
}

// ------------------------------------------------------------------------------------------------
const rimWorld = W(0.32, 0.42, -0.85).normalize();
const _contact = [new THREE.Vector3(), new THREE.Vector3()];
function updateWorld(t) {
  const { street, bike, pelican } = world;
  G.uTime.value = t;
  street.update(t);
  const bs = bike.update(t);
  pelican.update(t, bs);
  world.birds.update(t);
  bike.root.updateMatrixWorld(true);
  _contact[0].set(-0.56, 0, 0).applyMatrix4(bike.root.matrixWorld);
  _contact[1].set(0.56, 0, 0).applyMatrix4(bike.root.matrixWorld);
  G.uContact.value[0].set(_contact[0].x, _contact[0].z, 0.13, 0.62);
  G.uContact.value[1].set(_contact[1].x, _contact[1].z, 0.13, 0.62);
  G.uContact.value[2].set(0, 0.02, 0.85, 0.22);
}
function updateLightsUniforms() {
  G.uRimDirView.value.copy(rimWorld).transformDirection(camera.matrixWorldInverse);
  G.uSunDirView.value.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);
  G.uRimColor.value.setRGB(1.0, 0.87, 0.7).multiplyScalar(0.55);
}

let curTime = 0, frameNo = 0;
function renderFrame(t, { subframes = 1, shutter = 0.5 } = {}) {
  const n = Math.max(1, subframes | 0);
  for (let s = 0; s < n; s++) {
    const ts = n === 1 ? t : t + ((s + 0.5) / n - 0.5) * (shutter / FPS);
    updateWorld(ts);
    applyCamera(ts);
    updateLightsUniforms();
    post.renderSub(scene, camera, 1 / n, s === 0);
  }
  post.params.frame = Math.round(t * FPS);
  post.finish(null);
}

function resize(w, h, dpr) {
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  canvas.style.width = '100%'; canvas.style.height = '100%';
  camera.aspect = w / h; camera.updateProjectionMatrix();
  post.setSize(Math.round(w * dpr), Math.round(h * dpr));
}
function autoResize() {
  if (recording) return;
  const dpr = CAPTURE ? 1 : Math.min(window.devicePixelRatio || 1, 1.75);
  resize(window.innerWidth, window.innerHeight, dpr);
}

// ------------------------------------------------------------------------------------------------
let playing = !CAPTURE, recording = false, lastNow = null, ui = null;
const audio = new Soundscape();
const recorder = new Recorder();

function setPreset(name) {
  if (name === 'orbit') {
    controls.enabled = true;
    controls.target.set(0.05, 1.05, 0);
  } else controls.enabled = !playing;
  view.preset = name; view.custom = null;
  if (ui) ui.setPreset(name);
}
function setPlaying(p) {
  playing = p;
  if (!p) {
    // pause -> free orbit unlocked from current viewpoint
    controls.target.set(0.0, 1.05, 0.0);
    view.prevPreset = view.preset === 'orbit' ? (view.prevPreset || 'side') : view.preset;
    view.preset = 'orbit';
    controls.enabled = true;
    controls.update();
    if (ui) ui.setPreset('orbit');
    audio.pause();
  } else {
    if (view.prevPreset && view.preset === 'orbit' && !view.userOrbit) setPreset(view.prevPreset);
    audio.resume(curTime);
  }
  if (ui) ui.setPlaying(p);
}

function loop(now) {
  requestAnimationFrame(loop);
  if (!world || recording || CAPTURE) return;
  if (lastNow === null) lastNow = now;
  const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
  if (playing) curTime = mod(curTime + dt, LOOP);
  if (controls && controls.enabled) controls.update();
  renderFrame(curTime);
  if (ui) ui.setTime(curTime);
  audio.sync(curTime, playing);
}

async function start() {
  await build();
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.07; controls.enabled = false;
  controls.minDistance = 1.2; controls.maxDistance = 40; controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 1.05, 0);
  controls.addEventListener('start', () => { if (view.preset === 'orbit') view.userOrbit = true; });
  autoResize();
  window.addEventListener('resize', autoResize);
  // warm-up compile
  renderFrame(0);
  if (!CAPTURE) {
    ui = createUI({
      onPlay: () => { audio.unlock(); setPlaying(!playing); },
      onPreset: (n) => { audio.unlock(); view.userOrbit = n === 'orbit'; if (n !== 'orbit' && !playing) setPlaying(true); setPreset(n); },
      onRecord: () => recordVideo(),
      onMute: () => { audio.unlock(); const m = audio.toggleMute(); ui.setMuted(m); },
      onInteract: () => audio.unlock(curTime),
    });
    ui.setPlaying(playing); ui.setPreset(view.preset);
    document.getElementById('loading').classList.add('hidden');
  } else {
    document.body.classList.add('capture');
    document.getElementById('loading').remove();
  }
  window.__ready = true;
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------------------------------------
// Frame-locked recorder (WebCodecs H.264 -> MP4), 720 frames @ 1920x1080, fixed 1/60 s steps
async function recordVideo(testFrames = 0) {
  if (recording) return null;
  recording = true;
  const wasPlaying = playing, keepView = { preset: view.preset === 'orbit' ? 'side' : view.preset };
  const prevPreset = view.preset;
  if (view.preset === 'orbit') { view.preset = 'side'; }
  ui.recordingStart();
  const W = 1920, H = 1080;
  resize(W, H, 1);
  try {
    const audioBuf = await audio.renderLoopBuffer(48000);
    const blob = await recorder.record({
      canvas, width: W, height: H, fps: FPS, frames: testFrames || Math.round(LOOP * FPS), audioBuffer: audioBuf,
      renderFrame: (i) => renderFrame(i / FPS, { subframes: 1 }),
      onProgress: (p, label) => ui.recordingProgress(p, label),
    });
    if (testFrames) { window.__lastRecording = blob; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'pelican_bicycle_60fps.' + (blob.type.includes('webm') ? 'webm' : 'mp4');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    ui.recordingDone(true);
  } catch (e) {
    console.error(e); ui.recordingDone(false, String(e.message || e));
  }
  view.preset = prevPreset; void keepView;
  recording = false;
  autoResize();
  lastNow = null;
  if (!wasPlaying) setPlaying(false);
}

// ------------------------------------------------------------------------------------------------
// Deterministic hooks
window.renderAt = (t, opts = {}) => {
  if (!world) throw new Error('not ready');
  if (opts.preset) { view.preset = opts.preset; view.custom = null; }
  if (opts.view) view.custom = opts.view;
  curTime = t;
  const g0 = post.params.grain;
  if (opts.grain === false) post.params.grain = 0;
  renderFrame(t, { subframes: opts.subframes || 1, shutter: opts.shutter ?? 0.5 });
  post.params.grain = g0;
  renderer.getContext().finish();
  return Math.round(t * FPS);
};
// re-run only the final grade on the last accumulated frame (e.g. a grain-free copy for the cinema loops)
window.regrade = ({ grain = true } = {}) => {
  const g0 = post.params.grain; post.params.grain = grain ? g0 : 0; post.finish(null); post.params.grain = g0;
  renderer.getContext().finish();
};
window.setView = (v) => { view.custom = v; };
window.setPost = (o) => Object.assign(post.params, o);
window.__ikReport = () => { const c = []; for (let f = 0; f < 720; f++) { updateWorld(f / 60); const L = world.pelican.legs; if (L[0].clamped || L[1].clamped) c.push(f); } return c; };
window.setPreset = (n) => { view.custom = null; view.preset = n; };
window.renderAudioWav = async () => {
  const buf = await audio.renderLoopBuffer(48000);
  return audio.toWavBase64(buf);
};
window.__recordTest = (n) => recordVideo(n);
window.__profile = (t = 1.25) => {
  const gl = renderer.getContext(); const px = new Uint8Array(4);
  const sync = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  const res = {}; let t0;
  const mark = (k) => { sync(); const n = performance.now(); res[k] = +(n - t0).toFixed(1); t0 = n; };
  t0 = performance.now(); updateWorld(t); applyCamera(t); updateLightsUniforms(); mark('update');
  renderer.shadowMap.autoUpdate = true; renderer.setRenderTarget(post.rtScene); renderer.clear(); renderer.render(scene, camera); mark('scene+shadows');
  renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(post.rtScene); renderer.clear(); renderer.render(scene, camera); mark('scene-only');
  renderer.shadowMap.autoUpdate = true;
  post.renderSub(scene, camera, 1, true); mark('full-sub (scene+post)');
  const dof = post.params.dof; post.params.dof = false; post.renderSub(scene, camera, 1, true); mark('full-sub no DOF'); post.params.dof = dof;
  post.finish(null); mark('grade');
  res.calls = renderer.info.render.calls; res.tris = renderer.info.render.triangles;
  return res;
};
window.__debug = () => ({ world, camera, post, scene, renderer, view });

start().catch((e) => { console.error(e); status('Error: ' + e.message); window.__error = String(e.stack || e); });
