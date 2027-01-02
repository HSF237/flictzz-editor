import { attachParents } from './rig'
import {
  BrowserSaves,
  lastProject,
  listProjects,
  readProject,
  removeProject,
  type ProjectRow,
} from './webProjects'
import { sourceFile, restoreMedia } from './webMedia'
import { visible } from './sequence'
import { quickView } from './quickView'
import { discard, dynamicIds, playback, ingest, waveforms, shot, leave, sound } from './webMedia'
import { z } from 'zod'
import { uid, fps, end, command, validate, type Project, type Command } from './model'
import { Editor, fresh, place, type Media, type Clip } from './model'
import { preset } from './motion'
import type { Bridge, State } from './shared'
import { attachFrames, closeFrames } from './webFrames'
import { attachAI, forgetAI, readyShare } from './webAI'
import { direct } from './director'
import { withoutLevels } from './react'

// Local-only browser review of the desktop timeline. No native IPC or upload endpoint.
const p = fresh('After Hours')
p.width = 1280
p.height = 720
p.tracks[1].name = 'Overlay'
p.tracks[2].name = 'Video 3'
const images = new Map<string, HTMLCanvasElement>(),
  thumbs: Record<string, string> = {}
function register(canvas: HTMLCanvasElement, name: string, id = crypto.randomUUID() as string): Media {
  images.set(id, canvas)
  const thumb = document.createElement('canvas')
  thumb.width = 248
  thumb.height = 140
  thumb.getContext('2d')!.drawImage(canvas, 0, 0, 248, 140)
  thumbs[id] = thumb.toDataURL()
  return {
    id,
    name,
    kind: 'image',
    audio: false,
    width: canvas.width,
    height: canvas.height,
    path: name,
    frames: 180,
  }
}
function art(i: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  const poly = (points: number[][], fill: string) => {
    g.beginPath()
    for (const [x, y] of points) g.lineTo(x, y)
    g.closePath()
    g.fillStyle = fill
    g.fill()
  }
  const box = (x: number, y: number, w: number, h: number, c: string) => {
    g.fillStyle = c
    g.fillRect(x, y, w, h)
  }
  const circle = (x: number, y: number, r: number, c: string) => {
    g.fillStyle = c
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  let seed = 21 + i
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  if (i === 4) {
    g.fillStyle = '#fff3cd'
    g.save()
    g.transform(1, 0, -0.19, 1, 0, 0)
    g.font = 'italic 1000 153px Arial, sans-serif'
    g.fillText('AFTER', 130, 193)
    g.fillText('HOURS', 145, 317)
    g.restore()
    box(91, 77, 9, 238, '#ff4c22')
    g.font = 'bold 21px monospace'
    g.fillText('F L I C T Z Z    /    0 1', 123, 364)
  } else {
    const sky = g.createLinearGradient(0, 0, 0, 520)
    ;[
      ['#23172c', '#ee5031', '#ffb342'],
      ['#060c28', '#274c84', '#eb6077'],
      ['#00324b', '#038fa4', '#ffc256'],
      ['#260e24', '#9e1235', '#ff5b11'],
    ][i].forEach((c, j) => sky.addColorStop(j / 2, c))
    g.fillStyle = sky
    g.fillRect(0, 0, 1280, 720)
    const sun = i === 0 ? 940 : 380 + i * 110
    circle(sun, 287, i === 0 ? 195 : 135, i === 1 ? '#dcdfee' : '#ffdb83')
    for (let j = 0; j < 34; j++)
      box(random() * 1280, random() * 275 + 120, random() * 340, random() * 4, '#ff865433')
    for (let j = 0; j < 4; j++) {
      const points = [[0, 590]]
      for (let x = 0; x <= 1320; x += 40)
        points.push([x, 355 + j * 35 - 81 * Math.cos(x / 116 + j * 1.6) - random() * 60])
      poly([...points, [1320, 590]], ['#29112b45', '#1b13286c', '#161126ac', '#0d0e1e'][j])
    }
    if (i % 2)
      for (let x = 0; x < 1280; x += 42) {
        const y = 190 + random() * 230
        box(x, y, 40, 520 - y, '#111328')
        for (let k = y + 9; k < 490; k += 17) if (random() > 0.5) box(x + 5, k, 25, 3, '#e38055')
      }
    box(0, 507, 1280, 213, '#151221')
    for (let j = 0; j < 110; j++)
      box(random() * 1280, 512 + random() * 208, random() * 418, random() * 2, '#eb85542a')
    box(0, 621, 1280, 6, '#eaa46c')
    box(0, 661, 1280, 9, '#c34c38')
    if (i !== 2) {
      g.save()
      g.translate(i === 3 ? -520 : i === 1 ? -200 : 0, i === 3 ? -185 : 0)
      if (i === 3) g.scale(1.5, 1.5)
      poly(
        [
          [317, 559],
          [335, 444],
          [541, 414],
          [675, 334],
          [903, 348],
          [1038, 423],
          [1176, 454],
          [1195, 551],
          [1166, 575],
          [357, 575],
        ],
        '#090a16',
      )
      poly(
        [
          [314, 492],
          [338, 442],
          [540, 411],
          [674, 330],
          [909, 345],
          [1043, 417],
          [1177, 449],
          [1190, 486],
          [1047, 476],
          [999, 446],
          [932, 452],
          [895, 492],
          [626, 503],
          [585, 458],
          [521, 456],
          [469, 504],
        ],
        '#f74926',
      )
      poly(
        [
          [550, 413],
          [690, 344],
          [891, 354],
          [1016, 418],
        ],
        '#181329',
      )
      poly(
        [
          [765, 346],
          [889, 353],
          [984, 405],
          [805, 399],
        ],
        '#5a2841',
      )
      poly(
        [
          [343, 438],
          [698, 419],
          [1065, 426],
          [453, 457],
        ],
        '#ffb659',
      )
      poly(
        [
          [315, 477],
          [465, 464],
          [428, 490],
          [317, 491],
        ],
        '#ffe9ab',
      )
      for (const x of [549, 978]) {
        circle(x, 530, 83, '#090912')
        circle(x, 530, 57, '#797281')
        circle(x, 530, 49, '#181522')
        for (let k = 0; k < 7; k++) {
          g.save()
          g.translate(x, 530)
          g.rotate((k * Math.PI * 2) / 7)
          box(-5, 0, 10, 47, '#a39486')
          g.restore()
        }
        circle(x, 530, 16, '#3a3245')
      }
      box(658, 534, 207, 4, '#fa5f25')
      box(1136, 460, 52, 10, '#ffcc8d')
      g.restore()
    }
    for (let j = 0; j < 4500; j++) box(random() * 1280, random() * 720, 1, 1, '#ffdb8c33')
  }
  return register(
    canvas,
    ['Dusk.png', 'Skyline.png', 'Summit.png', 'Ignition.png', 'After Hours.png'][i],
    'demo' + i,
  )
}
p.media = Array.from({ length: 5 }, (_, i) => art(i))
register(document.createElement('canvas'), 'Text layers', 'demoBlank')
for (let i = 0; i < 6; i++) {
  const c = place(p.media[[0, 3, 2, 1, 3, 0][i]], 't0', i * 120, 120)
  c.keys = preset(c, i % 2 ? 'Quick push out' : 'Slow drift', c.start, p.width)
  p.clips.push(c)
}
const title = place(p.media[4], 't1', 0, 120)
title.keys = {
  x: [
    { frame: 0, value: -20 },
    { frame: 100, value: 12 },
  ],
}
p.clips.push(title, { ...title, id: crypto.randomUUID(), start: 600 })
p.markers = [
  { id: 'one', frame: 120, label: 'Impact' },
  { id: 'two', frame: 360, label: 'City' },
]
p.grid = {
  bpm: 120,
  beats: Array.from({ length: 25 }, (_, i) => i * 30),
  division: '1',
  drop: 120,
  hits: [120, 360],
}
let editor = new Editor(p)
const imageFiles = new Map<string, File>()
const saves = new BrowserSaves(
  (id) => {
    const file = imageFiles.get(id) ?? sourceFile(id)
    return file ? { file, thumb: thumbs[id], audio: waveforms[id] } : undefined
  },
  (project) => thumbs[project.media.find((m) => m.kind !== 'audio')?.id ?? ''],
  () => refresh(state()),
)
let exporting = false,
  changing = false,
  importing = false
function changed() {
  saves.schedule(editor.project)
  refresh(state())
}
function switchEditor(project: Project, row?: ProjectRow) {
  const next = new Editor(project)
  next.revision = editor.revision + 1
  editor = next
  window.studio.agent?.stop()
  saves.activate(row)
  refresh(state())
}
async function imageCanvas(file: File) {
  const bmp = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas'),
      s = Math.min(1, 2048 / Math.max(bmp.width, bmp.height))
    canvas.width = Math.max(1, bmp.width * s)
    canvas.height = Math.max(1, bmp.height * s)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    bmp.close()
  }
}
async function changeProject(id?: string) {
  if (exporting || changing || importing)
    throw Error('Please wait for the current import or project to finish.')
  changing = true
  try {
    await saves.flush()
    const record = id ? await readProject(id) : undefined
    const project = record?.p ?? fresh('New edit')
    const stills = new Map<string, HTMLCanvasElement>()
    for (const m of project.media) {
      if (m.id.startsWith('demo')) continue
      const entry = record?.sources.get(m.id)
      if (!entry) throw Error('Missing local copy of ' + m.name)
      if (m.kind === 'image') stills.set(m.id, await imageCanvas(entry.file))
    }
    for (const key of Object.keys(thumbs)) if (!key.startsWith('demo')) delete thumbs[key]
    for (const key of images.keys()) if (!key.startsWith('demo')) images.delete(key)
    imageFiles.clear()
    for (const [id, entry] of record?.sources ?? []) {
      if (entry.thumb) thumbs[id] = entry.thumb
      if (stills.has(id)) {
        images.set(id, stills.get(id)!)
        imageFiles.set(id, entry.file)
      }
    }
    closeFrames()
    forgetAI()
    restoreMedia(record?.sources ?? new Map())
    switchEditor(project, record?.row)
  } finally {
    changing = false
  }
}
async function copyProject(name: string) {
  if (exporting || changing || importing) throw Error('Wait for the current operation to finish.')
  changing = true
  try {
    const project = validate({ ...editor.project, name: name.trim() })
    const row = await saves.copy(project)
    switchEditor(project, row)
  } finally {
    changing = false
  }
}
function available() {
  if (exporting) throw Error('Finish or cancel the export before editing.')
  if (changing) throw Error('Opening a project. Try again when it is ready.')
}

