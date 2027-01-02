import type { Desk } from './reference'
import type { Analysis } from './shared'
import { titles, timedWords } from './look'
import { createTools, type Access } from './tools'
import { startServer, clients } from './transport'
import { writeFile } from 'node:fs/promises'
import { app, BrowserWindow, dialog, ipcMain as ipc, Menu } from 'electron'
import { Worker } from 'node:worker_threads'
import { join, basename, resolve, dirname } from 'node:path'
import { realpath, mkdir } from 'node:fs/promises'
import { Editor, validate, fresh, find, duration, uid, type Project } from './model'
import { asset } from './media'
import { source, atomic, autosave, versions, json, rebase, exists } from './storage'
import type { Caps, Request, State, Snapshot, Job, Asset, Picture } from './shared'
const root = app.getPath('userData')
const recovery = join(root, 'session.json')
const blank = join(app.getPath('documents'), 'Untitled.flz')
const projectFilter = [{ name: 'Flictzz project', extensions: ['flz'] }]
const formats = [
  {
    name: 'Local media',
    extensions: 'mp4 mkv mov m4v avi webm mp3 wav m4a aac ogg flac opus png jpg jpeg webp bmp'.split(
      ' ',
    ),
  },
]
let win: BrowserWindow,
  io: Worker,
  editor = new Editor(),
  file = blank,
  named = false,
  dirty = false,
  recovered = false
let caps: Caps | undefined,
  assets: Snapshot['assets'] = {},
  ready: string[] = [],
  missing: string[] = [],
  thumbs: State['thumbs'] = {},
  versionsList: string[] = []
