import { join } from 'node:path'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { PNG } from 'pngjs'
import { exists } from './storage'
import type { Asset } from './shared'
export async function cvLib() {
  const cv = require('@techstark/opencv-js')
  if (!cv.Mat) await new Promise<void>((ok) => cv.then(() => ok()))
  return { cv: cv as typeof import('@techstark/opencv-js') }
}
export const cached = (root: string, a: Asset, i: number) =>
  join(root, 'cache', a.key, String(Math.floor(i / 120)), (i % 120) + '.png')
export async function optical(
  root: string,
  a: Asset,
  progress: (n: number) => Promise<void>,
  signal: AbortSignal,
) {
  const { cv } = await cvLib()
  for (let f = 0; f < a.info.frames - 1; f++) {
    signal.throwIfAborted()
    const path = cached(root, a, f) + '.flow'
    if (!(await exists(path))) {
      const frames = await Promise.all(
        [f, f + 1].map(async (n) => PNG.sync.read(await readFile(cached(root, a, n)))),
      )
      const [w, h] = [frames[0].width, frames[0].height],
        src = frames.map((p) => cv.matFromArray(h, w, cv.CV_8UC4, p.data)),
        grey = src.map(() => new cv.Mat()),
        flow = new cv.Mat()
      try {
        src.forEach((s, i) => cv.cvtColor(s, grey[i], cv.COLOR_RGBA2GRAY))
        cv.calcOpticalFlowFarneback(grey[0], grey[1], flow, 0.5, 3, 15, 3, 5, 1.2, 0)
        const output = new PNG({ width: w, height: h })
        for (let i = 0; i < w * h; i++) {
          const dx = flow.data32F[2 * i] / 2,
            dy = flow.data32F[2 * i + 1] / 2
          const idx = (d: number) =>
            4 *
            (Math.max(0, Math.min(h - 1, Math.round(Math.floor(i / w) + d * dy))) * w +
              Math.max(0, Math.min(w - 1, Math.round((i % w) + d * dx))))
          const l = idx(-1),
            r = idx(1)
          for (let k = 0; k < 4; k++)
            output.data[4 * i + k] = (frames[0].data[l + k] + frames[1].data[r + k]) >> 1
        }
        await writeFile(path + '.tmp', PNG.sync.write(output))
        await rename(path + '.tmp', path)
      } finally {
        for (const m of [...src, ...grey, flow]) m.delete()
      }
    }
    if (f % 5 === 0) await progress((f + 1) / a.info.frames)
  }
}
