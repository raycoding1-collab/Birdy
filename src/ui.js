// Player UI: intro card, auto-hiding glass control bar (desktop + touch), info panel, recording overlay.
const ICON = {
  play: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
  sound: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9.5v5a1 1 0 0 0 1 1h3l4.3 3.6a.8.8 0 0 0 1.3-.6V5.5a.8.8 0 0 0-1.3-.6L8 8.5H5a1 1 0 0 0-1 1z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9.5v5a1 1 0 0 0 1 1h3l4.3 3.6a.8.8 0 0 0 1.3-.6V5.5a.8.8 0 0 0-1.3-.6L8 8.5H5a1 1 0 0 0-1 1z"/><path d="M17 9.5l4 5M21 9.5l-4 5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>',
  rec: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="6.5" fill="#ff5a4d"/></svg>',
  full: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>',
  exit: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 4v4a1 1 0 0 1-1 1H4M20 9h-4a1 1 0 0 1-1-1V4M15 20v-4a1 1 0 0 1 1-1h4M4 15h4a1 1 0 0 1 1 1v4" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M12 11v5.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="7.9" r="1.15" fill="currentColor"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
};

export function createUI(h) {
  const root = document.getElementById('ui');
  root.innerHTML = `
    <div class="badge" id="badge">A PELICAN RIDING A BICYCLE</div>
    <div class="bar" id="bar" role="toolbar" aria-label="Player controls">
      <button class="btn icon" id="play" aria-label="Pause">${ICON.pause}</button>
      <div class="seg" id="seg" role="group" aria-label="Camera">
        <button data-p="side" aria-label="Side track camera"><span class="l">Side Track</span><span class="s">Side</span></button>
        <button data-p="hero" aria-label="Three-quarter hero camera"><span class="l">3/4 Hero</span><span class="s">3/4</span></button>
        <button data-p="close" aria-label="Close-up camera"><span class="l">Close-Up</span><span class="s">Close</span></button>
        <button data-p="orbit" aria-label="Free orbit camera"><span class="l">Free Orbit</span><span class="s">Orbit</span></button>
      </div>
      <button class="btn icon" id="mute" aria-label="Mute">${ICON.sound}</button>
      <button class="btn icon" id="fs" aria-label="Fullscreen">${ICON.full}</button>
      <button class="btn icon" id="info" aria-label="About and settings">${ICON.info}</button>
      <button class="btn rec" id="rec" aria-label="Record smooth 60 fps video">${ICON.rec}<span>Record Smooth 60fps Video</span></button>
      <div class="time" aria-hidden="true"><div class="fill" id="tfill"></div></div>
    </div>
    <div class="hint" id="hint">Paused — drag to orbit · pinch or scroll to zoom</div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
    <section class="panel" id="panel" role="dialog" aria-modal="false" aria-labelledby="ptitle" hidden>
      <button class="btn icon pclose" id="pclose" aria-label="Close">${ICON.close}</button>
      <h2 id="ptitle">A Pelican Riding a Bicycle</h2>
      <p class="lede">A white pelican pedals a cherry-red cruiser through a sunlit Mediterranean village on a morning bread run. Everything — feathers, cobbles, storefronts, light and sound — is generated in your browser.</p>
      <h3>Rendering</h3>
      <div class="seg mode" id="mode" role="radiogroup" aria-label="Rendering mode">
        <button data-m="auto" role="radio">Auto</button><button data-m="live" role="radio">Live</button><button data-m="cinema" role="radio">Cinema</button>
      </div>
      <p class="small" id="mstatus">Measuring…</p>
      <p class="small dim">Same image either way. <b>Live</b> renders every frame on your device. <b>Cinema</b> plays the identical frames pre-rendered offline (60 fps, 2-sample motion blur) and grades them on your screen — used automatically when a device can’t hold 60 fps live, so quality never drops.</p>
      <button class="btn wide" id="inst2" hidden>Install as App</button>
      <p class="small dim instnote" hidden>Adds Pelican to your home screen. It then opens straight into full screen — no address bar, no browser notice.</p>
      <button class="btn rec wide" id="rec2" aria-label="Record smooth 60 fps video">${ICON.rec}<span>Record Smooth 60fps Video</span></button>
      <p class="small dim recnote">Renders the 12-second loop frame by frame (720 frames, 1920×1080, 60 fps) and saves an MP4 — no dropped frames.</p>
      <h3>Controls</h3>
      <ul class="keys">
        <li><kbd>Space</kbd> or tap <span class="ico">${ICON.play}</span> — pause; paused, drag to orbit the frozen moment</li>
        <li><kbd>1</kbd>–<kbd>4</kbd> — Side Track · 3/4 Hero · Close-Up · Free Orbit</li>
        <li><kbd>F</kbd> or double-tap — fullscreen · <kbd>M</kbd> — sound · <kbd>I</kbd> — this panel</li>
        <li>Tap the scene to show or hide the controls</li>
      </ul>
    </section>
    <div class="recov" id="recov">
      <div class="card">
        <div class="rt">Rendering frame-locked master</div>
        <div class="rs" id="rlabel">Preparing…</div>
        <div class="pbar"><div class="pfill" id="pfill"></div></div>
      </div>
    </div>`;
  const $ = (id) => document.getElementById(id);
  const bar = $('bar'), badge = $('badge'), seg = $('seg'), panel = $('panel');
  let hideTimer = null, muted = false, rec = false, uiHidden = false;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const show = (stay = false) => {
    if (rec) return;
    uiHidden = false;
    document.body.classList.remove('ui-off');
    clearTimeout(hideTimer);
    if (!stay) hideTimer = setTimeout(hide, coarse ? 3600 : 2600);
  };
  const hide = () => {
    if (bar.matches(':hover') || bar.contains(document.activeElement) && document.activeElement !== document.body && !coarse) { hideTimer = setTimeout(hide, 1500); return; }
    if (!panel.hidden) return;
    uiHidden = true; document.body.classList.add('ui-off');
  };
  window.addEventListener('mousemove', () => { show(); h.onInteract(); }, { passive: true });
  window.addEventListener('keydown', () => h.onInteract(), { passive: true });
  window.addEventListener('wheel', () => show(), { passive: true });
  // touch: a tap (no drag) on the scene toggles the controls; a double tap toggles fullscreen
  let down = null, lastTap = 0;
  const onDown = (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; h.onInteract(); };
  const onUp = (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10, quick = performance.now() - down.t < 300;
    down = null;
    if (moved || !quick) return;
    const now = performance.now();
    if (now - lastTap < 320) { lastTap = 0; h.onFullscreen(); return; }
    lastTap = now;
    setTimeout(() => { if (lastTap === now) { if (uiHidden) show(); else if (e.pointerType !== 'mouse') hide(); } }, 330);
  };
  const noDbl = (e) => e.preventDefault();
  const bindCanvas = (cv) => {
    cv.addEventListener('pointerdown', onDown, { passive: true });
    cv.addEventListener('pointerup', onUp, { passive: true });
    cv.addEventListener('dblclick', noDbl);
  };
  bindCanvas(document.getElementById('c'));
  $('play').onclick = () => h.onPlay();
  $('mute').onclick = () => h.onMute();
  $('rec').onclick = () => h.onRecord();
  $('rec2').onclick = () => { openPanel(false); h.onRecord(); };
  $('fs').onclick = () => h.onFullscreen();
  $('inst2').onclick = () => { openPanel(false); h.onInstall(); };
  const openPanel = (open) => { panel.hidden = !open; document.body.classList.toggle('panel-open', open); if (open) { show(true); $('pclose').focus({ preventScroll: true }); } else { show(); $('info').focus({ preventScroll: true }); } };
  $('info').onclick = () => openPanel(panel.hidden);
  $('pclose').onclick = () => openPanel(false);
  $('mode').querySelectorAll('button').forEach((b) => (b.onclick = () => h.onMode(b.dataset.m)));
  seg.querySelectorAll('button').forEach((b) => (b.onclick = () => h.onPreset(b.dataset.p)));
  window.addEventListener('keydown', (e) => {
    if (rec || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); h.onPlay(); show(); }
    else if (e.key === '1') h.onPreset('side'); else if (e.key === '2') h.onPreset('hero');
    else if (e.key === '3') h.onPreset('close'); else if (e.key === '4') h.onPreset('orbit');
    else if (e.key === 'm' || e.key === 'M') h.onMute();
    else if (e.key === 'f' || e.key === 'F') h.onFullscreen();
    else if (e.key === 'i' || e.key === 'I') openPanel(panel.hidden);
    else if (e.key === 'Escape' && !panel.hidden) openPanel(false);
  });
  let toastTimer = null;
  return {
    show, hide, bindCanvas,
    setPlaying(p) { $('play').innerHTML = p ? ICON.pause : ICON.play; $('play').setAttribute('aria-label', p ? 'Pause' : 'Play'); $('hint').classList.toggle('on', !p); },
    setPreset(n) { seg.querySelectorAll('button').forEach((b) => { const on = b.dataset.p === n; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); },
    setMuted(m) { muted = m; $('mute').innerHTML = m ? ICON.mute : ICON.sound; $('mute').setAttribute('aria-label', m ? 'Unmute' : 'Mute'); },
    setFullscreen(on) { $('fs').innerHTML = on ? ICON.exit : ICON.full; $('fs').setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen'); },
    setMode(m, status) {
      $('mode').querySelectorAll('button').forEach((b) => { const on = b.dataset.m === m; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      if (status) $('mstatus').textContent = status;
    },
    setInstallVisible(v) { $('inst2').hidden = !v; document.querySelector('.instnote').hidden = !v; },
    setRecordVisible(v) { $('rec').hidden = !v; $('rec2').hidden = !v; document.querySelector('.recnote').hidden = !v; },
    setTime(t) { $('tfill').style.transform = `scaleX(${t / 12})`; },
    toast(msg, ms = 2800) { const el = $('toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), ms); },
    recordingStart() { rec = true; document.body.classList.add('recording'); $('recov').classList.add('on'); $('pfill').style.transform = 'scaleX(0)'; },
    recordingProgress(p, label) { $('pfill').style.transform = `scaleX(${p})`; $('rlabel').textContent = label; },
    recordingDone(ok, msg) {
      $('rlabel').textContent = ok ? 'Done — your video is ready' : 'Recording stopped: ' + msg;
      setTimeout(() => { rec = false; document.body.classList.remove('recording'); $('recov').classList.remove('on'); show(); }, ok ? 1600 : 4000);
    },
    get muted() { return muted; },
  };
}
