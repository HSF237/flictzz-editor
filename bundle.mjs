import { build } from 'esbuild'
await build({
  entryPoints: ['src/main.ts', 'src/preload.ts', 'src/io.ts'],
  platform: 'node',
  target: 'node22',
  bundle: true,
  external: [
    '@fugood/whisper.node',
    'onnxruntime-node',
    '@techstark/opencv-js',
    'electron',
    'ffmpeg-static',
    '@ffprobe-installer/ffprobe',
  ],
  outdir: 'build',
  outExtension: { '.js': '.cjs' },
})
