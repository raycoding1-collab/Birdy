# A Pelican Riding a Bicycle

A white pelican pedals a cherry-red step-through cruiser down a sunlit Mediterranean village street on a
morning bread run. It's an interactive real-time Three.js short, packaged as an immersive website for desktop
and mobile in a **single self-contained `index.html`**. Three.js r187 is bundled inline, and there are no
external models, images, fonts or CDN calls. Every texture, mesh and sound is generated procedurally from a
seeded PRNG.

## The website

**Live link:** https://is.gd/pelicanride → https://raycoding1-collab.github.io/Birdy/ (GitHub Pages: Settings →
Pages → Deploy from a branch → this branch, `/ (root)`). `.nojekyll` makes Pages serve the files as they are, and
the page and its loops come from one origin. Raw-GitHub mirrors (githack) now put a click-through notice in front
of HTML pages, so they aren't used.

* **One tap to step in.** The scene starts rendering behind a title card. The first tap or click enters
  fullscreen with sound. Where a browser has no element fullscreen (iPhone Safari), the page fills the screen
  edge to edge with all chrome hidden, and the fullscreen button can play the cinema loop in native video
  fullscreen. Double-tap or `F` toggles fullscreen.
* **Every screen shape is framed for it.** Phones held upright get their own portrait composition: the rider
  fills the width, and the storefronts, shutters and window boxes fill the height. Ultra-wide monitors dolly
  out so the pelican is never cropped. The layout respects notches and safe areas, and the control bar becomes
  compact on phones.
* **Install as an app, with no browser notice.** Chrome shows its own "To exit full screen…" notice whenever a
  page enters fullscreen, and no page can hide it. The site is an installable app (`manifest.webmanifest`,
  `display: fullscreen`): use **Install as app** on the title card or in the ⓘ panel, or *Add to Home screen* in
  the browser menu. The app opens straight into full screen with no address bar and no notice. Running as an
  app, the page never requests fullscreen, so the notice can't appear.
* **Never a black screen.** If the phone's GPU drops the WebGL context (memory pressure, often right after
  fullscreen or rotation), the pre-rendered loop is shown as a plain video until the context comes back. If it
  doesn't come back within 2.5 s, a fresh canvas and renderer take over. Resize and rotation bursts are
  debounced. A stalled video, a cross-origin video, or a video that a decoder hands to WebGL as black frames
  all fall back to live rendering. `blackscreen_test.mjs` checks every case on a phone viewport.
* **Smooth everywhere, quality never reduced.**
  * The render resolution never drops below the master render's density (1920 px on the long side) or the
    earlier 1.75× cap, up to native.
  * Devices that hold 60 fps render everything live.
  * When a device can't hold 60 fps, an automatic governor switches the Side Track shot to **cinema mode**:
    the identical frames, pre-rendered offline (`loop-landscape.mp4` / `loop-portrait.mp4`, grain-free H.264)
    and decoded in hardware.
  * Cinema frames go through the same canvas and get the same film grain and dither as the live grade.
  * Switching between live and cinema keeps the exact moment. You can force either mode in the info panel,
    or with `#live` / `#cinema` in the URL.
* **Engineered for frame pacing.** These changes leave every rendered pixel the same:
  * A time-locked clock, smooth at 60, 90 or 120 Hz.
  * An allocation-free per-frame update with no garbage-collection stutter.
  * All shaders compiled up front (in parallel where supported).
  * Rendering only when something changes while paused, and nothing while the tab is hidden.
  * A screen wake lock while playing.
  * Procedural textures built on a Web Worker pool, with the pavé texture split into bands, then cached in
    IndexedDB so repeat visits start immediately.

