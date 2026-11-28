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
import { Cinema } from './cinema.js';

installChunks();
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const FPS = 60;
reseed(20251127);

// The canvas only ever receives full-screen post passes (the 3D scene renders into off-screen targets), so it needs
// no depth/stencil buffer; the drawing buffer is preserved only for offline capture. Less GPU memory = far fewer
// context losses on phones, with every rendered pixel unchanged.
let canvas = document.getElementById('c');
function createRenderer(cv) {
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.shadowMap.autoUpdate = true;
  r.toneMapping = THREE.NoToneMapping;
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.autoClear = false;
  r.setClearColor(0x000000, 1);
  return r;
}
let renderer = createRenderer(canvas);
const gpu = { lost: false, lostAt: 0, swaps: 0 }; // WebGL context state (see 'GPU context loss' below)

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(new THREE.Color(0.86, 0.80, 0.72), 45, 260);
const camera = new THREE.PerspectiveCamera(20, 16 / 9, 0.12, 700);
camera.filmGauge = 36;
const post = new Post(renderer, { msaa: params.has('msaa') ? +params.get('msaa') : 4, accumFloat: CAPTURE });

const status = (msg, p = null) => {
  const el = document.getElementById('loading-msg'); if (el) el.textContent = msg;
  const b = document.getElementById('lbar'); if (b && p !== null) b.style.transform = `scaleX(${Math.max(0, Math.min(1, p))})`;
};

let world = null;
const loadTimes = {}; let _lt = performance.now();
const mark = (k) => { const n = performance.now(); loadTimes[k] = Math.round(n - _lt); _lt = n; };
window.__loadTimes = loadTimes;
async function build() {
  await new Promise((r) => setTimeout(r, 30));
  mark('boot');
  status('Weaving procedural textures…', 0.02);
  const T = await makeAllTextures((p) => status(`Weaving procedural textures… ${Math.round(p * 100)}%`, p * 0.72));
  mark(T.cached ? 'textures(cached)' : 'textures');
  status('Lighting the morning street…', 0.76);
  await new Promise((r) => setTimeout(r, 10));
  scene.environment = makeEnvironment(renderer); mark('environment');
  scene.environmentIntensity = 0.42;
  scene.add(makeSky(false));
  const lights = makeLights(scene);
  status('Laying cobblestones & building storefronts…', 0.8);
  await new Promise((r) => setTimeout(r, 10));
  const street = buildStreet(T, scene); mark('street');
  status('Polishing the cherry-red cruiser…', 0.86);
  await new Promise((r) => setTimeout(r, 10));
  const bike = buildBicycle(T); mark('bicycle');
  bike.root.rotation.y = Math.PI; // ride right -> left
  scene.add(bike.root);
  status('Preening the pelican…', 0.9);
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
// eased camera moves between presets (interactive only; renderAt stays deterministic)
const trans = { active: false, t0: 0, dur: 1150, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), focal: 50, fstop: 2, focus: 10 };
function beginTransition() {
  if (CAPTURE || !world) return;
  trans.active = true; trans.t0 = performance.now();
  trans.pos.copy(camera.position); trans.quat.copy(camera.quaternion);
  trans.focal = camera.getFocalLength(); trans.fstop = post.params.fstop; trans.focus = post.params.focus;
}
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
  post.params.focus = camera.position.distanceTo(focusP);
  post.params.fstop = p.fstop || 2.0;
  if (trans.active && !view.custom && view.preset !== 'orbit') {
    const x = Math.min(1, (performance.now() - trans.t0) / trans.dur), k = x * x * x * (x * (x * 6 - 15) + 10);
    camera.position.lerpVectors(trans.pos, camera.position, k);
    camera.quaternion.slerpQuaternions(trans.quat, camera.quaternion.clone(), k);
    camera.setFocalLength(lerp(trans.focal, p.focal || 50, k));
    post.params.focus = lerp(trans.focus, post.params.focus, k); post.params.fstop = lerp(trans.fstop, post.params.fstop, k);
    if (x >= 1) trans.active = false;
  } else if (view.preset === 'orbit') trans.active = false;
  camera.updateMatrixWorld();
  post.params.focal = camera.getFocalLength() / 1000;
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
  camera.aspect = w / h; camera.updateProjectionMatrix();
  post.setSize(Math.round(w * dpr), Math.round(h * dpr));
  dirty = true;
}
// Resolution policy — never below the master render's density (1920 px on the long side) and never below the
// previous 1.75× cap, up to the screen's native pixels. Quality is never traded for speed: slow devices get the
// exact-quality cinema loop instead (see governor).
function targetDPR() {
  if (CAPTURE) return 1;
  const native = window.devicePixelRatio || 1;
  const long = Math.max(window.innerWidth, window.innerHeight);
  return Math.min(native, Math.max(1.75, 1920 / Math.max(1, long)));
}
function autoResize() {
  if (recording || gpu.lost) return;
  resize(window.innerWidth, window.innerHeight, targetDPR());
}
// Fullscreen and rotation fire a burst of resize events; reallocating ~200 MB of render targets on each one is what
// pushes phones into losing the GPU context. Wait for the viewport to settle (the old frame stretches meanwhile).
let resizeTimer = 0;
function scheduleResize() { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { autoResize(); dirty = true; if (gpu.lost) showFallback(true); }, 220); }

