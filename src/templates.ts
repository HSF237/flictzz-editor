import { fps, type Clip, type Project } from './model'
import { type Fx, type Title } from './look'
import { clamp, type Key } from './motion'
import { zoomDefault, type Rig, type Zoom } from './rig'
import { simplify } from './velocity'
// One-click starting points. Every template only writes ordinary keys, effects and
// settings, so the result can be changed by hand afterwards.
export type Change = Partial<Clip> & { smoothFrames?: boolean }
export type Template = {
  id: string
  name: string
  group: string
  hint: string
  video?: boolean
  make: (c: Clip, p: Project, f: number) => Change
}
/** The stretch a move covers: short clips entirely, long ones from the playhead. */
export function span(c: Clip, p: Project, f: number, seconds: number) {
  const hz = fps(p.rate),
    base = c.base ?? 0
  if (c.length <= hz * 2.2) return { from: base, length: Math.max(2, c.length - 1) }
  const start = clamp(Math.round(f - c.start), 0, c.length - 3)
  return { from: base + start, length: Math.min(Math.round(seconds * hz), c.length - 1 - start) }
}
const keep = (old: Key[] | undefined, next: Key[]) => {
  const from = next[0].frame,
    to = next.at(-1)!.frame
  return [...(old ?? []).filter((k) => k.frame < from || k.frame > to), ...next].sort(
    (a, b) => a.frame - b.frame,
  )
}
const line = (values: number[], from: number, tolerance: number): Key[] =>
  simplify(values, tolerance).map((i) => ({ frame: from + i, value: +values[i].toFixed(4) }))
