import { visible } from './sequence'
import { type Project, type Clip } from './model'
import { interpolate, local, sampleClip, value } from './motion'
import { glyphs } from './glyphs'
import { leave, videoAt } from './webMedia'

const proxies = new WeakMap<HTMLVideoElement, { frame: number; time: number; image: OffscreenCanvas }>()
const labels = new WeakMap<Clip, { w: number; h: number; pixels: OffscreenCanvas }>()
async function label(c: Clip, p: Project, f: number) {
  const t = c.title!,
    at = local(c, f)
  const settled = t.animate === 'None' || at >= t.duration + t.text.length * t.interval
  const hit = labels.get(c)
  if (settled && hit?.w === p.width && hit.h === p.height) return hit.pixels
  const pixels = await glyphs(t, p.width, p.height, at)
  if (settled) labels.set(c, { w: p.width, h: p.height, pixels })
  return pixels
}
// Composite common 2D footage directly from the decoder. Exact grades, masks and
// 3D animation go through the worker. Moving saturation uses the canvas luma approximation.
export async function quickView(
  p: Project,
  f: number,
  ratio: number,
  images: Map<string, HTMLCanvasElement>,
  canvas: HTMLCanvasElement,
  valid: () => boolean,
  playing: boolean,
  draft: boolean,
) {
  const visibleClips = visible(p, f)
  const clips = draft
    ? visibleClips.map((c) =>
        c.effects?.length || c.transition || c.balance || c.lut
          ? { ...c, effects: [], balance: undefined, lut: undefined, transition: undefined }
          : c,
      )
    : visibleClips
  if (
    clips.some(
      (c) =>
        c.rig ||
        c.smooth ||
        c.pin?.length ||
        c.green ||
        c.matte ||
        c.masks?.length ||
        c.lut ||
        c.balance ||
        c.transition ||
        (c.blend && c.blend !== 'Normal') ||
        c.effects?.some(
          (fx) =>
            !playing ||
            fx.react ||
            (fx.mask && fx.mask !== 'All') ||
            fx.in !== undefined ||
            !('filter' in CanvasRenderingContext2D.prototype) ||
            !['Saturation', 'Exposure'].includes(fx.type),
        ) ||
        c.keys?.tilt ||
        c.keys?.yaw ||
        c.keys?.blur ||
        c.keys?.z ||
        c.keys?.cameraZ,
    )
  )
    return false
  leave(clips, p, f)
  const frames = await Promise.all(
    clips.map((c) => (c.title ? label(c, p, f) : (images.get(c.media) ?? videoAt(c, p, f)))),
  )
  if (!valid()) return true
  const w = Math.ceil(p.width / ratio),
    h = Math.ceil(p.height / ratio)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  // Resize once before grading or compositing a repeated source.
  const staged = new Map<HTMLVideoElement, OffscreenCanvas>()
  const sources = frames.map((src) => {
    if (!(src instanceof HTMLVideoElement) || !playing) return src
    const hit = staged.get(src)
    if (hit) return hit
    const scale = Math.min(1, w / src.videoWidth, h / src.videoHeight)
    const sw = Math.max(1, Math.round(scale * src.videoWidth)),
      sh = Math.max(1, Math.round(scale * src.videoHeight))
    const last = proxies.get(src)
    const count = src.getVideoPlaybackQuality?.().totalVideoFrames ?? 0
    const reduced =
      last && last.image.width === sw && last.image.height === sh
        ? last.image
        : new OffscreenCanvas(sw, sh)
    // A 60 fps timeline can reuse the same 24/30 fps decoded image. Bound
    // reuse by media time when the browser reports stale decoder counters.
    if (
      !count ||
      !last ||
      last.image !== reduced ||
      last.frame !== count ||
      Math.abs(last.time - src.currentTime) > 0.04
    ) {
      reduced.getContext('2d', { alpha: false })!.drawImage(src, 0, 0, sw, sh)
      proxies.set(src, { frame: count, time: src.currentTime, image: reduced })
    }
    staged.set(src, reduced)
    return reduced
  })
  const g = canvas.getContext('2d', { alpha: false })!
  g.clearRect(0, 0, w, h)
  for (const [i, src] of sources.entries()) {
    const c = sampleClip(clips[i], f)
    const sw = src instanceof HTMLVideoElement ? src.videoWidth : src.width,
      sh = src instanceof HTMLVideoElement ? src.videoHeight : src.height
    const scale = Math.min(w / sw, h / sh) * c.scale
    g.save()
    g.globalAlpha = c.opacity
    g.translate(
      w / 2 + (c.x - value(c, 'cameraX', f)) / ratio,
      h / 2 + (c.y - value(c, 'cameraY', f)) / ratio,
    )
    g.rotate((c.rotation * Math.PI) / 180)
    if (c.effects?.length)
      g.filter = c.effects
        .map((fx) => {
          const amount = interpolate(fx.keys, local(c, f), fx.amount)
          return fx.type === 'Exposure'
            ? 'brightness(' + 2 ** (6 * amount - 3) + ')'
            : 'saturate(' + 2 * amount + ')'
        })
        .join(' ')
    g.drawImage(src, (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale)
    g.restore()
  }
  return true
}
