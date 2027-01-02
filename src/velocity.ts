import type { Clip, Project } from './model'
import { clamp, local, snapPoints, type Key } from './motion'
// Speed ramps built from beats and movement. The result is ordinary source keys,
// so every ramp stays editable in the graph.
export const velocityStyles = ['Hit', 'Snap', 'Pulse', 'Glide'] as const
export type Velocity = { style: (typeof velocityStyles)[number]; strength: number; speed: number }
export const velocityHints: Record<Velocity['style'], string> = {
  Hit: 'Slow right after each beat, then rushes into the next one.',
  Snap: 'Fast on each beat, then settles into slow motion.',
  Pulse: 'Slow on the beats, fast between them.',
  Glide: 'Fast on the beats, slow between them.',
}
function shape(style: Velocity['style'], strength: number, u: number) {
  const e = 1 + 3.2 * strength
  if (style === 'Hit') return u ** e
  if (style === 'Snap') return 1 - (1 - u) ** e
  const a = u < 0.5 ? 2 * u : 2 - 2 * u,
    half = style === 'Pulse' ? a ** e / 2 : (1 - (1 - a) ** e) / 2
  return u < 0.5 ? half : 1 - half
}
/** Remove samples that a straight line between their neighbours already describes. */
export function simplify(list: number[], tolerance: number) {
  const keep = new Set([0, list.length - 1])
  const work: [number, number][] = [[0, list.length - 1]]
  while (work.length) {
    const [a, b] = work.pop()!
    let worst = tolerance,
      at = -1
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(list[i] - (list[a] + ((list[b] - list[a]) * (i - a)) / (b - a)))
      if (d > worst) {
        worst = d
        at = i
      }
    }
    if (at > 0) {
      keep.add(at)
      work.push([a, at], [at, b])
    }
  }
  return [...keep].sort((a, b) => a - b)
}
/** `beats` and `moments` are in clip frames and source frames. */
export function velocityKeys(
  c: Pick<Clip, 'length' | 'offset' | 'base'>,
  frames: number,
  beats: number[],
  o: Velocity,
  moments: number[] = [],
): Key[] {
  const n = c.length - 1
  if (n < 4) throw Error('This clip is too short for a speed ramp.')
  const room = frames - 1 - c.offset
  if (room < 2) throw Error('This clip starts at the end of its footage. Move its in point back.')
  const span = Math.min(room, n * o.speed),
    marks = [0]
  for (const b of [...beats].sort((a, b) => a - b))
    if (b - marks.at(-1)! >= 4 && n - b >= 4) marks.push(b)
  marks.push(n)
  // Put strong movement on the beat when it is close enough.
  const source = marks.map((m) => (span * m) / n)
  for (let i = 1; i < source.length - 1; i++) {
    const near = moments
      .map((m) => m - c.offset)
      .filter(
        (m) => m > source[i - 1] + 1 && m < source[i + 1] - 1 && Math.abs(m - source[i]) < span / 4,
      )
      .sort((a, b) => Math.abs(a - source[i]) - Math.abs(b - source[i]))[0]
    if (near !== undefined) source[i] = near
  }
  const list: number[] = []
  for (let i = 0, s = 0; i <= n; i++) {
    while (s < marks.length - 2 && i >= marks[s + 1]) s++
    const u = (i - marks[s]) / (marks[s + 1] - marks[s])
    list.push(c.offset + source[s] + (source[s + 1] - source[s]) * shape(o.style, o.strength, u))
  }
  return simplify(list, 0.3).map((i) => ({
    frame: i + (c.base ?? 0),
    value: +clamp(list[i], 0, frames - 1).toFixed(3),
  }))
}
/** Beats inside a clip, measured from its first frame. */
export const clipBeats = (p: Project, c: Clip, hitsOnly = false) =>
  (hitsOnly ? (p.grid?.hits ?? []) : snapPoints(p.grid))
    .filter((f) => f > c.start && f < c.start + c.length)
    .map((f) => local(c, f) - (c.base ?? 0))
