import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import { cached, cvLib } from './flow'
import { proxies, ready } from './media'
import { envelope } from './sound'
import { atomic, exists, json } from './storage'
import type { Asset, Analysis, Picture } from './shared'
import type { Shot, Compare, PathSample } from './reference'
export async function comparePicture(root: string, p: Picture, ref?: Compare) {
  if (!ref || ref.mode === 'Off' || p.frame === undefined || p.frame >= ref.asset.info.frames) return p
  const bytes = await readFile(cached(root, ref.asset, p.frame))
  return { ...p, comparison: { bytes, mode: ref.mode } }
}
async function frame(root: string, a: Asset, i: number) {
  return PNG.sync.read(await readFile(cached(root, a, a.info.kind === 'image' ? 0 : i)))
}
// Per-frame thumbnails plus temporal differences. Store the prior sample with each checkpoint.
function sample(p: PNG) {
  const data: number[] = [],
    rows = [0, 0, 0]
  let brightness = 0
  for (let y = 0; y < 27; y++) {
    let last = 0
    for (let x = 0; x < 48; x++) {
      const i =
        (Math.floor(((y + 0.5) * p.height) / 27) * p.width + Math.floor(((x + 0.5) * p.width) / 48)) * 4
      const v = p.data[i] * 0.3 + p.data[i + 1] * 0.59 + p.data[i + 2] * 0.11
      if (x && Math.abs(v - last) > 115) rows[Math.floor(y / 9)]++
      last = v
      brightness += v
      data.push(p.data[i], p.data[i + 1], p.data[i + 2])
    }
  }
  const high = Math.max(...rows)
  return {
    data,
    brightness: brightness / 1296,
    textBand: high < 12 ? undefined : (['top', 'center', 'bottom'] as const)[rows.indexOf(high)],
  }
}
function delta(a: number[], b: number[]) {
  let total = 0
  for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i])
  return total / (255 * a.length)
}
export async function study(
  root: string,
  id: string,
  task: Analysis,
  progress: (x: number) => Promise<void>,
  signal: AbortSignal,
) {
  const a = task.asset,
    total = a.info.frames,
    path = join(root, 'analysis', id + '.json')
  const save = async (state: object, v: number) => {
    await atomic(path, state)
    await progress(v)
  }
  if (task.action === 'study') {
    if (!(await ready(root, a))) await proxies(root, a, (n) => progress(n * 0.5), signal)
    const state: {
      next: number
      rows: Shot[]
      prev?: number[]
      luma: number[]
      grid?: import('./motion').Grid
    } = (await exists(path)) ? await json(path) : { next: 0, rows: [], luma: [] }
    for (let i = state.next; i < total; i++) {
      signal.throwIfAborted()
      const s = sample(await frame(root, a, i))
      if (!state.prev || delta(s.data, state.prev) > 0.19)
        state.rows.push({ start: i, length: 0, fade: false })
      const shot = state.rows.at(-1)!
      shot.length++
      shot.textBand ??= s.textBand
      state.luma.push(s.brightness)
      if (state.luma.length > 7) state.luma.shift()
      const trend = state.luma.slice(1).map((v, k) => v - state.luma[k])
      if (trend.length === 6 && (trend.every((v) => v > 2) || trend.every((v) => v < -2)))
        shot.fade = true
      state.prev = s.data
      state.next = i + 1
      if (i % 60 === 0) await save(state, 0.5 + (0.5 * i) / total)
    }
    if (a.info.audio) state.grid = (await envelope(root, a)).grid
    await save(state, 1)
    return
  }
  const start = task.frame ?? 0
  if (task.action === 'search') {
    const ref = sample(await frame(root, a, start)).data,
      items = task.candidates!
    const state: {
      next: number
      rows: any[]
      frame: number
      best?: { frame: number; confidence: number }
    } = (await exists(path)) ? await json(path) : { next: 0, rows: [], frame: 0 }
    for (let n = state.next; n < items.length; n++) {
      const m = items[n],
        count = m.info.kind === 'image' ? 1 : m.info.frames
      for (let i = state.frame; i < count; i++) {
        signal.throwIfAborted()
        const confidence = 1 - delta(ref, sample(await frame(root, m, i)).data)
        if (!state.best || confidence > state.best.confidence) state.best = { frame: i, confidence }
        state.frame = i + 1
        if (i % 60 === 0) await save(state, (n + i / count) / items.length)
      }
      state.rows.push({ ...state.best, id: m.info.id, name: m.info.name })
      state.next = n + 1
      state.frame = 0
      delete state.best
      await save(state, (n + 1) / items.length)
    }
    state.rows.sort((x, y) => y.confidence - x.confidence)
    await save(state, 1)
    return
  }
  const { cv } = await cvLib(),
    stop = Math.min(task.stop ?? total, total)
  const state: { next: number; rows: PathSample[] } = (await exists(path))
    ? await json(path)
    : { next: start, rows: [] }
  let last = state.rows.at(-1) ?? { frame: start, x: 0, y: 0, rotation: 0, scale: 1, confidence: 1 }
  let prev: InstanceType<typeof cv.Mat> | undefined
  try {
    for (let i = Math.max(start, state.next - 1); i < stop; i++) {
      signal.throwIfAborted()
      const p = await frame(root, a, i),
        w = p.width,
        h = p.height
      const gray = new cv.Mat(),
        src = cv.matFromArray(h, w, cv.CV_8UC4, p.data)
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)
      src.delete()
      if (i < state.next) {
        prev = gray
        continue
      }
      if (prev) {
        const before = new cv.Mat(),
          after = new cv.Mat(),
          ok = new cv.Mat(),
          err = new cv.Mat()
        try {
          cv.goodFeaturesToTrack(prev, before, 100, 0.02, 5)
          const pairs: number[][] = []
          if (before.rows >= 3) {
            cv.calcOpticalFlowPyrLK(prev, gray, before, after, ok, err)
            for (let j = 0; j < before.rows; j++)
              if (ok.data[j] && err.data32F[j] < 30)
                pairs.push([
                  before.data32F[j * 2] - w / 2,
                  before.data32F[j * 2 + 1] - h / 2,
                  after.data32F[j * 2] - w / 2,
                  after.data32F[j * 2 + 1] - h / 2,
                ])
          }
          const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0
          const angles: number[] = [],
            scales: number[] = []
          for (let j = 0; j < pairs.length; j++) {
            const [x, y, u, v] = pairs[j],
              [x2, y2, u2, v2] = pairs[(j + 1) % pairs.length]
            const dx = x - x2,
              dy = y - y2,
              du = u - u2,
              dv = v - v2
            if (Math.hypot(dx, dy) < 10) continue
            angles.push(Math.atan2(dx * dv - dy * du, dx * du + dy * dv))
            scales.push(Math.hypot(du, dv) / Math.hypot(dx, dy))
          }
          const k = median(scales) || 1,
            r = median(angles),
            cos = Math.cos(r) * k,
            sin = Math.sin(r) * k
          const tx = median(pairs.map(([x, y, u]) => u - cos * x + sin * y)),
            ty = median(pairs.map(([x, y, , v]) => v - sin * x - cos * y))
          last = {
            frame: i,
            x: (cos * last.x * w - sin * last.y * h + tx) / w,
            y: (sin * last.x * w + cos * last.y * h + ty) / h,
            rotation: last.rotation + (r * 180) / Math.PI,
            scale: last.scale * k,
            confidence: pairs.length / Math.max(before.rows, 1),
          }
        } finally {
          for (const m of [before, after, ok, err, prev]) m.delete()
        }
      }
      prev = gray
      state.rows.push(last)
      state.next = i + 1
      if (i % 15 === 0) await save(state, (i - start) / (stop - start))
    }
    await save(state, 1)
  } finally {
    prev?.delete()
  }
}
