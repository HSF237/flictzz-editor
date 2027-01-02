# Flictzz Editor

A local Windows desktop editor built with Electron, strict TypeScript, React and Vite. This development build includes keyframe animation, speed ramps, beat grids, audio processing and live MCP editing. Check STATUS.md before using it for a project.

## Quick start

1. Extract the complete archive into a writable folder. Install Node.js 24 x64 with npm. On Windows, double-click **Start-Flictzz.cmd**. On first run npm downloads dependencies, including the platform binaries for Electron, FFmpeg and ffprobe. The editor processes footage locally.
2. Name the project, select square, portrait or landscape, and choose the frame rate **before importing**. Press Ctrl+Shift+S to save the .flz beside the footage. Keep both on the same drive.
3. Press Ctrl+I. Watch Jobs for proxy progress. Double-click a thumbnail to append or drag onto a track. Later video tracks composite above earlier ones. Eye toggles both picture and sound. Use the lock to protect a track.
4. Drag the ruler to scrub, or enter a frame number. Space plays and pauses. Left and Right step one frame. Use **Full still** for original-resolution inspection. Playback uses proxies and follows the audio clock.
5. Select a clip, hold Shift to add more, drag to move and pull an edge to trim. S splits, M marks, N toggles snapping, Alt temporarily bypasses snapping, Shift+Delete closes a gap on the affected track. Ctrl+Z undoes. Ctrl+Shift+Z redoes.
6. Change position, scale, angle, opacity, gain or timing in Properties. Enter maths such as 100/2, drag a value, or double-click to reset. Press Ctrl+K to find actions and save panel sizes.
7. Ctrl+S saves. Ctrl+E exports an H.264 MP4 from a snapshot, with AAC if a clip has sound. Watch Jobs for results. Restart after an interruption to resume. Keep the original files unchanged. If a file moves, click Relink in the media bin. Ctrl+H opens recovery versions.

## Live agent editing

Use **AI** in the header. See [CONNECT.md](CONNECT.md) for the included Claude Desktop extension and one-line Codex setup. Folder and edit permissions are granted separately. Tests use two local SDK clients, without contacting a hosted AI service.

## Run from source

Use Node 24. Run `npm ci`, then `npm start`. A local graphical session supporting WebGL2 is required. Build with `npm run build`. The Electron bundle expects separate platform binaries in node_modules. No external server or account is needed.

## Verification

Run `npm test` for command, project, media and proxy tests. After building, run `npm run test:desktop` for generated-fixture tests in a graphical session. These use disposable app profiles under work/, intercept native file pickers and automate the actual Electron window. The timing test deliberately terminates its own Electron process. Never point RUN at a real directory. Review test screenshots in each work subdirectory.

See PLAN.md, STATUS.md, DECISIONS.md and LICENSES.md for scope, measurements, tradeoffs and dependencies.

## Browser preview

Run `npm run build:review` and serve `dist` over localhost or HTTPS. Vercel uses the same target. This preview uses the real command model, timeline, graph, playback clock and WebGL renderer. The 12-second After Hours sample is drawn in the browser. Select several videos, audio tracks and images together or drop them into the editor. Your first import replaces an untouched sample in one undoable step. Later groups append in selection order. Audio-only items go on their own track. Press Ctrl+Z to undo an entire batch. The Projects panel lists local edits. Use desktop for portable project files, unsupported codecs, full agent access and resumable exports.

**Export** (Ctrl+E) renders a movie locally. Select the first and last frames to include, choose full or half dimensions and check the audio setting. The editor offers MP4 with H.264 and AAC or WebM with VP9 and Opus when supported. The AAC fallback loads only if needed. A muted selection exports video only. The still image button (Ctrl+Shift+E) downloads the current preview as PNG. For video, Draft and preview resolution do not change the rendered effects or selected output size.

Keep the tab open until the download starts. Cancel stops the current export. Use **Download again** if a download is blocked. The browser limits in-memory exports to 256 MiB and checks estimated size up front. Larger edits may require smaller ranges, half size or desktop export. For repeatable browser checks, serve the review build at http://127.0.0.1:4677, then run `node test/review.mjs`, `node test/projects.mjs` and `node test/movie.mjs` separately in a graphical session.

Browser playback uses native decoders. H.264/AAC MP4 and VP9 WebM are good starting formats. Sound extraction depends on browser support. Files above 256 MiB and tracks exceeding a 384 MiB decoded audio budget may play silently. Look for the No audio label. The desktop version uses FFmpeg. No media is uploaded.

## Titles and looks

Select a clip and open **Type & captions → Add title layer**. Change the copy, select a font, choose Character, Word or Line, then select a movement. Duration and stagger are measured in frames. Keep connected scripts together with Word or Line. Open **Font studio** to draw letters, adjust weight with gap, round corners, slant and space the type. **Use typeface** embeds your font in the title. **Export OTF** saves it for other apps. The letters are a custom display alphabet with uppercase shapes, digits and four punctuation marks.