| File | What it is |
| --- | --- |
| `index.html` | The website: the finished, self-contained interactive player. Open it in any modern browser. |
| `loop-landscape.mp4`, `loop-portrait.mp4` | Cinema-mode loops, used automatically on devices that can't render 60 fps live. They are grain-free 60 fps H.264 (19 Mbit/s, about 28 MB each); the page adds the grain. Without them the site runs live only. Hosts with a per-file size cap can serve each loop as two byte-exact halves (`loop-landscape.1.mp4` + `loop-landscape.2.mp4`); the page reassembles them into the identical file. |
| `pelican_bicycle_60fps_web.mp4` | The master render, re-encoded two-pass at 52 Mbit/s (78 MB) so it fits GitHub's 100 MB limit: 720 frames, 1920×1080, 60 fps, AAC soundscape, seamless 12 s loop. |
| `pelican_bicycle_60fps.mp4` | The full master: libx264 `-preset slow -crf 15`, about 140 MB. It is not committed because it exceeds GitHub's file-size limit. Regenerate it with `node render_video.mjs`. |
| `render_video.mjs` | Re-renders the master: headless Chromium → `window.renderAt(t)` → PNG frames → ffmpeg. Resumable. |
| `verify.mjs` | Renders the visual-verification views (hero, lamppost pass, head/grip close-up, feet/pedals, wide DOF…). |
| `build.mjs` | Bundles `src/` and Three.js into `index.html` (esbuild). |
| `src/` | Source modules (see below). |

## Player controls

* **Play / Pause** (Space). Pausing freezes time and unlocks **Free Orbit**: drag to orbit, scroll to zoom.
* Camera presets: **Side Track** · **3/4 Hero** · **Close-Up** · **Free Orbit** (keys 1–4). Switching
  presets glides the camera, easing position, focal length and focus.
* Tap the scene to show or hide the controls. `I` opens the info panel, which holds the rendering mode and
  the controls.
* **Record Smooth 60fps Video** renders the 12 s loop frame by frame at a fixed 1/60 s virtual timestep:
  720 frames at 1920×1080. It encodes with WebCodecs (H.264, with VP9/AV1 as fallbacks) and Opus or AAC
  audio into an in-browser MP4 muxer, then downloads the file. The recorder never captures in real time, so no
  frames are dropped. If WebCodecs is unavailable, it falls back to `captureStream(0)` with
  `track.requestFrame()` pacing.
* Mute toggle (M). Sound starts on your first interaction.
* `?capture=1` hides the UI, locks DPR to 1 and stops the live loop. Every frame is then produced by
  `window.renderAt(t, { preset, subframes, shutter, view })`, which is fully deterministic.

## Rendering the master video

```bash
npm install            # three + esbuild (playwright is picked up globally or from node_modules)
npm run build          # -> index.html
node render_video.mjs  # -> frames/ + pelican_bicycle_60fps.mp4 (2-subframe 180° shutter)
node render_video.mjs --gpu --subframes 4   # faster on a machine with a GPU; more motion-blur samples

# cinema loops (grain-free; the page adds the grain live)
node render_video.mjs --clean-dir frames_clean_landscape --no-encode          # with the master: both copies per frame
node render_video.mjs --aspect portrait --subframes 1 --no-grain --frames-dir frames_portrait --no-encode
# then libx264 -preset slow, two-pass 19 Mbit/s, -an, keyint 60 -> loop-landscape.mp4 / loop-portrait.mp4
```

The script verifies the output with ffprobe: exactly 60/1 fps and 720 frames. It also checks that the
loop is seamless by comparing the SSIM of the wrap pair (frame 719 → frame 0) against ordinary consecutive
frame pairs.

## Loop maths (exact at t = 12.0 s)

* Street speed is 3 m/s, so the track wraps every 36 m. Lamp posts are spaced 12 m apart (3 per loop), and
  the pavé texture tile is 3.6 m wide (10 per loop).
* The wheel radius is defined as `36 / (2π·17)`. That makes exactly 17 revolutions per loop, and the wheel
  angle `distance / R` rolls with no slip.
* The cranks make 11 revolutions per loop, including a 2 s coast with level pedals (freewheel ticks in the
  audio). The chain has an integer link count, and the cog advances a whole number of teeth per loop.
