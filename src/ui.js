// Player UI: title pill, auto-hiding glass control bar, recording progress overlay.
const ICON = {
  play: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
  sound: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M4 9.5v5a1 1 0 0 0 1 1h3l4.3 3.6a.8.8 0 0 0 1.3-.6V5.5a.8.8 0 0 0-1.3-.6L8 8.5H5a1 1 0 0 0-1 1z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M4 9.5v5a1 1 0 0 0 1 1h3l4.3 3.6a.8.8 0 0 0 1.3-.6V5.5a.8.8 0 0 0-1.3-.6L8 8.5H5a1 1 0 0 0-1 1z"/><path d="M17 9.5l4 5M21 9.5l-4 5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>',
  rec: '<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="6.5" fill="#ff4d4d"/></svg>',
};

export function createUI(h) {
  const root = document.getElementById('ui');
  root.innerHTML = `
    <div class="badge" id="badge">A PELICAN RIDING A BICYCLE</div>
    <div class="bar" id="bar" role="toolbar" aria-label="Player controls">
      <button class="btn icon" id="play" title="Play / Pause (Space)" aria-label="Play or pause">${ICON.pause}</button>
      <div class="sep"></div>
      <div class="seg" id="seg">
        <button data-p="side" title="1">Side Track</button>
        <button data-p="hero" title="2">3/4 Hero</button>
        <button data-p="close" title="3">Close-Up</button>
        <button data-p="orbit" title="4">Free Orbit</button>
      </div>
      <div class="sep"></div>
      <button class="btn rec" id="rec" title="Render the 12 s loop frame-by-frame (720 frames, 1920×1080, 60 fps)">${ICON.rec}<span>Record Smooth 60fps Video</span></button>
      <div class="sep"></div>
      <button class="btn icon" id="mute" title="Mute (M)" aria-label="Toggle sound">${ICON.sound}</button>
      <div class="time" id="time"><div class="fill" id="tfill"></div></div>
    </div>
    <div class="hint" id="hint">Paused — drag to orbit, scroll to zoom</div>
    <div class="recov" id="recov">
      <div class="card">
        <div class="rt">Rendering frame-locked master</div>
        <div class="rs" id="rlabel">Preparing…</div>
        <div class="pbar"><div class="pfill" id="pfill"></div></div>
      </div>
    </div>`;
  const $ = (id) => document.getElementById(id);
  const bar = $('bar'), badge = $('badge'), seg = $('seg');
  let hideTimer = null, muted = false, rec = false;
  const show = () => {
    if (rec) return;
    bar.classList.remove('hide'); badge.classList.remove('dim');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (!bar.matches(':hover')) { bar.classList.add('hide'); badge.classList.add('dim'); } }, 2600);
  };
  ['mousemove', 'pointerdown', 'touchstart', 'keydown', 'wheel'].forEach((e) => window.addEventListener(e, () => { show(); h.onInteract && h.onInteract(); }, { passive: true }));
  show();
  $('play').onclick = () => h.onPlay();
  $('mute').onclick = () => h.onMute();
  $('rec').onclick = () => h.onRecord();
  seg.querySelectorAll('button').forEach((b) => (b.onclick = () => h.onPreset(b.dataset.p)));
  window.addEventListener('keydown', (e) => {
    if (rec) return;
    if (e.code === 'Space') { e.preventDefault(); h.onPlay(); }
    else if (e.key === '1') h.onPreset('side'); else if (e.key === '2') h.onPreset('hero');
    else if (e.key === '3') h.onPreset('close'); else if (e.key === '4') h.onPreset('orbit');
    else if (e.key === 'm' || e.key === 'M') h.onMute();
  });
  return {
    setPlaying(p) { $('play').innerHTML = p ? ICON.pause : ICON.play; $('hint').classList.toggle('on', !p); },
    setPreset(n) { seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.p === n)); },
    setMuted(m) { muted = m; $('mute').innerHTML = m ? ICON.mute : ICON.sound; },
    setTime(t) { $('tfill').style.transform = `scaleX(${t / 12})`; },
    recordingStart() { rec = true; document.body.classList.add('recording'); $('recov').classList.add('on'); $('pfill').style.transform = 'scaleX(0)'; },
    recordingProgress(p, label) { $('pfill').style.transform = `scaleX(${p})`; $('rlabel').textContent = label; },
    recordingDone(ok, msg) {
      $('rlabel').textContent = ok ? 'Done — download started' : 'Recording failed: ' + msg;
      setTimeout(() => { rec = false; document.body.classList.remove('recording'); $('recov').classList.remove('on'); show(); }, ok ? 1400 : 4000);
    },
    get muted() { return muted; },
  };
}
