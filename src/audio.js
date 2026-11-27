// Procedural soundscape, synthesised sample-by-sample into a seamless 12 s stereo loop:
// cobblestone tyre rumble, freewheel ticks while coasting, morning birdsong, warm village breeze.
// The same buffer feeds live playback (looping, synced to the animation clock) and the exported video.
import { LOOP, SPEED, TRACK, WHEEL_R, mulberry32, coastAmount, TAU, mod } from './util.js';
import { BELL_TIMES } from './bicycle.js';

function synthLoop(sr) {
  const N = Math.round(LOOP * sr), N2 = N * 2;          // render two loops; keep the 2nd (reverb tails wrap)
  const L = new Float32Array(N2), R = new Float32Array(N2);
  const wetL = new Float32Array(N2), wetR = new Float32Array(N2);
  const rnd = mulberry32(77031);
  // ---------- tyre rumble: continuous rolling noise + stone-joint impacts for both wheels ----------
  {
    let b1 = 0, b2 = 0;
    const nr = mulberry32(5);
    for (let i = 0; i < N2; i++) {
      const w = nr() * 2 - 1;
      b1 = b1 * 0.985 + w * 0.06; b2 = b2 * 0.9 + b1 * 0.1;   // brown-ish -> low rumble
      const t = (i % N) / sr;
      const mod2 = 0.8 + 0.2 * Math.sin(TAU * 3 * t / LOOP);
      const v = b2 * 0.55 * mod2;
      L[i] += v; R[i] += v * 0.96;
    }
    // stone joints along the 36 m track (periodic)
    const joints = []; let x = 0; const jr = mulberry32(99);
    while (x < TRACK - 0.12) { joints.push({ x, a: 0.35 + jr() * 0.65, f: 70 + jr() * 60 }); x += 0.07 + jr() * 0.07; }
    for (const wheelOff of [0, 1.12]) for (let loop = 0; loop < 2; loop++) for (const j of joints) {
      const t0 = loop * LOOP + mod(j.x + wheelOff, TRACK) / SPEED;
      const s0 = Math.round(t0 * sr), len = Math.round(0.045 * sr);
      const amp = 0.11 * j.a * (wheelOff ? 0.85 : 1);
      let lp = 0;
      for (let k = 0; k < len; k++) {
        const i = s0 + k; if (i >= N2) break;
        const tt = k / sr;
        const env = Math.exp(-tt * 95);
        const thump = Math.sin(TAU * j.f * tt) * env;
        const n = rnd() * 2 - 1; lp += (n - lp) * 0.25;
        const click = lp * Math.exp(-tt * 420) * 0.6;
        const v = (thump + click) * amp;
        L[i] += v; R[i] += v * 0.9;
      }
    }
  }
  // ---------- freewheel ticks (pawls) while coasting ----------
  {
    const wheelRate = SPEED / (TAU * WHEEL_R); // rev/s
    let phase = 0;
    for (let i = 0; i < N2; i++) {
      const t = (i % N) / sr;
      const c = coastAmount(t);
      if (c <= 0.001) continue;
      const prev = phase;
      phase += (wheelRate * 26 * c) / sr;
      if (Math.floor(phase) !== Math.floor(prev)) {
        const len = Math.round(0.006 * sr), f = 3600 + rnd() * 900, amp = 0.05 * c * (0.75 + 0.25 * rnd());
        for (let k = 0; k < len && i + k < N2; k++) {
          const tt = k / sr, env = Math.exp(-tt * 1500);
          const v = (Math.sin(TAU * f * tt) * 0.7 + (rnd() * 2 - 1) * 0.3) * env * amp;
          L[i + k] += v * 1.0; R[i + k] += v * 0.85;
          wetL[i + k] += v * 0.2; wetR[i + k] += v * 0.2;
        }
      }
    }
  }
  // ---------- birdsong ----------
  const tone = (t0, dur, f0, f1, amp, pan, { vib = 0, vibF = 30, harm = 0.12, attack = 0.012, curve = 1 } = {}) => {
    const s0 = Math.round(t0 * sr), len = Math.round(dur * sr);
    let ph = 0;
    for (let k = 0; k < len; k++) {
      const i = s0 + k; if (i < 0 || i >= N2) continue;
      const u = k / len;
      const f = f0 + (f1 - f0) * Math.pow(u, curve) + vib * Math.sin(TAU * vibF * k / sr);
      ph += TAU * f / sr;
      const env = Math.min(1, k / (attack * sr)) * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.02)), 0.6);
      const v = (Math.sin(ph) + harm * Math.sin(2 * ph) + harm * 0.4 * Math.sin(3 * ph)) * env * amp;
      const gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
      L[i] += v * gl * 0.55; R[i] += v * gr * 0.55;
      wetL[i] += v * gl * 0.9; wetR[i] += v * gr * 0.9;
    }
  };
  const br = mulberry32(4242);
  for (let loop = 0; loop < 2; loop++) {
    const o = loop * LOOP;
    const br2 = mulberry32(4242);               // same song both loops (periodic)
    // blackbird-like flutey phrases
    for (const t0 of [0.6, 3.9, 7.4, 10.2]) {
      let t = t0; const n = 4 + Math.floor(br2() * 4);
      for (let k = 0; k < n; k++) {
        const d = 0.07 + br2() * 0.16, f0 = 1700 + br2() * 1300, f1 = f0 + (br2() - 0.5) * 900;
        tone(o + t, d, f0, f1, 0.05 + br2() * 0.03, -0.45, { vib: 25 + br2() * 40, vibF: 18 + br2() * 20, harm: 0.08 });
        t += d + 0.02 + br2() * 0.06;
      }
    }
    // sparrow chirps (right)
    for (const t0 of [1.7, 2.2, 5.3, 6.0, 8.8, 11.1]) {
      const n = 2 + Math.floor(br2() * 4);
      for (let k = 0; k < n; k++) tone(o + t0 + k * (0.11 + br2() * 0.05), 0.045 + br2() * 0.03, 5200 + br2() * 900, 3500 + br2() * 600, 0.03, 0.55, { harm: 0.25, attack: 0.004, curve: 0.6 });
    }
    // distant trill (finch), far left-centre
    for (const t0 of [4.6, 9.6]) {
      const n = 14 + Math.floor(br2() * 8);
      for (let k = 0; k < n; k++) tone(o + t0 + k * 0.048, 0.03, 4300 + br2() * 500, 5000 + br2() * 400, 0.012, -0.15, { harm: 0.1, attack: 0.003 });
    }
    void br;
  }
  // ---------- brass bicycle bell: two bright "dings" (inharmonic partials of a small bell) ----------
  {
    const partials = [[2160, 1.0, 3.2], [2160 * 2.32, 0.55, 5.0], [2160 * 3.15, 0.3, 7.5], [2160 * 4.4, 0.16, 11], [2160 * 0.5, 0.12, 2.5]];
    for (let loop = 0; loop < 2; loop++) for (const [bi, tb] of BELL_TIMES.entries()) {
      const s0 = Math.round((loop * LOOP + tb + 0.012) * sr), len = Math.round(1.6 * sr), amp = bi ? 0.11 : 0.13;
      for (let k = 0; k < len; k++) {
        const i = s0 + k; if (i >= N2) break;
        const tt = k / sr; let v = 0;
        for (const [f, a, dcy] of partials) v += Math.sin(TAU * f * tt + a) * a * Math.exp(-tt * dcy);
        v *= amp * Math.min(1, k / (0.0015 * sr));
        L[i] += v * 0.75; R[i] += v * 0.62; wetL[i] += v * 0.45; wetR[i] += v * 0.45;
      }
    }
  }
  // ---------- warm village breeze: band-limited pink-ish noise with slow periodic swells ----------
  {
    const nr = mulberry32(8), nr2 = mulberry32(9);
    let a1 = 0, a2 = 0, c1 = 0, c2 = 0, d1 = 0, d2 = 0;
    for (let i = 0; i < N2; i++) {
      const t = (i % N) / sr;
      const swell = 0.55 + 0.3 * Math.sin(TAU * t / LOOP + 0.5) + 0.15 * Math.sin(TAU * 3 * t / LOOP + 1.3);
      const w1 = nr() * 2 - 1, w2 = nr2() * 2 - 1;
      a1 += (w1 - a1) * 0.08; c1 += (a1 - c1) * 0.03; d1 = a1 - c1;   // band-pass ~ 300-1000 Hz
      a2 += (w2 - a2) * 0.08; c2 += (a2 - c2) * 0.03; d2 = a2 - c2;
      L[i] += d1 * 0.16 * swell; R[i] += d2 * 0.16 * swell;
      wetL[i] += d1 * 0.05 * swell; wetR[i] += d2 * 0.05 * swell;
    }
  }
  // ---------- reverb (Schroeder/Freeverb-style) on the wet send ----------
  const reverb = (inp, out, seed) => {
    const combs = [1557, 1617, 1491, 1422].map((d) => Math.round((d + seed) * sr / 44100));
    const aps = [556, 441].map((d) => Math.round((d + seed * 0.5) * sr / 44100));
    const cb = combs.map((d) => ({ b: new Float32Array(d), i: 0, f: 0 }));
    const ab = aps.map((d) => ({ b: new Float32Array(d), i: 0 }));
    for (let n = 0; n < N2; n++) {
      const x = inp[n] * 0.25; let s = 0;
      for (const c of cb) { const y = c.b[c.i]; c.f = y * 0.7 + c.f * 0.3; c.b[c.i] = x + c.f * 0.84; c.i = (c.i + 1) % c.b.length; s += y; }
      for (const a of ab) { const y = a.b[a.i]; const v = -s + y; a.b[a.i] = s + y * 0.5; a.i = (a.i + 1) % a.b.length; s = v; }
      out[n] += s * 0.55;
    }
  };
  reverb(wetL, L, 0); reverb(wetR, R, 23);
  // keep second loop, soft-limit, normalise
  const outL = L.slice(N, N2), outR = R.slice(N, N2);
  let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(outL[i]), Math.abs(outR[i]));
  const g = 0.55 / Math.max(pk, 1e-6);
  for (let i = 0; i < N; i++) { outL[i] = Math.tanh(outL[i] * g * 1.1) / 1.1; outR[i] = Math.tanh(outR[i] * g * 1.1) / 1.1; }
  return [outL, outR];
}