* Every secondary motion is a sum of integer harmonics of the 12 s period. That covers sway, steering,
  breathing, head glances, eye saccades, blinks, pouch jiggle, feather flutter, the breeze in the leaves and
  awnings, basket jostle and camera breathing. The swallow flights and the bell ring happen inside the loop,
  away from the wrap point. Grain is seeded per frame modulo 720.
  Rendering t = 0 and t = 12 gives images within 1 LSB of each other (79 dB PSNR).

## Source map

* `pelican.js`: the bird. One continuous lofted surface runs from the tail through the torso and S-neck to
  the head, and it is rebuilt every frame from a torso transform and a stabilised head transform. Normals
  wrap with no seams. Its secondary motion includes breathing, eased head glances with overshoot, eye
  saccades, a soft-body jiggle in the gular pouch, a greeting "smile" from the lower bill, and the tail
  counter-balancing the body's roll. The module also covers:
  * layered sculpted feathers (secondaries, four covert rows, scapulars, a fanned tail, finger primaries
    wrapped around the grips, and wingtip flutter);
  * the translucent peach bill and gular pouch;
  * clear-coated eyes with blinking lids, and a crest tuft;
  * exact two-bone IK legs: the webbed feet are rigid in the pedal frames, so they can never detach;
  * two-bone IK wings reaching the steering grips.
* `bicycle.js`: the clear-coat flake paint, whitewall balloon tyres, 36-spoke 3-cross wheels, fenders and
  stays, rack, sprung leather saddle, swept-back bars with grips and brass bell, chainring, animated chain
  and freewheel cog.
* `basket.js`: the woven wicker basket (procedural albedo, normal and roughness maps), scored and floured
  baguettes, herbs, a leek and apples that jostle over the cobbles.
* `street.js`: six storefronts with:
  * recessed teal panelled doors, shop interiors behind reflective glass, and scalloped striped awnings;
  * louvered shutters with individual slats, and gilded signage;
  * ivy, geraniums, benches, a bistro set, flower buckets and produce crates;
  * a raised limestone curb, flagstones, and a displaced fan-pattern pavé road;
  * foreground wrought-iron lamps.
* `texcore.js` / `texworker.js` / `textures.js`: procedural albedo, normal and roughness/height maps.
  * The generators are pure and run on a worker pool.
  * The front end turns their output into three.js textures and caches them in IndexedDB.
  * `noise.js` holds the shared hash and noise functions.
* `birds.js`: barn swallows that dart across the street, with flap-and-glide wings.
* `cinema.js`: plays the pre-rendered loops through the canvas.
  * Cover-fit, so the picture always fills the screen.
  * Frame-accurate time from `requestVideoFrameCallback`.
  * The same grain and dither as the live grade.
* `ui.js`: the intro card, the auto-hiding glass control bar (desktop and touch), the info panel and the
  recording overlay.
* `materials.js`: shader patches.
  * Two-cascade sun shadows: a tight 2048² map that tracks the pelican, plus a wide 2048² street map, both
    with 10- and 8-tap Vogel PCF.
  * Thin-surface translucency for the bill, pouch, leaves, petals and awnings.
  * A hero rim light.
* `post.js`: the post pipeline.
  * Depth-texture circular-bokeh DOF using scatter-as-gather with tile-max CoC and a CoC-aware bilateral
    upsample, so there are no halos.
  * HDR bloom pyramid and sub-frame accumulation.
  * ACES filmic tone mapping, a warm split-tone grade, vignette and deterministic film grain.
* `env.js`: the procedural sky dome, PMREM image-based lighting, and the sun and hemisphere lights.
* `audio.js`: cobble rumble, freewheel ticks, birdsong, breeze and the two bell dings, synthesised sample by
  sample into a seamless 12 s stereo loop.
* `recorder.js`: the frame-locked WebCodecs recorder and the ISO-BMFF (MP4) muxer.
