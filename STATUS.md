# Flictzz Editor status

## Milestone 1 · Foundation

Implemented in the source tree. Linux desktop build and tests pass. Windows hardware acceptance is still open.

- Strict TypeScript, Electron, React, Vite, WebGL2 and separate FFmpeg/ffprobe programs. Media inspection, proxy generation, audio mixing, decoding and export use background workers. The same compositor runs preview and export.
- Version 1 .flz files, relative paths, relink, recovery journal and 30-second autosave with 20 retained versions. Atomic batches, revision checks, shared history, undo and redo.
- Canvas timeline with add, move, trim, split, select, remove, ripple delete, markers, snap and track locks. Transform, volume, replacement and timing fields. Audio-clock playback, full still and two proxy sizes.
- H.264 MP4 snapshots with incremental 120-frame checkpoints, AAC for clips with sound, and a frame count check. Jobs show progress and support cancellation and retry.

### Verification on the Linux workspace

Test media was generated locally. Electron ran in a virtual display with software WebGL2. The native file picker was replaced by an automated path selection in the tests.

| Check | Observed result |
| --- | --- |
| Strict build and five automated unit/media checks | Passed |
| 200 randomized property edits followed by 200 undos and redos | Original project and edited project recovered exactly |
| Rotated, odd-size, silent VFR video, image and mono audio | Imported. Interrupted proxy reused its completed piece |
| 50 independent imports including 3840 × 2160 | Passed. Node test process RSS increased 4.0 MiB in the milestone 2 test run. This is a bounded check, not a leak proof |
| 1080 × 1080 full preview against decoded MP4 | SSIM 0.983207 at frame 1. 60 frames in file |
| First white frame at 24000/1001, 25, 30 and 60 fps | Exactly 1348 in four decoded 128 × 72 fixtures. The 60 fps fixture used variable input timestamps |
| SIGKILL while exporting and automatic restart | Reopened Electron and resumed the 60 fps export. 2232 frames, 37.200 s audio and video. Test pulse at sample 1780000 had zero samples of offset |
| Desktop interaction | Tested mouse drag, trim, move, split, undo, maths, playback, save, reopen, missing-file relink, layouts, history, job list, system and command search. Reviewed screenshots |

### Known limits

- No target Windows PC, real phone footage or GT 710 benchmark. The app probes CPU, RAM, CUDA, hardware H.264 and WebGPU at launch. It exports with libx264. Target frame rate, total memory and latency remain unverified.
- Twelve isolated half-proxy seeks on the software renderer took 72–1144 ms from request through WebGL presentation (median 273 ms, 320 × 180 source on a 1920 × 1080 canvas). The 100 ms target was missed here.
- The timing tests use small generated clips. Fidelity was measured on one full-size frame. The proxy read microbenchmark excludes IPC, decoding and drawing. Long runs and unusual codecs still need testing.
- Proxies are lossless PNG sequences and can consume considerable disk space. Rebuilding later pieces re-decodes earlier timestamps. Full still seeks are slower than proxy seeks. Keep all inputs unchanged during an export. No proxy cache eviction UI yet.
- Project paths require media on the same drive. Rate locks after import. The timeline has basic cross-media tracks. Advanced edit modes, nesting and custom shortcuts remain open. See milestone 4 for type and effects. CTRL+K lists current actions.
- The development installer is unsigned. Windows installation is unverified.

## Milestone 2 · MCP

- Implemented 32 tools across Project, Media, Timeline, See and Export. Local HTTP listener with random per-client tokens, a Node stdio bridge, folder allowlist, edit grants, authenticated ping and built-in guide. The Claude extension passed manifest validation and archive inspection.
- Two local clients using the official MCP SDK connected over stdio. The generated test edit exported 300 frames at 30 fps, exactly 10 seconds. Tool outputs included real numbered PNG frames and contact sheets. Tests rejected a bad token, an invalid schema, a stale revision, a locked track, an escaping link, an unapproved path and an ungranted edit. One of two competing edits succeeded and the stale edit was rejected. The rerun also tested an actual job cancellation and whole-session undo and redo.
- The OpenCV proxy comparison detected the generated cut at frame 15 and ranked the identical test scene at 1.0. The local whisper.cpp CPU model loaded and produced no segments for silence. Speech recognition accuracy still needs a spoken sample.
- Only SDK clients were run here. The Claude Desktop and Codex apps have not been installed or tested on Windows. The loopback endpoint is for the supplied stdio bridge. Connect through the bridge. See CONNECT.md.
- Current scene search compares downsampled colour layouts. Scores are similarities, not calibrated probabilities. A range preview is a storyboard. Export check covers stream metadata and frame count. Detailed quality checks belong to milestone 7.
- Checkpoints and job result lookup are session-local. Session undo groups the most recent consecutive edits by the same bridge session. New project creation through MCP requires an empty editor. Save the open project and choose New first. Long analysis tasks checkpoint locally.

