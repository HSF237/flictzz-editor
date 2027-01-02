import { rigSchema } from './rig'
import { slot } from './reference'
import { cutoutProps } from './cutout'
import { lookProps, saved } from './look'
import { motionProps, grid } from './motion'
import { z } from 'zod'

export const id = z
  .string()
  .regex(/^[\w-]{1,80}$/)
  .refine((v) => !(v in Object.prototype), 'Use a unique non-reserved ID.')
export const frame = z.int().min(0).max(100_000_000)
const name = z.string().trim().min(1).max(255)
const rate = z.enum(['24000/1001', '25/1', '30/1', '60/1'])
const size = z.int().min(16).max(4096).multipleOf(2)
export const settings = z.strictObject({ width: size, height: size, rate, name })
export const media = z.strictObject({
  id,
  name,
  path: z
    .string()
    .min(1)
    .max(2048)
    .refine((p) => !/^([/\\]|\w+:)|[\0\r\n]/.test(p), 'Use a relative file path.'),
  frames: frame.min(1),
  width: frame,
  height: frame,
  audio: z.boolean(),
  kind: z.enum(['video', 'image', 'audio']),
})
export const track = z.strictObject({
  id,
  name,
  locked: z.boolean(),
  muted: z.boolean(),
  mix: z
    .strictObject({
      gain: z.number().min(0).max(3),
      pan: z.number().min(-1).max(1),
      solo: z.boolean(),
      silent: z.boolean(),
      send: z.number().min(0).max(1),
    })
    .optional(),
})
export const props = z.strictObject({
  ...motionProps,
  rig: rigSchema.optional(),
  ...lookProps,
  ...cutoutProps,
  start: frame,
  length: frame.min(1),
  offset: frame,
  track: id,
  x: z.number().min(-20000).max(20000),
  y: z.number().min(-20000).max(20000),
  scale: z.number().min(0.01).max(20),
  rotation: z.number().min(-36000).max(36000),
  opacity: z.number().min(0).max(1),
  volume: z.number().min(0).max(4),
})
export const clip = props.extend({ id, media: id })
export const marker = z.strictObject({ id, frame, label: name })
const brand = z.strictObject({
  signature: z.string().trim().min(1).max(32),
  outro: z.string().trim().min(1).max(32),
  font: z.string().regex(/^[\w -]{1,80}$/),
  ink: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  logo: id.optional(),
})
const schema = settings.extend({
  kit: brand.optional(),
  version: z.literal(1),
  grid: grid.optional(),
  slots: z.array(slot).optional(),
  presets: z.array(saved).optional(),
  tracks: z.array(track).min(1),
  media: z.array(media),
  clips: z.array(clip),
  markers: z.array(marker),
})
export type Project = z.infer<typeof schema>
export type Clip = z.infer<typeof clip>
export type Media = z.infer<typeof media>
export type Rate = Project['rate']
export const command = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('preset'), value: saved }),
  z.strictObject({ op: z.literal('kit'), value: brand }),
  z.strictObject({ op: z.literal('slots'), value: z.array(slot) }),
  z.strictObject({ op: z.literal('beats'), value: grid.nullable() }),
  z.strictObject({ op: z.literal('settings'), value: settings.partial() }),
  z.strictObject({ op: z.literal('import'), value: media }),
  z.strictObject({ op: z.literal('relink'), id, value: media }),
  z.strictObject({ op: z.literal('add'), value: clip }),
  z.strictObject({ op: z.literal('update'), id, value: props.partial() }),
  z.strictObject({ op: z.literal('remove'), id, ripple: z.boolean().optional() }),
  z.strictObject({ op: z.literal('replace'), id, media: id }),
  z.strictObject({ op: z.literal('split'), id, at: frame, right: id }),
  z.strictObject({ op: z.literal('track'), value: track }),
  z.strictObject({ op: z.literal('dropTrack'), id }),
  z.strictObject({ op: z.literal('marker'), value: marker }),
  z.strictObject({ op: z.literal('dropMarker'), id }),
])
export type Command = z.infer<typeof command>
export const uid = () => crypto.randomUUID()
export function fresh(name = 'Untitled edit'): Project {
  return {
    version: 1,
    name,
    width: 1080,
    height: 1080,
    rate: '60/1',
    media: [],
    clips: [],
    markers: [],
    tracks: ['Video 1', 'Video 2', 'Audio 1'].map((name, i) => ({
      id: 't' + i,
      name,
      muted: false,
      locked: false,
    })),
  }
}
export const end = (c: Clip) => c.start + c.length
export const duration = (p: Project) => p.clips.reduce((n, c) => Math.max(n, end(c)), 0)
export const fps = (r: Rate) => {
  const [n, d] = r.split('/').map(Number)
  return n / d
}
export const samples = (r: Rate, f: number) => {
  const [n, d] = r.split('/').map(Number)
  return Math.round((f * 48000 * d) / n)
}
export function timecode(f: number, r: Rate) {
  const hz = Math.round(fps(r))
  return [Math.floor(f / (hz * 3600)), Math.floor(f / (hz * 60)) % 60, Math.floor(f / hz) % 60, f % hz]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
export function place(m: Media, track: string, start: number, length = m.frames): Clip {
  return {
    id: uid(),
    media: m.id,
    track,
    start,
    offset: 0,
    length,
    x: 0,
    y: 0,
    scale: 1,
    opacity: 1,
    rotation: 0,
    volume: 1,
  }
}
export function find<T extends { id: string }>(list: T[], id: string) {
  const item = list.find((x) => x.id === id)
  if (!item) throw Error('Unknown ID ' + id + '. Refresh the project and select an existing item.')
  return item
}
export function layers(p: Project, f: number) {
  return p.tracks
    .filter((t) => !t.muted)
    .flatMap((t) => p.clips.filter((c) => c.track === t.id && c.start <= f && end(c) > f))
}
export function validate(raw: unknown) {
  const p = schema.parse(raw)
  for (const list of [p.tracks, p.media, p.clips, p.markers])
    if (new Set(list.map((i) => i.id)).size !== list.length) throw Error('Duplicate ID. Use a new ID.')
  if (p.kit?.logo && find(p.media, p.kit.logo).kind !== 'image')
    throw Error('Choose an image as your logo.')
  const ends = new Map<string, number>()
  for (const c of [...p.clips].sort((a, b) => a.start - b.start)) {
    if (c.rig?.parent === c.id) throw Error('A layer cannot parent itself.')
    const m = find(p.media, c.media)
    find(p.tracks, c.track)
    if (c.keys?.source?.some((k) => k.value < 0 || k.value > m.frames - 1))
      throw Error('Source keyframes must stay within the source.')
    if (!c.title && m.kind !== 'image' && !c.keys?.source?.length && c.offset + c.length > m.frames)
      throw Error('Clip extends past its source. Shorten the clip.')
    if (c.start < (ends.get(c.track) ?? 0))
      throw Error('Clips overlap. Choose another track or an empty interval.')
    ends.set(c.track, end(c))
  }
  return p
}
function unlocked(p: Project, id: string) {
  const t = find(p.tracks, id)
  if (t.locked) throw Error(t.name + ' is locked. Unlock it before editing.')
}
function apply(p: Project, a: Command) {
  switch (a.op) {
    case 'preset':
      p.presets = [...(p.presets ?? []).filter((x) => x.name !== a.value.name), a.value]
      return
    case 'kit':
      p.kit = a.value
      return
    case 'slots':
      p.slots = a.value
      return
    case 'beats':
      p.grid = a.value ?? undefined
      return
    case 'settings':
      if (a.value.rate && a.value.rate !== p.rate && p.media.length)
        throw Error('Choose the project rate before importing media.')
      Object.assign(p, a.value)
      return
    case 'import':
      p.media.push(a.value)
      return
    case 'relink':
      if (a.id !== a.value.id) throw Error('Keep the original media ID.')
      for (const c of p.clips) if (c.media === a.id) unlocked(p, c.track)
      Object.assign(find(p.media, a.id), a.value)
      return
    case 'add':
      unlocked(p, a.value.track)
      p.clips.push(a.value)
      return
    case 'track': {
      const t = p.tracks.find((t) => t.id === a.value.id)
      if (!t) p.tracks.push(a.value)
      else {
        if (
          t.locked &&
          (t.name !== a.value.name ||
            t.muted !== a.value.muted ||
            JSON.stringify(t.mix) !== JSON.stringify(a.value.mix))
        )
          unlocked(p, t.id)
        Object.assign(t, a.value)
      }
      return
    }
    case 'dropTrack':
      unlocked(p, a.id)
      if (p.clips.some((c) => c.track === a.id))
        throw Error('Move the clips before deleting this track.')
      p.tracks = p.tracks.filter((t) => t.id !== a.id)
      return
    case 'marker':
      p.markers = p.markers.filter((m) => m.id !== a.value.id).concat(a.value)
      return
    case 'dropMarker':
      find(p.markers, a.id)
      p.markers = p.markers.filter((m) => m.id !== a.id)
      return
  }
  const c = find(p.clips, a.id)
  unlocked(p, c.track)
  switch (a.op) {
    case 'update':
      if (a.value.track) unlocked(p, a.value.track)
      if (
        (c.keys || c.rig?.react?.length || c.effects?.some((x) => x.react)) &&
        a.value.base === undefined &&
        a.value.start !== undefined &&
        a.value.offset !== undefined &&
        a.value.offset - c.offset === a.value.start - c.start
      )
        c.base = Math.max(0, (c.base ?? 0) + a.value.start - c.start)
      Object.assign(c, a.value)
      return
    case 'replace':
      c.media = a.media
      return
    case 'remove':
      p.clips = p.clips.filter((b) => b !== c)
      if (a.ripple)
        for (const b of p.clips) if (b.track === c.track && b.start >= end(c)) b.start -= c.length
      return
    case 'split': {
      const n = a.at - c.start
      if (n <= 0 || n >= c.length) throw Error('Move the playhead inside the clip.')
      p.clips.push({
        ...c,
        ...(c.rig || c.keys || c.effects || c.title ? { base: (c.base ?? 0) + n } : {}),
        id: a.right,
        start: a.at,
        length: c.length - n,
        offset: c.offset + n,
      })
      c.length = n
    }
  }
}
type Change = { before: Project; after: Project; actor: string; label: string; session: string }
export class Editor {
  project: Project
  revision = 0
  past: Change[] = []
  future: Change[] = []
  log: { revision: number; actor: string; label: string; session: string }[] = []
  constructor(p = fresh()) {
    this.project = validate(p)
  }
  guard(rev: number) {
    if (rev !== this.revision)
      throw Error(
        'Stale revision. Now ' +
          this.revision +
          ' after ' +
          (this.log.at(-1)?.label ?? 'opening project') +
          '. Refresh before retrying.',
      )
  }
  record(label: string, actor: string, session: string) {
    this.log.push({ revision: ++this.revision, actor, label, session })
  }
  edit(actions: Command[], rev = this.revision, actor = 'You', session = '', dry = false) {
    this.guard(rev)
    const batch = z.array(command).min(1).max(1000).parse(actions)
    const draft = structuredClone(this.project)
    for (const a of batch) apply(draft, a)
    const after = validate(draft),
      label = batch.map((a) => a.op + ('id' in a ? ' ' + a.id.slice(0, 6) : '')).join(', ')
    if (!dry) {
      this.past.push({ before: this.project, after, label, actor, session })
      this.future = []
      this.project = after
      this.record(label, actor, session)
    }
    return after
  }
  restore(p: Project, actor: string, session: string, label: string) {
    const after = validate(p)
    this.past.push({ before: this.project, after, actor, session, label })
    this.future = []
    this.project = after
    this.record(label, actor, session)
  }
  travel(
    dir: 'undo' | 'redo',
    rev = this.revision,
    actor = 'You',
    session = '',
    dry = false,
    whole = false,
  ) {
    this.guard(rev)
    const back = dir === 'undo',
      src = back ? this.past : this.future,
      dst = back ? this.future : this.past
    const last = src.at(-1)
    if (!last) throw Error('No changes to ' + dir + '.')
    let n = 1
    if (whole && last.session) while (src.at(-1 - n)?.session === last.session) n++
    const result = src.at(-n)![back ? 'before' : 'after']
    if (!dry) {
      while (n--) dst.push(src.pop()!)
      this.project = result
      this.record(dir + ' · ' + last.label, actor, session)
    }
    return result
  }
}
