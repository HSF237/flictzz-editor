import { modes, type Desk } from './reference'
import { selection, green, behind } from './cutout'
import { cached } from './flow'
import { direct } from './director'
import { clipBeats, velocityKeys, velocityStyles } from './velocity'
import { bandLevels, bands, reactTargets, withoutLevels } from './react'
import { readFile } from 'node:fs/promises'
import {
  kinds,
  transitions,
  blends,
  fx,
  transition,
  saved,
  fonts,
  titles,
  title,
  timedWords,
} from './look'
import { channel, points, automation, grid, handles, audioProps } from './motion'
import type { Envelope } from './sound'
import { z } from 'zod'
import { join, basename } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { allowed, type Catalog, type Client } from './transport'
import {
  frame,
  id,
  track,
  props,
  marker,
  settings,
  duration,
  place,
  find,
  uid,
  end,
  fresh,
  type Command,
  type Editor,
  type Project,
} from './model'
import { exists, source, json, rebase } from './storage'
import { single } from './analysis'
import type { Asset, Snapshot, Job, Analysis } from './shared'
export type Access = {
  folders: string[]
  edit: Record<Client, boolean>
  cutModel: string
  model: string
}
type Context = {
  desk: Desk
  access: Access
  root: string
  editor: () => Editor
  file: () => string
  snapshot: () => Snapshot
  ready: () => string[]
  jobs: Map<string, Job>
  serial: <T>(fn: () => Promise<T>) => Promise<T>
  changed: (refresh: boolean, dirty?: boolean) => Promise<void>
  save: (path?: string) => Promise<void>
  work: <T>(fn: string, ...args: unknown[]) => Promise<T>
}
const paged = { skip: frame.default(0), limit: z.int().min(1).max(100).default(25) }
const edit = { revision: frame, dry_run: z.boolean().default(false) }
const file = z.string().min(1).max(2048)
const frames = z.array(frame).min(1).max(12)
const batch = <T extends z.ZodType>(x: T) => z.array(x).min(1).max(250)
function page<T>(all: T[], arg: { skip: number; limit: number }) {
  return { total: all.length, items: all.slice(arg.skip, arg.skip + arg.limit) }
}
const sameLocks = (p: Project, b: Project) => {
  for (const t of p.tracks.filter((t) => t.locked)) {
    if (
      !isDeepStrictEqual(
        t,
        b.tracks.find((v) => v.id === t.id),
      ) ||
      !isDeepStrictEqual(
        p.clips.filter((c) => c.track === t.id),
        b.clips.filter((c) => c.track === t.id),
      )
    )
      throw Error('Track locked. Ask the editor to unlock it first.')
  }
}
export function createTools(c: Context): Catalog {
  const defs: Catalog = {}
  const checkpoints = new Map<string, { p: Project; file: string }>()
  const exports = new Map<string, { dest: string; count: number }>()
  const analysis = new Map<string, Analysis>()
  const permitted = (path: string, creating = false) => allowed(c.access.folders, path, creating)
  const checkFiles = async (p: Project) => {
    for (const m of p.media) await permitted(source(c.file(), m.path))
  }
  const asset = async (key: string) => {
    const a = c.snapshot().assets[key]
    if (!a?.file) throw Error('Missing media. Use media_list and relink in the editor.')
    await permitted(a.file)
    if (!c.ready().includes(key)) throw Error('Proxy not ready. Check job_status and try again.')
    return a
  }
  function register<S extends z.ZodRawShape>(
    name: string,
    description: string,
    shape: S,
    run: (
      data: z.infer<z.ZodObject<S>>,
      e: Editor,
      agent: Client,
      sid: string,
    ) => Promise<object> | object,
  ) {
    const change = 'revision' in shape
    defs[name] = {
      description,
      change,
      schema: z.strictObject(shape),
      run: (data, agent, sid) =>
        c.serial(async () => {
          const e = c.editor()
          if (change) {
            e.guard(data.revision)
            if (!c.access.edit[agent] && !data.dry_run)
              throw Error('Suggest only. Send dry_run:true or request Can edit in Connect an AI.')
          }
          const result = await run(data, e, agent, sid)
          return { ...result, revision: e.revision, ...(change ? { dry_run: data.dry_run } : {}) }
        }),
    }
  }
  function actions<S extends z.ZodRawShape>(
    name: string,
    desc: string,
    shape: S,
    build: (a: z.infer<z.ZodObject<S>>, p: Project) => Command[],
  ) {
    register(name, desc, { ...edit, ...shape }, async (a, e, actor, sid) => {
      const commands = build(a as z.infer<z.ZodObject<S>>, e.project)
      for (const x of commands)
        if (x.op === 'track' && e.project.tracks.some((t) => t.id === x.value.id && t.locked))
          throw Error('Track locked. Only a human can unlock it.')
      const opts = z.object(edit).parse(a)
      const after = e.edit(commands, opts.revision, actor, sid, opts.dry_run)
      if (!opts.dry_run) await c.changed(false)
      return {
        changed: name,
        count: commands.length,
        duration: duration(after),
        ids: commands
          .slice(0, 30)
          .map((x) =>
            'right' in x
              ? x.right
              : 'id' in x
                ? x.id
                : 'value' in x && x.value && 'id' in x.value
                  ? x.value.id
                  : undefined,
          ),
      }
    })
  }
  register(
    'project_get',
    'Read project settings, current revision, counts and track IDs.',
    {},
    (_, e) => {
      const { name, width, height, rate, tracks, clips, media } = e.project
      return {
        name,
        width,
        height,
        rate,
        duration: duration(e.project),
        tracks: tracks.slice(0, 50),
        clips: clips.length,
        media: media.length,
        folders: c.access.folders,
      }
    },
  )
  register(
    'project_create',
    'Start a blank sequence in the open editor. Save it using project_save.',
    { ...edit, ...settings.shape },
    async (a, e, actor, sid) => {
      if (e.project.media.length || e.project.clips.length)
        throw Error('Use New in Flictzz to protect the open project before starting a different one.')
      if (e.project.tracks.some((t) => t.locked))
        throw Error('A track is locked. Unlock it in the editor.')
      const next = { ...fresh(a.name), width: a.width, height: a.height, rate: a.rate }
      if (!a.dry_run) {
        e.restore(next, actor, sid, 'New project')
        await c.changed(true)
      }
      return { changed: 'New sequence', tracks: next.tracks }
    },
  )
  register(
    'project_save',
    'Save the current .flz or save as a new project to an approved absolute path.',
    { ...edit, path: file.optional() },
    async (a, e, actor, sid) => {
      const path = await permitted(a.path ?? c.file(), true)
      if (!/\.flz$/i.test(path)) throw Error('Use a new .flz filename.')
      await checkFiles(e.project)
      if (a.path && (await exists(path)))
        throw Error('File exists. Use a new path or omit path to save the open project.')
      const p = rebase(e.project, c.file(), path)
      if (!a.dry_run) {
        await c.save(a.path ? path : undefined)
        e.record('Saved ' + basename(path), actor, sid)
        await c.changed(false, false)
      }
      return { changed: 'Saved ' + basename(path) }
    },
  )
  actions(
    'project_settings_set',
    'Update project dimensions, name or pre-import frame rate.',
    { settings: settings.partial() },
    (a) => [{ op: 'settings', value: a.settings }],
  )
  register('history_list', 'Read recent actions and authors.', paged, (a, e) =>
    page([...e.log].reverse(), a),
  )
  for (const op of ['undo', 'redo'] as const)
    register(
      op,
      'Apply ' + op + ' to one step or the most recent consecutive agent session.',
      { ...edit, whole_session: z.boolean().default(false) },
      async (a, e, actor, sid) => {
        const next = e.travel(op, a.revision, actor, sid, true, a.whole_session)
        sameLocks(e.project, next)
        await checkFiles(next)
        if (!a.dry_run) {
          e.travel(op, a.revision, actor, sid, false, a.whole_session)
          await c.changed(true)
        }
        return { changed: op, duration: duration(next) }
      },
    )
  register(
    'checkpoint_create',
    'Remember a named checkpoint for this app session.',
    { ...edit, name: z.string().min(1).max(80) },
    async (a, e, actor, sid) => {
      const key = uid()
      if (!a.dry_run) {
        checkpoints.set(key, { p: e.project, file: c.file() })
        e.record('Checkpoint ' + a.name, actor, sid)
        await c.changed(false, false)
      }
      return { changed: 'Checkpoint ' + a.name, id: key }
    },
  )
  register(
    'checkpoint_restore',
    'Restore a checkpoint by ID as one undoable step.',
    { ...edit, id },
    async (a, e, actor, sid) => {
      const found = checkpoints.get(a.id)
      if (!found) throw Error('Unknown checkpoint. Create one during this app session.')
      const next = rebase(found.p, found.file, c.file())
      sameLocks(e.project, next)
      await checkFiles(next)
      if (!a.dry_run) {
        e.restore(next, actor, sid, 'Restored checkpoint')
        await c.changed(true)
      }
      return { changed: 'Restored checkpoint', duration: duration(next) }
    },
  )
  register('media_list', 'List imported assets and proxy status.', paged, (a, e) =>
    page(
      e.project.media.map(({ id, name, frames, kind }) => ({
        id,
        name,
        frames,
        kind,
        ready: c.ready().includes(id),
      })),
      a,
    ),
  )
  register('media_info', 'Inspect dimensions, duration and stream details.', { id }, async (a) => ({
    media: (await asset(a.id)).info,
  }))
  register(
    'media_import',
    'Import approved local files in one transaction and start proxy jobs.',
    { ...edit, paths: z.array(file).min(1).max(32) },
    async (a, e, actor, sid) => {
      const items: Asset[] = []
      for (const path of a.paths)
        items.push(await c.work<Asset>('inspect', await permitted(path), c.file(), e.project.rate))
      if (c.desk.asset && items.some((x) => x.file === c.desk.asset?.file))
        throw Error('The reference is study only. Select original footage.')
      e.edit(
        items.map((m) => ({ op: 'import', value: m.info })),
        a.revision,
        actor,
        sid,
        a.dry_run,
      )
      if (!a.dry_run) await c.changed(true)
      return {
        changed: 'Imported media',
        items: items.map((x) => ({
          id: x.info.id,
          frames: x.info.frames,
          job_id: c.ready().includes(x.info.id) || a.dry_run ? null : x.key,
        })),
      }
    },
  )
  register(
    'timeline_get',
    'Read clips overlapping a half-open frame interval.',
    { ...paged, start: frame.default(0), end: frame.optional() },
    (a, e) => ({
      ...page(
        e.project.clips
          .filter((x) => end(x) > a.start && x.start < (a.end ?? Infinity))
          .map(withoutLevels),
        a,
      ),
      markers: e.project.markers
        .filter((m) => m.frame >= a.start && m.frame < (a.end ?? Infinity))
        .slice(a.skip, a.skip + a.limit),
    }),
  )
  actions(
    'clips_add',
    'Add multiple clips. Supply media and track IDs, start and length in frames.',
    {
      clips: batch(props.partial().extend({ media: id, track: id, start: frame, length: frame.min(1) })),
    },
    (a, p) =>
      a.clips.map((x) => ({
        op: 'add',
        value: { ...place(find(p.media, x.media), x.track, x.start, x.length), ...x },
      })),
  )
  actions(
    'clips_update',
    'Update clips atomically by ID.',
    { updates: batch(z.strictObject({ id, value: props.partial() })) },
    (a) => a.updates.map((x) => ({ op: 'update', ...x })),
  )
  actions(
    'clips_split',
    'Split at absolute timeline frames. For repeated IDs use descending frame order.',
    { cuts: batch(z.strictObject({ id, at: frame })) },
    (a) => a.cuts.map((x) => ({ op: 'split', ...x, right: uid() })),
  )
  actions(
    'clips_remove',
    'Remove clips, optionally closing gaps.',
    { ids: batch(id), ripple: z.boolean().default(false) },
    (a, p) =>
      a.ids
        .sort((u, v) => find(p.clips, v).start - find(p.clips, u).start)
        .map((id) => ({ op: 'remove', id, ripple: a.ripple })),
  )
  actions(
    'clip_replace',
    'Change a clip source and retain its timing and properties.',
    { id, media: id },
    (a) => [{ op: 'replace', id: a.id, media: a.media }],
  )
  actions(
    'tracks_manage',
    'Add or update tracks, or remove empty tracks. Human locks are protected.',
    { put: batch(track).optional(), remove: batch(id).optional() },
    (a) => [
      ...(a.put ?? []).map((value) => ({ op: 'track' as const, value })),
      ...(a.remove ?? []).map((id) => ({ op: 'dropTrack' as const, id })),
    ],
  )
  actions(
    'markers_manage',
    'Create, replace or remove markers.',
    { put: batch(marker).optional(), remove: batch(id).optional() },
    (a) => [
      ...(a.put ?? []).map((value) => ({ op: 'marker' as const, value })),
      ...(a.remove ?? []).map((id) => ({ op: 'dropMarker' as const, id })),
    ],
  )
  async function picture(snap: Snapshot, frames: number[]) {
    for (const id of new Set(snap.p.clips.map((c) => c.media))) await asset(id)
    if (frames.some((f) => f >= duration(snap.p))) throw Error('Use frames inside the sequence.')
    return { frames, png: await c.work<string>('sheet', snap, frames) }
  }
  register('frame_render', 'Render a numbered timeline frame using export shaders.', { frame }, (a) =>
    picture(c.snapshot(), [a.frame]),
  )
  register(
    'frames_sheet',
    'Render up to twelve numbered timeline frames in a PNG sheet.',
    { frames },
    (a) => picture(c.snapshot(), a.frames),
  )
  register(
    'range_preview',
    'Preview a half-open range as a numbered storyboard.',
    { start: frame, end: frame, count: z.int().min(2).max(12).default(6) },
    (a) => {
      if (a.end <= a.start) throw Error('End must follow start.')
      return picture(
        c.snapshot(),
        Array.from(
          { length: a.count },
          (_, i) => a.start + Math.round((i * (a.end - a.start - 1)) / (a.count - 1)),
        ),
      )
    },
  )
  register(
    'compare_frames',
    'See two numbered frames side by side.',
    { first: frame, second: frame },
    (a) => picture(c.snapshot(), [a.first, a.second]),
  )
  register(
    'media_contact_sheet',
    'See numbered frames from one source clip.',
    { id, frames },
    async (a) => {
      const item = await asset(a.id)
      if (item.info.kind === 'audio') throw Error('Choose media with a video stream.')
      return picture(single(item), a.frames)
    },
  )
  async function analyze(
    a: { id: string; dry_run: boolean },
    action: Analysis['action'],
    opts: Partial<Analysis>,
  ) {
    const item = await asset(a.id)
    if (action !== 'transcribe' && item.info.kind === 'audio') throw Error('Choose video or a still.')
    if (action === 'transcribe' && (!c.access.model || !item.info.audio))
      throw Error('Choose a local Whisper model in Connect an AI and media containing sound.')
    const task: Analysis = { kind: 'analysis', asset: item, action, ...opts }
    if (a.dry_run) return { changed: 'Would queue ' + action }
    const key = await c.work<string>('queue', task)
    analysis.set(key, task)
    return { changed: 'Queued ' + action, job_id: key }
  }
  register(
    'media_detect_shots',
    'Detect hard cuts using adjacent proxy frames. Poll job_status.',
    { ...edit, id, threshold: z.number().min(0.01).max(1).default(0.23) },
    (a) => analyze(a, 'shots', { threshold: a.threshold }),
  )
  register(
    'media_find_scene',
    'Search one video for frames resembling another media frame. Scores range from 0 to 1.',
    { ...edit, id, reference: id, frame },
    async (a) => {
      const ref = await asset(a.reference)
      if (ref.info.kind === 'audio' || a.frame >= ref.info.frames)
        throw Error('Choose a valid visual reference frame.')
      return analyze(a, 'match', { reference: ref, frame: a.frame })
    },
  )
  register(
    'media_transcribe',
    'Start local CPU speech transcription with the selected whisper.cpp model.',
    {
      ...edit,
      id,
      language: z
        .string()
        .regex(/^([a-z]{2}|auto)$/)
        .default('en'),
    },
    (a) => analyze(a, 'transcribe', { model: c.access.model, language: a.language }),
  )
  register(
    'export_start',
    'Queue an MP4 snapshot in an approved folder. Use a new filename.',
    { ...edit, path: file },
    async (a, e) => {
      const dest = await permitted(a.path, true)
      if (!/\.mp4$/i.test(dest) || (await exists(dest)))
        throw Error('Choose a new .mp4 filename. Replacements require a click in the editor.')
      if (!duration(e.project)) throw Error('Add a clip first.')
      for (const x of e.project.clips) await asset(x.media)
      if (a.dry_run) return { changed: 'Would queue export', frames: duration(e.project) }
      const key = await c.work<string>('queue', {
        kind: 'export',
        dest,
        snap: c.snapshot(),
        overwrite: false,
      })
      exports.set(key, { dest, count: duration(e.project) })
      return { changed: 'Export queued', job_id: key }
    },
  )
  register(
    'job_status',
    'Check job progress and page through finished analysis results.',
    { job_id: id, ...paged },
    async (a) => {
      const job = find([...c.jobs.values()], a.job_id)
      const result = join(c.root, 'analysis', job.id + '.json')
      if (job.status === 'done' && (await exists(result))) {
        const task = analysis.get(job.id)
        if (!task) throw Error('Run the analysis again in this app session.')
        await permitted(task.asset.file)
        for (const x of task.candidates ?? []) await permitted(x.file)
        if (task.reference) await permitted(task.reference.file)
        return { job, ...page((await json(result)).rows, a) }
      }
      return { job }
    },
  )
  register(
    'job_cancel',
    'Stop a queued or running background job.',
    { ...edit, job_id: id },
    async (a) => {
      const job = find([...c.jobs.values()], a.job_id)
      if (!['running', 'queued'].includes(job.status)) throw Error('Choose an active job.')
      if (!a.dry_run) await c.work('cancel', a.job_id)
      return { changed: 'Cancel ' + job.name }
    },
  )
  register(
    'export_check',
    'Inspect the output streams and compare the frame count to the queued snapshot.',
    { job_id: id },
    async (a) => {
      const job = exports.get(a.job_id)
      if (!job || c.jobs.get(a.job_id)?.status !== 'done')
        throw Error('Wait for an export created with export_start to finish.')
      const output = c.jobs.get(a.job_id)!
      return {
        check: await c.work('check', await permitted(job.dest), job.count),
        report: output.report,
        warning: output.scanError,
      }
    },
  )
  const anim = (
    p: Project,
    id: string,
    keys: NonNullable<Project['clips'][number]['keys']>,
  ): Command[] => [{ op: 'update', id, value: { keys: { ...find(p.clips, id).keys, ...keys } } }]
  actions(
    'keyframes_set',
    'Replace one animation channel. Frames relative to untrimmed clip.',
    { id, property: channel, keys: points },
    (a, p) => anim(p, a.id, { [a.property]: a.keys }),
  )
  register(
    'keyframes_get',
    'Read a channel with its clip trim offset.',
    { id, property: channel, ...paged },
    (a, e) => {
      const v = find(e.project.clips, a.id)
      return { base: v.base ?? 0, ...page(v.keys?.[a.property] ?? [], a) }
    },
  )
  actions(
    'curve_apply',
    'Set outgoing cubic handles of a key.',
    { id, property: channel, frame, curve: handles },
    (a, p) => {
      const ks = find(p.clips, a.id).keys?.[a.property]
      if (!ks?.some((x) => x.frame === a.frame))
        throw Error('Use keyframes_get and choose an existing frame.')
      return anim(p, a.id, {
        [a.property]: ks.map((k) => (k.frame === a.frame ? { ...k, curve: a.curve } : k)),
      })
    },
  )
  actions(
    'speed_ramp_set',
    'Map clip time to whole source frames. Equal values freeze. Descending reverses.',
    { id, keys: points },
    (a, p) => anim(p, a.id, { source: a.keys }),
  )
  actions(
    'velocity_apply',
    'Design a speed ramp from the project beat grid. Hit is slow after each beat, Snap is fast on it, Pulse is slow on beats, Glide is fast on beats.',
    {
      id,
      style: z.enum(velocityStyles).default('Hit'),
      strength: z.number().min(0).max(1).default(0.6),
      speed: z.number().min(0.1).max(8).default(1),
      hits_only: z.boolean().default(false),
    },
    (a, p) => {
      const v = find(p.clips, a.id)
      return anim(p, a.id, {
        source: velocityKeys(v, find(p.media, v.media).frames, clipBeats(p, v, a.hits_only), a),
      })
    },
  )
  register(
    'audio_react',
    'Drive a clip property from the sound of the whole mix during that clip. Stored with the clip.',
    {
      ...edit,
      id,
      band: bands,
      target: reactTargets,
      amount: z.number().min(-2).max(2).default(0.5),
      smooth: z.number().min(0).max(1).default(0.5),
    },
    async (a, e, actor, sid) => {
      const v = find(e.project.clips, a.id),
        parts: Float32Array[] = []
      for (let f = 0; f < v.length; f += 600)
        parts.push(
          await c.work<Float32Array>('mix', c.snapshot(), v.start + f, Math.min(600, v.length - f)),
        )
      const pcm = new Float32Array(parts.reduce((n, x) => n + x.length, 0))
      let at = 0
      for (const x of parts) {
        pcm.set(x, at)
        at += x.length
      }
      const levels = [
        ...Array<number>(v.base ?? 0).fill(0),
        ...bandLevels(pcm, v.length, a.band, a.smooth),
      ]
      if (!levels.some(Boolean)) throw Error('No sound in this range for that band.')
      const react = [
        ...(v.rig?.react ?? []).filter((r) => r.target !== a.target || r.band !== a.band),
        { target: a.target, band: a.band, amount: a.amount, smooth: a.smooth, levels },
      ]
      e.edit(
        [{ op: 'update', id: a.id, value: { rig: { ...v.rig, react } } }],
        a.revision,
        actor,
        sid,
        a.dry_run,
      )
      if (!a.dry_run) await c.changed(false)
      return { target: a.target, band: a.band, frames: v.length }
    },
  )
  register(
    'auto_edit',
    'Build a complete beat-synced sequence on new tracks from a brief such as "hype 15 second edit, black and white". One undoable change. Dry run first, then refine the clips.',
    {
      ...edit,
      brief: z.string().min(1).max(600),
      media: z.array(id).max(200).optional(),
      music: id.optional(),
    },
    async (a, e, actor, sid) => {
      const grids = new Map<string, Envelope['grid']>()
      const song = a.music ?? e.project.media.find((m) => m.kind === 'audio')?.id
      if (song) grids.set(song, (await c.work<Envelope>('envelope', await asset(song))).grid)
      const plan = direct(e.project, { text: a.brief, media: a.media, music: song }, (m) => grids.get(m))
      e.edit(plan.commands, a.revision, actor, sid, a.dry_run)
      if (!a.dry_run) await c.changed(false)
      return { notes: plan.notes, start: plan.start, shots: plan.shots }
    },
  )
  actions(
    'camera_path_apply',
    'Apply motion or camera keys together.',
    { id, keys: automation },
    (a, p) => anim(p, a.id, a.keys),
  )
  register(
    'audio_analyze',
    'Get tempo, drop and source beat and hit frames of a ready audio asset.',
    { id, ...paged },
    async (a) => {
      const m = await asset(a.id)
      if (!m.info.audio) throw Error('Choose media with audio.')
      const { grid: g } = await c.work<Envelope>('envelope', m)
      return { bpm: g.bpm, drop: g.drop, beats: page(g.beats, a), hits: page(g.hits, a) }
    },
  )
  register('beats_get', 'Read timeline beat grid.', { ...paged }, (a, e) => {
    const g = e.project.grid
    return g ? { ...g, beats: page(g.beats, a), hits: page(g.hits, a) } : { beats: [], hits: [] }
  })
  actions(
    'beats_adjust',
    'Replace or clear timeline grid in project frames.',
    { grid: grid.nullable() },
    (a) => [{ op: 'beats', value: a.grid }],
  )
  actions(
    'audio_update',
    'Set clip audio processing, gain and fades.',
    { id, sound: audioProps, volume: props.shape.volume.optional() },
    (a, p) => [
      {
        op: 'update',
        id: a.id,
        value: {
          sound: { ...find(p.clips, a.id).sound, ...a.sound },
          ...(a.volume === undefined ? {} : { volume: a.volume }),
        },
      },
    ],
  )
  actions(
    'audio_duck',
    'Lower clip automatically under the given voice clip.',
    { id, voice: id.nullable() },
    (a, p) => [
      {
        op: 'update',
        id: a.id,
        value: {
          sound: { ...find(p.clips, a.id).sound, duck: a.voice ? find(p.clips, a.voice).id : '' },
        },
      },
    ],
  )
  register('effects_list', 'List filters, transitions, blend modes and saved stacks.', {}, (_, e) => ({
    effects: kinds.options,
    transitions: transitions.options,
    blend: blends.options,
    presets: e.project.presets?.map((x) => x.name),
  }))
  const effects = (p: Project, id: string) => find(p.clips, id).effects ?? []
  actions('effect_add', 'Append a filter to the stack.', { id, effect: fx }, (a, p) => [
    { op: 'update', id: a.id, value: { effects: [...effects(p, a.id), a.effect] } },
  ])
  for (const remove of [true, false])
    actions(
      remove ? 'effect_remove' : 'effect_update',
      'Remove or replace a filter by zero-based index.',
      { id, index: frame, effect: fx.optional() },
      (a, p) => {
        const list = [...effects(p, a.id)]
        if (!list[a.index] || (!remove && !a.effect))
          throw Error('Choose an existing filter index and supply its new effect when replacing.')
        list.splice(a.index, 1, ...(remove ? [] : [a.effect!]))
        return [{ op: 'update', id: a.id, value: { effects: list } }]
      },
    )
  actions(
    'transition_set',
    'Set or clear an edge transition.',
    { id, transition: transition.nullable() },
    (a) => [{ op: 'update', id: a.id, value: { transition: a.transition } }],
  )
  actions(
    'preset_save',
    'Save this clip filter stack in the project.',
    { id, name: saved.shape.name },
    (a, p) => [{ op: 'preset', value: { name: a.name, effects: effects(p, a.id) } }],
  )
  actions('preset_apply', 'Apply a saved filter stack.', { id, name: saved.shape.name }, (a, p) => {
    const v = p.presets?.find((x) => x.name === a.name)
    if (!v) throw Error('Choose a name from effects_list.')
    return [{ op: 'update', id: a.id, value: { effects: v.effects } }]
  })
  register(
    'color_match',
    'Match mean RGB to another clip at its source in-point.',
    { ...edit, id, target: id },
    async (a, e, actor, sid) => {
      const [x, y] = [a.id, a.target].map((id) => find(e.project.clips, id))
      const balance = await c.work<[number, number, number]>(
        'balance',
        await asset(x.media),
        await asset(y.media),
        x.offset,
        y.offset,
      )
      e.edit([{ op: 'update', id: a.id, value: { balance } }], a.revision, actor, sid, a.dry_run)
      if (!a.dry_run) await c.changed(false)
      return { changed: a.id, balance }
    },
  )
  register(
    'fonts_list',
    'List common system font choices and project fonts. Unavailable faces fall back to sans-serif.',
    {},
    (_, e) => ({
      fonts: [
        ...new Set([...fonts, ...e.project.clips.flatMap((x) => (x.title ? [x.title.font] : []))]),
      ],
    }),
  )
  actions(
    'text_add',
    'Add a new title layer above a clip.',
    { id, title: title.omit({ fontData: true }), start: frame, length: frame.min(1) },
    (a, p) =>
      titles(
        find(p.clips, a.id),
        [{ start: a.start, end: a.start + a.length, text: a.title.text }],
        a.title,
      ),
  )
  actions(
    'text_update',
    'Replace a title and its styling.',
    { id, title: title.omit({ fontData: true }) },
    (a, p) => {
      const t = find(p.clips, a.id).title
      if (!t) throw Error('Choose a title layer.')
      return [{ op: 'update', id: a.id, value: { title: a.title } }]
    },
  )
  register(
    'captions_generate',
    'Queue word timing, or supply the completed job ID to place an editable caption track.',
    { ...edit, id, job_id: id.optional() },
    async (a, e, actor, sid) => {
      const x = find(e.project.clips, a.id),
        j = a.job_id
      if (!j)
        return analyze({ ...a, id: x.media }, 'transcribe', { model: c.access.model, language: 'auto' })
      const m = await asset(x.media)
      if (
        c.jobs.get(j)?.status !== 'done' ||
        analysis.get(j)?.asset.key !== m.key ||
        analysis.get(j)?.action !== 'transcribe'
      )
        throw Error('Choose a finished transcription job for this source.')
      const cmds = titles(x, timedWords((await json(join(c.root, 'analysis', j + '.json'))).rows, x), {
        size: Math.round(e.project.height * 0.09),
      })
      e.edit(cmds, a.revision, actor, sid, a.dry_run)
      if (!a.dry_run) await c.changed(false)
      return { changed: 'Word captions', count: cmds.length - 1 }
    },
  )
  register(
    'matte_create',
    'Queue CPU segmentation of source media with the chosen U2NetP model. Apply using clips_update matte:true when done.',
    { ...edit, id },
    (a) => {
      if (!c.access.cutModel) throw Error('Choose U2NetP under Cutout & tracking first.')
      return analyze(a, 'matte', { model: c.access.cutModel })
    },
  )
  register(
    'matte_preview',
    'Show a cached source matte as a grayscale PNG.',
    { id, frame },
    async (a) => {
      const item = await asset(a.id),
        i = item.info.kind === 'image' ? 0 : a.frame
      if (i >= item.info.frames) throw Error('Use an in-range frame.')
      const path = cached(c.root, item, i) + '.matte'
      if (!(await exists(path))) throw Error('Finish matte_create first.')
      return { frame: i, png: await readFile(path, 'base64') }
    },
  )
  actions(
    'text_behind_subject',
    'Put type behind an already keyed or masked subject.',
    { id, text: title.shape.text },
    (a, p) => behind(find(p.clips, a.id), a.text),
  )
  actions(
    'key_green',
    'Set key threshold, edge softness and green spill reduction.',
    { id, green: green.nullable() },
    (a) => [{ op: 'update', id: a.id, value: { green: a.green } }],
  )
  register(
    'track_surface',
    'Track one point or four clockwise corners, normalized coordinates on video media.',
    { ...edit, id, points: selection, frame: frame.default(0) },
    async (a) => {
      const item = await asset(a.id)
      if (item.info.kind !== 'video' || a.frame >= item.info.frames)
        throw Error('Choose a frame within a video.')
      return analyze(a, 'track', { points: a.points, frame: a.frame })
    },
  )
  register(
    'attach_to_track',
    'Pin a layer to the result of track_surface.',
    { ...edit, id, job_id: id },
    async (a, e, actor, sid) => {
      const job = analysis.get(a.job_id)
      if (job?.action !== 'track' || c.jobs.get(a.job_id)?.status !== 'done')
        throw Error('Use a finished track_surface job.')
      await permitted(job.asset.file)
      const { rows } = await json(join(c.root, 'analysis', a.job_id + '.json'))
      e.edit([{ op: 'update', id: a.id, value: { pin: rows } }], a.revision, actor, sid, a.dry_run)
      if (!a.dry_run) await c.changed(false)
      return { changed: a.id, frames: rows.length }
    },
  )
  const ref = async () => {
    const a = c.desk.asset,
      i = c.desk.info
    if (!i || !a) throw Error('Use reference_load first.')
    await permitted(a.file)
    return { a, i }
  }
  register(
    'reference_load',
    'Load an approved study-only video. Poll job_status for cut analysis.',
    { ...edit, path: file },
    async (a) => {
      const r = await c.desk.run({ kind: 'load', path: await permitted(a.path) }, a.dry_run)
      if (r.job_id && r.task) analysis.set(r.job_id, r.task)
      return { job_id: r.job_id, changed: 'Study reference' }
    },
  )
  register(
    'reference_cuts',
    'Read exact shot starts, lengths, fade and text estimates and beats.',
    paged,
    async (a) => {
      const { i } = await ref()
      return {
        ...page(i.shots, a),
        frames: i.frames,
        bpm: i.grid?.bpm,
        beats: page(i.grid?.beats ?? [], a),
      }
    },
  )
  for (const kind of ['camera', 'search'] as const)
    register(
      kind === 'camera' ? 'reference_camera_path' : 'reference_match_shot',
      'Queue motion measurement or source search for the shot at frame. Poll job_status.',
      { ...edit, frame, id: id.optional() },
      async (a) => {
        await ref()
        if (kind === 'search')
          for (const m of c.editor().project.media)
            if (!a.id || a.id === m.id) await permitted(source(c.file(), m.path))
        const r = await c.desk.run({ kind, frame: a.frame, id: a.id }, a.dry_run)
        if (r.job_id && r.task) analysis.set(r.job_id, r.task)
        return { job_id: r.job_id, changed: kind }
      },
    )
  register(
    'reference_compare',
    'Preview only. Compare the open edit with the study frame.',
    { frame, mode: modes.default('Split') },
    async (a) => {
      const { i, a: item } = await ref()
      if (!i.shots.length || a.frame >= i.frames) throw Error('Choose a scanned reference frame.')
      await checkFiles(c.editor().project)
      return {
        frame: a.frame,
        png: await c.work<string>('sheet', c.snapshot(), [a.frame], { asset: item, mode: a.mode }),
      }
    },
  )
  return defs
}
