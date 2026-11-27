# A Pelican Riding a Bicycle

A white pelican pedals a cherry-red step-through cruiser down a sunlit Mediterranean village street on a
morning bread run. It's a real-time Three.js short in a **single self-contained `index.html`**: Three.js r187
is bundled inline, and there are no external models, images, fonts or CDN calls. Every texture, mesh and
sound is generated procedurally from a seeded PRNG.

| File | What it is |
| --- | --- |
| `index.html` | The finished, self-contained player. Open it in any modern browser. |
| `pelican_bicycle_60fps_web.mp4` | The master render, re-encoded two-pass at 52 Mbit/s (78 MB) so it fits GitHub's 100 MB limit: 720 frames, 1920×1080, 60 fps, AAC soundscape, seamless 12 s loop. |
| `pelican_bicycle_60fps.mp4` | The full master: libx264 `-preset slow -crf 15`, about 140 MB. It is not committed because it exceeds GitHub's file-size limit. Regenerate it with `node render_video.mjs`. |
| `render_video.mjs` | Re-renders the master: headless Chromium → `window.renderAt(t)` → PNG frames → ffmpeg. Resumable. |
| `verify.mjs` | Renders the visual-verification views (hero, lamppost pass, head/grip close-up, feet/pedals, wide DOF…). |
| `build.mjs` | Bundles `src/` and Three.js into `index.html` (esbuild). |
| `src/` | Source modules (see below). |

## Player controls

* **Play / Pause** (Space). Pausing freezes time and unlocks **Free Orbit**: drag to orbit, scroll to zoom.
* Camera presets: **Side Track** · **3/4 Hero** · **Close-Up** · **Free Orbit** (keys 1–4).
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
* Every secondary motion — sway, steering, head glances, blinks, feather flutter, basket jostle and camera
  breathing — is a sum of integer harmonics of the 12 s period. Grain is seeded per frame modulo 720.
  Rendering t = 0 and t = 12 gives images within 1 LSB of each other (79 dB PSNR).

## Source map

* `pelican.js`: the bird. One continuous lofted surface runs from the tail through the torso and S-neck to
  the head, and it is rebuilt every frame from a torso transform and a stabilised head transform. Normals
  wrap with no seams. The module also covers:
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
* `textures.js`: procedural albedo, normal and roughness/height maps for every material.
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
* `audio.js`: cobble rumble, freewheel ticks, birdsong and breeze, synthesised sample by sample into a
  seamless 12 s stereo loop.
* `recorder.js`: the frame-locked WebCodecs recorder and the ISO-BMFF (MP4) muxer.
