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

Electron contains Chromium, Node and third-party components. Retain the Electron distribution's LICENSE and LICENSES.chromium.html. Lucide includes icons derived from Feather under MIT alongside its ISC terms. See the package LICENSE.

FFmpeg and ffprobe run as separate programs. The installed Linux FFmpeg binary carries a GPLv3 notice. The Windows helper package for ffprobe declares GPL-3.0. The actual Windows binaries, build flags, notices, corresponding sources and redistribution requirements must be checked before publishing an installer. This source archive contains no binary distributions.

No model, font, song, sample or other media is bundled. The interface requests Segoe UI, Arial, Consolas, Liberation Mono and generic system fallbacks already installed by the OS. Test patterns, silence and a timing pulse are generated locally for verification only.

| Package and version | Declared licence |
| --- | --- |
` +
  [...deps]
    .sort()
    .map(([key, license]) => '| ' + key + ' | ' + license + ' |')
    .join('\n') +
  '\n'
writeFileSync('LICENSES.md', report)