In **Effects & colour**, build a stack from top to bottom. Set a key, move the playhead and adjust amount to animate. Save a stack in the project for other clips. Match colour uses a shot's first source frame. On desktop, choose a local GGML Whisper model and transcribe a clip. Place the words on a new track, then click a word to edit it. Check timing and spelling before export.

## Cutout and tracking

On desktop, download the 4.6 MB [U²-Net small ONNX weights](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx) once. Choose U2NetP in **Cutout & tracking**, then Build matte and Apply matte. Only the verified file is accepted. Keep the cached files in place. Rebuild on a new machine. Select **Text behind subject** to put an editable title between the original and a muted foreground copy.

The drawing pad shows the source thumbnail. Use Box or Ellipse with opposite corners, Pen for a polygon, or Keep and Erase for a frame-local correction. Set masks at two frames with matching shapes and point counts for interpolation. For a shot starting at source frame zero, select a high-contrast point or four corners clockwise from top left, start tracking, then select an aligned overlay and attach the completed track. Inspect for drift. For a planar fit use a background layer that fills the project. The surface pin overrides the overlay transform.

### Study a reference on desktop

Expand Reference study and load a finished edit. Select a shot to jump, copy timing slots or search already imported clips. Select a target clip, measure the move of the reference shot and apply the motion. Compare using Split, Side by side or Difference. The reference uses the project frame rate and is excluded from exports. Reopen the reference each session. Review suggested cuts, text bands and motion by eye.

### Faster playback

The viewer shows canvas updates in the trailing second. For complex edits select **Draft · skip FX** in the quality menu. During playback it uses quarter size and bypasses the effect stack, grade and transition. Pausing restores the half-size view with effects. Select **Full still** to inspect the best available frame. The desktop exporter always uses the project resolution. Draft keeps titles, masks and timing changes.

In the browser the first import replaces the untouched sample. A counter shows import progress. Codecs and the memory available to decode audio still matter. Wait for the saved indicator before closing. Reloading the same tab restores the saved cut. In another session open Projects (Ctrl+O). Ctrl+S saves now. Ctrl+Shift+S opens the copy controls. Independent copies share imported media on disk. A conflict from another tab requires saving a copy to retain both cuts. Reopening starts a fresh undo history and disconnects a paired agent.

Browser projects use IndexedDB in this browser profile on this site. Storage limits, browser cleanup, private browsing and clearing site data can remove them. Keep your original files. Check the save indicator for errors. Undo history and custom font files are not part of the project archive.

### Branding and verification

Use **Brand kit** to save a logo reference, font, two colours, signature and end-card copy with the project. **Suggest corner** compares the contrast and brightness in four areas of the current viewer image. Check the choice against the entire shot. Add a logo or signature on its own track and adjust the blend, position or opacity in Properties. **Append end card** adds two seconds. Each addition is undoable.

Open **Jobs** with Ctrl+J after a desktop export and expand **Quality check**. Select a flag to jump into the current timeline. The check uses the export snapshot. If you edited while exporting, those frame numbers may have moved. For reproducible test conditions and limitations see STATUS.md.

### Windows setup

See [QUICKSTART.md](QUICKSTART.md) for the one-page guide. Build the per-user development installer from the repository root using NSIS 3.11. Create a release directory, then run `makensis setup.nsi`. It packages source and the dependency lock. On the PC it installs the locked packages and creates a Start menu shortcut after building successfully. It does not bundle model weights. To remove the install, close the editor and remove its shortcut and installation folder after checking for your own files. The separate project files and recovery data remain.

## Sound studio

Choose **Sound** or press **Shift+A**. Mixer changes affect playback and export. Automation replaces the selected parameter curve with your stroke. In the browser, select a source in Voice & EQ, audition an effect and add it to a new track. The original clip stays on the timeline with its gain set to zero unless you choose to keep it audible. Library and Sound design insert generated sounds at the playhead. Foley estimates cues from motion and cuts. Use clips of 90 seconds or less for processing.

## Working in the viewer

Select a visual clip and position the playhead inside it. Click **Wire** or expand **Wireframe & camera**. Drag corners to scale, side handles to stretch and the white handle to rotate. Choose Path and click at different frames to record movement. Edit Bézier handles in Motion & graph. Mesh and Puppet store deformation at the current frame. Hide guides to inspect the rendered picture.

In **Zoom & transitions**, choose the start or end of a clip, adjust strength, duration, twist, distortion and motion blur, then save a named move. Under **Shake, particles & light**, try a recoil or a subtle handheld move. Expressions such as `18 * sin(t / 12)` add to the selected channel. The variable t counts local frames.

## Templates and your own pack

Open **Motion**, **Effects** or **Text** on the left and hover a card to see it on the selected clip. Click to apply, then change it on the right. Under **Sounds**, add a ZIP of sounds and fonts. It is sorted automatically and stays in this browser.

Click a layer in the viewer to move it, drag a corner to scale and use the top handle to rotate. Double-click text to edit it. V selects, T adds text, arrow keys nudge.