/** Value curve with speed and influence on both ends, sampled once per frame. */
export function speedCurve(
  length: number,
  seconds: number,
  a: { value: number; speed: number; influence: number },
  b: { value: number; speed: number; influence: number },
) {
  const x1 = a.influence,
    x2 = 1 - b.influence,
    y1 = a.value + a.speed * a.influence * seconds,
    y2 = b.value - b.speed * b.influence * seconds
  const cubic = (t: number, p0: number, p1: number, p2: number, p3: number) =>
    (1 - t) ** 3 * p0 + 3 * t * (1 - t) ** 2 * p1 + 3 * t * t * (1 - t) * p2 + t ** 3 * p3
  return Array.from({ length: length + 1 }, (_, i) => {
    let lo = 0,
      hi = 1
    for (let k = 0; k < 22; k++) {
      const m = (lo + hi) / 2
      if (cubic(m, 0, x1, x2, 1) < i / length) lo = m
      else hi = m
    }
    return cubic((lo + hi) / 2, a.value, y1, y2, b.value)
  })
}
type Distance = [value: number, out: number, outInfluence: number, into: number, inInfluence: number]
function distanceZoom([value, out, o, into, n]: Distance, seconds: number, rewind = false) {
  return (c: Clip, p: Project, f: number): Change => {
    const { from, length } = span(c, p, f, seconds)
    const z = speedCurve(
      length,
      seconds,
      { value, speed: out, influence: o },
      { value, speed: into, influence: n },
    )
    const scale = z.map((v) => c.scale * clamp(1 / Math.max(v, 0.01), 0.2, 6))
    const keys: NonNullable<Clip['keys']> = {
      ...c.keys,
      scale: keep(c.keys?.scale, line(scale, from, 0.004)),
      blur: keep(c.keys?.blur, [
        { frame: from, value: 0.85 },
        { frame: from + length, value: 0.85 },
      ]),
    }
    if (rewind) {
      // Plays forwards, then rewinds to the same frame.
      const frames = p.media.find((m) => m.id === c.media)!.frames,
        here = c.offset + from - (c.base ?? 0)
      const far = Math.min(frames - 1, here + Math.round(0.567 * fps(p.rate)))
      const path = Array.from({ length: length + 1 }, (_, i) => {
        const u = i / length,
          k = u < 0.514 ? u / 0.514 : (1 - u) / 0.486
        return here + (far - here) * (k * k * (3 - 2 * k))
      })
      const rest = c.length - 1 - (from - (c.base ?? 0)) - length
      keys.source = [
        ...(from > (c.base ?? 0) ? [{ frame: c.base ?? 0, value: c.offset }] : []),
        ...line(path, from, 0.15),
        ...(rest > 0 ? [{ frame: from + length + rest, value: Math.min(frames - 1, here + rest) }] : []),
      ]
    }
    return { keys, rig: { ...c.rig, edges: 'Mirror' } }
  }
}
const noise = (i: number, seed: number) => {
  const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453
  return (v - Math.floor(v)) * 2 - 1
}
const smoothNoise = (x: number, seed: number) => {
  const i = Math.floor(x),
    t = x - i,
    k = t * t * (3 - 2 * t)
  return noise(i, seed) * (1 - k) + noise(i + 1, seed) * k
}
/** Builds quickly to one hit in the middle and dies away. */
const spike = (u: number) => (u < 0.52 ? (u / 0.52) ** 7 : Math.exp(-(u - 0.52) * 13) * (1 - u) ** 0.3)
function jolt(
  c: Clip,
  p: Project,
  f: number,
  o: {
    seconds: number
    size: number
    rate: number
    turn: number
    light: number
    split: number
    steps?: boolean
  },
): Change {
  const { from, length } = span(c, p, f, o.seconds),
    hz = fps(p.rate),
    list = Array.from({ length: length + 1 }, (_, i) => i)
  const env = list.map((i) => spike(i / length)),
    wave = (i: number, seed: number) =>
      o.steps ? noise(Math.floor((i / hz) * o.rate), seed) : smoothNoise((i / hz) * o.rate, seed)
  const channel = (k: 'x' | 'y' | 'rotation', amount: number, seed: number, tolerance: number) =>
    keep(
      c.keys?.[k],
      line(
        list.map((i) => c[k] + wave(i, seed) * amount * env[i]),
        from,
        tolerance,
      ),
    )
  const pulse = (type: Fx['type'], rest: number, peak: number, flicker = 0): Fx => ({
    type,
    amount: rest,
    keys: line(
      list.map((i) =>
        clamp(
          rest + (peak - rest) * env[i] * (1 - flicker * (0.5 + 0.5 * noise(Math.floor(i / 3), 9))),
          0,
          1,
        ),
      ),
      from,
      0.01,
    ),
  })
  return {
    keys: {
      ...c.keys,
      x: channel('x', p.width * o.size, 1, 0.5),
      y: channel('y', p.height * o.size, 2, 0.5),
      rotation: channel('rotation', o.turn, 3, 0.05),
      blur: keep(c.keys?.blur, [
        { frame: from, value: 0.7 },
        { frame: from + length, value: 0.7 },
      ]),
    },
    rig: { ...c.rig, edges: 'Mirror' },
    effects: [
      ...(c.effects ?? []),
      ...(o.light ? [pulse('Exposure', 0.5, 0.5 + o.light, 0.35)] : []),
      ...(o.split ? [pulse('RGB split', 0, o.split)] : []),
    ].slice(0, 32),
  }
}
const move =
  (style: Zoom['style'], data: Partial<Zoom> = {}) =>
  (c: Clip, p: Project): Change => ({
    rig: {
      ...c.rig,
      edges: 'Mirror',
      zoom: {
        ...zoomDefault,
        style,
        frames: Math.min(c.length, Math.round(fps(p.rate) * (style === 'Smooth in' ? 60 : 0.45))),
        ...data,
      },
    },
  })
const rig =
  (data: Rig) =>
  (c: Clip): Change => ({ rig: { ...c.rig, ...data } })
