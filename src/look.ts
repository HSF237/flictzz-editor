import { z } from 'zod'
import { points } from './motion'
import { driveSchema } from './react'
import type { Clip, Command } from './model'
const n = z.number(),
  unit = n.min(0).max(1),
  hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)
export const kinds = z.enum([
  'Glow',
  'Bloom',
  'Film grain',
  'Colour fringe',
  'RGB split',
  'Halftone',
  'VHS',
  'CRT',
  'Light leak',
  'Lens flare',
  'Radial blur',
  'Zoom blur',
  'Directional blur',
  'Glitch',
  'Pixelate',
  'Warp',
  'Mirror',
  'Outline',
  'Drop shadow',
  'Echo',
  'Shatter',
  'Hue',
  'Saturation',
  'Curves',
  'Shadows',
  'Midtones',
  'Highlights',
  'Tint',
  'Exposure',
  'Merge',
  'Sharpen',
])
export const fx = z.strictObject({
  type: kinds,
  amount: unit,
  keys: points.optional(),
  colour: hex.optional(),
  angle: n.min(-360).max(360).optional(),
  // Node graph wiring. Inputs are earlier effects by position, -1 is the clip itself.
  // Without wiring, each effect reads the one before it.
  in: z.int().min(-1).max(31).optional(),
  out: z.boolean().optional(),
  with: z.int().min(-1).max(31).optional(),
  mode: z.enum(['Mix', 'Add', 'Screen', 'Multiply', 'Lighten']).optional(),
  mask: z.enum(['All', 'Subject', 'Background', 'Shape']).optional(),
  react: driveSchema.optional(),
  at: z.tuple([n.min(-5000).max(5000), n.min(-5000).max(5000)]).optional(),
})
export type Fx = z.infer<typeof fx>
export const transitions = z.enum([
  'White fade',
  'Whip',
  'Zoom through',
  'Spin',
  'Shake cut',
  'Film burn',
  'TV switch',
  'Screen shrink',
  'Shatter',
])
export const transition = z.strictObject({
  type: transitions,
  frames: z.int().positive(),
  edge: z.enum(['In', 'Out']),
})
export const blends = z.enum([
  'Normal',
  'Multiply',
  'Screen',
  'Overlay',
  'Darken',
  'Lighten',
  'Color dodge',
  'Color burn',
  'Hard light',
  'Soft light',
  'Difference',
  'Exclusion',
  'Hue',
  'Saturation',
  'Color',
  'Luminosity',
  'Add',
  'Subtract',
  'Divide',
  'Linear burn',
  'Linear light',
  'Vivid light',
  'Pin light',
  'Hard mix',
  'Darker color',
  'Lighter color',
])
export const fonts = [
  'Anton',
  'Archivo Black',
  'Baloo 2',
  'Barlow Condensed',
  'Bebas Neue',
  'Black Ops One',
  'Noto Sans Arabic',
  'Noto Sans Malayalam',
  'Orbitron',
  'Oswald',
  'Permanent Marker',
  'Playfair Display',
  'Space Grotesk',
  'Teko',
  'Unbounded',
  'Arial',
  'Impact',
  'Georgia',
  'Courier New',
  'Verdana',
  'Trebuchet MS',
  'sans-serif',
  'serif',
  'monospace',
]
export const animations = [
  'Rise',
  'Overshoot',
  'Whip',
  'Spin',
  'Focus',
  'Flicker',
  'Tracking',
  'Elastic',
  'Flip',
  'Slide down',
  'Wave',
  'Typewriter',
  'Crash zoom',
  'Spin pop',
  'Slow expand',
] as const
export const title = z.strictObject({
  text: z.string().min(1).max(1200),
  font: z
    .string()
    .regex(/^[\w -]{1,80}$/)
    .default('Anton'),
  fontData: z
    .string()
    .max(8000000)
    .regex(/^[A-Za-z0-9+/=]+$/)
    .optional(),
  size: n.min(4).max(1500).default(100),
  fill: hex.default('#ffffff'),
  second: hex.optional(),
  stroke: hex.default('#131318'),
  width: n.min(0).max(60).default(2),
  glow: unit.default(0),
  shadow: unit.default(0.4),
  depth: z.int().min(0).max(50).default(0),
  bevel: unit.default(0),
  texture: unit.default(0),
  path: n.min(-1).max(1).default(0),
  animation: z.enum(animations).default('Rise'),
  duration: z.int().min(1).max(600).default(12),
  tracking: n.min(-50).max(180).default(0),
  slant: n.min(-1).max(1).default(0),
  animate: z.enum(['None', 'Character', 'Word', 'Line']).default('None'),
  interval: z.int().min(1).max(600).default(3),
})
export const lut = z
  .strictObject({ size: z.int().min(2).max(65), data: z.array(unit).max(65 ** 3 * 3) })
  .refine((x) => x.data.length === x.size ** 3 * 3, 'Invalid cube length.')