// ------------------------------------------------------------------------------------------------
let playing = !CAPTURE, recording = false, ui = null, dirty = true;
let anchorNow = 0, anchorT = 0;
const anchor = (now) => { anchorNow = now; anchorT = curTime; };
const audio = new Soundscape();
const recorder = new Recorder();
const cinema = CAPTURE ? null : new Cinema(renderer);
const cine = { on: false, starting: false };
// rendering mode: auto (governor), live, cinema — remembered per viewer, overridable with #live / #cinema
let mode = 'auto';
try { mode = localStorage.getItem('pelican-mode') || 'auto'; } catch (e) { /* storage unavailable */ }
if (location.hash === '#live' || location.hash === '#cinema') mode = location.hash.slice(1);
const gov = { samples: [], weak: false, decided: false, skip: 8, fps: 0, spent: 0 };

function setPreset(name) {
  if (name !== view.preset && name !== 'orbit') beginTransition();
  if (name === 'orbit') {
    controls.enabled = true;
    controls.target.set(0.05, 1.05, 0);
  } else controls.enabled = !playing;
  view.preset = name; view.custom = null;
  if (ui) ui.setPreset(name);
  dirty = true;
}
function setPlaying(p) {
  playing = p;
  if (!p) {
    // pause -> free orbit unlocked from the current viewpoint
    controls.target.set(0.0, 1.05, 0.0);
    view.prevPreset = view.preset === 'orbit' ? (view.prevPreset || 'side') : view.preset;
    view.preset = 'orbit';
    controls.enabled = true;
    controls.update();
    if (ui) ui.setPreset('orbit');
    audio.pause();
    keepAwake(false);
  } else {
    if (view.prevPreset && view.preset === 'orbit' && !view.userOrbit) setPreset(view.prevPreset);
    anchor(performance.now());
    audio.resume(curTime);
    keepAwake(true);
  }
  if (ui) ui.setPlaying(p);
  dirty = true;
}
function setMode(m) {
  mode = m;
  try { localStorage.setItem('pelican-mode', m); } catch (e) { /* */ }
  if (m === 'cinema' && cinema && !cinema.available(camera.aspect)) ui && ui.toast(cinemaAvailableSomewhere() ? 'Cinema loop is still loading…' : 'Cinema loop isn’t bundled with this copy — staying live');
  updateStatus(true);
}
const cinemaAvailableSomewhere = () => cinema && !(cinema.failed.landscape && cinema.failed.portrait);
function cinemaWanted() {
  if (!cinema || !playing || recording || view.custom || view.preset !== 'side' || trans.active) return false;
  if (cine.coolUntil && performance.now() < cine.coolUntil) return false;
  if (mode === 'live') return false;
  if (mode === 'cinema') return true;
  return gov.weak;
}
let lastStatus = 0;
function updateStatus(force = false) {
  if (!ui) return;
  const now = performance.now();
  if (!force && now - lastStatus < 900) return;
  lastStatus = now;
  let s;
  if (cine.on) {
    const v = cinema.v[cinema.cur];
    s = `Cinema · pre-rendered 60 fps · ${v.videoWidth}×${v.videoHeight}${mode === 'auto' ? ' · chosen automatically for this device' : ''}`;
  } else {
    const fps = gov.fps ? Math.round(gov.fps) : '—';
    s = `Live · ${fps} fps · ${post.w}×${post.h}${mode === 'auto' && gov.decided ? (gov.weak ? ' · cinema loop takes over in Side Track' : ' · this device holds full quality live') : ''}`;
  }
  ui.setMode(mode, s);
}

