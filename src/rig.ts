import { z } from 'zod'
import { clamp, ease, interpolate, local, points, sampleClip, value } from './motion'
import { reactAt, reactSchema } from './react'
import type { Clip, Project } from './model'
import type { Layer } from './shared'
const unit = z.number().min(0).max(1),
  axis = z.number().min(-1).max(1),
  n = z.number().min(-10000).max(10000)
export const styles = [
  'Smooth in',
  'Smooth out',
  'Impact',
  'Infinite',
  'Dolly',
  'Parallax',
  'Whip left',
  'Whip right',
  'Whip up',
  'Whip down',
  'Custom',
] as const
export const zoomSchema = z.strictObject({
  style: z.enum(styles),
  frames: z.int().min(1).max(100000),
  strength: z.number().min(0).max(5),
  blur: unit,
  turn: z.number().min(-360).max(360),
  warp: axis,
  edge: z.enum(['In', 'Out']),
  ease: z.enum(['Smooth', 'Linear', 'Fast', 'Back']),
})
export type Zoom = z.infer<typeof zoomSchema>
export const zoomDefault: Zoom = {
  style: 'Smooth in',
  frames: 28,
  strength: 0.45,
  blur: 0.45,
  turn: 0,
  warp: 0,
  edge: 'In',
  ease: 'Smooth',
}
export const pinSchema = z.strictObject({ x: unit, y: unit, r: unit, u: points, v: points })
export type WarpPin = z.infer<typeof pinSchema>
export const rigSchema = z
  .strictObject({
    anchorX: axis,
    anchorY: axis,
    stretchX: z.number().min(0.05).max(10),
    stretchY: z.number().min(0.05).max(10),
    parent: z.string().max(80),
    controller: z.boolean(),
    zoom: zoomSchema.nullable(),
    pins: z.array(pinSchema).max(25),
    grid: z.int().min(2).max(5),
    shake: z.enum(['Handheld', 'Recoil', 'Explosion', 'Impact', 'Off']),
    amplitude: unit,
    frequency: z.number().min(0.01).max(8),
    expression: z
      .strictObject({
        target: z.enum(['x', 'y', 'scale', 'rotation', 'opacity']),
        formula: z.string().max(120),
      })
      .nullable(),
    particles: z.enum(['Sparks', 'Dust', 'Snow', 'Rain', 'Smoke', 'Shards', 'Off']),
    density: unit,
    lens: axis,
    turbulence: unit,
    shock: unit,
    glow: unit,
    threshold: unit,
    radius: unit,
    colour: z.string().regex(/^#[a-f0-9]{6}$/i),
    echo: unit,
    delay: z.int().min(1).max(120),
    time: unit,
    flow: unit,
    ai: z.enum(['Off', 'Subject', 'Background', 'Depth', 'Focus', 'Parallax']),
    focus: unit,
    edge: axis,
    feather: unit,
    erase: z.tuple([unit, unit, unit, unit]).nullable(),
    expand: axis,
    seed: n,
    // Project frames covered by one image of the source. 2 for 30 fps footage at 60 fps.
    step: z.number().min(0.1).max(16),
    trail: z.enum(['Trail', 'Ghost']),
    pattern: z.enum(['Rows', 'Columns', 'Radial', 'Bright']),
    quality: z.enum(['Fast', 'Detailed']),
    backdrop: z.enum(['None', 'Colour', 'Blur', 'Grey']),
    back: z.string().regex(/^#[a-f0-9]{6}$/i),
    subject: z.strictObject({ x: unit, y: unit, frame: z.int().min(0) }).nullable(),
    move: z.enum(['Push', 'Slide', 'Orbit']),
    depth: unit,
    react: z.array(reactSchema).max(8),
    // Fill the frame with mirrored copies when a zoom or shake shows the edge.
    edges: z.enum(['None', 'Mirror']),
  })
  .partial()
export type Rig = z.infer<typeof rigSchema>
export const tau = 2 * Math.PI
export function zoomAt(c: Clip, f: number, width: number, height: number) {
  const z = c.rig?.zoom
  let x = 0,
    y = 0,
    scale = 1,
    rotation = 0,
    warp = 0,
    blur = 0
  if (z) {
    const k = clamp(
      (z.edge === 'In' ? f - c.start : c.start + c.length - 1 - f) /
        Math.max(1, Math.min(z.frames, c.length) - 1),
      0,
      1,
    )
    const a =
      z.ease === 'Linear'
        ? k
        : z.ease === 'Fast'
          ? 1 - (1 - k) ** 4
          : z.ease === 'Back'
            ? ease(k, [0.18, 1.6, 0.32, 1])
            : k * k * (3 - 2 * k)
    const t = z.edge === 'In' ? a : 1 - a
    const v = z.strength,
      style = z.style
    scale = 1 + v * t
    if (style === 'Smooth out') scale = 1 + v * (1 - t)
    if (style === 'Impact') {
      const b = (1 - k) ** 4
      scale = 1 + v * b * Math.cos(9 * k)
      x = width * b * 0.04 * Math.sin(38 * k)
      y = height * b * 0.03 * Math.sin(61 * k)
    }
    if (style === 'Infinite') scale = 1 + v * 12 * (z.edge === 'In' ? 1 - t : t) ** 4
    if (style === 'Dolly' || style === 'Parallax') warp = -0.73 * v * t
    if (style.startsWith('Whip')) {
      const d = (z.edge === 'In' ? 1 : -1) * (1 - a) * Math.max(0.2, v) * 1.4
      if (style === 'Whip up' || style === 'Whip down') y = height * d * (style === 'Whip up' ? 1 : -1)
      else x = width * d * (style === 'Whip left' ? 1 : -1)
      scale = 1 + Math.abs(d) * 0.4
    }
    rotation = z.turn * t
    warp += z.warp * t
    blur = z.blur
  }
  return { x, y, scale: Math.max(0.05, scale), rotation, warp, blur }
}
// Only numbers, time, arithmetic and the listed motion functions are valid.
const functions: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  abs: Math.abs,
  sqrt: (x) => Math.sqrt(Math.abs(x)),
  wiggle: (x) => Math.sin(x) * 0.6 + 0.4 * Math.sin(2.31 * x + 1.6),
  spring: (x) => 1 - Math.exp(-Math.abs(x) * 0.5) * Math.cos(x * 3),
}
export function expression(input: string, t: number) {
  const s = input.replace(/\s/g, '')
  let i = 0
  function atom(): number {
    if (s[i] === '-') {
      i++
      return -atom()
    }
    if (s[i] === 't') {
      i++
      return t
    }
    const name = s.slice(i).match(/^[a-z]+/)?.[0]
    if (name) i += name.length
    if (s[i] === '(') {
      i++
      const a = sum()
      if (s[i++] !== ')' || (name && !Object.hasOwn(functions, name)))
        throw Error('Unknown function or missing bracket.')
      return name ? functions[name](a) : a
    }
    const num = s.slice(i).match(/^(?:\d+\.?\d*|\.\d+)/)?.[0]
    if (!num || name) throw Error('Use numbers, t, sin, cos, abs, sqrt, wiggle or spring.')
    i += num.length
    return +num
  }
  function product() {
    let a = atom()
    while (s[i] === '*' || s[i] === '/') {
      const op = s[i++]
      const b = atom()
      a = op === '*' ? a * b : a / b
    }
    return a
  }
  function sum() {
    let a = product()
    while (s[i] === '+' || s[i] === '-') {
      const op = s[i++]
      const b = product()
      a += op === '+' ? b : -b
    }
    return a
  }
  const result = sum()
  if (i !== s.length || !Number.isFinite(result)) throw Error('Invalid expression.')
  return clamp(result, -1e4, 1e4)
}
export type Parent = { x: number; y: number; rotation: number; scale: number }
export function pose(c: Clip, f: number, w: number, h: number, parent?: Parent) {
  const r = c.rig,
    z = zoomAt(c, f, w, h),
    t = local(c, f)
  const out = { ...sampleClip(c, f) }
  out.x += z.x - value(c, 'cameraX', f)
  out.y += z.y - value(c, 'cameraY', f)
  out.scale *= z.scale
  out.rotation += z.rotation
  if (r?.react?.length) {
    out.x += reactAt(c, 'x', t) * w * 0.1
    out.y += reactAt(c, 'y', t) * h * 0.1
    out.scale *= Math.max(0.05, 1 + reactAt(c, 'scale', t) * 0.5)
    out.rotation += reactAt(c, 'rotation', t) * 30
    out.opacity += reactAt(c, 'opacity', t)
  }
  if (r?.expression) {
    const { target, formula } = r.expression
    try {
      out[target] += expression(formula, t)
    } catch {}
  }
  if (r?.shake && r.shake !== 'Off') {
    const a = (r.amplitude ?? 0.35) * Math.min(w, h) * 0.09,
      k = t * (r.frequency ?? 1)
    const decay = r.shake === 'Handheld' ? 0.15 : Math.exp(-t / (r.shake === 'Explosion' ? 18 : 7))
    const dx = r.shake === 'Recoil' ? 0 : Math.sin(k * 1.51) + 0.45 * Math.sin(k * 3.8)
    out.x += a * dx * decay
    out.y += a * decay * (r.shake === 'Recoil' ? -Math.cos(k * 0.76) : Math.cos(k * 1.13))
    out.rotation += decay * a * 0.045 * Math.sin(k * 0.77)
  }
  if (parent) {
    const a = (parent.rotation * tau) / 360,
      b = Math.cos(a),
      s = Math.sin(a)
    const x = (b * out.x - s * out.y) * parent.scale + parent.x
    out.y = (s * out.x + b * out.y) * parent.scale + parent.y
    out.x = x
    out.rotation += parent.rotation
    out.scale *= parent.scale
  }
  out.scale = clamp(out.scale, 0.01, 100)
  out.opacity = clamp(out.opacity, 0, 1)
  return out
}
export function getParent(c: Clip, p: Project, f: number) {
  if (!c.rig?.parent) return
  const parent = p.clips.find((a) => a.id === c.rig?.parent)
  if (!parent) return
  const { x, y, scale, rotation } = pose(
    parent,
    clamp(f, parent.start, parent.start + parent.length - 1),
    p.width,
    p.height,
  )
  return { x, y, scale, rotation }
}
export function attachParents(layers: Layer[], p: Project, f: number) {
  for (const l of layers)
    if (l.clip.rig?.parent) {
      l.parent = getParent(l.clip, p, f)
      l.previousParent = getParent(l.clip, p, f - 1)
    }
  return layers
}
export function pinAt(pin: WarpPin, t: number) {
  return [interpolate(pin.u, t, 0), interpolate(pin.v, t, 0)]
}