export const stack = z
  .array(fx)
  .max(32)
  .refine(
    (list) => list.every((x, i) => (x.in ?? -1) < i && (x.with ?? -1) < i),
    'An effect can only read from effects before it.',
  )
export const isGraph = (list: Fx[]) =>
  list.some((x) => x.in !== undefined || x.with !== undefined || x.out || x.type === 'Merge')
/** Remove a node and reconnect everything that read from it to its own input. */
export function dropFx(list: Fx[], i: number) {
  const from = list[i].in ?? i - 1
  const wire = (n?: number) => (n === undefined ? n : n === i ? from : n > i ? n - 1 : n)
  return list
    .map((x, j) => ({
      ...x,
      in: j === i + 1 && x.in === undefined && list[i].in !== undefined ? from : wire(x.in),
      with: wire(x.with),
    }))
    .map((x, j) => (list[i].out && j === from ? { ...x, out: true } : x))
    .filter((_, j) => j !== i)
}
/** Explicit inputs for every effect, so that the order no longer matters. */
export const wireFx = (list: Fx[]): Fx[] => {
  const out = list.findLastIndex((x) => x.out)
  return list.map((x, i) => ({
    ...x,
    in: x.in ?? i - 1,
    with: x.type === 'Merge' ? (x.with ?? -1) : undefined,
    out: i === (out < 0 ? list.length - 1 : out) || undefined,
  }))
}
/** Put inputs before the nodes that read them. Returns the old positions, or undefined on a loop. */
export function orderFx(list: Fx[]) {
  const order: number[] = [],
    done = new Set([-1])
  while (order.length < list.length) {
    const next = list.findIndex(
      (x, i) => !done.has(i) && done.has(x.in ?? i - 1) && done.has(x.with ?? -1),
    )
    if (next < 0) return
    done.add(next)
    order.push(next)
  }
  return order
}
export const applyOrder = (list: Fx[], order: number[]): Fx[] => {
  const at = (n?: number) => (n === undefined ? n : n < 0 ? -1 : order.indexOf(n))
  return order.map((i) => ({ ...list[i], in: at(list[i].in ?? i - 1), with: at(list[i].with) }))
}
export const lookProps = {
  effects: stack.optional(),
  transition: transition.nullable().optional(),
  blend: blends.optional(),
  title: title.optional(),
  lut: lut.nullable().optional(),
  balance: z.tuple([n, n, n]).optional(),
}
export const saved = z.strictObject({ name: z.string().trim().min(1).max(48), effects: stack })
export type Title = z.infer<typeof title>
export function parseCube(str: string) {
  let size = 0
  const data: number[] = []
  for (const row of str.split(/\r?\n/)) {
    const line = row.split('#')[0].trim()
    if (!line || line.startsWith('TITLE')) continue
    const [k, ...rest] = line.split(/\s+/)
    if (k === 'LUT_3D_SIZE') size = Number(rest[0])
    else if (k.startsWith('DOMAIN_')) {
      if (!rest.every((x) => Number(x) === (k === 'DOMAIN_MIN' ? 0 : 1)))
        throw Error('Use a normalized 0–1 cube.')
    } else if (rest.length === 2) data.push(...[k, ...rest].map(Number))
    else throw Error('Select a 3D .cube LUT.')
  }
  return lut.parse({ size, data })
}
export function titles(
  c: Clip,
  rows: { start: number; end: number; text: string }[],
  style: Partial<Title> = {},
): Command[] {
  const track = crypto.randomUUID(),
    out: Command[] = [{ op: 'track', value: { id: track, name: 'Titles', locked: false, muted: false } }]
  for (const row of rows) {
    if (row.end <= row.start || !row.text.trim()) continue
    out.push({
      op: 'add',
      value: {
        id: crypto.randomUUID(),
        media: c.media,
        track,
        start: row.start,
        length: row.end - row.start,
        offset: 0,
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        volume: 0,
        title: title.parse({ ...style, text: row.text }),
      },
    })
  }
  if (out.length === 1) throw Error('No words here. Choose a clip with speech.')
  return out
}
export function timedWords(rows: { text: string; start: number; end: number }[], c: Clip) {
  let at = c.start
  return rows.flatMap((r) => {
    const start = Math.max(at, c.start + r.start - c.offset),
      end = Math.min(c.start + c.length, c.start + r.end - c.offset)
    if (end <= start) return []
    at = end
    return [{ ...r, start, end }]
  })
}