## Milestone 3 · Motion and sound

- Added a draggable Bézier graph, saved curves, seven motion presets, perspective, movement blur, camera controls, animated source time, reverse, freeze and an optional resumable OpenCV midpoint cache.
- Added waveform, grid, hits, drop estimate, nudge, subdivisions and cuts from the bin. Gain curves, fades, EQ, compressor, limiter, reverb, granular pitch preservation and ducking run locally.
- Electron exercised the graph, a preset, half beats and optical flow. The 10-second 120 BPM PCM test measured zero frames of maximum error on 20 onsets. A separate AAC test found frames 0, 30, 60 and 90. The 42-tool MCP run exercised all ten additions, including dry runs, and rendered 300 frames.
- The timing test uses a pulse train, not a music library. Variable tempos, pitch quality and drop selection still need listening tests. The flow cache uses proxy-size midpoints. Large speed changes can be slow or produce artifacts. Cut to beat uses imported visual items in bin order. Animation covers continuous clip and processing channels, not switches.

Milestones 4–7 follow. The public GitHub repository is HSF237/flictzz-editor. Local fixtures, models and user media are excluded.

## Browser review

The image-only Vite build exercised the shared UI, canvas, playback, split, undo, presets and PNG output in isolated Chromium without the desktop preload. The test intercepted the download link and checked its PNG payload. Native desktop services stay local.

## Milestone 4 · Looks and type

- 29 effect operations, including grading controls, 26 blends, nine edge transitions, amount keys, project stack presets, normalized 3D LUTs, mean RGB matching and an RGB histogram. This first version uses a midtone gamma control for curves and colour pickers for tonal ranges. Echo samples one prior frame. A clip currently has one transition edge.
- Editable titles have 14 self-hosted fonts plus system choices, file import, 8 styles, 13 animation modes, arc layout, stroke, dual fill, shadow, extrusion, texture and bevel. Arc layout uses a parabola. Font studio draws capitals, digits and four punctuation marks, and maps lowercase to capitals. Desktop exports and embeds an OpenType font.
- The desktop test validated 27,044 OTF bytes and placed 12 word clips from a 3.65-second English speech fixture. The local model is optional. Check generated boundaries and names before publishing. Font and animation coverage was sampled. Not every combination or writing system was tested.
- The 54-tool desktop run used separate Claude, Codex and Antigravity identities through local SDK clients. It exercised a real Antigravity-tagged edit, effects, presets and animated type, and completed a 300-frame export. The named client apps and the Windows extension installer remain unverified.
- Browser review now supports looks, type, font creation and an optional paired MCP bridge. The bridge exposes project_get and timeline_edit only and requires an active local Node process. A local Chromium test checked pairing, read-only rejection, a live edit and stale rejection. Production browser permissions vary. No user footage, pairing token or model was committed.

## Milestone 5 · Cutout and tracking

- Added CPU U²-Net segmentation with per-frame disk cache, frame-local keep/erase brushes, feathered pen and shape masks, green-key spill suppression, foreground/title layers, OpenCV point and four-corner flow, perspective pinning, light and motion response. Six MCP tools were added.
- Linux Electron test ran real U2NetP inference on a generated still, applied the matte, used a green screen and placed text behind a subject. Four corners followed a moving rectangle for 18 frames. The final top-left x measured 96.04 px against 96 expected. The test attached the result to another layer.
- Limits include a 320-square matte, manual model choice, the first-frame drawing thumbnail, one interpolated shape and per-frame brush corrections. Rebuild caches on another machine. Corners can drift with occlusion. Align the overlay start with the tracked in-point and use a project-filling background. Automatic light and blur are approximate. Extended footage, interrupted matte builds and Windows runtime behavior remain unverified.

