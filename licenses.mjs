import { readFileSync, writeFileSync } from 'node:fs'
const lock = JSON.parse(readFileSync('package-lock.json'))
const deps = new Map()
for (const [key, p] of Object.entries(lock.packages))
  if (key) {
    const name = key.split('node_modules/').pop()
    let license = p.license
    if (name === 'parse-cache-control') license = 'BSD-3-Clause (checked package LICENSE)'
    if (!license) throw Error('Check ' + name)
    deps.set(name + '@' + p.version, license)
  }
const report =
  `# Third-party software

The table covers runtime, development, test and optional platform dependencies in the lockfile. IDs are from package metadata except where indicated. Rebuild with \`node licenses.mjs\` after changing the lockfile.

The optional per-user setup program is built with NSIS 3.11 from Debian. It uses the zlib compressor. The NSIS distribution includes components under several licenses. The Windows setup contains the project source and lockfile. The user's machine installs npm dependencies. See NSIS-NOTICES.txt for the build tool's copyright notices.

Electron contains Chromium, Node and third-party components. Retain the Electron distribution's LICENSE and LICENSES.chromium.html. Lucide includes icons derived from Feather under MIT alongside its ISC terms. See the package LICENSE.

FFmpeg and ffprobe run as separate programs. The installed Linux FFmpeg binary carries a GPLv3 notice. The Windows helper package for ffprobe declares GPL-3.0. The actual Windows binaries, build flags, notices, corresponding sources and redistribution requirements must be checked before publishing an installer. This source archive contains no binary distributions.

The optional [U²-Net small weights](https://github.com/xuebinqin/U-2-Net) by Qin et al. (Pattern Recognition 2020) use Apache-2.0. The [rembg ONNX conversion](https://huggingface.co/nfa04/u2netp-onnx) is selected locally. The supported SHA-256 is 309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8. ONNX Runtime uses the CPU provider.

The test-only [ggml-tiny.en.bin model](https://huggingface.co/ggerganov/whisper.cpp) is listed as MIT, SHA-256 921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f. The whisper.cpp binding is MIT. OpenCV 4.12 is Apache-2.0, with its npm wrapper listed below. The MCPB packaging CLI (@anthropic-ai/mcpb 2.1.2, MIT) is used for development only. The bundled extension contains this project's own Node bridge and manifest.

The 14 self-hosted Fontsource faces are distributed under OFL 1.1 or Apache 2.0. Full notices accompany each build in public/FONT-LICENSES.txt. No model or song is included. The browser sample uses original procedural artwork. The interface requests Segoe UI, Arial, Consolas, Liberation Mono and generic system fallbacks already installed by the OS. Test patterns, silence and a timing pulse are generated locally for verification only.

| Package and version | Declared licence |
| --- | --- |
` +
  [...deps]
    .sort()
    .map(([key, license]) => '| ' + key + ' | ' + license + ' |')
    .join('\n') +
  '\n'
writeFileSync('LICENSES.md', report)
