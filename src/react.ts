import { z } from 'zod'
import type { Clip } from './model'
// Sound levels are stored with the clip, so preview, export and the desktop
// renderer all animate from the same numbers without needing the audio again.
export const bands = z.enum(['Bass', 'Vocals', 'Highs', 'Level'])
export type Band = z.infer<typeof bands>
export const levels = z.array(z.int().min(0).max(255)).max(36000)
export const reactTargets = z.enum([
  'scale',
  'x',
  'y',
  'rotation',
  'opacity',
  'glow',
  'lens',
  'turbulence',
  'shock',
  'echo',
  'blur',
])
// Where the levels came from, so they can be measured again after a move.
const origin = { from: z.string().max(80).optional(), smooth: z.number().min(0).max(1).optional() }
export const reactSchema = z.strictObject({
  ...origin,
  target: reactTargets,
  band: bands,
  amount: z.number().min(-2).max(2),
  levels,
})
/** Stored sound levels are long number lists. Agents only need to know that they exist. */
export function withoutLevels<T extends Partial<Clip>>(c: T): T {
  const slim = <R extends { levels: number[] }>(r: R) => ({ ...r, levels: [] })
  if (!c.rig?.react && !c.effects?.some((x) => x.react)) return c
  return {
    ...c,
    ...(c.rig?.react ? { rig: { ...c.rig, react: c.rig.react.map(slim) } } : {}),
    ...(c.effects
      ? { effects: c.effects.map((x) => (x.react ? { ...x, react: slim(x.react) } : x)) }
      : {}),
  }
}
export type React = z.infer<typeof reactSchema>
export const driveSchema = z.strictObject({
  ...origin,
  band: bands,
  amount: z.number().min(-1).max(1),
  levels,
})
export function levelAt(list: number[], t: number) {
  if (!list.length) return 0
  const x = Math.max(0, Math.min(list.length - 1, t)),
    i = Math.floor(x),
    a = list[i],
    b = list[Math.min(list.length - 1, i + 1)]
  return (a + (b - a) * (x - i)) / 255
}
export function reactAt(c: Clip, target: React['target'], t: number) {
  let sum = 0
  for (const r of c.rig?.react ?? []) if (r.target === target) sum += r.amount * levelAt(r.levels, t)
  return sum
}
type Filter = (x: number) => number
function biquad(type: 'low' | 'high', frequency: number, rate: number): Filter {
  const w = (2 * Math.PI * frequency) / rate,
    cos = Math.cos(w),
    alpha = Math.sin(w) / 1.4142
  const k = type === 'low' ? 1 - cos : 1 + cos,
    b0 = k / 2,
    b1 = type === 'low' ? k : -k,
    a0 = 1 + alpha,
    a1 = -2 * cos,
    a2 = 1 - alpha
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0
  return (x) => {
    const y = (b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2) / a0
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
}
const chains: Record<Band, (rate: number) => Filter[]> = {
  Bass: (r) => [biquad('low', 140, r), biquad('low', 140, r)],
  Vocals: (r) => [biquad('high', 300, r), biquad('low', 3400, r)],
  Highs: (r) => [biquad('high', 5500, r), biquad('high', 5500, r)],
  Level: () => [],
}
/** One 0–255 level per project frame. Attack is instant, release follows `smooth`. */
export function bandLevels(pcm: Float32Array, frames: number, band: Band, smooth = 0.5, rate = 48000) {
  const chain = chains[band](rate),
    n = pcm.length / 2,
    raw = new Float64Array(frames)
  let i = 0
  for (let f = 0; f < frames; f++) {
    const stop = Math.min(n, Math.round(((f + 1) * n) / frames))
    let sum = 0
    const count = Math.max(1, stop - i)
    for (; i < stop; i++) {
      let v = (pcm[2 * i] + pcm[2 * i + 1]) / 2
      for (const filter of chain) v = filter(v)
      sum += v * v
    }
    raw[f] = Math.sqrt(sum / count)
  }
  const sorted = Float64Array.from(raw).sort()
  const top = sorted[Math.floor(0.97 * (frames - 1))],
    floor = Math.min(sorted[Math.floor(0.2 * (frames - 1))], top * 0.6)
  // Silence and steady noise must not turn into full-scale movement.
  if (!(top > 0.0015)) return Array.from(raw, () => 0)
  const keep = Math.max(0, Math.min(0.97, smooth)) * 0.95
  let held = 0
  return Array.from(raw, (v) => {
    const x = Math.max(0, Math.min(1, (v - floor) / (top - floor)))
    held = Math.max(x, held * keep)
    return Math.round(held * 255)
  })
}