## Web video

Multi-file selection and drop support, local browser decoders, shared waveform/beat analysis and audio processing, and automatic batch placement. Local Chromium imported MP4 with AAC, VP9 WebM, PNG and WAV together. The test checked non-silent PCM, playback, red frame 59 and blue frame 60, and undo of the entire batch. Browser codec availability varies. The 256 MiB per-file audio extraction limit and 384 MiB total PCM budget can result in silent video. This milestone initially supported in-memory editing and browser PNG downloads. See the later entries for browser persistence and movie output.

## Milestone 6 · Reference study

- Desktop reference analysis runs in the background. Copy cut timing as empty slots, use the audio grid, search the bin, apply estimated camera keys and compare frames. The reference lives outside the export snapshot. Five new MCP tools bring the desktop list to 65. The SDK test completed its 300-frame edit again.
- Generated 48-frame test with cuts at 18 and 30 detected both exactly. A blue shot matched at frame zero with 1.0 similarity. The test measured 18 camera samples and applied and undid them. A screenshot caught a WebGL copy format issue. After fixing it, pixel tests passed for side-by-side, split and difference. The decoded export stayed blue on all 48 frames with comparison enabled.
- Scene matching uses reduced RGB images. Fades, text regions and camera motion are estimates. Textureless scenes, motion of people and large changes can give false matches or drift. Numeric motion accuracy on real footage remains unverified. Reference sessions are temporary.

## Milestone 7 · Finishing tools and performance

Performance baseline in Chromium with software WebGL, three consecutive two-second 1080p30 MP4s and a 60 fps timeline. Import took 1.87 s, with 1.6 canvas presentations per second and a 1398 ms worst gap. This is a development host measurement.

### Initial playback update

- Web now uses direct 2D decoding for ordinary cuts, motion and titles, transferable bitmaps for other stacks, decoder reuse across copies of a shot, limited preloading and gentler clock correction. Imports have an ordered two-file pool, serial large-file handling and a worker for waveform analysis over three seconds. The normal PCM path avoids per-sample DSP. A late audio callback no longer stops playback. Draft bypasses expensive looks during playback only.
- Both apps move the playhead independently of the timeline artwork. The rate meter counts canvas updates over the last second, including repeated source frames. A Chromium test checked the colour change with Draft on and off during playback and on pause. Batch import with audio, both sides of a cut, undo, titles, PNG output and local agent pairing passed.
- Measurements below used the same Linux Electron test harness, software WebGL, GPU rasterization and display compositing disabled for **both** builds. The default virtual GPU sometimes scheduled only two animation callbacks per second at idle, so its 1.6 fps baseline above is separate. The test uses a 1280×720 60 fps project. The stacked case repeats the current shot twice as small overlays with an animated title, exposure and saturation. Adaptive preview dropped to quarter size.

| Test | Previous build | Playback update |
| --- | ---: | ---: |
| Three sequential 1080p30 clips | 3.9 fps | 29.9 fps |
| Median time to draw a frame | 201 ms | 17 ms |
| Longest gap in sequence | 530 ms | 125 ms |
| Stacked test | 1.1 fps | 10.7 fps |
| Stacked test in Draft | — | 25.5 fps |
| Three-file import | 506 ms | 834 ms |

These are single runs, sensitive to load. File loading itself was slower in this run. CPU-heavy effects, unusual codecs, long GOPs, speed ramps, high-res clips and several independent sources can still stutter. Moving saturation is approximate. Pause for the full shader. No claim of 30 fps sustained at half resolution or measurements on the Windows GT 710. The browser keeps imported sources for undo until reload.

### Earlier browser playback measurements · 2 January 2027

Reuse the scaled preview when the decoder has not produced a new image, with a 40 ms time limit. Open the first decoder while reading its audio, keep it ready briefly for first paint and reuse waveform workers. Up to three small files load together. Batches with a file above 32 MiB use one at a time.

