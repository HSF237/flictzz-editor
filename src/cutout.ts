import { z } from 'zod'
import type { Clip, Command } from './model'
import { titles } from './look'
const unit = z.number().min(0).max(1)
export const xy = z.tuple([unit, unit])
export const selection = z
  .array(xy)
  .min(1)
  .max(4)
  .refine((x) => [1, 4].includes(x.length), 'Choose a point or four ordered corners.')
export type XY = z.infer<typeof xy>
export const trackFrame = z.strictObject({
  frame: z.int().min(0),
  points: z
    .array(z.tuple([z.number(), z.number()]))
    .max(4)
    .min(1),
  light: z.number(),
  confidence: unit,
})
export type Tracked = z.infer<typeof trackFrame>
export const green = z.strictObject({ threshold: unit, softness: unit, spill: unit })
export const pen = z.strictObject({
  shape: z.enum(['Pen', 'Ellipse', 'Box', 'Keep', 'Erase']),
  points: z.array(xy).min(1).max(2000),
  frame: z.int().min(0),
  feather: unit,
  size: unit,
})
export type Pen = z.infer<typeof pen>
export const cutoutProps = {
  matte: z.boolean().optional(),
  green: green.nullable().optional(),
  masks: z.array(pen).max(300).optional(),
  pin: z.array(trackFrame).max(50000).optional(),
}
export function behind(c: Clip, text: string): Command[] {
  const ai = c.rig?.ai === 'Subject'
  if (c.title || (!c.matte && !c.green && !c.masks?.length && !ai))
    throw Error('Apply a matte, green key or mask first.')
  const track = crypto.randomUUID()
  return [
    {
      op: 'update',
      id: c.id,
      value: {
        matte: false,
        green: null,
        masks: [],
        ...(ai ? { rig: { ...c.rig, ai: 'Off' as const, backdrop: 'None' as const } } : {}),
      },
    },
    ...titles(c, [{ start: c.start, end: c.start + c.length, text }]),
    { op: 'track', value: { id: track, name: 'Foreground', locked: false, muted: false } },
    {
      op: 'add',
      value: {
        ...c,
        ...(ai ? { rig: { ...c.rig, backdrop: 'None' as const } } : {}),
        volume: 0,
        keys: { ...c.keys, volume: [] },
        track,
        id: crypto.randomUUID(),
      },
    },
  ]
}
export function maskAt(list: Pen[], f: number) {
  const paths = list
    .filter((x) => !['Keep', 'Erase'].includes(x.shape))
    .sort((a, b) => a.frame - b.frame)
  const a = paths.filter((x) => x.frame <= f).at(-1) ?? paths[0],
    b = paths.find((x) => x.frame > f)
  if (!a || !b || a === b || a.shape !== b.shape || a.points.length !== b.points.length) return a
  const d = (f - a.frame) / (b.frame - a.frame)
  return {
    ...a,
    points: a.points.map(([x, y], i): XY => [
      x + d * (b.points[i][0] - x),
      y + d * (b.points[i][1] - y),
    ]),
  }
}
export function maskBitmap(c: Clip, f: number, w: number, h: number) {
  const list = c.masks!,
    shape = maskAt(list, f),
    canvas = new OffscreenCanvas(w, h),
    g = canvas.getContext('2d')!
  g.fillStyle = 'white'
  g.strokeStyle = 'white'
  g.lineCap = 'round'
  g.lineJoin = 'round'
  if (!shape) g.fillRect(0, 0, w, h)
  for (const m of [shape, ...list.filter((a) => ['Keep', 'Erase'].includes(a.shape) && a.frame === f)]) {
    if (!m) continue
    g.filter = m.feather ? 'blur(' + m.feather * w * 0.05 + 'px)' : 'none'
    g.beginPath()
    const [[x, y], [u, v] = [x, y]] = m.points
    if (m.shape === 'Box') g.rect(x * w, y * h, (u - x) * w, (v - y) * h)
    else if (m.shape === 'Ellipse')
      g.ellipse(
        ((x + u) * w) / 2,
        ((y + v) * h) / 2,
        (Math.abs(u - x) * w) / 2,
        (Math.abs(v - y) * h) / 2,
        0,
        0,
        Math.PI * 2,
      )
    else for (const [x, y] of m.points) g.lineTo(x * w, y * h)
    if (['Keep', 'Erase'].includes(m.shape)) {
      g.lineWidth = m.size * w
      g.strokeStyle = m.shape === 'Keep' ? '#ff0000' : '#000000'
      if (m.points.length === 1) g.lineTo(x * w + 0.01, y * h)
      g.stroke()
    } else {
      g.fill()
      // Grow or shrink the animated outline.
      const grow = c.rig?.expand ?? 0
      if (grow) {
        g.lineWidth = Math.abs(grow) * w * 0.2
        g.globalCompositeOperation = grow > 0 ? 'source-over' : 'destination-out'
        g.stroke()
        g.globalCompositeOperation = 'source-over'
      }
    }
  }
  return canvas
}
// Homogeneous map from the unit square to four source corners in clockwise order.
export function warp(points: XY[]) {
  const [[x, y], [b, c], [d, e], [u, v]] = points,
    dx = b - d,
    dy = c - e,
    ex = u - d,
    ey = v - e,
    px = x - b + d - u,
    py = y - c + e - v,
    det = dx * ey - dy * ex
  const g = Math.abs(det) < 1e-7 ? 0 : (px * ey - py * ex) / det,
    h = Math.abs(det) < 1e-7 ? 0 : (py * dx - px * dy) / det
  return [b - x + g * b, c - y + g * c, g, u - x + h * u, v - y + h * v, h, x, y, 1]
}