export class Soundscape {
  constructor() { this.ctx = null; this.muted = false; this.cache = {}; this.src = null; this.playing = false; }
  async renderLoopBuffer(sr = 48000) {
    if (!this.cache[sr]) {
      const [l, r] = synthLoop(sr);
      const buf = new AudioBuffer({ length: l.length, sampleRate: sr, numberOfChannels: 2 });
      buf.copyToChannel(l, 0); buf.copyToChannel(r, 1);
      this.cache[sr] = buf;
    }
    return this.cache[sr];
  }
  unlock(t = 0) {
    if (this.ctx) { if (this.ctx.state === 'suspended' && this.playing !== false) this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ sampleRate: 48000 });
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      this.renderLoopBuffer(48000).then((b) => { this.buffer = b; this.wantStart = true; });
    } catch (e) { console.warn('audio unavailable', e); }
  }
  startAt(t) {
    if (!this.ctx || !this.buffer) return;
    this.stop();
    const s = this.ctx.createBufferSource(); s.buffer = this.buffer; s.loop = true;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, this.ctx.currentTime); g.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 0.25);
    s.connect(g).connect(this.master);
    s.start(this.ctx.currentTime + 0.01, mod(t, LOOP));
    this.src = s; this.srcGain = g; this.t0 = this.ctx.currentTime + 0.01 - mod(t, LOOP);
  }
  stop() { if (this.src) { try { this.srcGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04); this.src.stop(this.ctx.currentTime + 0.2); } catch (e) { /* */ } this.src = null; } }
  sync(t, playing) {
    if (!this.ctx || !this.buffer) return;
    if (!playing) { if (this.src) this.stop(); return; }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.src || this.wantStart) { this.wantStart = false; this.startAt(t); return; }
    const at = mod(this.ctx.currentTime - this.t0, LOOP);
    let d = Math.abs(at - t); d = Math.min(d, LOOP - d);
    if (d > 0.12) this.startAt(t);
  }
  pause() { this.stop(); }
  resume(t) { if (this.ctx) this.startAt(t); }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
    return this.muted;
  }
  toWavBase64(buf) {
    const n = buf.length, ch = buf.numberOfChannels, sr = buf.sampleRate;
    const data = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); data.setUint32(4, 36 + n * ch * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true); data.setUint32(24, sr, true);
    data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true); ws(36, 'data'); data.setUint32(40, n * ch * 2, true);
    const chans = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
    let o = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { data.setInt16(o, Math.max(-1, Math.min(1, chans[c][i])) * 32767, true); o += 2; }
    const bytes = new Uint8Array(data.buffer);
    let s = ''; const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
}