The table compares the earlier web import build against the updated browser build on this Linux host. Both used the same virtual display, SwiftShader and disabled GPU rasterization and display compositing. The old build values are single runs. New values are medians of three runs unless marked otherwise.

| Generated test | Earlier | Updated |
| --- | ---: | ---: |
| Three consecutive 1080p30 MP4 clips on a 60 fps timeline | 3.9 fps | 33.4 fps (29.7–35.4) |
| Typical time to draw one frame | 201 ms | 6.4 ms |
| Longest presentation gap on consecutive clips | 530 ms | 140 ms (112–408) |
| Three layers using the same shot, animated title, exposure and saturation | 1.1 fps | 31.1 fps (18.4–36.1) |
| Three short 1080p files loaded | 506 ms | 759 ms (439–808) |
| Twelve 5 s 720p files loaded, single runs | 2061 ms | 1872 ms |

The full twelve-clip batch retained its order, audio and waveforms. The smaller import was slower in the median run. The throughput figures count canvas presentations, including repeated frames. The three-layer test shares a decoder and does not establish performance with three different videos. The largest gap on any layered run was 1141 ms. The viewer dropped from half to quarter size. Stable 30 fps at half resolution, sub-100 ms scrubbing and the 3 GB memory goal on Windows remain unverified.

Reproduce with the review build served at 127.0.0.1 port 4677 and a graphical session. Run `node test/perf.mjs` with EXTRA set to `--disable-gpu-rasterization --disable-gpu-compositing`. Use FX=heavy for the layered case or BATCH=1 for the twelve-video test. The browser regression also checked frame 59 red and frame 60 blue, Draft bypass and restoration on pause, a preset, image output, multi-import, audio, undo and agent permissions.

### Finishing tools

- Added a project brand kit with colour and font choices, image logo, signature, corner suggestion, editable overlay and two-second end card. The corner suggestion samples brightness and contrast on the current viewer image. The mark uses ordinary layer opacity. No automated object avoidance or scene tracking is implied. The four starter effect stacks can be adjusted and saved. The browser test applied Black & white and checked neutral output pixels.
- Desktop Jobs now scans completed MP4s for duration, dimensions, frame count, visual cuts, alignment with the base track and beat grid, near-black frames, sustained repeats, missing source paths, estimated title margins, integrated loudness and sample peaks. Select a flag to jump to that frame. The MCP export check includes the report.
- Tested on a generated desktop sequence with an orange logo, a signature and an animated end card. The 90-frame file had a three-second duration. The scan detected the change at frame 12. Clicking that issue moved the viewer to frame 12. The scan read −22.5 LUFS integrated and −17.6 dBFS peak, matching the FFmpeg summary.
- The quality scan is advisory. It samples 48 × 27 RGB pixels per frame, reports up to 100 flags, estimates title widths and checks sample peaks across the whole file. It can flag artistic holds and intentional cuts. It does not measure true peak or locate clipped samples. Flags refer to the exported snapshot.
- Re-ran the timing test after adding the scan. The four cut positions remained 1348, including a variable-timestamp source at 60 fps. SIGKILL and restart produced all 2232 frames in 37.200 seconds with zero sample offset for the test pulse.
- The Windows installer was compiled with NSIS 3.11 on Linux and the packaged source was extracted and compared byte by byte. It is a per-user online development installer. Node 24 x64 with npm is required. It has no signature or bundled models. Actual installation, Windows driver compatibility and the GT 710 performance targets remain open.

### Browser project recovery

- Added local autosave, a searchable Projects panel, copy, delete and same-tab recovery. IndexedDB stores the cut and source records together, reuses stored media across copies, and rejects stale writes. Save errors stay visible. Reopening resets undo and requires a new agent pairing.
- Passed type checking, the browser build and the existing review suite. In test/projects.mjs, removed the original fixtures after importing, then recovered the split timeline, decoded video and image pixels, and mixed four seconds of audio after reload. A copy survived deletion of its original and a browser restart. A stale second tab preserved its edit as a separate copy.
- The browser can evict local data. Projects do not sync across devices and custom fonts still require local availability.

### Browser cut performance

