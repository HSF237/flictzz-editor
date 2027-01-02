// A personal sound and font library that stays in this browser. Files are never
// uploaded and never become part of the published editor.
export const groups = ['Songs', 'Whooshes', 'Impacts', 'Memes & voices', 'Other sounds'] as const
export type Group = (typeof groups)[number]
export type Item = {
  id: string
  kind: 'sound' | 'font'
  name: string
  file: string
  group: Group | 'Fonts'
  seconds: number
  size: number
  blob: Blob
}
export type Report = {
  sounds: number
  fonts: number
  presets: string[]
  skipped: string[]
  again: number
}
let opening: Promise<IDBDatabase> | undefined
function database() {
  opening ??= new Promise((ok, fail) => {
    const r = indexedDB.open('flictzz-library', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => {
      opening = undefined
      fail(Error('This browser blocked local storage, so the library is unavailable.'))
    }
  })
  return opening
}
async function request<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await database()
  return new Promise<T>((ok, fail) => {
    const t = db.transaction('items', mode),
      r = run(t.objectStore('items'))
    t.oncomplete = () => ok(r.result)
    t.onerror = t.onabort = () => fail(t.error ?? Error('Your browser storage is full.'))
  })
}
export const listItems = () => request<Item[]>('readonly', (s) => s.getAll())
export const removeItem = (id: string) => request('readwrite', (s) => s.delete(id))
export const moveItem = (item: Item, group: Group) =>
  request('readwrite', (s) => s.put({ ...item, group }))

