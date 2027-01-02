import { end, fresh, place, type Clip, type Project } from './model'
import { attachParents } from './rig'
import { renderMovieFrame } from './player'
import type { Change } from './templates'
import type { Layer } from './shared'
// Small real renders of a template on the chosen picture, for the galleries.
const W = 192,
  H = 108
let fallback: HTMLCanvasElement | undefined
function backdrop() {
  if (fallback) return fallback
  const c = document.createElement('canvas')
  c.width = W * 2
  c.height = H * 2
  const g = c.getContext('2d')!,
    sky = g.createLinearGradient(0, 0, 0, c.height)
  sky.addColorStop(0, '#28313f')
  sky.addColorStop(0.62, '#8d6a63')
  sky.addColorStop(1, '#1a1d24')
  g.fillStyle = sky
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#ffe2b0'
  g.beginPath()
  g.arc(c.width * 0.62, c.height * 0.42, 34, 0, 7)
  g.fill()
  g.fillStyle = '#12141a'
  for (let i = 0; i < 9; i++)
    g.fillRect(i * 46, c.height * (0.56 + 0.13 * Math.sin(i * 2.3)), 34, c.height)
  return (fallback = c)
}
const images = new Map<string, Promise<CanvasImageSource>>()
function picture(url?: string) {
  if (!url) return Promise.resolve<CanvasImageSource>(backdrop())
  let p = images.get(url)
  if (!p) {
    p = new Promise((ok) => {
      const i = new Image()
      i.onload = () => ok(i)
      i.onerror = () => ok(backdrop())
      i.src = url
    })
    images.set(url, p)
    for (const k of [...images.keys()].slice(0, -12)) images.delete(k)
  }
  return p
}
export type Sample = { url?: string; title?: Clip['title'] }
let queue: Promise<unknown> = Promise.resolve()
/** Render `count` frames spread over one second and a half. One gallery job at a time. */
export function sampleFrames(
  sample: Sample,
  change: (c: Clip, p: Project) => Change,
  at: number[],
  live: () => boolean,
) {
  const job = queue.then(async () => {
    const out: ImageBitmap[] = []
    const p = fresh('Sample')
    p.width = W
    p.height = H
    p.media = [
      { id: 'a', name: 'a', path: 'a', kind: 'video', frames: 180, width: W, height: H, audio: false },
    ]
    const c: Clip = { ...place(p.media[0], 't0', 0, 90), title: sample.title }
    const { smoothFrames, ...data } = change(c, p)
    Object.assign(c, data)
    p.clips = [c]
    const src = sample.title ? undefined : await picture(sample.url)
    for (const f of at) {
      if (!live()) break
      const layers: Layer[] = []
      if (src) {
        const canvas = new OffscreenCanvas(W, H),
          g = canvas.getContext('2d')!
        const sw = (src as HTMLImageElement).naturalWidth || (src as HTMLCanvasElement).width,
          sh = (src as HTMLImageElement).naturalHeight || (src as HTMLCanvasElement).height,
          k = Math.max(W / sw, H / sh)
        g.drawImage(src, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k)
        const bitmap = await createImageBitmap(canvas, { premultiplyAlpha: 'none' })
        const layer: Layer = { clip: c, w: W, h: H, encoded: false, bytes: new Uint8Array(), bitmap }
        if ((c.rig?.echo ?? 0) > 0 || (c.rig?.time ?? 0) > 0) {
          // Trails need movement, so earlier images are shifted sideways.
          const atlas = new OffscreenCanvas(W * 3, H * 2),
            a = atlas.getContext('2d')!
          for (let i = 0; i < 5; i++) {
            a.save()
            a.beginPath()
            a.rect((i % 3) * W, Math.floor(i / 3) * H, W, H)
            a.clip()
            a.drawImage(canvas, (i % 3) * W - (i + 1) * 7, Math.floor(i / 3) * H, W * 1.25, H * 1.25)
            a.restore()
          }
          layer.atlas = await createImageBitmap(atlas)
        }
        layers.push(layer)
      } else layers.push({ clip: c, w: W, h: H, encoded: false, bytes: new Uint8Array() })
      out.push(
        await renderMovieFrame({
          width: W,
          height: H,
          ratio: 1,
          frame: Math.min(end(c) - 1, f),
          layers: attachParents(layers, p, f),
        }),
      )
    }
    return out
  })
  queue = job.catch(() => {})
  return job
}
export const thumbSize = { w: W, h: H }
