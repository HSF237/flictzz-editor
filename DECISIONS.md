# Implementation notes

- No stack substitutions. The main process owns project revisions. A Node worker handles FFmpeg, proxy checkpoints, audio mixing and export. Separate instances of the same WebGL2 worker run the same shader for preview and export. Export reads WebGL rows bottom-up and flips them once when feeding H.264.
- The project rate is a rational string. All clip intervals are half-open. Use 48 kHz integer sample boundaries calculated from absolute frames. Preview schedules buffers against the audio clock and drops to quarter resolution on slow draws. Full still uses original pixels.
- Normalize video with FFmpeg's timestamp-based fps filter, including phone rotation. Lossless PNG proxies trade disk space for direct random access and alpha. Each 120-frame piece is published only after verification. Current proxy generation decodes from the beginning up to the selected piece to preserve the timestamp grid. Long sources need optimization.
- Export snapshots do not follow later changes. A manifest and completed piece markers survive process loss. The final MP4 is published only after probing its frame count. Absolute paths in recovery and job metadata are local to the application profile. Portable .flz paths are relative to the project.
- Rendering uses CPU H.264 even if acceleration probes pass. No measurements are available from the target Windows PC.
