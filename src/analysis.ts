import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { fps, place, fresh, type Project } from './model'
import { Pictures, ff } from './media'
import { exists, atomic, json } from './storage'
import type { Snapshot, Asset, Picture, Analysis } from './shared'
const run = promisify(execFile)
const probe: string = require('@ffprobe-installer/ffprobe').path
const glyphs = [
  '111101101101111',
  '010110010010111',
  '111001111100111',
  '111001111001111',
  '101101111001001',
  '111100111001111',
  '111100111101111',
  '111001010010010',
  '111101111101111',
  '111101111001111',
]
function label(image: PNG, x: number, y: number, frame: number) {
  const s = String(frame)
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < s.length * 8 + 6; i++) {
      const at = ((j + y) * image.width + x + i) * 4
      const n = Math.floor((i - 3) / 8),
        col = Math.floor(((i - 3) % 8) / 2),
        row = Math.floor((j - 3) / 2)
      const v =
        n >= 0 &&
        n < s.length &&
        col < 3 &&
        row >= 0 &&
        row < 5 &&
        glyphs[Number(s[n])][row * 3 + col] === '1'
          ? 255
          : 12
      image.data.fill(v, at, at + 3)
      image.data[at + 3] = 255
    }
}
export function single(a: Asset): Snapshot {
  const m = a.info,
    w = m.width,
    h = m.height
  const p: Project = {
    ...fresh(),
    rate: a.rate,
    width: w,
    height: h,
    media: [m],
    clips: [place(m, 't0', 0)],
  }
  return { p, assets: { [m.id]: a } }
}
export async function sheet(
  root: string,
  snap: Snapshot,
  frames: number[],
  render: (pic: Picture) => Promise<Uint8Array>,
) {
  const decoder = new Pictures(),
    cols = Math.min(3, frames.length),
    scale = Math.min(1, (frames.length === 1 ? 1280 : 420) / Math.max(snap.p.width, snap.p.height))
  const w = Math.max(1, Math.round(snap.p.width * scale)),
    h = Math.max(1, Math.round(snap.p.height * scale))
  const cell = Math.max(w, 88),
    image = new PNG({ width: cell * cols, height: (h + 18) * Math.ceil(frames.length / cols) })
  image.data.fill(0)
  try {
    for (const [i, f] of frames.entries()) {
      const pixels = await render(await decoder.get(root, snap, f, 'full'))
      const x = (i % cols) * cell,
        y = Math.floor(i / cols) * (h + 18)
      const view = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength)
      for (let j = 0; j < h; j++)
        for (let k = 0; k < w; k++) {
          const src =
            ((snap.p.height - 1 - Math.floor((j * snap.p.height) / h)) * snap.p.width +
              Math.floor((k * snap.p.width) / w)) *
            4
          const dst = ((y + j) * image.width + x + k) * 4
          image.data.writeUInt32LE(view.getUint32(src, true), dst)
        }
      label(image, x, y + h + 1, f)
    }
    return PNG.sync.write(image).toString('base64')
  } finally {
    decoder.close()
  }
}
async function vision() {
  const lib = require('@techstark/opencv-js')
  if (!lib.Mat) await new Promise<void>((ok) => lib.then(() => ok()))
  return { cv: lib as typeof import('@techstark/opencv-js') }
}
async function signature(root: string, a: Asset, f: number) {
  const { cv } = await vision()
  const i = a.info.kind === 'image' ? 0 : f
  const img = PNG.sync.read(
    await readFile(join(root, 'cache', a.key, String(Math.floor(i / 120)), (i % 120) + '.png')),
  )
  const src = cv.matFromArray(img.height, img.width, cv.CV_8UC4, img.data),
    small = new cv.Mat()
  try {
    cv.resize(src, small, new cv.Size(24, 14), 0, 0, cv.INTER_AREA)
    return Array.from(small.data) as number[]
  } finally {
    src.delete()
    small.delete()
  }
}
function distance(a: number[], b: number[]) {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / (255 * a.length * 0.75)
}
export async function analyze(
  root: string,
  id: string,
  t: Analysis,
  progress: (n: number) => Promise<void>,
  signal: AbortSignal,
) {
  const path = join(root, 'analysis', id + '.json'),
    a = t.asset,
    total = a.info.kind === 'image' ? 1 : a.info.frames
  const state: { next: number; prev?: number[]; rows: unknown[] } = (await exists(path))
    ? await json(path)
    : { next: 0, rows: [] }
  const save = async () => {
    await atomic(path, state)
    await progress(state.next / total)
  }
  if (t.action === 'transcribe') {
    const { initWhisper } = require('@fugood/whisper.node') as typeof import('@fugood/whisper.node')
    const ctx = await initWhisper({ filePath: t.model!, useGpu: false }, 'default')
    try {
      const rate = fps(a.rate)
      while (state.next < total) {
        signal.throwIfAborted()
        const f = state.next,
          count = Math.min(total - f, Math.round(rate * 25))
        const { stdout } = await run(
          ff,
          [
            '-v',
            'error',
            '-nostdin',
            '-ss',
            String(f / rate),
            '-protocol_whitelist',
            'file,pipe',
            '-i',
            a.file,
            '-t',
            String(count / rate),
            '-ac',
            '1',
            '-ar',
            '16000',
            '-f',
            's16le',
            '-',
          ],
          { encoding: 'buffer', maxBuffer: 2_000_000, windowsHide: true, signal },
        )
        const task = ctx.transcribeData(stdout, {
          language: t.language,
          tokenTimestamps: true,
          includeTokens: true,
          maxThreads: 2,
          audioCtx: 'auto',
        })
        const cancel = () => void task.stop()
        signal.addEventListener('abort', cancel, { once: true })
        const result = await task.promise
        signal.removeEventListener('abort', cancel)
        signal.throwIfAborted()
        for (const r of result.segments) {
          const tokens = r.tokens?.length ? r.tokens : [r],
            words: { text: string; t0: number; t1: number }[] = []
          for (const token of tokens) {
            const last = words.at(-1)
            if (last && !/^\s/.test(token.text)) {
              last.text += token.text
              last.t1 = token.t1
            } else words.push({ text: token.text, t0: token.t0, t1: token.t1 })
          }
          for (const w of words)
            if (w.text.trim())
              state.rows.push({
                start: f + Math.round(((w.t0 < 0 ? r.t0 : w.t0) * rate) / 1000),
                end: Math.min(f + count, f + Math.round(((w.t1 < 0 ? r.t1 : w.t1) * rate) / 1000)),
                text: w.text.trim(),
              })
        }
        state.next += count
        await save()
      }
    } finally {
      await ctx.release()
    }
  } else {
    const ref = t.reference ? await signature(root, t.reference, t.frame ?? 0) : undefined
    let best: { frame: number; confidence: number } | undefined
    for (let i = state.next; i < total; i++) {
      signal.throwIfAborted()
      const sig = await signature(root, a, i)
      if (ref) {
        const confidence = Math.max(0, 1 - distance(ref, sig))
        if (!best || best.confidence < confidence) best = { frame: i, confidence }
        if ((i + 1) % 30 === 0 || i === total - 1) {
          state.rows.push(best)
          best = undefined
        }
      } else if (state.prev) {
        const score = distance(state.prev, sig)
        if (score >= (t.threshold ?? 0.23)) state.rows.push({ frame: i, score })
      }
      state.prev = sig
      state.next = i + 1
      if ((i + 1) % 120 === 0 || i === total - 1) await save()
    }
    if (ref) state.rows.sort((a: any, b: any) => b.confidence - a.confidence)
  }
  await save()
}
export async function checkOutput(file: string, expected: number) {
  const { stdout } = await run(
    probe,
    ['-v', 'error', '-show_streams', '-protocol_whitelist', 'file,pipe', '-of', 'json', file],
    { windowsHide: true },
  )
  const streams = JSON.parse(stdout).streams
  const video = streams.find((s: any) => s.codec_type === 'video')
  if (!video) throw Error('Choose an exported video.')
  return {
    frames: Number(video.nb_frames),
    seconds: Number(video.duration),
    expected,
    match: Number(video.nb_frames) === expected,
    rate: video.avg_frame_rate,
    width: video.width,
    height: video.height,
    codec: video.codec_name,
    audio: streams.some((s: any) => s.codec_type === 'audio'),
  }
}
export async function balance(root: string, a: Asset, b: Asset, f: number, g: number) {
  const mean = async (x: Asset, n: number) => {
    const sig = await signature(root, x, n),
      avg = [0, 0, 0]
    sig.forEach((v, i) => {
      if (i % 4 < 3) avg[i % 4] += v / (sig.length / 4)
    })
    return avg
  }
  const src = await mean(a, f),
    target = await mean(b, g)
  return src.map((x, i) => Math.min(4, Math.max(0.25, (target[i] + 6) / (x + 6))))
}
