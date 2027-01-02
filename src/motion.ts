import { z } from 'zod'
import type { Clip, Project, Media, Command } from './model'
const n = z.number().min(-1e6).max(1e6),
  unit = z.number().min(0).max(1)
export const handles = z.tuple([unit, n, unit, n])
export const key = z.strictObject({ frame: z.int().min(0), value: n, curve: handles.optional() })
export type Key = z.infer<typeof key>
export const points = z
  .array(key)
  .max(50000)
  .refine(
    (a) => a.every((k, i) => !i || k.frame > a[i - 1].frame),
    'Sort keyframes and remove duplicates.',
  )
export const channel = z.enum([
  'x',
  'y',
  'scale',
  'rotation',
  'opacity',
  'volume',
  'pan',
  'pitch',
  'z',
  'tilt',
  'yaw',
  'cameraX',
  'cameraY',
  'cameraZ',
  'blur',
  'source',
  'bass',
  'mid',
  'treble',
  'reverb',
  'compress',
  'limit',
])
export type Channel = z.infer<typeof channel>
export const automation = z.partialRecord(channel, points)
export const audioProps = z
  .strictObject({
    fadeIn: z.int().min(0),
    fadeOut: z.int().min(0),
    bass: n,
    pan: n.min(-1).max(1),
    pitch: n.min(-12).max(12),
    mid: n,
    treble: n,
    reverb: unit,
    compress: unit,
    limit: unit,
    duck: z.string().max(80),
    preservePitch: z.boolean(),
  })
  .partial()
export const motionProps = {
  keys: automation.optional(),
  base: z.int().min(0).optional(),
  sound: audioProps.optional(),
  smooth: z.boolean().optional(),
}
export const grid = z.strictObject({
  beats: z.array(z.int().min(0)).max(100000),
  hits: z.array(z.int().min(0)),
  drop: z.int().min(0).nullable(),
  bpm: z.number().min(0),
  division: z.enum(['1', '2', '4']),
})
export type Grid = z.infer<typeof grid>
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const linear: [number, number, number, number] = [0, 0, 1, 1]
export function ease(t: number, h?: Key['curve']) {
  if (!h) return t
  const at = (t: number, x: number, y: number) => 3 * t * (1 - t) * (x * (1 - t) + y * t) + t * t * t
  let a = 0,
    b = 1
  for (let i = 0; i < 16; i++) {
    const u = (a + b) / 2
    if (at(u, h[0], h[2]) < t) a = u
    else b = u
  }
  return at((a + b) / 2, h[1], h[3])
}
export function interpolate(a: Key[] | undefined, t: number, fallback: number) {
  if (!a?.length) return fallback
  if (t <= a[0].frame) return a[0].value
  if (t >= a[a.length - 1].frame) return a[a.length - 1].value
  let lo = 0,
    hi = a.length - 1
  while (hi - lo > 1) {
    const j = (hi + lo) >> 1
    if (a[j].frame <= t) lo = j
    else hi = j
  }
  const x = a[lo],
    y = a[hi]
  return t === x.frame
    ? x.value
    : x.value + (y.value - x.value) * ease((t - x.frame) / (y.frame - x.frame), x.curve)
}
export const local = (c: Clip, f: number) => f - c.start + (c.base ?? 0)
export function value(c: Clip, ch: Channel, f: number) {
  const base =
    ch === 'source'
      ? c.offset + f - c.start
      : Number((c as any)[ch] ?? (c.sound as any)?.[ch] ?? (ch === 'limit' ? 1 : 0))
  return interpolate(c.keys?.[ch], local(c, f), base)
}
export function sampleClip(c: Clip, f: number) {
  if (!c.keys) return c
  const out = { ...c }
  for (const ch of ['x', 'y', 'scale', 'rotation', 'opacity', 'volume'] as const)
    out[ch] = value(c, ch, f)
  out.opacity = clamp(out.opacity, 0, 1)
  out.scale = clamp(out.scale, 0.001, 100)
  return out
}
export function insert(keys: Key[] | undefined, k: Key) {
  return [...(keys ?? []).filter((p) => p.frame !== k.frame), k].sort((a, b) => a.frame - b.frame)
}
export function snapPoints(g?: Grid) {
  if (!g) return []
  const beats: number[] = []
  for (let i = 0; i < g.beats.length; i++) {
    const x = g.beats[i],
      next = g.beats[i + 1]
    beats.push(x)
    if (next)
      for (let j = 1; j < +g.division; j++) beats.push(Math.round(x + (j * (next - x)) / +g.division))
  }
  return beats
}
export function snapFrame(f: number, g?: Grid) {
  const points = snapPoints(g)
  return points.length ? points.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a)) : f
}
export function shifted(g: Grid, delta: number): Grid {
  const shift = (f: number) => Math.max(0, f + delta)
  return {
    ...g,
    beats: g.beats.map(shift),
    hits: g.hits.map(shift),
    drop: g.drop == null ? null : shift(g.drop),
  }
}
export function cutToBeat(p: Project, items: Media[], track: string): Command[] {
  const frames = snapPoints(p.grid)
  if (!items.length || frames.length < 2) throw Error('Analyze audio first and import visual media.')
  const actions: Command[] = []
  for (let i = 0; i < frames.length - 1; i++) {
    const m = items[i % items.length],
      start = frames[i],
      length = Math.min(frames[i + 1] - start, m.frames)
    if (length > 0)
      actions.push({
        op: 'add',
        value: {
          id: crypto.randomUUID(),
          track,
          media: m.id,
          start,
          length,
          offset: 0,
          x: 0,
          y: 0,
          opacity: 1,
          rotation: 0,
          scale: 1,
          volume: 0,
        },
      })
  }
  return actions
}
export const motions = [
  'Quick push in',
  'Slow drift',
  'Quick push out',
  'Whip pan',
  'Impact shake',
  'Smooth spin',
  'Elastic pop',
]
export function preset(c: Clip, name: string, f: number, w: number) {
  const start = Math.max(c.base ?? 0, local(c, f)),
    len = Math.max(
      1,
      Math.min(name === 'Slow drift' ? c.length : 20, c.length - 1 - start + (c.base ?? 0)),
    )
  const k = (...values: number[]) =>
    values.reduce<Key[]>(
      (a, v, i) =>
        insert(a, {
          frame: start + Math.round((i * len) / (values.length - 1)),
          value: v,
          curve: [0.2, 0, 0.2, 1],
        }),
      [],
    )
  const x = c.x,
    s = c.scale
  const patterns: NonNullable<Clip['keys']>[] = [
    { scale: k(s, s * 1.35) },
    { x: k(x, x + w * 0.08), scale: k(s, 1.14 * s) },
    { scale: k(s * 1.4, s) },
    { x: k(x - w, x) },
    { x: k(x, x + 32, x - 21, x + 12, x - 6, x), y: k(c.y, c.y - 20, c.y + 10, c.y) },
    { rotation: k(c.rotation, c.rotation + 360) },
    { scale: k(0.05, s * 1.18, s * 0.94, s) },
  ]
  return { ...c.keys, ...patterns[motions.indexOf(name)] }
}
