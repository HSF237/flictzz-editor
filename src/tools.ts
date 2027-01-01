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
export type Access = { folders: string[]; edit: Record<Client, boolean>; model: string }
type Context = {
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
                : 'value' in x && 'id' in x.value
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
        e.project.clips.filter((x) => end(x) > a.start && x.start < (a.end ?? Infinity)),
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
      return { check: await c.work('check', await permitted(job.dest), job.count) }
    },
  )
  return defs
}
