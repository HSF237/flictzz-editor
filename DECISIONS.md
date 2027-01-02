# Implementation notes

- Desktop stack. The main process owns project revisions. A Node worker handles FFmpeg, proxy checkpoints, audio mixing and export. Separate instances of the same WebGL2 worker run the same shader for preview and export. Export reads WebGL rows bottom-up and flips them once when feeding H.264.
- The project rate is a rational string. All clip intervals are half-open. Use 48 kHz integer sample boundaries calculated from absolute frames. Preview schedules buffers against the audio clock and drops to quarter resolution on slow draws. Full still uses original pixels.
- Normalize video with FFmpeg's timestamp-based fps filter, including phone rotation. Lossless PNG proxies trade disk space for direct random access and alpha. Each 120-frame piece is published only after verification. Current proxy generation decodes from the beginning up to the selected piece to preserve the timestamp grid. Long sources need optimization.
- Export snapshots do not follow later changes. A manifest and completed piece markers survive process loss. The final MP4 is published only after probing its frame count. Absolute paths in recovery and job metadata are local to the application profile. Portable .flz paths are relative to the project.
- Rendering uses CPU H.264 even if acceleration probes pass. No measurements are available from the target Windows PC.

## Review playback and the desktop renderer

Desktop preview and export still use the same WebGL worker code. Draft is an explicit playback-only bypass of the grade, effect stack and transitions. Stopping restores them. The Vercel review build does not export video. It can present ordinary 2D cuts from browser decoders directly, with a short-lived scaled canvas for shared frames, and sends advanced shots to the WebGL worker as transferable bitmaps. Canvas saturation during playback uses browser luminance coefficients. Pause to check final colours. Measurements, display settings and the remaining gaps against the desktop target are in STATUS.md.

A bounded import pool limits concurrent decoders and reuses idle audio analysis workers. Audio is the playback clock. A late callback skips already elapsed samples instead of throwing and leaving the transport stuck. Minor drift is corrected by briefly adjusting video rate. Seeking while stopped still requests the target timestamp.
