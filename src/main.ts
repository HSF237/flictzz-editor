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
const jobs = new Map<string, Job>()
const waits = new Map<string, { ok: (value: any) => void; fail: (e: Error) => void }>()
function work<T>(fn: string, ...args: unknown[]): Promise<T> {
  const id = uid()
  return new Promise((ok, fail) => {
    waits.set(id, { ok, fail })
    io.postMessage({ id, fn, args })
  })
}
function snapshot(): Snapshot {
  return { p: editor.project, assets }
}
function state(): State {
  return {
    p: editor.project,
    revision: editor.revision,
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
    versions: versionsList,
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
    images: State['thumbs'] = {}
  for (const m of current.media) {
    try {
      const item = await asset(m, source(base, m.path), current.rate)
      a[m.id] = item
      const s = await work<{ ready: boolean; thumb?: string }>('status', item)
      if (s.ready) {
        ok.push(m.id)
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
  await atomic(recovery, { file, named, p: editor.project, dirty })
}
async function switchTo(p: Project, path: string, isNamed: boolean, unsaved = false) {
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
async function save(as = false) {
  let path = named ? file : ''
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
  await atomic(path, next)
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
    return work(type, snapshot(), f, other)
  })
app.whenReady().then(async () => {
  await mkdir(root, { recursive: true })
  if (await exists(recovery)) {
    try {
      const last = await json(recovery)
      file = last.file
      named = last.named
      editor = new Editor(last.p)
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
  void io.terminate()
  app.quit()
})