// time-locked clock: the animation follows wall time (smooth at 60/90/120 Hz, no drift after hitches)
let lastFrameNow = 0, wasHidden = false;
function loop(now) {
  requestAnimationFrame(loop);
  if (!world || recording || CAPTURE) return;
  if (document.hidden) { wasHidden = true; return; }
  if (wasHidden) { wasHidden = false; anchor(now); dirty = true; if (gpu.lost) gpu.lostAt = now; }
  if (!gpu.lost && renderer.getContext().isContextLost()) { gpu.lost = true; gpu.lostAt = now; showFallback(true); }
  if (gpu.lost) {
    if (playing) curTime = mod(anchorT + (now - anchorNow) / 1000, LOOP);
    if (now - (gpu.shownAt || 0) > 500) { gpu.shownAt = now; showFallback(true); }   // pick up a loop that finished loading / a rotation
    if (now - gpu.lostAt > 2500 && gpu.swaps < 4) hotSwapRenderer();
    return;
  }
  const frameDt = lastFrameNow ? now - lastFrameNow : 16.7; lastFrameNow = now;

  // ---- cinema (exact pre-rendered frames) when wanted and available
  const wantCine = cinemaWanted() && cinema.available(camera.aspect);
  if (cine.on && (!wantCine || cinema.orientationFor(camera.aspect) !== cinema.cur)) {
    const t = cinema.stop(); cine.on = false;
    if (t !== null) { curTime = mod(t, LOOP); anchor(now); }
    dirty = true;
  }
  if (wantCine && !cine.on && !cine.starting) {
    cine.starting = true;
    cinema.start(curTime, camera.aspect).then((ok) => {
      cine.starting = false; cine.on = ok && cinemaWanted(); cine.frames = 0;
      if (!cine.on) { cinema.stop(); if (!ok) cine.coolUntil = performance.now() + 15000; }   // refused: stay live, retry later
      updateStatus(true);
    });
  }
  if (cine.on && cinema.stalled(now)) {
    // a paused / starved video must never freeze or blank the screen: hand back to live rendering for a while
    const t = cinema.stop(); cine.on = false; cine.coolUntil = now + 15000;
    if (t !== null) { curTime = mod(t, LOOP); anchor(now); }
    dirty = true;
  }
  if (cine.on) {
    curTime = cinema.time(); anchor(now);
    cinema.draw(post.w, post.h);
    cine.frames++;
    if ((cine.frames === 4 || now - (cine.checkedAt || 0) > 4000) && cine.frames >= 4) {
      cine.checkedAt = now;
      if (cinema.looksBlack()) {
        // the loop can't be shown on this device/host: live rendering for the rest of the visit (this same frame)
        const t = cinema.stop(); cine.on = false; cine.coolUntil = now + 1e9; cine.broken = true;
        if (t !== null) { curTime = mod(t, LOOP); anchor(now); }
        dirty = true; updateStatus(true);
      }
    }
    if (cine.on) {
      if (ui) ui.setTime(curTime);
      audio.sync(curTime, playing);
      updateStatus();
      return;
    }
  }

  // ---- live rendering
  if (playing) curTime = mod(anchorT + (now - anchorNow) / 1000, LOOP);
  const moved = controls && controls.enabled ? controls.update() : false;
  if (!playing && !moved && !dirty) return;          // paused & idle: nothing to redraw (saves battery)
  renderFrame(curTime);
  dirty = false;
  // governor: measure sustained live frame time in the default shot (after warm-up)
  if (playing && view.preset === 'side' && !view.custom) {
    gov.fps = gov.fps ? gov.fps * 0.92 + (1000 / Math.max(1, frameDt)) * 0.08 : 60;
    if (!gov.decided) {
      if (gov.skip > 0) gov.skip--;
      else {
        gov.samples.push(frameDt); gov.spent = (gov.spent || 0) + frameDt;
        // decide after 90 frames, or after ~1.5 s of sampling (very slow devices hand over quickly)
        if (gov.samples.length >= 90 || (gov.samples.length >= 10 && gov.spent >= 1500)) {
          const sorted = [...gov.samples].sort((x, y) => x - y);
          const median = sorted[sorted.length >> 1];
          gov.weak = median > 21; gov.decided = true;
          if (gov.weak && mode === 'auto' && ui && cinemaAvailableSomewhere()) ui.toast('Playing the exact-quality cinema loop for smooth 60 fps on this device');
          updateStatus(true);
        }
      }
    }
  }
  if (ui) ui.setTime(curTime);
  audio.sync(curTime, playing);
  updateStatus();
}