- Built a per-revision playback index with binary search on each visible track. The next three video starts within 0.55 seconds can warm in advance, including a seek to the in point of a trimmed clip. Repeated clips sharing a clock still use one decoder. Save notifications no longer repaint the timeline.
- Seven unit tests passed. The new test compares indexed playback with a full scan across 505 frames with gaps, ties, muted tracks, stills and audio. In a synthetic 3,000-clip Node run, 2,400 layer and lookahead queries took 11 ms with the index and 3,994 ms with the previous scan. This isolates lookup cost.
- Browser review and project restart tests passed. Three two-second 1080p30 test clips took 1.02 s to import. The software-rendered Chromium run presented 38.4 canvas updates/s on the 60 fps timeline with adaptive quarter resolution. Median render cost was 3.5 ms and the worst gap was 171 ms. This is a single Linux run, includes repeated source frames and still shows stalls. Target laptop results remain unverified.

### Local browser movie export and batch verification · 2 January 2027

- Export renders the entire timeline or an inclusive first-to-last frame selection at the project rate. Full size and compatible half-size output use the WebGL worker, including effects when Draft preview is selected. A clip decoder advances through source timestamps and can fall back to browser seeking. The preview clock does not drive the encode.
- The dialog offers supported MP4 (H.264, optional AAC) and WebM (VP9, optional Opus) choices, an estimated size, progress, cancel and download again. The media toolkit and AAC fallback are loaded on demand. No video or audio is sent to a render service.
- Both builds, strict TypeScript and eight unit tests passed on Linux. The Chromium project and editing suites passed again. In test/movie.mjs the exported 320 × 180 MP4 contained exactly 30 frames from a selected range. The cut to a trimmed blue clip landed at frame 15. FFmpeg decoded stereo AAC at 48 kHz. The cue crossed threshold at sample 24,128, about 2.7 ms from target. The half-size silent MP4 retained the grayscale effect in Draft, with 60 frames. VP9 and Opus, cancel, keyboard commands and resuming playback also passed. The desktop smoke test produced 60 frames, with SSIM 0.983207 at frame 1.
- Ran test/perf.mjs with BATCH=50 using 49 copies of a five-second 720p30 clip and one five-second solid 4K30 clip. The 50 clips retained order, sound metadata and waveforms. Reload and seeking to the final 4K clip and back passed. The complete run took 7.93 s to import, 8.50 s including save, during a separate desktop export. The earlier idle run took 2.58 s to import, 2.75 s including save, and reached the 4K clip. Its test harness then waited for frame zero without first returning there. Fixed that test step for the complete run. These short generated fixtures do not establish long-session memory stability or real-world camera performance.
- Browser movie exports require supported codecs. Output is buffered in memory and limited to 256 MiB, with an early estimate. Keep the tab open. Browser exports lock edits while rendering and cannot resume after closing the tab. The desktop export queue remains separate.

### Open work

The seven milestone areas have development builds. Outstanding items include advanced timeline modes, nested sequences, dedicated adjustment and shape tracks, a complete shortcut editor, full-resolution Windows performance acceptance, transparent output and desktop range export, untouched audio passthrough, and broader parity between agents and the UI. The Vercel editor has browser-local project storage, PNG downloads and movie export. Desktop supports portable project files and resumable video exports. The named third-party clients and the Windows setup have not been run on a Windows PC.

## Studio expansion · 2 January 2027

### 1–20 · Sound

- Sound (Shift+A) opens the track mixer with gain, pan, reverb send and audio-only solo/mute, plus waveform automation for gain, pan, pitch, reverb and EQ. These edits use project commands for preview and export.
- The browser adds local processing, audition and WAV track creation. Voice processing uses RNNoise for speech, residual, denoising and dialogue leveling. Other tools include centre/side extraction, six voice colours, independent spectral pitch and envelope shifts, parametric EQ, three-band compression and spectrogram region removal.
- Added a procedural impact designer, bass sweeps, stereo orbit, Doppler, reverse reverb, stutter, delay throws and grain freeze. The library has 16 original synthesized sounds. Motion Foley uses a low-resolution motion and cut scan to place generated sounds. One undo removes the new track and restores the original mix.
- Limitations for 1, 12, 19 and 20. Speech extraction and mid/side separation are not full music stem separation. Spatialization uses stereo level, distance and timing cues. Foley is a movement heuristic with no semantic recognition. The library is synthetic. Clip processing is limited to 90 seconds per operation. The desktop UI exposes the mixer and automation only.
- 11 unit tests passed. A generated tone shifted one octave, spectral attenuation was verified, every synth produced bounded samples and track solo/pan/mute were tested. The Chromium test ran speech inference, displayed the spectrum, drew automation, mixed and undid an effect, and generated a cut cue. This verifies execution, not subjective speech quality.