type Entry = { name: string; size: number; read: () => Promise<Uint8Array<ArrayBuffer>> }
const limit = 400 * 1024 ** 2
/** Minimal ZIP reader: stored and deflated files only. */
export async function unzip(blob: Blob): Promise<Entry[]> {
  const tailAt = Math.max(0, blob.size - 65557),
    tail = new DataView(await blob.slice(tailAt).arrayBuffer())
  let end = tail.byteLength - 22
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw Error('This is not a complete ZIP file. Download it again.')
  const count = Math.min(5000, tail.getUint16(end + 10, true)),
    size = tail.getUint32(end + 12, true),
    from = tail.getUint32(end + 16, true)
  const dir = new DataView(await blob.slice(from, from + size).arrayBuffer()),
    out: Entry[] = []
  let at = 0
  for (let i = 0; i < count && at + 46 <= dir.byteLength; i++) {
    if (dir.getUint32(at, true) !== 0x02014b50) break
    const flags = dir.getUint16(at + 8, true),
      method = dir.getUint16(at + 10, true),
      packed = dir.getUint32(at + 20, true),
      full = dir.getUint32(at + 24, true),
      n = dir.getUint16(at + 28, true),
      extra = dir.getUint16(at + 30, true),
      note = dir.getUint16(at + 32, true),
      offset = dir.getUint32(at + 42, true)
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, at + 46, n))
    at += 46 + n + extra + note
    if (name.endsWith('/') || name.startsWith('__MACOSX') || flags & 1 || ![0, 8].includes(method))
      continue
    out.push({
      name,
      size: full,
      async read() {
        if (full > limit) throw Error(name + ' is too large.')
        const head = new DataView(await blob.slice(offset, offset + 30).arrayBuffer())
        const start = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true)
        const data = blob.slice(start, start + packed)
        if (!method) return new Uint8Array(await data.arrayBuffer())
        const reader = data.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),
          result = new Uint8Array(full)
        let filled = 0
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          // A damaged archive must not expand past the size it declares.
          if (filled + value.length > full) throw Error(name + ' is damaged.')
          result.set(value, filled)
          filled += value.length
        }
        return result
      },
    })
  }
  return out
}
const base = (path: string) => path.split(/[\\/]/).pop()!
/** Turns a download name into something readable. */
export function tidy(file: string) {
  return (
    base(file)
      .replace(/\.[^.]+$/, '')
      .replace(/\((?:\d+|[^)]*(?:\d+k|official|lyrics|visualizer)[^)]*)\)/gi, ' ')
      .replace(/[-–]\s*320\b|MP3_320K|_?320k\b/gi, ' ')
      .replace(/_+/g, ' ')
      .replace(/^(?:universfield|u hpfpehdmfy)-/i, '')
      .replace(/-\d{5,}$/, '')
      .replace(/\s+/g, ' ')
      .replace(/[\s-]+$/, '')
      .trim() || base(file)
  )
}
export function sortSound(name: string, seconds: number): Group {
  if (/wh?oosh|swoosh|swish|riser|sweep/i.test(name)) return 'Whooshes'
  if (/impact|punch|hit\b|boom|thunder|bass drop|slam|explo/i.test(name)) return 'Impacts'
  if (seconds > 35) return 'Songs'
  if (/\b(tv|mute|message|click|static|beep|notification)\b/i.test(name)) return 'Other sounds'
  return 'Memes & voices'
}
function length(blob: Blob) {
  return new Promise<number>((ok) => {
    const a = new Audio(),
      url = URL.createObjectURL(blob)
    const done = (n: number) => {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      ok(n)
    }
    const timer = setTimeout(() => done(0), 8000)
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : 0)
    a.onerror = () => done(-1)
    a.src = url
  })
}
const mime: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
}
const quiet = /(?:licen[sc]e|eula|readme|komika\.txt|\.txt$|\.html?$|\.url$|\.pdf$|\.ds_store)/i
export async function addPack(files: File[], progress: (text: string) => void): Promise<Report> {
  const report: Report = { sounds: 0, fonts: 0, presets: [], skipped: [], again: 0 },
    known = new Set((await listItems()).map((x) => x.file + x.size))
  async function add(
    name: string,
    size: number,
    read: () => Promise<Blob>,
    depth: number,
  ): Promise<void> {
    const file = base(name),
      ext = file.split('.').pop()!.toLowerCase()
    if (ext === 'zip' && depth < 2) {
      for (const e of await unzip(await read()))
        await add(e.name, e.size, async () => new Blob([await e.read()]), depth + 1)
      return
    }
    if (ext === 'ffx') {
      report.presets.push(tidy(file))
      return
    }
    const sound = ext in mime,
      font = ['ttf', 'otf', 'woff', 'woff2'].includes(ext)
    if (!sound && !font) {
      if (!quiet.test(file)) report.skipped.push(file)
      return
    }
    if (known.has(file + size)) {
      report.again++
      return
    }
    progress('Adding ' + tidy(file))
    let blob = await read()
    let title = tidy(file),
      seconds = 0
    if (sound) {
      blob = blob.slice(0, blob.size, mime[ext])
      seconds = await length(blob)
      if (seconds < 0) {
        report.skipped.push(file)
        return
      }
    } else {
      try {
        await new FontFace('Check', await blob.arrayBuffer()).load()
      } catch {
        report.skipped.push(file)
        return
      }
      title =
        tidy(file)
          .replace(/[^\w -]/g, '')
          .slice(0, 60) || 'Font'
    }
    await request('readwrite', (s) =>
      s.put({
        id: crypto.randomUUID(),
        kind: sound ? 'sound' : 'font',
        name: title,
        file,
        size,
        seconds,
        blob,
        group: sound ? sortSound(title, seconds) : 'Fonts',
      } satisfies Item),
    )
    known.add(file + size)
    if (sound) report.sounds++
    else report.fonts++
  }
  for (const f of files) await add(f.name, f.size, async () => f, 0)
  return report
}
const faces = new Map<string, Promise<unknown>>()
/** Show a library font in the interface and return it in the form a title stores. */
export function previewFont(item: Item) {
  let face = faces.get(item.id)
  if (!face) {
    face = item.blob
      .arrayBuffer()
      .then((b) => new FontFace(item.name, b).load())
      .then((x) => document.fonts.add(x))
    faces.set(item.id, face)
  }
  return face
}
export async function fontData(item: Item) {
  const r = new FileReader()
  await new Promise((ok, fail) => {
    r.onload = ok
    r.onerror = fail
    r.readAsDataURL(item.blob)
  })
  return String(r.result).split(',')[1]
}