// ---- GPU context loss (phones under memory pressure, often right after fullscreen/rotation): never stay black.
// 1) the browser restores the context -> three.js rebuilds programs/buffers/textures lazily; we regenerate the IBL;
// 2) no restore within 2.5 s -> swap in a fresh canvas + renderer (all scene objects are renderer-agnostic);
// meanwhile the pre-rendered cinema loop (a real <video> behind the canvas) is shown instead of black.
function attachContextHandlers(cv) {
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (cv !== canvas) return; gpu.lost = true; gpu.lostAt = performance.now(); showFallback(true); }, false);
  cv.addEventListener('webglcontextrestored', () => { if (cv !== canvas) return; onGpuRestored(); }, false);
}
function onGpuRestored() {
  gpu.lost = false;
  try { const old = scene.environment; scene.environment = makeEnvironment(renderer); if (old && old.dispose) old.dispose(); } catch (e) { /* retried on next loss */ }
  post.w = post.h = 0; autoResize(); dirty = true; showFallback(false);
}
function hotSwapRenderer() {
  gpu.swaps++;
  const old = canvas;
  const cv = document.createElement('canvas');
  cv.id = 'c'; cv.tabIndex = 0; cv.setAttribute('aria-label', old.getAttribute('aria-label') || '');
  try { renderer.dispose(); } catch (e) { /* */ }
  old.replaceWith(cv); canvas = cv;
  renderer = createRenderer(cv);
  attachContextHandlers(cv);
  post.r = renderer; if (cinema) cinema.r = renderer;
  const tgt = controls ? controls.target.clone() : null, en = controls ? controls.enabled : false;
  if (controls) controls.dispose();
  makeControls(); if (tgt) controls.target.copy(tgt); controls.enabled = en;
  if (ui) ui.bindCanvas(cv);
  onGpuRestored();
}
function showFallback(on) {
  document.body.classList.toggle('gpu-lost', on);
  canvas.style.visibility = on ? 'hidden' : '';
  const native = cinema && !cine.broken ? cinema.showNative(on ? window.innerWidth / Math.max(1, window.innerHeight) : null, curTime) : false;
  document.body.classList.toggle('native-ok', on && native);
}