export const motionTemplates: Template[] = [
  {
    id: 'mw-in',
    name: 'Microwave zoom in',
    group: 'Zooms',
    hint: 'Snaps in, holds, snaps back',
    make: distanceZoom([1, -15.376, 0.019, 14.926, 0.019], 1.067),
  },
  {
    id: 'mw-out',
    name: 'Microwave zoom out',
    group: 'Zooms',
    hint: 'Snaps out with mirrored edges',
    make: distanceZoom([0.635, 53.163, 0.019, -39.657, 0.019], 1.067),
  },
  {
    id: 'mw-in2',
    name: 'Extra microwave in',
    group: 'Zooms',
    hint: 'The same zoom, much deeper',
    make: distanceZoom([1, -38.321, 0.02, 19.376, 0.043], 1.067),
  },
  {
    id: 'mw-out2',
    name: 'Extra microwave out',
    group: 'Zooms',
    hint: 'The same zoom, much wider',
    make: distanceZoom([0.434, 70.813, 0.019, -59.009, 0.024], 1.067),
  },
  {
    id: 'rev-in',
    name: 'Reverse zoom in',
    group: 'Zooms',
    hint: 'Deep zoom while the clip rewinds',
    video: true,
    make: distanceZoom([1, -53.948, 0.017, 53.958, 0.017], 1.3, true),
  },
  {
    id: 'rev-out',
    name: 'Reverse zoom out',
    group: 'Zooms',
    hint: 'Wide zoom while the clip rewinds',
    video: true,
    make: distanceZoom([0.55, 54.569, 0.017, -54.495, 0.017], 1.32, true),
  },
  {
    id: 'push',
    name: 'Slow push in',
    group: 'Zooms',
    hint: 'Gentle zoom over the whole clip',
    make: move('Smooth in', { strength: 0.16, blur: 0.2 }),
  },
  {
    id: 'impact',
    name: 'Impact zoom',
    group: 'Zooms',
    hint: 'Hits hard and rebounds',
    make: move('Impact', { strength: 0.6 }),
  },
  {
    id: 'infinite',
    name: 'Zoom through',
    group: 'Transitions',
    hint: 'Flies out of this clip into the next',
    make: move('Infinite', { strength: 0.8, edge: 'Out', blur: 0.8 }),
  },
  {
    id: 'whip-l',
    name: 'Whip left',
    group: 'Transitions',
    hint: 'Fast slide with blur at the start',
    make: move('Whip left', { strength: 0.7, blur: 1 }),
  },
  {
    id: 'whip-r',
    name: 'Whip right',
    group: 'Transitions',
    hint: 'Fast slide with blur at the start',
    make: move('Whip right', { strength: 0.7, blur: 1 }),
  },
  {
    id: 'whip-u',
    name: 'Whip up',
    group: 'Transitions',
    hint: 'Fast slide with blur at the start',
    make: move('Whip up', { strength: 0.7, blur: 1 }),
  },
  {
    id: 'spin',
    name: 'Spin in',
    group: 'Transitions',
    hint: 'Twists into place',
    make: move('Custom', { strength: 0.5, turn: 180, blur: 0.9, edge: 'In', ease: 'Fast' }),
  },
  {
    id: 'flash',
    name: 'White flash',
    group: 'Transitions',
    hint: 'Bright cut for the drop',
    make: (c) => ({ transition: { type: 'White fade', frames: Math.min(10, c.length), edge: 'In' } }),
  },
  {
    id: 'burn',
    name: 'Film burn',
    group: 'Transitions',
    hint: 'Warm light leak at the cut',
    make: (c) => ({ transition: { type: 'Film burn', frames: Math.min(18, c.length), edge: 'In' } }),
  },
  {
    id: 'main-shake',
    name: 'Main shake',
    group: 'Shakes',
    hint: 'One heavy hit with flash and colour split',
    make: (c, p, f) =>
      jolt(c, p, f, { seconds: 0.97, size: 0.1, rate: 16, turn: 5, light: 0.16, split: 0.5 }),
  },
  {
    id: 'twitch',
    name: 'Twitch',
    group: 'Shakes',
    hint: 'Jumpy slides with flickering light',
    make: (c, p, f) =>
      jolt(c, p, f, {
        seconds: 1.9,
        size: 0.035,
        rate: 22,
        turn: 0,
        light: 0.14,
        split: 0.35,
        steps: true,
      }),
  },
  {
    id: 'handheld',
    name: 'Handheld',
    group: 'Shakes',
    hint: 'Subtle camera movement',
    make: rig({ shake: 'Handheld', amplitude: 0.45, frequency: 0.16, edges: 'Mirror' }),
  },
  {
    id: 'quake',
    name: 'Explosion',
    group: 'Shakes',
    hint: 'Big shake that fades out',
    make: rig({ shake: 'Explosion', amplitude: 0.9, frequency: 1, edges: 'Mirror' }),
  },
  {
    id: 'slowmo',
    name: 'Smooth slow-mo',
    group: 'Speed',
    hint: 'Fast, slow, fast with new in-between frames',
    video: true,
    make: (c, p) => {
      const frames = p.media.find((m) => m.id === c.media)!.frames,
        n = c.length - 1,
        base = c.base ?? 0
      const ease = (u: number) => clamp(u, 0, 1) ** 2 * (3 - 2 * clamp(u, 0, 1))
      const speed = (u: number) => 1.2 - 0.85 * (ease((u - 0.2) / 0.08) - ease((u - 0.72) / 0.08))
      const list = [0]
      for (let i = 1; i <= n; i++) list.push(list[i - 1] + speed((i - 0.5) / n))
      const fit = Math.min(1, (frames - 1 - c.offset) / list[n])
      return {
        keys: {
          ...c.keys,
          source: line(
            list.map((v) => c.offset + v * fit),
            base,
            0.15,
          ),
        },
        smoothFrames: true,
      }
    },
  },
  {
    id: 'rewind',
    name: 'Rewind',
    group: 'Speed',
    hint: 'Plays the clip backwards',
    video: true,
    make: (c, p) => ({
      keys: {
        ...c.keys,
        source: [
          {
            frame: c.base ?? 0,
            value: Math.min(p.media.find((m) => m.id === c.media)!.frames - 1, c.offset + c.length - 1),
          },
          { frame: (c.base ?? 0) + c.length - 1, value: c.offset },
        ],
      },
    }),
  },
]
const look =
  (effects: Fx[], more: Rig = {}) =>
  (c: Clip): Change => ({
    effects,
    ...(Object.keys(more).length ? { rig: { ...c.rig, ...more } } : {}),
  })
