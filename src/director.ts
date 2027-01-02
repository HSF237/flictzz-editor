import { duration, fps, place, uid, type Clip, type Command, type Project } from './model'
import { titles } from './look'
import type { Grid } from './motion'
import { zoomDefault, type Rig, type Zoom } from './rig'
import { velocityKeys } from './velocity'
// Turns a short written brief into a complete, editable sequence. Rules only: no
// online model is used. Connected agents can call it and then refine the result.
export type Brief = {
  text: string
  media?: string[]
  music?: string
  /** Strong movement in each video, in source frames. */
  moments?: Record<string, number[]>
}
const has = (s: string, r: RegExp) => r.test(s)
export function readBrief(text: string) {
  const s = text.toLowerCase()
  const seconds = s.match(/(\d+(?:\.\d+)?)\s*(?:s\b|sec|second)/)
  const mood = has(s, /\b(hype|fast|aggressive|phonk|funk|hard|insane|crazy|velocity|energy)/)
    ? 'Hype'
    : has(s, /\b(sad|slow|calm|cinematic|emotional|nostalgi|dream|soft|chill)/)
      ? 'Calm'
      : 'Balanced'
  return {
    mood: mood as 'Hype' | 'Calm' | 'Balanced',
    seconds: seconds ? Math.max(2, Math.min(180, +seconds[1])) : undefined,
    colour: has(s, /black (and|&|n) white|\bb\s*&\s*w\b|monochrome/)
      ? 'Black and white'
      : has(s, /\b(vhs|retro|tape|90s|old)/)
        ? 'VHS'
        : has(s, /\b(warm|golden|sunset|film)/)
          ? 'Warm film'
          : has(s, /\b(punchy|vivid|saturated|colou?rful)/)
            ? 'Punchy'
            : undefined,
    shake: !has(s, /\b(no|without|less) shak/),
    flash: !has(s, /\b(no|without|less) flash/),
    ramps: !has(s, /\b(no|without) (speed|velocity|ramp|slow)/),
    title: text.match(/["“]([^"”]{1,80})["”]/)?.[1],
  }
}
const looks: Record<string, NonNullable<Clip['effects']>> = {
  'Black and white': [
    { type: 'Saturation', amount: 0 },
    { type: 'Curves', amount: 0.45 },
  ],
  VHS: [
    { type: 'VHS', amount: 0.22 },
    { type: 'Colour fringe', amount: 0.11 },
  ],
  'Warm film': [
    { type: 'Tint', amount: 0.13, colour: '#ff9e36' },
    { type: 'Film grain', amount: 0.1 },
  ],
  Punchy: [
    { type: 'Exposure', amount: 0.54 },
    { type: 'Saturation', amount: 0.69 },
  ],
}
export function direct(p: Project, brief: Brief, sound: (media: string) => Grid | undefined) {
  const b = readBrief(brief.text),
    hz = fps(p.rate)
  const chosen = brief.media?.length
    ? p.media.filter((m) => brief.media!.includes(m.id))
    : p.media.filter((m) => m.kind !== 'audio')
  const shots = chosen.filter((m) => m.kind !== 'audio')
  if (!shots.length) throw Error('Import some videos or images first.')
  const music = brief.music
    ? p.media.find((m) => m.id === brief.music && m.audio)
    : p.media.find((m) => m.kind === 'audio')
  if (brief.music && !music) throw Error('Choose a song from the media bin.')
  const grid = music ? sound(music.id) : undefined
  const total = Math.round(
    Math.min(
      (b.seconds ?? (music ? 20 : Math.min(15, shots.length * 2))) * hz,
      music?.frames ?? Infinity,
    ),
  )
  if (total < hz) throw Error('The song is shorter than one second. Choose another one.')
  const at = duration(p),
    notes: string[] = []
  // Start the song so that the drop lands about a third of the way in.
  const drop = grid?.drop ?? undefined
  const offset =
    music && drop !== undefined
      ? Math.max(0, Math.min(music.frames - total, Math.round(drop - total * 0.35)))
      : 0
  const hit =
    drop !== undefined && drop - offset > 0 && drop - offset < total ? drop - offset : undefined
  const beats = (grid?.beats ?? []).map((f) => f - offset).filter((f) => f >= 0 && f < total)
  const before = b.mood === 'Hype' ? 2 : 4,
    after = b.mood === 'Hype' ? 1 : b.mood === 'Calm' ? 4 : 2
  const cuts = new Set([0])
  if (beats.length > 3) {
    let count = 0
    for (const f of beats) {
      const pace = hit !== undefined && f >= hit ? after : before
      if (hit !== undefined && Math.abs(f - hit) < 4) {
        cuts.add(hit)
        count = 0
      } else if (++count % pace === 0) cuts.add(f)
    }
    if (hit !== undefined) cuts.add(hit)
  } else {
    const gap = Math.round(hz * (b.mood === 'Hype' ? 0.7 : b.mood === 'Calm' ? 2.4 : 1.4))
    for (let f = gap; f < total; f += gap) cuts.add(f)
    notes.push(
      music ? 'No steady beat found, so cuts are evenly spaced.' : 'No song, so cuts are evenly spaced.',
    )
  }
  const min = Math.round(hz * 0.16)
  const list = [...cuts]
    .sort((a, b) => a - b)
    .filter((f) => hit === undefined || f >= hit || hit - f >= min || !f)
    .filter((f, i, all) => !i || f === hit || f - all[i - 1] >= min)
    .filter((f) => !f || total - f >= min)
  const video = uid(),
    out: Command[] = [
      { op: 'track', value: { id: video, name: 'Director video', locked: false, muted: false } },
    ]
  const colour = b.colour ? looks[b.colour] : []
  const uses = new Map<string, number>()
  let ramped = 0
  list.forEach((start, i) => {
    const length = (list[i + 1] ?? total) - start
    if (length < 1) return
    const m = shots[i % shots.length],
      turn = uses.get(m.id) ?? 0,
      rounds = Math.ceil(list.length / shots.length)
    uses.set(m.id, turn + 1)
    const c: Clip = { ...place(m, video, at + start, length), volume: 0 }
    const drops = hit !== undefined && start === hit,
      late = hit !== undefined && start >= hit
    if (m.kind === 'video') {
      const moments = brief.moments?.[m.id] ?? [],
        free = Math.max(0, m.frames - length)
      const target = moments.length
        ? moments[turn % moments.length] - Math.round(length * 0.25)
        : Math.round((free * (turn + 0.5)) / Math.max(1, rounds))
      c.offset = Math.max(0, Math.min(free, target))
      if (m.frames < length) {
        // Stretch short footage over the whole shot instead of leaving a gap.
        c.offset = 0
        c.keys = {
          source: [
            { frame: 0, value: 0 },
            { frame: length - 1, value: m.frames - 1 },
          ],
        }
      } else if (
        b.ramps &&
        (late || b.mood === 'Hype') &&
        length > hz * 0.3 &&
        m.frames - c.offset > 8
      ) {
        c.keys = {
          source: velocityKeys(
            c,
            m.frames,
            [],
            { style: drops ? 'Snap' : 'Hit', strength: b.mood === 'Calm' ? 0.25 : 0.6, speed: 1.5 },
            moments,
          ),
        }
        ramped++
      }
    }
    const rig: Rig = {}
    const zoom = (style: Zoom['style'], strength: number) =>
      (rig.zoom = {
        ...zoomDefault,
        style,
        strength,
        frames: Math.min(length, style === 'Smooth in' ? length : Math.round(hz * 0.35)),
      })
    if (drops) {
      zoom('Impact', 0.6)
      if (b.shake) Object.assign(rig, { shake: 'Impact', amplitude: 0.5, frequency: 1 })
      if (b.flash) c.transition = { type: 'White fade', frames: Math.min(8, length), edge: 'In' }
    } else if (b.mood === 'Calm' || (!late && b.mood !== 'Hype')) zoom('Smooth in', 0.1)
    else if (i % 4 === 1) zoom('Whip left', 0.5)
    else if (i % 4 === 3) zoom('Whip right', 0.5)
    else zoom('Impact', 0.22)
    c.rig = rig
    if (colour.length) c.effects = structuredClone(colour)
    if (start + length >= total && length > 12)
      c.keys = {
        ...c.keys,
        opacity: [
          { frame: Math.max(0, length - Math.round(hz * 0.5)), value: 1 },
          { frame: length - 1, value: 0 },
        ],
      }
    out.push({ op: 'add', value: c })
  })
  if (music) {
    const track = uid()
    out.push(
      { op: 'track', value: { id: track, name: 'Audio director', locked: false, muted: false } },
      {
        op: 'add',
        value: {
          ...place(music, track, at, total),
          offset,
          sound: { fadeOut: Math.min(total, Math.round(hz * 0.5)) },
        },
      },
    )
  }
  const first = out.find((x) => x.op === 'add')
  if (b.title && first?.op === 'add') {
    const start = at + (hit ?? 0)
    out.push(
      ...titles(
        first.value,
        [{ start, end: Math.min(at + total, start + Math.round(hz * 2)), text: b.title }],
        {
          size: Math.round(p.width / 9),
          animate: 'Character',
          animation: b.mood === 'Calm' ? 'Focus' : 'Crash zoom',
        },
      ),
    )
  }
  if (hit !== undefined) out.push({ op: 'marker', value: { id: uid(), frame: at + hit, label: 'Drop' } })
  const n = out.filter((x) => x.op === 'add' && x.value.track === video).length
  notes.unshift(
    `${n} shots from ${Math.min(n, shots.length)} files over ${(total / hz).toFixed(1)} seconds.`,
    `${b.mood} pace${b.colour ? ', ' + b.colour.toLowerCase() : ''}.`,
    ...(beats.length > 3
      ? [
          `Cuts follow ${grid!.bpm} BPM${hit !== undefined ? `, with the drop at ${(hit / hz).toFixed(1)} s` : ''}.`,
        ]
      : []),
    ...(ramped ? [`${ramped} speed ramps.`] : []),
    ...(b.title ? [`Title “${b.title}”.`] : []),
  )
  return { commands: out, notes, start: at, shots: n }
}
