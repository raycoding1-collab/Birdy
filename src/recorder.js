// Frame-locked in-browser recorder: deterministic 1/60 s stepping -> WebCodecs encoder -> MP4 muxer.
// Never captures in real time. Fallback (no WebCodecs): captureStream(0) + track.requestFrame() pacing.

// ---------------------------------- minimal ISO-BMFF writer ----------------------------------
const enc = new TextEncoder();
function u8(...a) { return new Uint8Array(a); }
function u16(v) { return u8((v >> 8) & 255, v & 255); }
function u24(v) { return u8((v >> 16) & 255, (v >> 8) & 255, v & 255); }
function u32(v) { return u8((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); }
function i16(v) { return u16(v & 0xffff); }
function cat(parts) { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; }
function box(type, ...parts) { const body = cat(parts.flat()); return cat([u32(body.length + 8), enc.encode(type), body]); }
function fullbox(type, version, flags, ...parts) { return box(type, u8(version), u24(flags), ...parts); }
const MATRIX = cat([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);
function desc(tag, payload) { const n = payload.length; return cat([u8(tag, 0x80 | ((n >> 21) & 127), 0x80 | ((n >> 14) & 127), 0x80 | ((n >> 7) & 127), n & 127), payload]); }

function videoSampleEntry(tr) {
  const codecBox = tr.codec.startsWith('avc') ? box('avcC', tr.description) : tr.codec.startsWith('vp09') ? fullbox('vpcC', 1, 0, tr.description || vpcCDefault()) : box('av1C', tr.description);
  const name = new Uint8Array(32);
  const fourcc = tr.codec.startsWith('avc') ? 'avc1' : tr.codec.startsWith('vp09') ? 'vp09' : 'av01';
  return box(fourcc, new Uint8Array(6), u16(1), u16(0), u16(0), new Uint8Array(12), u16(tr.width), u16(tr.height),
    u32(0x00480000), u32(0x00480000), u32(0), u16(1), name, u16(0x18), i16(-1), codecBox, box('pasp', u32(1), u32(1)));
}
function vpcCDefault() { return cat([u8(0, 40, 0x80 | 0x00, 1, 1, 1, 0), u16(0)]); }
function audioSampleEntry(tr) {
  const common = [new Uint8Array(6), u16(1), new Uint8Array(8), u16(tr.channels), u16(16), u16(0), u16(0), u32(tr.sampleRate << 16)];
  if (tr.codec === 'opus') {
    const dOps = box('dOps', u8(0, tr.channels), u16(tr.preSkip || 312), u32(tr.sampleRate), i16(0), u8(0));
    return box('Opus', ...common, dOps);
  }
  const asc = tr.description;
  const dcd = desc(0x04, cat([u8(0x40, 0x15), u24(0), u32(tr.bitrate), u32(tr.bitrate), desc(0x05, asc)]));
  const esd = desc(0x03, cat([u16(0), u8(0), dcd, desc(0x06, u8(0x02))]));
  return box('mp4a', ...common, fullbox('esds', 0, 0, esd));
}

function trak(tr, id, movieDur, offsets) {
  const isV = tr.kind === 'video';
  const n = tr.samples.length;
  const mediaDur = tr.samples.reduce((s, x) => s + x.dur, 0);
  const tkhd = fullbox('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(movieDur), u32(0), u32(0), u16(0), u16(0), u16(isV ? 0 : 0x0100), u16(0), MATRIX, u32(isV ? tr.width << 16 : 0), u32(isV ? tr.height << 16 : 0));
  const mdhd = fullbox('mdhd', 0, 0, u32(0), u32(0), u32(tr.timescale), u32(mediaDur), u16(0x55c4), u16(0));
  const hdlr = fullbox('hdlr', 0, 0, u32(0), enc.encode(isV ? 'vide' : 'soun'), u32(0), u32(0), u32(0), enc.encode((isV ? 'VideoHandler' : 'SoundHandler') + '\0'));
  // stts run-length
  const runs = []; for (const s of tr.samples) { const l = runs[runs.length - 1]; if (l && l[1] === s.dur) l[0]++; else runs.push([1, s.dur]); }
  const stts = fullbox('stts', 0, 0, u32(runs.length), ...runs.map(([c, d]) => cat([u32(c), u32(d)])));
  const parts = [fullbox('stsd', 0, 0, u32(1), isV ? videoSampleEntry(tr) : audioSampleEntry(tr)), stts];
  if (isV) {
    const keys = []; tr.samples.forEach((s, i) => s.key && keys.push(i + 1));
    if (keys.length < n) parts.push(fullbox('stss', 0, 0, u32(keys.length), ...keys.map(u32)));
    if (tr.samples.some((s) => s.cto)) parts.push(fullbox('ctts', 1, 0, u32(n), ...tr.samples.map((s) => cat([u32(1), u32(s.cto | 0)]))));
  }
  parts.push(fullbox('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)));
  parts.push(fullbox('stsz', 0, 0, u32(0), u32(n), ...tr.samples.map((s) => u32(s.data.length))));
  parts.push(fullbox('stco', 0, 0, u32(n), ...offsets.map(u32)));
  const minf = box('minf', isV ? fullbox('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)) : fullbox('smhd', 0, 0, u16(0), u16(0)),
    box('dinf', fullbox('dref', 0, 0, u32(1), fullbox('url ', 0, 1))), box('stbl', ...parts));
  return box('trak', tkhd, box('mdia', mdhd, hdlr, minf));
}

export function muxMP4(tracks, durationSec) {
  // interleave samples by decode time; moov in front (faststart)
  const order = [];
  for (const [ti, tr] of tracks.entries()) { let t = 0; tr.samples.forEach((s, i) => { order.push({ ti, i, t: t / tr.timescale }); t += s.dur; }); }
  order.sort((a, b) => a.t - b.t || a.ti - b.ti);
  const movieDur = Math.round(durationSec * 1000);
  const ftyp = box('ftyp', enc.encode('isom'), u32(0x200), enc.encode('isom'), enc.encode('iso2'), enc.encode(tracks[0].codec.startsWith('avc') ? 'avc1' : 'iso6'), enc.encode('mp41'));
  const build = (base) => {
    const offs = tracks.map(() => []);
    let o = base;
    for (const e of order) { offs[e.ti][e.i] = o; o += tracks[e.ti].samples[e.i].data.length; }
    const mvhd = fullbox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieDur), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), MATRIX, new Uint8Array(24), u32(tracks.length + 1));
    return box('moov', mvhd, ...tracks.map((tr, k) => trak(tr, k + 1, movieDur, offs[k])));
  };
  let moov = build(0);
  const mdatSize = order.reduce((s, e) => s + tracks[e.ti].samples[e.i].data.length, 0) + 8;
  moov = build(ftyp.length + moov.length + 8);
  const out = [ftyp, moov, u32(mdatSize), enc.encode('mdat')];
  for (const e of order) out.push(tracks[e.ti].samples[e.i].data);
  return new Blob(out, { type: 'video/mp4' });
}

// ------------------------------------------- recorder -------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export class Recorder {
  async pickVideoConfig(w, h, fps) {
    const cands = [
      { codec: 'avc1.640033', avc: { format: 'avc' } }, { codec: 'avc1.64002A', avc: { format: 'avc' } }, { codec: 'avc1.4D0033', avc: { format: 'avc' } }, { codec: 'avc1.42E033', avc: { format: 'avc' } },
      { codec: 'vp09.00.41.08' }, { codec: 'av01.0.09M.08' },
    ];
    for (const c of cands) {
      for (const hw of ['prefer-hardware', 'no-preference', 'prefer-software']) {
        const cfg = { ...c, width: w, height: h, bitrate: 48_000_000, framerate: fps, latencyMode: 'quality', bitrateMode: 'variable', hardwareAcceleration: hw };
        try { const s = await VideoEncoder.isConfigSupported(cfg); if (s.supported) return s.config; } catch (e) { /* next */ }
      }
    }
    return null;
  }
  async pickAudioConfig(sr) {
    for (const codec of ['mp4a.40.2', 'opus']) {
      const cfg = { codec, sampleRate: sr, numberOfChannels: 2, bitrate: codec === 'opus' ? 160000 : 192000 };
      try { const s = await AudioEncoder.isConfigSupported(cfg); if (s.supported) return s.config; } catch (e) { /* next */ }
    }
    return null;
  }
  async record(o) {
    if (typeof VideoEncoder === 'undefined') return this.recordFallback(o);
    const cfg = await this.pickVideoConfig(o.width, o.height, o.fps);
    if (!cfg) return this.recordFallback(o);
    const vt = { kind: 'video', codec: cfg.codec, width: o.width, height: o.height, timescale: 15360, samples: [], description: null };
    const frameDur = 15360 / o.fps;
    let err = null;
    const ve = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !vt.description) vt.description = new Uint8Array(meta.decoderConfig.description instanceof ArrayBuffer ? meta.decoderConfig.description : meta.decoderConfig.description.buffer || meta.decoderConfig.description);
        const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
        vt.samples.push({ data: d, dur: frameDur, key: chunk.type === 'key', pts: chunk.timestamp });
      },
      error: (e) => { err = e; },
    });
    ve.configure(cfg);
    for (let i = 0; i < o.frames; i++) {
      if (err) throw err;
      o.renderFrame(i);
      const vf = new VideoFrame(o.canvas, { timestamp: Math.round((i * 1e6) / o.fps), duration: Math.round(1e6 / o.fps) });
      ve.encode(vf, { keyFrame: i % o.fps === 0 });
      vf.close();
      while (ve.encodeQueueSize > 3) await sleep(1);
      o.onProgress((i + 1) / o.frames * 0.97, `Frame ${i + 1} / ${o.frames}  ·  ${cfg.codec.split('.')[0].toUpperCase()}  ·  ${o.width}×${o.height} @ ${o.fps} fps`);
      await sleep(0);
    }
    await ve.flush(); ve.close();
    if (err) throw err;
    // composition offsets if the encoder reordered frames
    const usPerTick = 1e6 / 15360;
    vt.samples.forEach((s, i) => { const dts = i * frameDur; const pts = Math.round(s.pts / usPerTick); s.cto = Math.max(0, pts - dts); });
    const tracks = [vt];
    if (o.audioBuffer && typeof AudioEncoder !== 'undefined') {
      o.onProgress(0.98, 'Encoding soundscape…');
      const at = await this.encodeAudio(o.audioBuffer).catch((e) => { console.warn('audio encode failed', e); return null; });
      if (at) tracks.push(at);
    }
    o.onProgress(1, 'Muxing MP4…');
    return muxMP4(tracks, o.frames / o.fps);
  }
  async encodeAudio(buf) {
    const cfg = await this.pickAudioConfig(buf.sampleRate);
    if (!cfg) return null;
    const tr = { kind: 'audio', codec: cfg.codec === 'opus' ? 'opus' : 'aac', channels: 2, sampleRate: buf.sampleRate, timescale: buf.sampleRate, bitrate: cfg.bitrate, samples: [], description: null };
    let err = null;
    const ae = new AudioEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !tr.description) { const d = meta.decoderConfig.description; tr.description = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset || 0, (d.byteOffset || 0) + d.byteLength) : d); }
        const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
        tr.samples.push({ data: d, dur: Math.round((chunk.duration || (tr.codec === 'opus' ? 20000 : 21333)) * buf.sampleRate / 1e6) });
      },
      error: (e) => { err = e; },
    });
    ae.configure(cfg);
    const N = buf.length, step = 4800;
    const l = buf.getChannelData(0), r = buf.getChannelData(1);
    for (let i = 0; i < N; i += step) {
      const n = Math.min(step, N - i);
      const planar = new Float32Array(n * 2); planar.set(l.subarray(i, i + n), 0); planar.set(r.subarray(i, i + n), n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: buf.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i * 1e6 / buf.sampleRate), data: planar });
      ae.encode(ad); ad.close();
    }
    await ae.flush(); ae.close();
    if (err) throw err;
    if (tr.codec === 'aac' && !tr.description) tr.description = u8(0x11, 0x90); // AAC-LC 48 kHz stereo ASC
    return tr;
  }
  async recordFallback(o) {
    // frame-paced MediaRecorder: one requestFrame() per deterministic frame, paced to 60 Hz wall clock
    const stream = o.canvas.captureStream(0);
    const track = stream.getVideoTracks()[0];
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 40_000_000 });
    const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start();
    let next = performance.now();
    for (let i = 0; i < o.frames; i++) {
      o.renderFrame(i);
      const wait = next - performance.now(); if (wait > 0) await sleep(wait);
      track.requestFrame(); next += 1000 / o.fps;
      o.onProgress((i + 1) / o.frames, `Frame ${i + 1} / ${o.frames} (MediaRecorder fallback)`);
    }
    await sleep(200);
    const done = new Promise((r) => (rec.onstop = r)); rec.stop(); await done;
    return new Blob(chunks, { type: 'video/webm' });
  }
}