// ---- fullscreen, everywhere: Fullscreen API (desktop, Android, iPad) -> native video fullscreen (iPhone) -> immersive view
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
// Installed app (display: fullscreen): the window already is full screen. Requesting element fullscreen there would only
// bring back the browser's own "to exit full screen…" notice, so it is skipped.
const appFullscreen = () => window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches;
const isFullscreen = () => !!fsEl() || appFullscreen();
async function enterFullscreen() {
  if (appFullscreen()) return true;
  const el = document.documentElement;
  try {
    if (el.requestFullscreen) { await el.requestFullscreen({ navigationUI: 'hide' }); return true; }
    if (el.webkitRequestFullscreen) { el.webkitRequestFullscreen(); return true; }
  } catch (e) { /* refused (sandbox / policy) */ }
  return false;
}
async function toggleFullscreen() {
  if (appFullscreen() && !fsEl()) { if (ui) { ui.hide(); ui.toast('Already full screen — tap the scene for controls'); } return; }
  if (fsEl()) { try { await (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen()); } catch (e) { /* */ } return; }
  const ok = await enterFullscreen();
  if (!ok) {
    if (cinema && cinema.available(camera.aspect) && !document.documentElement.requestFullscreen && cinema.nativeFullscreen(camera.aspect)) return;
    document.body.classList.toggle('immersive');
    if (ui) { ui.hide(); ui.toast(document.body.classList.contains('immersive') ? 'Immersive view — tap the scene for controls' : 'Controls restored'); }
  }
}
['fullscreenchange', 'webkitfullscreenchange'].forEach((ev) => document.addEventListener(ev, () => { if (ui) ui.setFullscreen(isFullscreen()); scheduleResize(); dirty = true; }));

// keep the screen awake while the film plays
let wake = null;
async function keepAwake(on) {
  try {
    if (on && !wake && 'wakeLock' in navigator && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    else if (!on && wake) { await wake.release(); wake = null; }
  } catch (e) { /* not permitted here */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { audio.pause(); keepAwake(false); }
  else if (playing && entered) { audio.resume(curTime); keepAwake(true); }
});

// ---- install as an app (Android Chrome & co.): opens straight into full screen with no browser bars or notice
let installPrompt = null;
function setInstallVisible() {
  const b = document.getElementById('install'), on = !!installPrompt && !appFullscreen();
  if (b) b.hidden = !on;
  if (ui) ui.setInstallVisible(on);
}
async function installApp() {
  if (!installPrompt) return;
  const p = installPrompt; installPrompt = null; setInstallVisible();
  try { await p.prompt(); const c = await p.userChoice; if (c && c.outcome !== 'accepted') { installPrompt = p; setInstallVisible(); } } catch (e) { /* */ }
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; setInstallVisible(); });
window.addEventListener('appinstalled', () => { installPrompt = null; setInstallVisible(); if (ui) ui.toast('Installed — open Pelican from your home screen', 4500); });
{
  const b = document.getElementById('install');
  if (b) b.addEventListener('click', (e) => { e.stopPropagation(); installApp(); });   // don't also "enter" (that would go fullscreen)
}

// ---- intro: the scene runs behind the title card; one tap enters fullscreen with sound
let entered = false;
function enter() {
  if (entered) return;
  entered = true;
  enterFullscreen();                         // must run inside the gesture
  audio.unlock(curTime);
  const intro = document.getElementById('intro');
  if (world) {
    intro.classList.add('gone'); document.body.classList.remove('intro');
    setTimeout(() => intro.remove(), 900);
    if (!playing) setPlaying(true);
    keepAwake(true);
    if (ui) ui.show();
  } else document.getElementById('loading-msg').textContent = 'Almost there…';
}

