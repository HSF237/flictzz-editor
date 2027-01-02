import type { Clip, Project } from './model'
import { fps } from './model'
import { clamp, value } from './motion'
import { sourceFile } from './webMedia'
import type { Layer } from './shared'
// Extra source images for echo, time displacement and optical flow.
export const needsPast = (c: Clip) =>
  !c.title &&
  ((c.rig?.echo ?? 0) > 0 ||
    (c.rig?.time ?? 0) > 0 ||
    !!c.rig?.react?.some((r) => r.target === 'echo' && r.amount > 0))
export const needsNext = (c: Clip) => !c.title && (!!c.smooth || (c.rig?.flow ?? 0) > 0)
const last = (c: Clip, p: Project) => (p.media.find((m) => m.id === c.media)?.frames ?? 1) - 1
/** Source positions in project frames for everything needed to draw frame f. */
export function plan(c: Clip, p: Project, f: number) {
  const max = last(c, p),
    step = c.rig?.step ?? 1,
    src = clamp(value(c, 'source', f), 0, max)
  const image = Math.floor(src / step + 0.001),
    now = needsNext(c) ? image * step : src
  // Blur needs the direction of time in the edit, also for reversed clips.
  return {
    now,
    next: Math.min(max, (image + 1) * step),
    t: clamp(src / step - image, 0, 1),
    past: Array.from({ length: 5 }, (_, i) =>
      clamp(value(c, 'source', Math.max(c.start, f - (i + 1) * (c.rig?.delay ?? 3))), 0, max),
    ),
  }
}
export const seconds = (c: Clip, p: Project, src: number) =>
  (src + (needsNext(c) ? 0.3 * (c.rig?.step ?? 1) : 0.15)) / fps(p.rate)

type Reader = { video: HTMLVideoElement; queue: Promise<unknown>; used: number; url: string }
const readers = new Map<string, Reader>()
function event(v: HTMLVideoElement, name: string) {
  return new Promise<void>((ok, fail) => {
    const done = (good: boolean) => () => {
      clearTimeout(timer)
      v.removeEventListener(name, yes)
      v.removeEventListener('error', no)
      if (good) ok()
      else fail(Error('This browser could not read a source frame.'))
    }
    const yes = done(true),
      no = done(false),
      timer = setTimeout(no, 12000)
    v.addEventListener(name, yes)
    v.addEventListener('error', no)
  })
}
function drop(id: string) {
  const r = readers.get(id)
  if (!r) return
  readers.delete(id)
  r.video.removeAttribute('src')
  r.video.load()
  URL.revokeObjectURL(r.url)
}
/** Draw one exact source moment. Requests for one file wait for each other. */
function grab<T>(id: string, time: number, draw: (v: HTMLVideoElement) => T | Promise<T>) {
  let r = readers.get(id)
  if (!r) {
    for (const [k] of [...readers].sort((a, b) => a[1].used - b[1].used).slice(0, -3)) drop(k)
    const video = document.createElement('video'),
      url = URL.createObjectURL(sourceFile(id)!)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const ready = event(video, 'loadeddata')
    video.src = url
    r = { video, queue: ready, used: 0, url }
    readers.set(id, r)
    ready.catch(() => drop(id))
  }
  r.used = performance.now()
  const { video } = r
  const job = r.queue.then(async () => {
    const t = clamp(time, 0, Math.max(0, video.duration - 0.001))
    if (Math.abs(video.currentTime - t) > 0.0005) {
      const done = event(video, 'seeked')
      video.currentTime = t
      await done
    }
    return draw(video)
  })
  r.queue = job.catch(() => {})
  return job
}
export const seekImage = (id: string, time: number) =>
  grab(id, time, (v) => createImageBitmap(v, { premultiplyAlpha: 'none' }))
export function closeFrames() {
  for (const id of [...readers.keys()]) drop(id)
  recent.clear()
}
// Small copies of what just played. They stand in for exact seeks during playback.
const recent = new Map<string, { src: number; image: OffscreenCanvas }[]>()
function remember(c: Clip, src: number, image: CanvasImageSource, w: number, h: number) {
  let list = recent.get(c.id)
  if (!list) {
    recent.set(c.id, (list = []))
    for (const k of [...recent.keys()].slice(0, -4)) recent.delete(k)
  }
  const s = Math.min(1, 420 / Math.max(w, h)),
    tw = Math.max(1, Math.round(w * s)),
    th = Math.max(1, Math.round(h * s))
  const old = list.length > 45 ? list.shift()!.image : new OffscreenCanvas(tw, th)
  if (old.width !== tw || old.height !== th) {
    old.width = tw
    old.height = th
  }
  old.getContext('2d')!.drawImage(image, 0, 0, tw, th)
  list.push({ src, image: old })
}
/** Pack five earlier images into the 3 × 2 atlas that the painter expects. */
export async function packPast(images: (CanvasImageSource | undefined)[], w: number, h: number) {
  const atlas = new OffscreenCanvas(w * 3, h * 2),
    g = atlas.getContext('2d')!
  images.forEach((img, i) => {
    if (img) g.drawImage(img, (i % 3) * w, Math.floor(i / 3) * h, w, h)
  })
  return createImageBitmap(atlas, { premultiplyAlpha: 'none' })
}
/** Add the extra images to a preview layer. */
export async function attachFrames(layer: Layer, p: Project, f: number, playing: boolean) {
  const c = layer.clip
  if (!layer.bitmap || p.media.find((m) => m.id === c.media)?.kind !== 'video') return layer
  const past = needsPast(c),
    next = needsNext(c)
  if (!past && !next) return layer
  const at = plan(c, p, f),
    { w, h } = layer
  const still = (src: number) =>
    grab(c.media, seconds(c, p, src), (v) =>
      createImageBitmap(v, { resizeWidth: w, resizeHeight: h, premultiplyAlpha: 'none' }),
    )
  if (next && !playing) {
    const [a, b] = [await still(at.now), await still(at.next)]
    layer.bitmap.close()
    layer.bitmap = a
    layer.next = { bitmap: b, t: at.t }
  }
  if (past) {
    const shots: (CanvasImageSource | undefined)[] = []
    if (playing) {
      const list = recent.get(c.id) ?? []
      for (const src of at.past) {
        const near = list.reduce<(typeof list)[number] | undefined>(
          (a, b) => (!a || Math.abs(b.src - src) < Math.abs(a.src - src) ? b : a),
          undefined,
        )
        shots.push(near && Math.abs(near.src - src) < 20 ? near.image : layer.bitmap)
      }
    } else for (const src of at.past) shots.push(await still(src))
    layer.atlas = await packPast(shots, w, h)
    if (!playing) for (const s of shots) (s as ImageBitmap).close()
    else remember(c, at.now, layer.bitmap, w, h)
  }
  return layer
}