export const effectTemplates: Template[] = [
  {
    id: 'crisp',
    name: 'Crisp CC',
    group: 'Colour',
    hint: 'Sharp detail, soft glow, rich colour',
    make: look([
      { type: 'Sharpen', amount: 0.62 },
      { type: 'Bloom', amount: 0.2 },
      { type: 'Saturation', amount: 0.61 },
      { type: 'Curves', amount: 0.46 },
    ]),
  },
  {
    id: 'punchy',
    name: 'Punchy',
    group: 'Colour',
    hint: 'Brighter and more saturated',
    make: look([
      { type: 'Exposure', amount: 0.54 },
      { type: 'Saturation', amount: 0.69 },
    ]),
  },
  {
    id: 'mono',
    name: 'Black and white',
    group: 'Colour',
    hint: 'Deep contrast, no colour',
    make: look([
      { type: 'Saturation', amount: 0 },
      { type: 'Curves', amount: 0.42 },
      { type: 'Sharpen', amount: 0.3 },
    ]),
  },
  {
    id: 'warm',
    name: 'Warm film',
    group: 'Colour',
    hint: 'Golden tint with grain',
    make: look([
      { type: 'Tint', amount: 0.13, colour: '#ff9e36' },
      { type: 'Film grain', amount: 0.1 },
    ]),
  },
  {
    id: 'cold',
    name: 'Cold night',
    group: 'Colour',
    hint: 'Blue shadows, calm highlights',
    make: look([
      { type: 'Shadows', amount: 0.3, colour: '#1f6dff' },
      { type: 'Saturation', amount: 0.43 },
      { type: 'Curves', amount: 0.44 },
    ]),
  },
  {
    id: 'dream',
    name: 'Dream glow',
    group: 'Colour',
    hint: 'Soft light around bright areas',
    make: look([
      { type: 'Glow', amount: 0.34 },
      { type: 'Exposure', amount: 0.47 },
      { type: 'Saturation', amount: 0.58 },
    ]),
  },
  {
    id: 'vhs',
    name: 'VHS tape',
    group: 'Stylised',
    hint: 'Lines, noise and colour bleed',
    make: look([
      { type: 'VHS', amount: 0.3 },
      { type: 'Colour fringe', amount: 0.3 },
      { type: 'Film grain', amount: 0.16 },
    ]),
  },
  {
    id: 'crt',
    name: 'Old TV',
    group: 'Stylised',
    hint: 'Curved screen with scan lines',
    make: look([
      { type: 'CRT', amount: 0.55 },
      { type: 'RGB split', amount: 0.14 },
    ]),
  },
  {
    id: 'comic',
    name: 'Comic dots',
    group: 'Stylised',
    hint: 'Printed halftone over strong colour',
    make: look([
      { type: 'Saturation', amount: 0.75 },
      { type: 'Halftone', amount: 0.32 },
      { type: 'Outline', amount: 0.5, colour: '#101014' },
    ]),
  },
  {
    id: 'glitch',
    name: 'Glitch',
    group: 'Stylised',
    hint: 'Broken blocks and split colour',
    make: look([
      { type: 'Glitch', amount: 0.4 },
      { type: 'RGB split', amount: 0.35 },
    ]),
  },
  {
    id: 'trail',
    name: 'Light trails',
    group: 'Time',
    hint: 'Bright movement leaves a trail',
    video: true,
    make: rig({ echo: 0.75, delay: 3, trail: 'Trail' }),
  },
  {
    id: 'ghost',
    name: 'Ghosts',
    group: 'Time',
    hint: 'Faded copies of earlier frames',
    video: true,
    make: rig({ echo: 0.7, delay: 5, trail: 'Ghost' }),
  },
  {
    id: 'slit',
    name: 'Time slices',
    group: 'Time',
    hint: 'The bottom runs later than the top',
    video: true,
    make: rig({ time: 1, delay: 5, pattern: 'Rows' }),
  },
  {
    id: 'liquid',
    name: 'Liquid',
    group: 'Distort',
    hint: 'Heat haze over the picture',
    make: rig({ turbulence: 0.35 }),
  },
  {
    id: 'fisheye',
    name: 'Fisheye',
    group: 'Distort',
    hint: 'Bulging lens',
    make: rig({ lens: -0.9, edges: 'Mirror' }),
  },
  {
    id: 'sparks',
    name: 'Sparks',
    group: 'Overlays',
    hint: 'Embers drifting upwards',
    make: rig({ particles: 'Sparks', density: 0.6 }),
  },
  {
    id: 'snow',
    name: 'Snow',
    group: 'Overlays',
    hint: 'Soft falling snow',
    make: rig({ particles: 'Snow', density: 0.6 }),
  },
  {
    id: 'rain',
    name: 'Rain',
    group: 'Overlays',
    hint: 'Fast streaks',
    make: rig({ particles: 'Rain', density: 0.7 }),
  },
]
export type TextTemplate = {
  id: string
  name: string
  group: string
  sample: string
  style: Partial<Title> & { scale?: number }
}
const plain: Partial<Title> = {
  second: undefined,
  stroke: '#131318',
  width: 0,
  glow: 0,
  shadow: 0.35,
  depth: 0,
  bevel: 0,
  texture: 0,
  path: 0,
  tracking: 0,
  slant: 0,
  animate: 'Character',
  animation: 'Rise',
  interval: 2,
  duration: 14,
}
const text = (
  id: string,
  name: string,
  group: string,
  sample: string,
  style: TextTemplate['style'],
): TextTemplate => ({ id, name, group, sample, style: { ...plain, ...style } })
export const textTemplates: TextTemplate[] = [
  text('spinpop', 'Spin pop', 'Animated', 'SPIN POP', {
    font: 'Archivo Black',
    fill: '#ffffff',
    shadow: 0.6,
    animation: 'Spin pop',
    duration: 15,
    interval: 2,
  }),
  text('expand', 'Slow expand', 'Animated', 'EXPAND', {
    font: 'Bebas Neue',
    fill: '#f4f1ea',
    animation: 'Slow expand',
    duration: 20,
    interval: 1,
    tracking: 8,
    scale: 0.85,
  }),
  text('crash', 'Crash in', 'Animated', 'CRASH', {
    font: 'Anton',
    fill: '#fff9e6',
    stroke: '#16111a',
    depth: 4,
    width: 2,
    slant: -0.12,
    animation: 'Crash zoom',
  }),
  text('whip', 'Whip in', 'Animated', 'Whip in', {
    font: 'Permanent Marker',
    fill: '#ff4a24',
    stroke: '#2c0603',
    width: 2,
    slant: -0.14,
    animation: 'Whip',
  }),
  text('type', 'Typewriter', 'Animated', 'typing it out', {
    font: 'Space Grotesk',
    fill: '#ffffff',
    shadow: 0.2,
    animation: 'Typewriter',
    interval: 3,
    duration: 1,
    scale: 0.55,
  }),
  text('wave', 'Wave', 'Animated', 'wavy', {
    font: 'Unbounded',
    fill: '#ffe456',
    stroke: '#2b1216',
    width: 3,
    animation: 'Wave',
  }),
  text('deepglow', 'Deep glow', 'Glow', 'GLOW', {
    font: 'Archivo Black',
    fill: '#ffec3d',
    stroke: '#5a0b00',
    width: 1,
    glow: 1,
    shadow: 0.9,
    animation: 'Focus',
  }),
  text('lava', 'Lava', 'Glow', 'LAVA', {
    font: 'Anton',
    fill: '#ffe34f',
    second: '#ff3b0a',
    stroke: '#3c0600',
    width: 5,
    glow: 0.45,
    texture: 0.25,
    bevel: 0.35,
    animation: 'Elastic',
  }),
  text('neon', 'Neon sign', 'Glow', 'Neon', {
    font: 'Orbitron',
    fill: '#dcfbff',
    stroke: '#00c2ff',
    width: 2,
    glow: 0.9,
    shadow: 0.1,
    animation: 'Flicker',
    interval: 1,
    duration: 18,
  }),
  text('caption', 'Bold caption', 'Captions', 'say something', {
    font: 'Archivo Black',
    fill: '#ffffff',
    stroke: '#000000',
    width: 9,
    shadow: 0.2,
    animate: 'Word',
    animation: 'Overshoot',
    interval: 5,
    duration: 8,
    scale: 0.55,
  }),
  text('caption2', 'Round caption', 'Captions', 'say something', {
    font: 'Baloo 2',
    fill: '#ffdf3a',
    stroke: '#1a1200',
    width: 9,
    shadow: 0.3,
    animate: 'Word',
    animation: 'Rise',
    interval: 5,
    duration: 8,
    scale: 0.6,
  }),
  text('sub', 'Clean subtitle', 'Captions', 'quiet and simple', {
    font: 'Space Grotesk',
    fill: '#ffffff',
    shadow: 0.8,
    animate: 'None',
    scale: 0.38,
  }),
  text('block', 'Block 3D', 'Solid', 'BLOCK', {
    font: 'Archivo Black',
    fill: '#fcfbff',
    stroke: '#f04d22',
    width: 2,
    depth: 12,
    slant: -0.1,
    animation: 'Elastic',
  }),
  text('chrome', 'Chrome', 'Solid', 'CHROME', {
    font: 'Teko',
    fill: '#f7fbff',
    second: '#7c8fa8',
    stroke: '#1c2530',
    width: 3,
    bevel: 0.6,
    slant: -0.16,
    animation: 'Slide down',
    scale: 1.15,
  }),
  text('cinema', 'Film title', 'Solid', 'Chapter One', {
    font: 'Playfair Display',
    fill: '#ffdfad',
    shadow: 0.5,
    animation: 'Focus',
    interval: 3,
    duration: 24,
    scale: 0.7,
  }),
  text('stencil', 'Stencil', 'Solid', 'STENCIL', {
    font: 'Black Ops One',
    fill: '#efe2b7',
    stroke: '#0d1516',
    texture: 0.2,
    animation: 'Slide down',
    scale: 0.85,
  }),
]