function makeControls() {
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.07; controls.enabled = false;
  controls.minDistance = 1.2; controls.maxDistance = 40; controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 1.05, 0);
  controls.addEventListener('start', () => { if (view.preset === 'orbit') view.userOrbit = true; });
  controls.addEventListener('change', () => { dirty = true; });
}
async function start() {
  document.body.classList.add('intro');
  const intro = document.getElementById('intro');
  if (intro && !CAPTURE) intro.addEventListener('click', enter);
  await build();
  makeControls();
  autoResize();
  window.addEventListener('resize', scheduleResize);
  window.addEventListener('orientationchange', scheduleResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleResize);
  attachContextHandlers(canvas);
  // pre-compile every shader in parallel (KHR_parallel_shader_compile) so nothing hitches later
  status('Compiling shaders…', 0.94);
  try { updateWorld(0); applyCamera(0); await renderer.compileAsync(scene, camera); } catch (e) { /* fall back to compile-on-render */ }
  mark('compile');
  renderFrame(0);
  mark('first-frame');
  if (!CAPTURE) {
    ui = createUI({
      onPlay: () => { audio.unlock(curTime); setPlaying(!playing); },
      onPreset: (n) => { audio.unlock(curTime); view.userOrbit = n === 'orbit'; if (n !== 'orbit' && !playing) setPlaying(true); setPreset(n); },
      onRecord: () => recordVideo(),
      onMute: () => { audio.unlock(curTime); const m = audio.toggleMute(); ui.setMuted(m); },
      onFullscreen: () => toggleFullscreen(),
      onInstall: () => installApp(),
      onMode: (m) => setMode(m),
      onInteract: () => { if (entered) audio.unlock(curTime); },
    });
    ui.setPlaying(playing); ui.setPreset(view.preset); ui.setFullscreen(isFullscreen()); updateStatus(true);
    setInstallVisible();
    if (appFullscreen()) document.getElementById('fs').hidden = true;   // the installed app is always full screen
    // recording needs a way to hand over the file: plain downloads, or the hosting page's downloads capability
    ui.setRecordVisible(window.self === window.top);
    if (window.self !== window.top && window.claude && window.claude.use) {
      Promise.race([window.claude.use('downloads'), new Promise((r) => setTimeout(() => r(null), 12000))]).then((d) => { downloads = d; ui.setRecordVisible(!!d); }).catch(() => {});
    }
    cinema.preload();
    document.body.classList.add('ready');
    status('Ready — tap to enter', 1);
    document.getElementById('enter').setAttribute('aria-label', 'Enter fullscreen and play with sound');
    if (entered) { entered = false; enter(); }
  } else {
    document.body.classList.add('capture');
    document.getElementById('intro').remove();
  }
  anchor(performance.now());
  window.__ready = true;
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------------------------------------
// Frame-locked recorder (WebCodecs H.264 -> MP4), 720 frames @ 1920x1080, fixed 1/60 s steps
let downloads = null;
async function saveBlob(blob, filename) {
  if (downloads) { try { await downloads.save({ filename, data: blob }); return true; } catch (e) { console.warn('save declined', e); return false; } }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
async function recordVideo(testFrames = 0) {
  if (recording) return null;
  if (cine.on) { const t = cinema.stop(); cine.on = false; if (t !== null) curTime = mod(t, LOOP); }
  recording = true;
  const wasPlaying = playing;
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
    const ok = await saveBlob(blob, 'pelican_bicycle_60fps.' + (blob.type.includes('webm') ? 'webm' : 'mp4'));
    ui.recordingDone(ok, ok ? '' : 'saving was declined');
  } catch (e) {
    console.error(e); ui.recordingDone(false, String(e.message || e));
  }
  view.preset = prevPreset;
  recording = false;
  autoResize();
  anchor(performance.now());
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
window.__gpu = () => ({ ...gpu, isLost: renderer.getContext().isContextLost(), canvasVisible: canvas.style.visibility !== 'hidden' });
window.__loseContext = () => renderer.forceContextLoss();
window.__restoreContext = () => renderer.forceContextRestore();
window.__cine = () => ({ broken: !!cine.broken, cool: cine.coolUntil ? Math.round(cine.coolUntil - performance.now()) : null, on: cine.on, cur: cinema && cinema.cur, t: cinema && cinema.time(), ready: cinema && cinema.ready, failed: cinema && cinema.failed, mode, curTime });

start().catch((e) => { console.error(e); status('Error: ' + e.message); window.__error = String(e.stack || e); });
