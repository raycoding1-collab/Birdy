// Cinema mode: plays the offline-rendered, grain-free 60 fps loop (identical frames to the live renderer,
// rendered with 2-sample motion blur) and applies the same film grain + dither as the live grade on screen.
// Used when a device can't hold 60 fps live, so the image never degrades. Landscape & portrait variants.
import * as THREE from 'three';

const FRAG = /* glsl */`
uniform sampler2D tVid; uniform vec2 uRes, uVid; uniform float uFrame, uGrain;
float h12( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
void main() {
	// cover fit (crop) — fills every screen edge to edge
	float sa = uRes.x / uRes.y, va = uVid.x / uVid.y;
	vec2 uv = vUv;
	if ( sa > va ) uv.y = ( uv.y - 0.5 ) * va / sa + 0.5; else uv.x = ( uv.x - 0.5 ) * sa / va + 0.5;
	vec3 c = texture( tVid, uv ).rgb; // sRGB-encoded values, graded exactly like the live final pass
	vec2 px = floor( vUv * uRes );
	float g = h12( px + vec2( uFrame * 17.0, uFrame * 31.0 ) ) + h12( px * 1.37 + vec2( uFrame * 7.0, -uFrame * 13.0 ) ) - 1.0;
	float lum = dot( c, vec3( 0.299, 0.587, 0.114 ) );
	c += g * uGrain * ( 0.35 + 0.65 * 4.0 * lum * ( 1.0 - lum ) );
	c += ( h12( px + 0.5 + uFrame ) - 0.5 ) / 255.0;
	outColor = vec4( c, 1.0 );
}`;

// play() that never throws or leaves an unhandled rejection (autoplay policy, power saver, decoder reclaimed)
function playSafe(v) { try { const p = v.play(); return p && p.then ? p.then(() => true, () => false) : Promise.resolve(!v.paused); } catch (e) { return Promise.resolve(false); } }

