import type { Clip, Project } from './model'
import { clamp, value } from './motion'
import type { Layer, Plane } from './shared'
import { keepSubject, type Region } from './subject'
import type { Kind } from './ai.worker'
let worker: Worker | undefined,
  seq = 0
const waits = new Map<number, { ok: (p: Plane) => void; fail: (e: Error) => void }>()
function infer(kind: Kind, image: ImageBitmap) {
  if (!worker) {
    worker = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, plane, error } }) => {
      const w = waits.get(id)
      waits.delete(id)
      if (error) w?.fail(Error(error))
      else w?.ok(plane)
    }
    worker.onerror = (e) => {
      for (const w of waits.values()) w.fail(Error(e.message || 'The AI worker stopped.'))
      waits.clear()
      worker?.terminate()
      worker = undefined
    }
  }
  return new Promise<Plane>((ok, fail) => {
    const id = ++seq
    waits.set(id, { ok, fail })
    worker!.postMessage({ id, kind, image, base: document.baseURI }, [image])
  })
}
const maxBytes = 260 * 1024 ** 2
const cache = new Map<string, Plane>(),
  pending = new Map<string, Promise<Plane>>()
let bytes = 0
function keep(key: string, plane: Plane) {
  const old = cache.get(key)
  if (old) bytes -= old.data.length
  cache.delete(key)
  cache.set(key, plane)
  bytes += plane.data.length
  for (const [k, p] of cache) {
    if (bytes <= maxBytes) break
    cache.delete(k)
    bytes -= p.data.length
  }
}
export function forgetAI() {
  cache.clear()
  bytes = 0
}
const fxMask = (c: Clip) =>
  c.effects?.some((x) => x.mask === 'Subject' || x.mask === 'Background') ?? false
export const needsSubject = (c: Clip) =>
  !c.title && (c.rig?.ai === 'Subject' || c.rig?.ai === 'Background' || fxMask(c))
export const needsDepth = (c: Clip) =>
  !c.title && ['Depth', 'Focus', 'Parallax'].includes(c.rig?.ai ?? '')