const access: Access = {
  folders: [],
  edit: { Claude: false, Codex: false, Antigravity: false },
  model: '',
  cutModel: '',
}
let ai: Awaited<ReturnType<typeof startServer>> | undefined, tested: boolean | undefined
let audio: State['audio'] = {}
const jobs = new Map<string, Job>()
const waits = new Map<string, { ok: (value: any) => void; fail: (e: Error) => void }>()
function work<T>(fn: string, ...args: unknown[]): Promise<T> {
  const id = uid()
  return new Promise((ok, fail) => {
    waits.set(id, { ok, fail })
    io.postMessage({ id, fn, args })
  })
}
const desk: Desk = {
  run: async (req, dry) => {
    if (req.kind === 'load') {
      const path = await realpath(req.path)
      if (Object.values(assets).some((a) => a.file === path))
        throw Error('Choose a reference outside the media bin.')
      const a = await work<Asset>('inspect', path, file, editor.project.rate)
      if (a.info.kind !== 'video') throw Error('Choose a finished video as a reference.')
      const task: Analysis = { kind: 'analysis', action: 'study', asset: a }
      if (dry) return {}
      const job_id = await work<string>('queue', task)
      desk.asset = a
      desk.info = { job: job_id, mode: 'Off', name: a.info.name, frames: a.info.frames, shots: [] }
      emit()
      return { job_id, task }
    }
    const info = desk.info,
      a = desk.asset
    if (!info?.shots.length || !a) throw Error('Wait for the reference scan to finish.')
    const shot = info.shots.find((s) => req.frame >= s.start && req.frame < s.start + s.length)
    if (!shot) throw Error('Select a shot within the reference.')
    const task: Analysis = {
      kind: 'analysis',
      action: req.kind,
      asset: a,
      frame: shot.start,
      stop: shot.start + shot.length,
    }
    if (req.kind === 'search') {
      task.candidates = Object.values(assets).filter(
        (x) => ready.includes(x.info.id) && x.info.kind !== 'audio' && (!req.id || x.info.id === req.id),
      )
      if (!task.candidates.length) throw Error('Import source clips and finish their proxies first.')
    }
    if (dry) return {}
    const job_id = await work<string>('queue', task)
    if (req.kind === 'camera') {
      info.path = job_id
      delete info.camera
    } else {
      info.search = job_id
      delete info.matches
    }
    emit()
    return { job_id, task }
  },
}
async function studyFinished(job: Job) {
  const i = desk.info
  if (!i || ![i.job, i.path, i.search].includes(job.id)) return
  const data = await json(join(root, 'analysis', job.id + '.json'))
  if (i !== desk.info) return
  if (i.job === job.id) {
    i.shots = data.rows
    i.grid = data.grid
    i.mode = 'Side by side'
  }
  if (i.path === job.id) i.camera = data.rows
  if (i.search === job.id) i.matches = data.rows
  emit()
}
function snapshot(): Snapshot {
  return { p: editor.project, assets }
}
function state(): State {
  return {
    reference: desk.info,
    p: editor.project,
    revision: editor.revision,
    sessionUndo: !!editor.past.at(-1)?.session,
    undo: !!editor.past.length,
    redo: !!editor.future.length,
    history: editor.log.slice(-80),
    jobs: Array.from(jobs.values()).slice(-100),
    caps,
    file: named ? basename(file) : '',
    dirty,
    recovered,
    ready,
    missing,
    thumbs,
    audio,
    versions: versionsList,
    ai: {
      running: !!ai?.server.listening,
      folders: access.folders,
      cutModel: basename(access.cutModel),
      model: basename(access.model),
      edit: access.edit,
      tested,
      codex:
        'codex mcp add flictzz -- node "' +
        join(app.getAppPath(), 'extension', 'bridge.cjs') +
        '" Codex',
      connected: clients.filter((a) => ai && Date.now() - ai.lastSeen[a] < 60000),
    },
  }
}
function emit() {
  if (win && !win.isDestroyed()) win.webContents.send('state', state())
}
async function refresh() {
  const current = editor.project,
    base = file
  const a: Snapshot['assets'] = {},
    ok: string[] = [],
    lost: string[] = [],
    envelopes: State['audio'] = {},
    images: State['thumbs'] = {}
  for (const m of current.media) {
    try {
      const item = await asset(m, source(base, m.path), current.rate)
      a[m.id] = item
      const s = await work<{ ready: boolean; thumb?: string; audio?: import('./sound').Envelope }>(
        'status',
        item,
      )
      if (s.ready) {
        ok.push(m.id)
        if (s.audio) envelopes[m.id] = s.audio
        if (s.thumb) images[m.id] = s.thumb
      }
    } catch {
      lost.push(m.id)
    }
  }
  if (
    base !== file ||
    current.media.length !== editor.project.media.length ||
    current.media.some(
      (m, i) => m.id !== editor.project.media[i]?.id || m.path !== editor.project.media[i]?.path,
    )
  )
    return
  assets = a
  ready = ok
  missing = lost
  thumbs = images
  audio = envelopes
  emit()
}
let refreshed: ReturnType<typeof setTimeout>
function startIO() {
  io = new Worker(join(__dirname, 'io.cjs'), { workerData: { root } })
  io.on('error', (e) => {
    for (const w of waits.values()) w.fail(e)
    waits.clear()
    dialog.showErrorBox('Media worker stopped', e.message + ' Restart Flictzz Editor to continue.')
  })
  io.on(
    'message',
    ({
      id,
      result,
      error,
      job,
      pic,
      warning,
    }: {
      id: string
      result: unknown
      error: string
      job: Job
      pic: Picture
      warning: string
    }) => {
      if (warning) console.warn(warning)
      else if (pic) win.webContents.send('paint', id, pic)
      else if (job) {
        jobs.set(job.id, job)
        if (job.status === 'done') void studyFinished(job).catch(console.warn)
        emit()
        if (job.status === 'done' && job.name.startsWith('Proxy')) {
          clearTimeout(refreshed)
          refreshed = setTimeout(() => void refresh(), 40)
        }
      } else {
        const w = waits.get(id)
        waits.delete(id)
        if (error) w?.fail(Error(error))
        else w?.ok(result)
      }
    },
  )
  ipc.on('painted', (_, id, bytes, error) => io.postMessage({ fn: 'result', id, bytes, error }))
  ipc.once('renderer-ready', async () => {
    await work('resume')
    await refresh()
  })
  void work<Caps>('caps').then((c) => {
    caps = c
    emit()
  })
}
async function remember() {
  await atomic(recovery, { file, named, p: editor.project, revision: editor.revision, dirty })
}
async function switchTo(p: Project, path: string, isNamed: boolean, unsaved = false) {
  desk.info = undefined
  desk.asset = undefined
  const next = new Editor(p)
  next.revision = editor.revision + 1
  editor = next
  file = path
  named = isNamed
  dirty = unsaved
  recovered = false
  assets = {}
  missing = []
  ready = []
  thumbs = {}
  await remember()
  await refresh()
}
async function save(as = false, dest?: string) {
  let path = dest ?? (named ? file : '')
  if (!path || as) {
    const pick = await dialog.showSaveDialog(win, {
      filters: projectFilter,
      defaultPath: editor.project.name + '.flz',
      title: 'Save project',
    })
    if (!pick.filePath) return false
    path = pick.filePath
  }
  if (!/\.flz$/i.test(path)) throw Error('Use a .flz filename to save the project.')
  const next = rebase(editor.project, file, path)
  if (dest) await writeFile(path, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' })
  else await atomic(path, next)
  if (path !== file) {
    for (const entry of [...editor.past, ...editor.future]) {
      entry.before = rebase(entry.before, file, path)
      entry.after = rebase(entry.after, file, path)
    }
  }
  file = path
  named = true
  editor.project = next
  dirty = false
  recovered = false
  await remember()
  if (ready.length < editor.project.media.length) await refresh()
  return true
}
async function confirmSwitch() {
  if (!dirty) return true
  const choice = await dialog.showMessageBox(win, {
    type: 'question',
    message: 'Save changes to ' + editor.project.name + '?',
    buttons: ['Save', 'Cancel', 'Discard'],
    defaultId: 0,
    cancelId: 1,
  })
  return choice.response === 0 ? save() : choice.response === 2
}
function checkReady() {
  if (editor.project.clips.some((c) => !ready.includes(c.media)))
    throw Error('Wait for proxies or relink missing media.')
}
async function handle(req: Request) {
  switch (req.type) {
    case 'approve': {
      const result = await dialog.showOpenDialog(win, {
        title: 'Approve media and export folder for agents',
        properties: ['openDirectory'],
      })
      if (!result.canceled) {
        const path = await realpath(result.filePaths[0])
        if (!access.folders.includes(path)) access.folders.push(path)
      }
      return
    }
    case 'revoke':
      access.folders = access.folders.filter((p) => p !== req.path)
      return
    case 'permit':
      access.edit[req.agent] = req.edit
      return
    case 'model': {
      const picked = await dialog.showOpenDialog(win, {
        title: 'Choose a local whisper.cpp model',
        properties: ['openFile'],
        filters: [{ name: 'GGML model', extensions: ['bin'] }],
      })
      if (!picked.canceled) access.model = await realpath(picked.filePaths[0])
      return
    }
    case 'testAI':
      tested = (await ai?.test()) ?? false
      return
    case 'disconnect':
      access.edit = { Claude: false, Codex: false, Antigravity: false }
      access.folders = []
      return
    case 'reference': {
      const chosen = await dialog.showOpenDialog(win, {
        title: 'Load a study-only reference',
        properties: ['openFile'],
        filters: formats,
      })
      if (!chosen.canceled) await desk.run({ kind: 'load', path: chosen.filePaths[0] }, false)
      return
    }
    case 'measure':
      await desk.run(req, false)
      return
    case 'compare':
      if (desk.info) desk.info.mode = req.mode
      return
    case 'closeReference':
      desk.info = undefined
      desk.asset = undefined
      return
    case 'cutModel': {
      const picked = await dialog.showOpenDialog(win, {
        title: 'Choose U2NetP',
        properties: ['openFile'],
        filters: [{ name: 'U2NetP', extensions: ['onnx'] }],
      })
      if (!picked.canceled) access.cutModel = await realpath(picked.filePaths[0])
      return
    }
    case 'vision': {
      const clip = find(editor.project.clips, req.id),
        a = assets[clip.media]
      if (!ready.includes(clip.media) || a.info.kind === 'audio')
        throw Error('Choose a ready visual clip.')
      if (!req.points && !access.cutModel) throw Error('Choose u2netp.onnx first.')
      await work('queue', {
        kind: 'analysis',
        action: req.points ? 'track' : 'matte',
        asset: a,
        frame: clip.offset,
        points: req.points,
        model: req.points ? undefined : access.cutModel,
      })
      return
    }
    case 'attach': {
      const j = jobs.get(req.job)
      if (j?.status !== 'done' || !j.name.startsWith('track ·')) throw Error('Complete a track first.')
      const { rows } = await json(join(root, 'analysis', j.id + '.json'))
      editor.edit([{ op: 'update', id: req.id, value: { pin: rows } }], req.revision)
      break
    }
    case 'speech': {
      const a = assets[req.id]
      if (!a?.info.audio || !access.model) throw Error('Choose audio and a local speech model first.')
      await work('queue', {
        kind: 'analysis',
        action: 'transcribe',
        asset: a,
        model: access.model,
        language: 'auto',
      })
      return
    }
    case 'applyCaptions': {
      const clip = find(editor.project.clips, req.id)
      if (
        jobs.get(req.job)?.status !== 'done' ||
        jobs.get(req.job)?.name !== 'transcribe · ' + assets[clip.media].info.name
      )
        throw Error('Transcribe this clip first.')
      const result = await json(join(root, 'analysis', req.job + '.json'))
      editor.edit(
        titles(clip, timedWords(result.rows, clip), { size: Math.round(editor.project.height * 0.09) }),
        req.revision,
      )
      break
    }
    case 'match': {
      const [a, b] = [req.id, req.target].map((id) => find(editor.project.clips, id))
      const balance = await work<[number, number, number]>(
        'balance',
        assets[a.media],
        assets[b.media],
        a.offset,
        b.offset,
      )
      editor.edit([{ op: 'update', id: a.id, value: { balance } }], req.revision)
      break
    }
    case 'flow': {
      const a = assets[req.id]
      if (!a || a.info.kind !== 'video' || !ready.includes(req.id))
        throw Error('Choose a video with a finished proxy.')
      await work('queue', { kind: 'analysis', action: 'flow', asset: a })
      return
    }
    case 'state':
      return
    case 'new':
      if (await confirmSwitch()) await switchTo(fresh(), blank, false)
      return
    case 'restore': {
      if (!versionsList.includes(req.id)) throw Error('Select an available version.')
      const v = await json(join(root, 'versions', req.id))
      if (await confirmSwitch()) await switchTo(validate(v.p), v.file, false, true)
      return
    }
    case 'open': {
      const pick = await dialog.showOpenDialog(win, { filters: projectFilter, properties: ['openFile'] })
      if (pick.canceled) return
      const path = pick.filePaths[0],
        p = validate(await json(path))
      if (await confirmSwitch()) await switchTo(p, path, true)
      return
    }
    case 'save':
    case 'saveAs':
      await save(req.type === 'saveAs')
      return
    case 'import':
    case 'relink': {
      const relink = req.type === 'relink' ? req.id : undefined
      const pick = await dialog.showOpenDialog(win, {
        filters: formats,
        properties: relink ? ['openFile'] : ['openFile', 'multiSelections'],
      })
      if (pick.canceled) return
      const rev = editor.revision,
        list: Asset[] = []
      for (const path of pick.filePaths)
        list.push(await work<Asset>('inspect', path, file, editor.project.rate, relink))
      if (desk.asset && list.some((x) => x.file === desk.asset?.file))
        throw Error('The reference is study only. Select different footage.')
      editor.edit(
        list.map((a) =>
          relink ? { op: 'relink', id: relink, value: a.info } : { op: 'import', value: a.info },
        ),
        rev,
      )
      break
    }
    case 'edit':
      if (req.commands.some((a) => a.op === 'import' || a.op === 'relink'))
        throw Error('Select files in the import dialog.')
      editor.edit(req.commands, req.revision)
      break
    case 'undo':
    case 'redo':
      editor.travel(req.type, req.revision, 'You', '', false, req.session)
      break
    case 'cancel':
    case 'retry':
      await work(req.type, req.id)
      return
    case 'export': {
      checkReady()
      if (!duration(editor.project)) throw Error('Add a clip first.')
      const pick = await dialog.showSaveDialog(win, {
        title: 'Export H.264',
        filters: [{ name: 'H.264 video', extensions: ['mp4'] }],
        defaultPath: editor.project.name + '.mp4',
      })
      if (!pick.filePath) return
      const dest = pick.filePath
      if (!/\.mp4$/i.test(dest)) throw Error('Use an .mp4 filename.')
      const overwrite = await exists(dest)
      if (overwrite) {
        const path = await realpath(dest)
        if (desk.asset?.file === path) throw Error('Choose another name. The reference is protected.')
        for (const m of Object.values(assets))
          if ((await realpath(m.file)) === path)
            throw Error('Choose another name. Original media cannot be overwritten.')
        if (
          (
            await dialog.showMessageBox(win, {
              message: 'Replace ' + basename(dest) + '?',
              buttons: ['Cancel', 'Replace export'],
              cancelId: 0,
            })
          ).response !== 1
        )
          return
      }
      await work('queue', { kind: 'export', dest, overwrite, snap: snapshot() })
      return
    }
  }
  dirty = true
  await remember()
  if (req.type !== 'edit') await refresh()
}
let tail = Promise.resolve()
function serial<T>(fn: () => Promise<T>) {
  const next = tail.then(fn)
  tail = next.then(
    () => {},
    () => {},
  )
  return next
}
ipc.handle('call', (_, req: Request) =>
  serial(async () => {
    if (req.type !== 'state') {
      await handle(req)
      emit()
    }
    return state()
  }),
)
for (const type of ['picture', 'mix'])
  ipc.handle(type, (_, rev: number, f: number, other: number | string) => {
    editor.guard(rev)
    if (!Number.isSafeInteger(f) || f < 0) throw Error('Choose a whole frame.')
    if (
      type === 'mix' &&
      (typeof other !== 'number' || !Number.isInteger(other) || other < 1 || other > 600)
    )
      throw Error('Invalid audio length.')
    if (type === 'picture' && !['full', 'half', 'quarter'].includes(String(other)))
      throw Error('Invalid preview size.')
    return work(
      type,
      snapshot(),
      f,
      other,
      type === 'picture' && desk.info?.shots.length
        ? { asset: desk.asset, mode: desk.info.mode }
        : undefined,
    )
  })
app.whenReady().then(async () => {
  await mkdir(root, { recursive: true })
  if (await exists(recovery)) {
    try {
      const last = await json(recovery)
      file = last.file
      named = last.named
      editor = new Editor(last.p)
      editor.revision = Number.isSafeInteger(last.revision) ? last.revision + 1 : 1
      dirty = recovered = last.dirty
    } catch {
      dialog.showErrorBox('Recovery unavailable', 'Use History to restore an autosave.')
    }
  }
  versionsList = await versions(root)
  Menu.setApplicationMenu(null)
  win = new BrowserWindow({
    width: 1430,
    height: 900,
    minWidth: 1010,
    minHeight: 680,
    backgroundColor: '#131416',
    title: 'Flictzz Editor',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  startIO()
  const catalog = createTools({
    desk,
    root,
    editor: () => editor,
    access,
    file: () => file,
    snapshot,
    ready: () => ready,
    jobs,
    serial,
    changed: async (refreshFiles, mark = true) => {
      if (mark) dirty = true
      await remember()
      if (refreshFiles) await refresh()
      emit()
    },
    save: async (dest) => {
      if (!named && !dest) throw Error('Specify a new approved .flz path.')
      await save(false, dest)
    },
    work,
  })
  try {
    ai = await startServer(catalog)
  } catch (e) {
    console.warn('Local MCP unavailable', e)
  }
  await win.loadFile(join(__dirname, '../dist/index.html'))
  setInterval(
    () =>
      void serial(async () => {
        if (dirty) {
          await autosave(root, file, editor.project)
          versionsList = await versions(root)
          emit()
        }
      }).catch((e) => dialog.showErrorBox('Autosave failed', String(e))),
    30000,
  ).unref()
})
app.on('window-all-closed', () => {
  ai?.server.close()
  void io.terminate()
  app.quit()
})
