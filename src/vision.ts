import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { PNG } from 'pngjs'
import { cvLib, cached } from './flow'
import { atomic, exists, json } from './storage'
import type { Asset, Analysis } from './shared'
import type { Tracked, XY } from './cutout'
export const modelHash = '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8'
export async function matte(
  root: string,
  a: Asset,
  model: string,
  progress: (n: number) => Promise<void>,
  signal: AbortSignal,
) {
  const ort = require('onnxruntime-node') as typeof import('onnxruntime-node')
  const bytes = await readFile(model)
  if (createHash('sha256').update(bytes).digest('hex') !== modelHash)
    throw Error('Choose the supported U2NetP model. See README.md.')
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: ['cpu'],
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
  })
  const n = 320,
    total = a.info.kind === 'image' ? 1 : a.info.frames
  try {
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted()
      const path = cached(root, a, i) + '.matte'
      if (!(await exists(path))) {
        const png = PNG.sync.read(await readFile(cached(root, a, i))),
          buf = new Float32Array(n * n * 3)
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const at =
              4 * (Math.floor((y * png.height) / n) * png.width + Math.floor((x * png.width) / n))
            for (let k = 0; k < 3; k++)
              buf[k * n * n + y * n + x] =
                (png.data[at + k] / 255 - [0.485, 0.456, 0.406][k]) / [0.229, 0.224, 0.225][k]
          }
        const result = await session.run({
            [session.inputNames[0]]: new ort.Tensor('float32', buf, [1, 3, n, n]),
          }),
          data = result[session.outputNames[0]].data as Float32Array
        let lo = 1,
          hi = 0
        for (const v of data) {
          lo = Math.min(lo, v)
          hi = Math.max(hi, v)
        }
        const mask = new PNG({ width: n, height: n })
        for (let j = 0; j < n * n; j++) {
          const b = Math.round((255 * (data[j] - lo)) / Math.max(0.0001, hi - lo))
          mask.data.set([b, b, b, 255], j * 4)
        }
        for (const out of Object.values(result)) out.dispose()
        await writeFile(path + '.tmp', PNG.sync.write(mask))
        await rename(path + '.tmp', path)
      }
      await progress((i + 1) / total)
    }
  } finally {
    await session.release()
  }
}
export async function track(
  root: string,
  id: string,
  task: Analysis,
  progress: (n: number) => Promise<void>,
  signal: AbortSignal,
) {
  const { cv } = await cvLib(),
    a = task.asset,
    path = join(root, 'analysis', id + '.json'),
    total = a.info.frames
  const state: { rows: Tracked[]; next: number; key: string } = (await exists(path))
    ? await json(path)
    : { rows: [], next: task.frame ?? 0, key: a.key }
  let pts = state.rows.at(-1)?.points ?? task.points!,
    prev: InstanceType<typeof cv.Mat> | undefined
  try {
    for (let i = state.next - (state.rows.length ? 1 : 0); i < total; i++) {
      signal.throwIfAborted()
      const im = PNG.sync.read(await readFile(cached(root, a, i))),
        w = im.width,
        h = im.height
      const gray = new cv.Mat(),
        src = cv.matFromArray(h, w, cv.CV_8UC4, im.data)
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)
      src.delete()
      if (i < state.next) {
        prev = gray
        continue
      }
      let good = pts.length
      if (prev) {
        const before = cv.matFromArray(
            pts.length,
            1,
            cv.CV_32FC2,
            pts.flatMap(([x, y]) => [x * w, y * h]),
          ),
          after = new cv.Mat(),
          status = new cv.Mat(),
          err = new cv.Mat()
        try {
          cv.calcOpticalFlowPyrLK(prev, gray, before, after, status, err, new cv.Size(21, 21), 3)
          pts = pts.map((p, k): XY => {
            const x = after.data32F[k * 2] / w,
              y = after.data32F[k * 2 + 1] / h
            if (!status.data[k] || err.data32F[k] > 45 || x < 0 || x > 1 || y < 0 || y > 1) {
              good--
              return p
            }
            return [x, y]
          })
        } finally {
          for (const m of [before, after, status, err, prev]) m.delete()
        }
      }
      prev = gray
      const light =
        pts.reduce(
          (s, [x, y]) =>
            s + gray.data[Math.min(h - 1, Math.floor(y * h)) * w + Math.min(w - 1, Math.floor(x * w))],
          0,
        ) / pts.length
      state.rows.push({ frame: i, points: pts, light, confidence: good / pts.length })
      state.next = i + 1
      if (i % 10 === 0 || i === total - 1) {
        await atomic(path, state)
        await progress((i + 1) / total)
      }
    }
  } finally {
    prev?.delete()
  }
}