export const needsAI = (c: Clip) => needsSubject(c) || needsDepth(c)
/** Number of the source image on screen, so repeated frames share one result. */
export function sourceImage(c: Clip, p: Project, f: number) {
  const m = p.media.find((m) => m.id === c.media)
  if (!m || m.kind === 'image') return 0
  const src = clamp(value(c, 'source', f), 0, m.frames - 1),
    step = c.rig?.step ?? 1
  return Math.round(Math.floor(src / step + 0.001) * step)
}
const maskKind = (c: Clip): Kind => (c.rig?.quality === 'Detailed' ? 'detail' : 'people')
const keyOf = (c: Clip, kind: Kind, n: number) => c.media + '|' + kind + '|' + n
const pickKey = (c: Clip) => {
  const s = c.rig!.subject!
  return [c.media, maskKind(c), s.x.toFixed(3), s.y.toFixed(3), s.frame].join('|')
}
const followed = new Map<string, Map<number, Plane>>()
async function plane(c: Clip, kind: Kind, n: number, image: () => Promise<ImageBitmap>) {
  const key = keyOf(c, kind, n),
    hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  let job = pending.get(key)
  if (!job) {
    job = image()
      .then((img) => infer(kind, img))
      .then((p) => {
        keep(key, p)
        return p
      })
    pending.set(key, job)
    const clear = () => pending.delete(key)
    job.then(clear, clear)
  }
  return job
}
/** Closest finished result while playing. Waiting for the model would stop playback. */
function closest(c: Clip, kind: Kind, n: number) {
  for (let d = 0; d <= 45; d++)
    for (const k of d ? [n - d, n + d] : [n]) {
      const hit = cache.get(keyOf(c, kind, k))
      if (hit) return hit
    }
}
export async function attachAI(layer: Layer, p: Project, f: number, playing: boolean) {
  const c = layer.clip
  if (!layer.bitmap || !needsAI(c)) return layer
  const n = sourceImage(c, p, f),
    { bitmap } = layer
  const image = () => {
    const s = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height))
    return createImageBitmap(bitmap, {
      resizeWidth: Math.max(1, Math.round(bitmap.width * s)),
      resizeHeight: Math.max(1, Math.round(bitmap.height * s)),
      resizeQuality: 'medium',
    })
  }
  const get = async (kind: Kind) => {
    if (!playing) return plane(c, kind, n, image)
    const near = closest(c, kind, n)
    // Keep filling the cache while playing, one image at a time.
    if (!pending.size && !cache.has(keyOf(c, kind, n))) {
      const job = plane(c, kind, n, image)
      if (!near) return job
      job.catch(() => {})
      // The bitmap is transferred to the painter right after this call.
      await new Promise((ok) => setTimeout(ok, 0))
    }
    return near ?? (await plane(c, kind, n, image))
  }
  if (needsSubject(c)) {
    const mask = await get(maskKind(c))
    layer.subject = c.rig?.subject
      ? (followed.get(pickKey(c))?.get(n) ?? keepSubject(mask, c.rig.subject).mask)
      : mask
  }
  if (needsDepth(c)) layer.depth = await get('depth')
  return layer
}
export function readyShare(c: Clip, p: Project) {
  const all = new Set<number>()
  for (let f = c.start; f < c.start + c.length; f++) all.add(sourceImage(c, p, f))
  if (c.rig?.subject && needsSubject(c)) {
    const done = followed.get(pickKey(c))
    return [...all].filter((n) => done?.has(n)).length / all.size
  }
  const kinds: Kind[] = [
    ...(needsSubject(c) ? [maskKind(c)] : []),
    ...(needsDepth(c) ? (['depth'] as const) : []),
  ]
  let have = 0
  for (const n of all) if (kinds.every((k) => cache.has(keyOf(c, k, n)))) have++
  return have / all.size
}
/** Analyse the whole clip ahead of time and follow the picked subject in both directions. */
export async function prepareAI(
  c: Clip,
  p: Project,
  frames: (wanted: number[]) => AsyncGenerator<ImageBitmap>,
  signal: AbortSignal,
  progress: (share: number) => void,
) {
  const list: number[] = [],
    when = new Map<number, number>()
  for (let f = c.start; f < c.start + c.length; f++) {
    const n = sourceImage(c, p, f)
    if (!when.has(n)) {
      when.set(n, f)
      list.push(n)
    }
  }
  const kinds: Kind[] = [
    ...(needsSubject(c) ? [maskKind(c)] : []),
    ...(needsDepth(c) ? (['depth'] as const) : []),
  ]
  const masks = new Map<number, Plane>()
  let i = 0
  for await (const image of frames(list.map((n) => when.get(n)!))) {
    try {
      signal.throwIfAborted()
      const n = list[i]
      for (const kind of kinds) {
        const r = await plane(c, kind, n, () => createImageBitmap(image))
        if (kind !== 'depth') masks.set(n, r)
      }
    } finally {
      image.close()
    }
    progress(++i / list.length)
  }
  if (i < list.length) throw Error('Could not read every frame of this clip.')
  const pick = c.rig?.subject
  if (!pick || !needsSubject(c)) return
  const order = [...list].sort((a, b) => a - b)
  let from = 0
  for (let k = 0; k < order.length; k++)
    if (Math.abs(order[k] - pick.frame) < Math.abs(order[from] - pick.frame)) from = k
  const done = new Map<number, Plane>()
  for (const dir of [1, -1]) {
    let prev: Region | undefined
    for (let k = from; k >= 0 && k < order.length; k += dir) {
      const r = keepSubject(masks.get(order[k])!, pick, prev)
      prev = r.region
      done.set(order[k], r.mask)
    }
  }
  followed.set(pickKey(c), done)
  for (const k of [...followed.keys()].slice(0, -6)) followed.delete(k)
}