### 23–25, 28 and 31–46 · Viewer and motion

- Wireframe & camera adds direct move, corner scale, independent stretch, rotation, XYZ controls, pivot, path recording, 2×2 to 5×5 deform grids and local animated pins. One drag creates one undo step. A null layer can drive multiple child positions, scales and rotations. The existing keyframe graph edits Bézier easing.
- Zoom & transitions adds smooth in/out, impact, infinite-style zoom, dolly and parallax lens moves, four whip directions and custom start/end moves with easing, distortion, twist and blur. Save a move locally and apply it across cuts. Shake, particles & light adds damped impulses, handheld shake, six procedural overlays and arithmetic motion expressions. The expression parser only accepts the listed functions, arithmetic and local frame t.
- 51, 57, 58, 60 foundations include a rectangular edge-fill eraser, turbulence, travelling shockwave and glow threshold, radius and tint. The existing colour fringe and RGB split controls remain in Effects & colour.
- 12 unit tests passed. Chromium exercised drag and undo, position keys, mesh deformation, zoom preset round-trip, particles, expressions and parent creation. The existing MP4/AAC and WebM/Opus export checks passed.
- The overlay is a flat guide. Perspective, warp and parented interactions can differ from the guide. Mesh and puppet use local radial deformations. Parenting is one level. The 3D camera uses perspective on planar layers. The dolly and infinite presets are stylized single-layer moves and require manual matching across clips. The edge fill works best on simple textures. Particle fields do not simulate collisions.

### 21, 22, 26, 27, 29, 30 and 47–60 · Roadmap completed

- Sound reactive measures bass, vocals, highs or level per frame and stores the result with the clip. It drives eleven properties and any effect amount. Velocity ramps write ordinary source keys from beats, hits and optional detected movement.
- Time & trails adds echo, ghosts, path copies, time displacement, optical flow motion blur and in-between frames. In a generated pan, frames made by optical flow measured 38.6 dB PSNR against the true 60 fps video. Repeated frames measured 25.5 dB. Smooth frames appear when paused and in exports, not during playback.
- AI cutout & depth runs three Apache-2.0 models in a browser worker (see public/models/README.md). It covers background removal, a detailed matte, one followed person, background replacement, portrait blur, depth blur and depth parallax. Following uses region overlap, so people who touch can merge. Fast mode can keep small background pieces. The desktop app keeps its own U2NetP matte, which these modes reuse. Depth modes are browser only.
- The node editor stores branches, merges, masks and sound links in the effect stack. Auto edit turns a brief into cuts, zooms and ramps with fixed rules. Agents get auto_edit in the browser, and auto_edit, velocity_apply and audio_react on desktop (68 tools).

### Interface and templates

- Layers can be selected, moved, scaled, rotated, stretched and nudged on the picture, with snapping. Text is typed in place. The library rail holds Media, Text, Motion, Effects and Sounds with rendered previews. Properties are grouped in tabs.
- 21 motion, 18 effect and 16 text templates. The microwave and reverse zooms, main shake, twitch, slow-mo and spin text follow the timing of the owner's After Effects presets, rebuilt with this editor's own effects. They approximate plug-in looks and are not identical.
- Packs (ZIP, audio, fonts) are stored in this browser only. No song, sound effect or third-party font from a pack is in this repository.

### Fixes

- Browser export could stop with "Failed to create video frame". It failed 3 of 3 runs on the previous commit on this host and passed after frames were copied through a readable canvas.

These checks ran on Linux with software WebGL. Windows, the GT 710 and real phone footage remain unverified.