let refresh: (s: State) => void = () => {}
const state = (): State => ({
  p: editor.project,
  revision: editor.revision,
  undo: !!editor.past.length,
  redo: !!editor.future.length,
  sessionUndo: false,
  history: editor.log,
  jobs: [],
  local: saves.status,
  file: 'Browser',
  dirty: saves.status.phase === 'saving' || saves.status.phase === 'error',
  recovered: false,
  missing: [],
  ready: [...images.keys(), ...dynamicIds()],
  thumbs,
  audio: waveforms,
  versions: [],
})
const save = (url: string, name: string) => {
  const a = document.createElement('a')
  a.download = name
  a.href = url
  a.click()
}
let progress = (done: number, total: number) => {}
async function imported(dropped?: File[]) {
  available()
  if (importing) throw Error('An import is already running.')
  importing = true
  try {
    await importBatch(dropped)
  } finally {
    importing = false
  }
}
async function importBatch(dropped?: File[]) {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.accept = 'video/*,audio/*,image/png,image/jpeg,image/webp,.mov,.mkv,.m4v'
  const files =
    dropped ??
    (await new Promise<File[]>((ok) => {
      input.onchange = () => ok(Array.from(input.files ?? []))
      input.oncancel = () => ok([])
      input.click()
    }))
  if (!files.length) return
  const ordered: Media[] = new Array(files.length),
    bad: string[] = [],
    rev = editor.revision,
    old = editor.project
  let index = 0,
    done = 0
  progress(0, files.length)
  async function consume() {
    while (index < files.length) {
      const slot = index++,
        file = files[slot]
      try {
        if (!file.type.startsWith('image/'))
          ordered[slot] = await ingest(file, old.rate, thumbs, slot === 0)
        else {
          ordered[slot] = register(await imageCanvas(file), file.name)
          imageFiles.set(ordered[slot].id, file)
        }
      } catch {
        bad.push(file.name)
      }
      progress(++done, files.length)
    }
  }
  try {
    await Promise.all(
      Array.from(
        { length: files.some((x) => x.size > 32 * 1024 ** 2) ? 1 : Math.min(files.length, 3) },
        consume,
      ),
    )
  } finally {
    progress(0, 0)
  }
  const items = ordered.filter(Boolean)
  if (!items.length)
    throw Error('No readable media. Use MP4, WebM, WAV, PNG or JPEG supported by this browser.')
  try {
    editor.guard(rev)
  } catch (error) {
    for (const m of items) {
      discard(m.id)
      images.delete(m.id)
      imageFiles.delete(m.id)
      delete thumbs[m.id]
    }
    throw error
  }
  const empty = old === p || (old.media.every((m) => m.id.startsWith('demo')) && rev === 0)
  const base = empty
    ? { ...fresh('New edit'), width: old.width, height: old.height, rate: old.rate }
    : old
  const target = (audio: boolean) =>
    base.tracks.find((t) => !t.locked && t.name.startsWith('Audio') === audio) ??
    base.tracks.find((t) => !t.locked)
  const commands: Command[] = []
  const last = new Map(
    base.tracks.map((t) => [t.id, Math.max(0, ...base.clips.filter((c) => c.track === t.id).map(end))]),
  )
  for (const m of items) {
    commands.push({ op: 'import', value: m })
    const t = target(m.kind === 'audio')
    if (!t) continue
    const clip = place(m, t.id, last.get(t.id)!)
    commands.push({ op: 'add', value: clip })
    last.set(t.id, end(clip))
  }
  const draft = new Editor(base)
  for (let i = 0; i < commands.length; i += 500) draft.edit(commands.slice(i, i + 500))
  editor.restore(draft.project, 'You', '', 'Import ' + items.length + ' files')
  changed()
  if (bad.length)
    throw Error(
      'Imported ' + items.length + ' files. This browser could not load ' + bad.slice(0, 4).join(', '),
    )
}
async function read(c: Clip) {
  if (c.title)
    return {
      clip: c,
      w: editor.project.width,
      h: editor.project.height,
      encoded: false,
      bytes: new Uint8Array(),
    }
  const img = images.get(c.media)!
  return {
    clip: c,
    w: img.width,
    h: img.height,
    encoded: false,
    bitmap: await createImageBitmap(img, { premultiplyAlpha: 'none' }),
    bytes: new Uint8Array(),
  }
}
let playing = false,
  draft = false
