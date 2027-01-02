import { duration, fps, validate, type Project } from './model'
import type { State } from './shared'

export type ProjectRow = {
  id: string
  version: number
  name: string
  updated: number
  poster?: string
  format: string
  seconds: number
  sources: string[]
}
export type LocalSource = { file: File; thumb?: string; audio?: State['audio'][string] }
export type LocalStatus = { id: string; phase: 'new' | 'saving' | 'saved' | 'error'; message: string }
export interface Projects {
  list(): Promise<ProjectRow[]>
  open(id: string): Promise<void>
  copy(name: string): Promise<void>
  remove(row: ProjectRow): Promise<void>
}
type Stores = { projects: IDBObjectStore; cuts: IDBObjectStore; media: IDBObjectStore }
const names = ['projects', 'cuts', 'media'] as const
let connection: Promise<IDBDatabase> | undefined
function database() {
  if (!connection)
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('flictzz-local', 1)
      req.onupgradeneeded = () => {
        for (const name of names) req.result.createObjectStore(name)
      }
      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          db.close()
          connection = undefined
        }
        resolve(db)
      }
      req.onerror = () => reject(req.error)
    }).catch((e) => {
      connection = undefined
      throw e
    })
  return connection
}
function read<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function transaction<T>(mode: IDBTransactionMode, run: (stores: Stores) => Promise<T>) {
  const db = await database()
  const tx = db.transaction([...names], mode)
  const end = new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok()
    tx.onabort = () => fail(tx.error ?? Error('The browser stopped saving.'))
  })
  try {
    const result = await run({
      projects: tx.objectStore('projects'),
      cuts: tx.objectStore('cuts'),
      media: tx.objectStore('media'),
    })
    await end
    return result
  } catch (e) {
    try {
      tx.abort()
    } catch {}
    await end.catch(() => {})
    throw e
  }
}
const tabKey = 'flictzz-session'
export function lastProject() {
  try {
    return sessionStorage.getItem(tabKey)
  } catch {
    return null
  }
}
function remember(id: string) {
  try {
    if (id) sessionStorage.setItem(tabKey, id)
    else sessionStorage.removeItem(tabKey)
  } catch {}
}

function checkVersion(current: ProjectRow | undefined, version: number) {
  if ((current?.version ?? 0) !== version)
    throw Error('This project changed in another tab. Save a copy to keep this edit.')
}
async function collect(stores: Stores, removed: string[]) {
  if (!removed.length) return
  const rows: ProjectRow[] = await read(stores.projects.getAll())
  const used = new Set(rows.flatMap((r) => r.sources))
  for (const id of removed) if (!used.has(id)) stores.media.delete(id)
}

export function listProjects() {
  return transaction('readonly', async ({ projects }) => {
    const rows: ProjectRow[] = await read(projects.getAll())
    return rows.sort((a, b) => b.updated - a.updated)
  })
}
export async function readProject(id: string) {
  return transaction('readonly', async (stores) => {
    const row: ProjectRow | undefined = await read(stores.projects.get(id))
    if (!row) throw Error('Project unavailable. Check the Projects list in this browser.')
    const p = validate(await read(stores.cuts.get(id)))
    const sources = new Map<string, LocalSource>()
    await Promise.all(
      row.sources.map(async (key) => {
        const entry: LocalSource | undefined = await read(stores.media.get(key))
        if (!entry?.file) throw Error('A saved source is unavailable. This project could not be opened.')
        sources.set(key, entry)
      }),
    )
    return { row, p, sources }
  })
}
export function removeProject(row: ProjectRow) {
  return transaction('readwrite', async (stores) => {
    const current: ProjectRow | undefined = await read(stores.projects.get(row.id))
    if (!current || current.version !== row.version)
      throw Error('Project changed. Reopen Projects to refresh the list.')
    stores.projects.delete(current.id)
    stores.cuts.delete(current.id)
    await collect(stores, current.sources)
  })
}

// A revision and its new file blobs become visible together, or neither does.
// Never rewrite large videos for a trim. Copies share the same immutable sources.
async function write(
  id: string,
  version: number,
  p: Project,
  source: (id: string) => LocalSource | undefined,
  poster?: string,
) {
  const ids = p.media.filter((m) => !m.id.startsWith('demo')).map((m) => m.id)
  const row: ProjectRow = {
    id,
    version: version + 1,
    name: p.name,
    updated: Date.now(),
    format: p.width + ' × ' + p.height,
    seconds: duration(p) / fps(p.rate),
    sources: ids,
    poster,
  }
  await transaction('readwrite', async (stores) => {
    const current: ProjectRow | undefined = await read(stores.projects.get(id))
    checkVersion(current, version)
    const prior = new Set(current?.sources)
    await Promise.all(
      ids
        .filter((k) => !prior.has(k))
        .map(async (k) => {
          if ((await read(stores.media.getKey(k))) !== undefined) return
          const entry = source(k)
          if (!entry) throw Error('A selected file is no longer available. Import it again.')
          stores.media.put(entry, k)
        }),
    )
    stores.cuts.put(p, id)
    stores.projects.put(row, id)
    const kept = new Set(ids)
    await collect(
      stores,
      [...prior].filter((k) => !kept.has(k)),
    )
  })
  return row
}

export class BrowserSaves {
  status: LocalStatus = { id: '', phase: 'new', message: 'Local media · Autosave on' }
  private version = 0
  private pending?: Project
  private saving?: Promise<void>
  constructor(
    private source: (id: string) => LocalSource | undefined,
    private poster: (p: Project) => string | undefined,
    private notify: () => void,
  ) {}
  activate(row?: ProjectRow) {
    this.version = row?.version ?? 0
    this.status = row
      ? { id: row.id, phase: 'saved', message: 'Saved in this browser' }
      : { id: '', phase: 'new', message: 'Local media · Autosave on' }
    remember(this.status.id)
  }
  failure(error: unknown) {
    const message =
      error instanceof DOMException && error.name === 'QuotaExceededError'
        ? 'Storage full. Free space or remove another local project.'
        : error instanceof Error
          ? error.message
          : 'Browser storage is unavailable.'
    this.status = { ...this.status, phase: 'error', message }
    this.notify()
  }
  schedule(p: Project) {
    this.pending = p
    this.status = {
      id: this.status.id || crypto.randomUUID(),
      phase: 'saving',
      message: 'Saving locally…',
    }
    if (!this.saving) this.saving = this.drain()
  }
  private async drain() {
    try {
      while (this.pending) {
        const p = this.pending
        this.pending = undefined
        const row = await write(this.status.id, this.version, p, this.source, this.poster(p))
        this.version = row.version
        remember(row.id)
      }
      this.status = { ...this.status, phase: 'saved', message: 'Saved in this browser' }
    } catch (e) {
      this.pending = undefined
      this.failure(e)
    } finally {
      this.saving = undefined
      this.notify()
    }
  }
  async flush() {
    await this.saving
    if (this.status.phase === 'error' && this.status.id) throw Error(this.status.message)
  }
  async copy(p: Project) {
    await this.saving
    return write(crypto.randomUUID(), 0, p, this.source, this.poster(p))
  }
}