export class Cinema {
  constructor(renderer, { landscape = 'loop-landscape.mp4', portrait = 'loop-portrait.mp4', grain = 0.035 } = {}) {
    this.r = renderer;
    this.v = { landscape: document.getElementById('cineL'), portrait: document.getElementById('cineP') };
    this.src = { landscape, portrait };
    this.ready = { landscape: false, portrait: false };
    this.failed = { landscape: false, portrait: false };
    this.cur = null; this.active = false; this.mediaTime = 0; this.frame = 0;
    this.tex = {};
    for (const k of ['landscape', 'portrait']) {
      const v = this.v[k];
      if (!v) { this.failed[k] = true; continue; }
      // CORS-clean even when a host redirects the files to another origin (e.g. a CDN): otherwise WebGL may not sample them
      v.crossOrigin = 'anonymous';
      v.muted = true; v.playsInline = true; v.loop = true;
      v.addEventListener('canplaythrough', () => { this.ready[k] = true; }, { once: false });
      v.addEventListener('loadeddata', () => { if (v.readyState >= 3) this.ready[k] = true; });
      v.addEventListener('error', () => { this.failed[k] = true; this.ready[k] = false; });
      const t = new THREE.VideoTexture(v);
      t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
      this.tex[k] = t;
      // frame-accurate clock from the compositor when available
      const tick = (now, meta) => { if (this.cur === k) { if (meta.mediaTime !== this.mediaTime) this.lastProgress = performance.now(); this.mediaTime = meta.mediaTime; this.presented = true; } v.requestVideoFrameCallback(tick); };
      if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(tick);
    }
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: 'precision highp float;\nin vec3 position;\nout vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: 'precision highp float;\nprecision highp sampler2D;\nin vec2 vUv;\nout vec4 outColor;\n' + FRAG,
      uniforms: { tVid: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uVid: { value: new THREE.Vector2(16, 9) }, uFrame: { value: 0 }, uGrain: { value: grain } },
      depthTest: false, depthWrite: false,
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.mat); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  // begin buffering both variants in the background (cheap: progressive download, no decode until played)
  // Streams `loop-*.mp4` when present; otherwise reassembles the byte-exact halves `loop-*.1.mp4` + `loop-*.2.mp4`
  // (hosts with a per-file size cap) into one blob — the identical file.
  preload() {
    for (const k of ['landscape', 'portrait']) {
      const v = this.v[k]; if (!v || v.src) continue;
      v.preload = 'auto';
      v.addEventListener('error', () => this.loadParts(k), { once: true });
      v.src = this.src[k]; try { v.load(); } catch (e) { this.loadParts(k); }
    }
  }
  async loadParts(k) {
    this.parts = this.parts || {};
    if (this.parts[k]) return; this.parts[k] = true;
    const v = this.v[k], base = this.src[k].replace(/\.mp4$/, '');
    try {
      const blobs = await Promise.all([1, 2].map((i) => fetch(`${base}.${i}.mp4`).then((r) => { if (!r.ok) throw new Error('missing'); return r.blob(); })));
      const url = URL.createObjectURL(new Blob(blobs, { type: 'video/mp4' }));
      this.failed[k] = false; this.ready[k] = false;
      v.src = url; v.load();
    } catch (e) { this.failed[k] = true; this.ready[k] = false; }
  }
  orientationFor(aspect) { return aspect < 1 ? 'portrait' : 'landscape'; }
  available(aspect) { const k = this.orientationFor(aspect); return this.ready[k] && !this.failed[k]; }
  // start playing from loop time t (seconds); resolves once frames are flowing
  async start(t, aspect) {
    const k = this.orientationFor(aspect);
    if (this.cur && this.cur !== k) this.stop();
    const v = this.v[k];
    this.cur = k; this.active = false; this.presented = false;
    try {
      if (Math.abs(v.currentTime - t) > 0.05) { v.currentTime = t; await new Promise((r) => { const on = () => { v.removeEventListener('seeked', on); r(); }; v.addEventListener('seeked', on); setTimeout(r, 1500); }); }
      if (!(await playSafe(v))) throw new Error('play refused');
      this.mediaTime = v.currentTime; this.lastProgress = performance.now(); this.lastCT = v.currentTime;
      // only take over once a real frame has been presented (never draw an empty video texture)
      await new Promise((res) => {
        let done = false; const fin = () => { if (!done) { done = true; res(); } };
        if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(() => { this.presented = true; fin(); }); else v.addEventListener('timeupdate', () => { this.presented = true; fin(); }, { once: true });
        setTimeout(fin, 1500);
      });
      this.active = this.cur === k && this.presented && !v.paused && v.readyState >= 2;
      if (!this.active && this.cur === k) { try { v.pause(); } catch (e) { /* */ } this.cur = null; }
    } catch (e) { this.cur = null; this.active = false; }
    return this.active;
  }
  stop() {
    const k = this.cur; this.cur = null; this.active = false;
    if (k) { const v = this.v[k]; try { v.pause(); } catch (e) { /* */ } return v.currentTime; }
    return null;
  }
  // true when the playing video has stopped delivering frames (paused by the browser, starved, decoder hiccup)
  stalled(now) {
    const v = this.cur && this.v[this.cur];
    if (!v) return true;
    if (v.currentTime !== this.lastCT) { this.lastCT = v.currentTime; this.lastProgress = now; }
    if (v.paused && !v.ended) playSafe(v);
    return v.ended || now - (this.lastProgress || now) > 900;
  }
  // GPU context lost: show the playing <video> itself (it sits behind the canvas) instead of a black screen
  // (aspect === null: back to WebGL — hide it again and pause it unless cinema mode is using it). Returns true when shown.
  showNative(aspect, t) {
    const want = aspect === null ? null : this.orientationFor(aspect);
    for (const k of ['landscape', 'portrait']) {
      const v = this.v[k]; if (!v) continue;
      if (k !== want) { v.classList.remove('show'); if (k !== this.cur && !v.paused) { try { v.pause(); } catch (e) { /* */ } } }
    }
    if (want === null) return false;
    const v = this.v[want];
    if (!v || this.failed[want] || v.readyState < 2) return false;
    v.classList.add('show');
    try { if (want !== this.cur && Math.abs(v.currentTime - t) > 0.2) v.currentTime = t; } catch (e) { /* */ }
    playSafe(v);
    return true;
  }
  // safety net, run right after draw(): sample a few pixels of the frame just drawn. All black means the video can't
  // reach WebGL on this device/host (cross-origin taint, a decoder that hands WebGL black frames, ...).
  looksBlack() {
    const gl = this.r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = this.px || (this.px = new Uint8Array(4));
    const prev = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    let lit = 0;
    for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.7], [0.75, 0.7]]) {
      gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (px[0] + px[1] + px[2] > 6) lit++;
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, prev);
    return lit === 0;
  }
  time() {
    const v = this.cur && this.v[this.cur];
    if (!v) return 0;
    // prefer the presented frame's media time; fall back to currentTime
    const t = this.mediaTime || v.currentTime;
    return ((t % 12) + 12) % 12;
  }
  draw(w, h) {
    const k = this.cur; if (!k) return;
    const v = this.v[k], m = this.mat.uniforms;
    m.tVid.value = this.tex[k]; m.uRes.value.set(w, h); m.uVid.value.set(v.videoWidth || 1920, v.videoHeight || 1080);
    m.uFrame.value = Math.round(this.time() * 60) % 720;
    this.r.setRenderTarget(null);
    this.r.render(this.scene, this.cam);
  }
  // native fullscreen for browsers without the Fullscreen API on elements (iPhone): plays the cinema loop full screen
  nativeFullscreen(aspect) {
    const v = this.v[this.orientationFor(aspect)];
    if (!v || !v.webkitEnterFullscreen) return false;
    try { if (v.paused) playSafe(v); v.webkitEnterFullscreen(); return true; } catch (e) { return false; }
  }
}