const bridge: Bridge = {
  audioLab: {
    async read(rev, id) {
      editor.guard(rev)
      const p = editor.project,
        c = p.clips.find((x) => x.id === id)!
      if (c.length > fps(p.rate) * 90)
        throw Error('Split the source into sections of 90 seconds or less to process audio.')
      const data = await sound(
        { ...p, clips: [c], tracks: p.tracks.map((t) => ({ ...t, muted: false, mix: undefined })) },
        c.start,
        c.length,
      )
      editor.guard(rev)
      return data
    },
    async insert(rev, file, start, mute, share) {
      available()
      if (importing) throw Error('Wait for the current import.')
      editor.guard(rev)
      importing = true
      let asset: Media | undefined
      try {
        // The same library sound can be used many times without copying the file again.
        const old = share && editor.project.media.find((m) => m.name === file.name && m.kind === 'audio')
        if (!old) asset = await ingest(file, editor.project.rate, thumbs)
        editor.guard(rev)
        const media = old || asset!
        const free = share
          ? editor.project.tracks.find(
              (t) =>
                !t.locked &&
                t.name.startsWith('Audio') &&
                editor.project.clips.every(
                  (x) => x.track !== t.id || end(x) <= start || x.start >= start + media.frames,
                ),
            )
          : undefined
        const track = free?.id ?? uid(),
          c = place(media, track, start)
        const commands: Command[] = [
          ...(old ? [] : [{ op: 'import' as const, value: media }]),
          ...(free
            ? []
            : [
                {
                  op: 'track',
                  value: {
                    id: track,
                    name:
                      'Audio ' +
                      (editor.project.tracks.filter((t) => t.name.startsWith('Audio')).length + 1),
                    locked: false,
                    muted: false,
                  },
                } as Command,
              ]),
          { op: 'add', value: c },
        ]
        if (mute) {
          const old = editor.project.clips.find((x) => x.id === mute)!
          commands.push({
            op: 'update',
            id: mute,
            value: { volume: 0, keys: { ...old.keys, volume: [] } },
          })
        }
        editor.edit(commands, rev)
        changed()
        return c.id
      } catch (e) {
        if (asset) discard(asset.id)
        throw e
      } finally {
        importing = false
      }
    },
  },
  movie: {
    supported: async (r) => (await import('./movie')).supported(editor.project, r),
    async render(rev, r, signal, progress) {
      available()
      editor.guard(rev)
      if (importing || playing) throw Error('Pause playback and wait for imports to finish.')
      exporting = true
      try {
        return await (await import('./movie')).renderMovie(editor.project, r, signal, progress, read)
      } finally {
        exporting = false
      }
    },
  },
  ai: {
    share(id) {
      const c = editor.project.clips.find((x) => x.id === id)
      return c ? readyShare(c, editor.project) : 0
    },
    async prepare(rev, id, signal, progress) {
      editor.guard(rev)
      const p = editor.project,
        c = p.clips.find((x) => x.id === id)!
      await (await import('./movie')).prepareClip(p, c, signal, progress, read)
    },
  },
  blank() {
    const old = editor.project.media.find((m) => m.id === 'demoBlank')
    if (old) return old
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 16
    return register(canvas, 'Text layers', 'demoBlank')
  },
  async imageStep(id) {
    return (await import('./movie')).imageStep(id, fps(editor.project.rate))
  },
  projects: {
    list: listProjects,
    open: changeProject,
    copy: copyProject,
    async remove(row) {
      if (row.id === saves.status.id) throw Error('Open a different project before removing this one.')
      await removeProject(row)
    },
  },
  playback(on, simple) {
    draft = on && !!simple
    playing = on
    playback(on)
  },
  progress(fn) {
    progress = fn
  },
  direct(rev, f, mode, canvas, valid) {
    editor.guard(rev)
    return quickView(
      editor.project,
      f,
      mode === 'full' ? 1 : mode === 'half' ? 2 : 4,
      images,
      canvas,
      valid,
      playing,
      draft,
    )
  },
  drop: async (files) => {
    await imported(files)
    return state()
  },
  async call(r) {
    if (r.type !== 'state') available()
    switch (r.type) {
      case 'edit':
        editor.edit(r.commands, r.revision)
        changed()
        break
      case 'undo':
      case 'redo':
        editor.travel(r.type, r.revision, 'You', '', false, false)
        changed()
        break
      case 'new':
        await changeProject()
        break
      case 'save':
        changed()
        await saves.flush()
        break
      case 'import':
        await imported()
        break
      case 'export':
        save(
          document.querySelector<HTMLCanvasElement>('.screen canvas')!.toDataURL(),
          'Flictzz-frame.png',
        )
        break
      case 'state':
        break
      default:
        throw Error('This action requires the desktop application.')
    }
    return state()
  },
  listen(fn) {
    refresh = fn
  },
  render() {},
  async view(rev, f, mode) {
    editor.guard(rev)
    const p = editor.project,
      ratio = mode === 'full' ? 1 : mode === 'half' ? 2 : 4
    const clips = visible(p, f)
    leave(clips, p, f)
    return {
      width: Math.ceil(p.width / ratio),
      height: Math.ceil(p.height / ratio),
      frame: f,
      ratio,
      layers: attachParents(
        await Promise.all(
          clips.map(async (c) => {
            if (c.title || images.has(c.media)) return attachAI(await read(c), p, f, playing)
            // Draft playback skips everything that needs extra source images.
            const layer = await shot(c, p, f, ratio)
            if (playing && draft) return layer
            return attachAI(await attachFrames(layer, p, f, playing), p, f, playing)
          }),
        ),
        p,
        f,
      ),
    }
  },
  async mix(rev, f, count) {
    editor.guard(rev)
    return sound(editor.project, f, count)
  },
}
window.studio = bridge
document.documentElement.classList.add('review')
bridge.pair = async (raw, failed) => {
  const { agent, token, port } = z
    .strictObject({
      agent: z.enum(['Claude', 'Antigravity', 'Codex']),
      port: z.int().min(1024).max(65535),
      token: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .parse(raw)
  bridge.agent?.stop()
  const abort = new AbortController()
  const connection = {
    name: agent,
    edit: false,
    stop() {
      abort.abort()
      delete bridge.agent
    },
  }
  const poll = async (result: object = {}) => {
    const res = await fetch('http://127.0.0.1:' + port + '/review', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(result),
      signal: abort.signal,
      redirect: 'error',
      credentials: 'omit',
    })
    if (!res.ok) throw Error()
    const r = await res.json()
    if (r.agent !== agent || abort.signal.aborted) throw Error()
    return r
  }
  const first = await poll()
  bridge.agent = connection
  async function loop() {
    let r = first
    while (!abort.signal.aborted) {
      const task = r.task
      let reply = {}
      if (task) {
        try {
          const { op, args, id } = task
          if (op === 'project_get') {
            const p = editor.project
            reply = {
              id,
              result: {
                revision: editor.revision,
                project: {
                  ...p,
                  clips: p.clips.map(({ lut, title, ...x }) => ({
                    ...withoutLevels(x),
                    title: title ? { ...title, fontData: undefined } : undefined,
                  })),
                  media: p.media.map(({ path, ...m }) => m),
                },
              },
            }
          } else if (op === 'timeline_edit') {
            const data = z
              .strictObject({
                commands: z.array(command).min(1).max(100),
                revision: z.int().nonnegative(),
                dry_run: z.boolean(),
              })
              .parse(args)
            if (!data.dry_run && !connection.edit)
              throw Error('Suggest only. Choose Can edit in the preview.')
            if (
              data.commands.some((c) => ['import', 'relink', 'dropTrack', 'track'].includes(c.op)) ||
              JSON.stringify(data.commands).includes('"fontData"')
            )
              throw Error('Use existing assets and editable tracks. Import fonts manually.')
            available()
            editor.edit(data.commands, data.revision, agent, r.session, data.dry_run)
            if (!data.dry_run) changed()
            reply = {
              id,
              result: {
                revision: editor.revision,
                dry_run: data.dry_run,
                commands: data.commands.length,
              },
            }
          } else if (op === 'auto_edit') {
            const data = z
              .strictObject({
                brief: z.string().min(1).max(600),
                media: z.array(z.string()).max(200).optional(),
                music: z.string().optional(),
                revision: z.int().nonnegative(),
                dry_run: z.boolean(),
              })
              .parse(args)
            if (!data.dry_run && !connection.edit)
              throw Error('Suggest only. Choose Can edit in the preview.')
            available()
            const plan = direct(
              editor.project,
              { text: data.brief, media: data.media, music: data.music },
              (id) => waveforms[id]?.grid,
            )
            editor.edit(plan.commands, data.revision, agent, r.session, data.dry_run)
            if (!data.dry_run) changed()
            reply = {
              id,
              result: {
                revision: editor.revision,
                dry_run: data.dry_run,
                notes: plan.notes,
                start: plan.start,
                clips: plan.commands.flatMap((x) =>
                  x.op === 'add'
                    ? [
                        {
                          id: x.value.id,
                          media: x.value.media,
                          start: x.value.start,
                          length: x.value.length,
                        },
                      ]
                    : [],
                ),
              },
            }
          } else throw Error('Unknown operation.')
        } catch (e) {
          reply = { id: task.id, error: String(e).slice(0, 400) }
        }
      } else await new Promise((ok) => setTimeout(ok, 450))
      if (!abort.signal.aborted) r = await poll(reply)
    }
  }
  void loop().catch(() => {
    if (!abort.signal.aborted) {
      connection.stop()
      failed('Local agent disconnected.')
    }
  })
}

const resumeId = lastProject()
export const restored = resumeId
  ? changeProject(resumeId).catch((error) => {
      saves.activate()
      saves.failure(error)
    })
  : Promise.resolve()
window.addEventListener('beforeunload', (e) => {
  if (
    exporting ||
    saves.status.phase === 'saving' ||
    (saves.status.phase === 'error' && saves.status.id)
  ) {
    e.preventDefault()
    e.returnValue = true
  }
})
