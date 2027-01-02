import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LoaderCircle, PackagePlus, Pause, Play, Plus, Trash2, Type } from 'lucide-react'
import { end, fps, uid, type Clip, type Command, type Media } from './model'
import { title as titleSchema, type Title } from './look'
import {
  addPack,
  fontData,
  groups,
  listItems,
  moveItem,
  previewFont,
  removeItem,
  type Group,
  type Item,
} from './library'
import {
  effectTemplates,
  motionTemplates,
  textTemplates,
  type Change,
  type Template,
  type TextTemplate,
} from './templates'
import { sampleFrames, thumbSize, type Sample } from './thumbs'
import { registerFonts } from './fontFaces'
import type { State } from './shared'
export type ShelfProps = {
  s: State
  f: number
  c?: Clip
  edit: (...x: Command[]) => void
  patch: (x: Partial<Clip>) => void
  select: (ids: string[]) => void
  warn: (e: unknown) => void
  applied: (id: string) => void
}
const still = matchMedia('(prefers-reduced-motion: reduce)')
/** Poster frame when it scrolls into view, short loop on hover or keyboard focus. */
function Card({
  name,
  hint,
  sample,
  change,
  disabled,
  on,
  poster = 34,
}: {
  name: string
  hint: string
  sample: Sample
  change: (c: Clip, p: import('./model').Project) => Change
  disabled?: string
  on: () => void
  poster?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    button = useRef<HTMLButtonElement>(null)
  const [active, setActive] = useState(false)
  const key = JSON.stringify(sample)
  const show = (b: ImageBitmap) => ref.current?.getContext('2d')?.drawImage(b, 0, 0)
  useEffect(() => {
    let alive = true
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      seen.disconnect()
      sampleFrames(sample, change, [poster], () => alive)
        .then(([b]) => {
          if (alive && b) show(b)
          b?.close()
        })
        .catch(() => {})
    })
    seen.observe(button.current!)
    return () => {
      alive = false
      seen.disconnect()
    }
  }, [key])
  useEffect(() => {
    if (!active || still.matches) return
    let alive = true,
      id = 0,
      list: ImageBitmap[] = []
    const count = 22
    sampleFrames(
      sample,
      change,
      Array.from({ length: count }, (_, i) => Math.round((i * 88) / (count - 1))),
      () => alive,
    )
      .then((frames) => {
        list = frames
        const start = performance.now()
        const tick = (now: number) => {
          if (!alive) return
          show(list[Math.floor(Math.max(0, now - start) / 66) % list.length])
          id = requestAnimationFrame(tick)
        }
        if (alive && list.length) id = requestAnimationFrame(tick)
      })
      .catch(() => {})
    return () => {
      alive = false
      cancelAnimationFrame(id)
      if (list.length) {
        const rest = list[Math.round((poster / 88) * (list.length - 1))]
        if (rest) show(rest)
      }
      for (const b of list) b.close()
    }
  }, [active, key])
  return (
    <button
      ref={button}
      className="card"
      title={disabled ?? hint}
      aria-disabled={!!disabled}
      onClick={on}
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      <canvas ref={ref} width={thumbSize.w} height={thumbSize.h} aria-hidden />
      <span>{name}</span>
    </button>
  )
}
function Groups<T extends { id: string; group: string }>({
  list,
  children,
}: {
  list: T[]
  children: (x: T) => ReactNode
}) {
  const names = [...new Set(list.map((x) => x.group))]
  return names.map((g) => (
    <section key={g} className="shelfGroup" aria-label={g}>
      <h4>{g}</h4>
      <div className="cards">{list.filter((x) => x.group === g).map(children)}</div>
    </section>
  ))
}
export function Templates({ kind, ...x }: ShelfProps & { kind: 'motion' | 'effects' }) {
  const { s, c, f, edit, patch, warn, applied } = x
  const list = kind === 'motion' ? motionTemplates : effectTemplates
  const media = c && s.p.media.find((m) => m.id === c.media),
    visual = !!c && (!!c.title || media?.kind !== 'audio')
  const fallback = s.p.media.find((m) => m.kind !== 'audio' && m.id !== 'demoBlank')
  const sample: Sample = { url: s.thumbs[visual && !c!.title ? c!.media : (fallback?.id ?? '')] }
  async function use(t: Template) {
    if (!c || !visual) return warn('Select a clip on the timeline or in the viewer first.')
    if (t.video && (c.title || media!.kind !== 'video')) return warn(t.name + ' needs a video clip.')
    try {
      const { smoothFrames, ...change } = t.make(c, s.p, f)
      if (smoothFrames && window.studio.imageStep) {
        change.rig = { ...c.rig, ...change.rig, step: await window.studio.imageStep(c.media) }
        change.smooth = true
      }
      patch(change)
      applied(t.name)
    } catch (e) {
      warn(e)
    }
  }
  return (
    <div className="shelf">
      {!visual && <p className="shelfNote">Select a clip, then choose what to add.</p>}
      <Groups list={list}>
        {(t) => (
          <Card
            key={t.id}
            name={t.name}
            hint={t.hint}
            sample={sample}
            change={(c, p) => t.make(c, p, 0)}
            disabled={!visual ? 'Select a clip first' : undefined}
            poster={t.group === 'Transitions' ? 5 : t.group === 'Shakes' ? 44 : 30}
            on={() => void use(t)}
          />
        )}
      </Groups>
      {kind === 'effects' && !!c?.effects?.length && (
        <button
          className="wide"
          onClick={() => edit({ op: 'update', id: c.id, value: { effects: [] } })}
        >
          Remove effects from this clip
        </button>
      )}
    </div>
  )
}
/** Commands that add one text layer on a free track above everything else. */
export function textLayer(
  s: State,
  f: number,
  style: Partial<Title>,
  text: string,
  at?: [number, number],
) {
  const blank: Media | undefined =
    s.p.media.find((m) => m.id === 'demoBlank') ??
    window.studio.blank?.() ??
    s.p.media.find((m) => m.kind !== 'audio')
  if (!blank) throw Error('Import a video or image first. Text layers need one to attach to.')
  const length = Math.round(3 * fps(s.p.rate)),
    top = s.p.tracks.filter((t) => !t.name.startsWith('Audio')).at(-1)
  const free =
    top &&
    !top.locked &&
    top.name.startsWith('Text') &&
    s.p.clips.every((c) => c.track !== top.id || end(c) <= f || c.start >= f + length)
  const track = free ? top.id : uid(),
    id = uid()
  const commands: Command[] = [
    ...(s.p.media.some((m) => m.id === blank.id) ? [] : [{ op: 'import' as const, value: blank }]),
    ...(free
      ? []
      : [
          {
            op: 'track' as const,
            value: {
              id: track,
              name: 'Text ' + (s.p.tracks.filter((t) => t.name.startsWith('Text')).length + 1),
              locked: false,
              muted: false,
            },
          },
        ]),
    {
      op: 'add',
      value: {
        id,
        media: blank.id,
        track,
        start: f,
        length,
        offset: 0,
        x: at?.[0] ?? 0,
        y: at?.[1] ?? 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        volume: 0,
        title: titleSchema.parse({ ...style, text }),
      },
    },
  ]
  return { commands, id }
}
export const sized = (t: TextTemplate, width: number): Partial<Title> => {
  const { scale = 1, ...style } = t.style,
    size = Math.max(8, Math.round((width / 9) * scale)),
    k = size / 110
  // Outline and depth are in pixels, so scale them with the text.
  return {
    ...style,
    size,
    width: Math.min(60, (style.width ?? 0) * k),
    depth: Math.min(50, Math.round((style.depth ?? 0) * k)),
    tracking: Math.min(180, (style.tracking ?? 0) * k),
  }
}
export function TextShelf({
  s,
  f,
  c,
  edit,
  patch,
  select,
  warn,
  applied,
  startEditing,
}: ShelfProps & { startEditing: (id: string) => void }) {
  const fontsOwned = useLibrary().items.filter((x) => x.kind === 'font')
  useEffect(registerFonts, [])
  useEffect(() => {
    for (const x of fontsOwned) void previewFont(x).catch(() => {})
  }, [fontsOwned.length])
  function add(style: Partial<Title>, text: string) {
    try {
      const { commands, id } = textLayer(s, f, style, text)
      edit(...commands)
      select([id])
      startEditing(id)
    } catch (e) {
      warn(e)
    }
  }
  return (
    <div className="shelf">
      <button
        className="wide strong"
        onClick={() =>
          add(
            { font: 'Archivo Black', size: Math.round(s.p.width / 11), animate: 'None', width: 0 },
            'Your text',
          )
        }
      >
        <Type /> Add text
      </button>
      {c?.title && <p className="shelfNote">Choose a style to restyle the selected text.</p>}
      <Groups list={textTemplates}>
        {(t) => (
          <Card
            key={t.id}
            name={t.name}
            hint={c?.title ? 'Use this style' : 'Add this text'}
            sample={{ title: titleSchema.parse({ ...sized(t, 300), text: t.sample }) }}
            change={() => ({})}
            poster={80}
            on={() => {
              if (c?.title) {
                const { size, ...style } = sized(t, s.p.width)
                patch({ title: titleSchema.parse({ ...style, size: c.title.size, text: c.title.text }) })
                applied(t.name)
              } else add(sized(t, s.p.width), t.sample)
            }}
          />
        )}
      </Groups>
      <section className="shelfGroup" aria-label="My fonts">
        <h4>My fonts</h4>
        {fontsOwned.length ? (
          <div className="fontList">
            {fontsOwned.map((x) => (
              <button
                key={x.id}
                style={{ fontFamily: '"' + x.name + '"' }}
                title={c?.title ? 'Use ' + x.name : 'Add text in ' + x.name}
                onClick={async () => {
                  try {
                    const font = { font: x.name, fontData: await fontData(x) }
                    if (c?.title) patch({ title: { ...c.title, ...font } })
                    else add({ ...font, size: Math.round(s.p.width / 10), width: 0 }, x.name)
                  } catch (e) {
                    warn(e)
                  }
                }}
              >
                {x.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="shelfNote">Fonts from your pack appear here. Add the pack under Sounds.</p>
        )}
      </section>
    </div>
  )
}
let listeners: (() => void)[] = []
const changedLibrary = () => listeners.forEach((x) => x())
function useLibrary() {
  const [items, set] = useState<Item[]>([])
  const [failed, fail] = useState('')
  useEffect(() => {
    const load = () =>
      void listItems()
        .then((x) => set(x.sort((a, b) => a.name.localeCompare(b.name))))
        .catch((e) => fail(String(e).replace(/^Error: /, '')))
    load()
    listeners.push(load)
    return () => {
      listeners = listeners.filter((x) => x !== load)
    }
  }, [])
  return { items, failed }
}
const clock = (n: number) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0')
export function SoundShelf({
  s,
  f,
  select,
  warn,
  applied,
  incoming,
  taken,
}: ShelfProps & { incoming: File[]; taken: () => void }) {
  const { items, failed } = useLibrary(),
    sounds = items.filter((x) => x.kind === 'sound')
  const [group, setGroup] = useState<Group | 'All'>('All'),
    [query, search] = useState(''),
    [busy, setBusy] = useState(''),
    [note, setNote] = useState<string[]>([]),
    [playing, setPlaying] = useState('')
  const audio = useRef<HTMLAudioElement>(null),
    input = useRef<HTMLInputElement>(null),
    url = useRef('')
  const stop = () => {
    audio.current?.pause()
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = ''
    setPlaying('')
  }
  useEffect(() => stop, [])
  // Files dropped anywhere on the editor end up here.
  useEffect(() => {
    if (!incoming.length) return
    taken()
    void take(incoming)
  }, [incoming])
  const list = useMemo(
    () =>
      sounds.filter(
        (x) =>
          (group === 'All' || x.group === group) &&
          x.name.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [items, group, query],
  )
  async function take(files: File[]) {
    if (!files.length) return
    setBusy('Opening…')
    setNote([])
    try {
      const r = await addPack(files, setBusy)
      const parts = [r.sounds && r.sounds + ' sounds', r.fonts && r.fonts + ' fonts'].filter(Boolean)
      setNote([
        parts.length
          ? 'Added ' + parts.join(' and ') + '.'
          : r.again
            ? 'You already have everything in this pack.'
            : 'Nothing usable in there.',
        ...(r.fonts ? ['Your fonts are under Text.'] : []),
        ...(r.presets.length
          ? [
              'After Effects presets can’t run here. Built-in versions of ' +
                r.presets.slice(0, 3).join(', ') +
                ' and similar moves are under Motion, Effects and Text.',
            ]
          : []),
        ...(r.skipped.length
          ? ['Skipped ' + r.skipped.slice(0, 3).join(', ') + (r.skipped.length > 3 ? '…' : '') + '.']
          : []),
      ])
    } catch (e) {
      warn(e)
    } finally {
      setBusy('')
      changedLibrary()
    }
  }
  return (
    <div
      className="shelf"
      onDragOver={(e) => e.preventDefault()}
      onDropCapture={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void take([...e.dataTransfer.files])
      }}
    >
      <input
        ref={input}
        hidden
        type="file"
        multiple
        aria-label="Sound pack files"
        accept=".zip,.mp3,.wav,.ogg,.m4a,.flac,.aac,.ttf,.otf,.woff,.woff2"
        onChange={(e) => {
          void take([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      <button className="wide strong" disabled={!!busy} onClick={() => input.current!.click()}>
        {busy ? <LoaderCircle className="turn" /> : <PackagePlus />}
        {busy || 'Add a pack or sounds'}
      </button>
      {note.length > 0 && (
        <div className="shelfReport" role="status">
          {note.map((x) => (
            <p key={x}>{x}</p>
          ))}
          <button onClick={() => setNote([])}>Got it</button>
        </div>
      )}
      {failed && <p className="shelfNote">{failed}</p>}
      {!sounds.length && !busy ? (
        <p className="shelfNote">
          Drop your editing pack here as a ZIP. Songs, whooshes, memes and fonts sort themselves.
          Everything stays in this browser and is never uploaded.
        </p>
      ) : (
        <>
          <input
            type="search"
            className="shelfSearch"
            aria-label="Search sounds"
            placeholder="Search sounds"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="chips" role="group" aria-label="Sound type">
            {(['All', ...groups] as const)
              .filter((g) => g === 'All' || sounds.some((x) => x.group === g))
              .map((g) => (
                <button key={g} aria-pressed={group === g} onClick={() => setGroup(g)}>
                  {g}
                </button>
              ))}
          </div>
          <ul className="sounds">
            {list.map((x) => (
              <li key={x.id}>
                <button
                  className="round"
                  aria-label={(playing === x.id ? 'Stop ' : 'Play ') + x.name}
                  onClick={() => {
                    const again = playing === x.id
                    stop()
                    if (again) return
                    url.current = URL.createObjectURL(x.blob)
                    audio.current!.src = url.current
                    audio.current!.play().then(
                      () => setPlaying(x.id),
                      () => warn('This sound could not be played.'),
                    )
                  }}
                >
                  {playing === x.id ? <Pause /> : <Play />}
                </button>
                <div>
                  <strong title={x.name}>{x.name}</strong>
                  <small>{x.seconds ? clock(x.seconds) : 'Sound'}</small>
                </div>
                <select
                  aria-label={'Type of ' + x.name}
                  value={x.group}
                  onChange={(e) => void moveItem(x, e.target.value as Group).then(changedLibrary)}
                >
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
                <button
                  aria-label={'Delete ' + x.name + ' from library'}
                  title="Delete from library"
                  onClick={() => void removeItem(x.id).then(changedLibrary)}
                >
                  <Trash2 />
                </button>
                <button
                  className="add"
                  aria-label={'Add ' + x.name + ' at playhead'}
                  title="Add at playhead"
                  disabled={!!busy}
                  onClick={async () => {
                    stop()
                    setBusy('Adding ' + x.name)
                    try {
                      const id = await window.studio.audioLab!.insert(
                        s.revision,
                        new File([x.blob], x.file, { type: x.blob.type }),
                        f,
                        undefined,
                        true,
                      )
                      select([id])
                      applied(x.name)
                    } catch (e) {
                      warn(e)
                    } finally {
                      setBusy('')
                    }
                  }}
                >
                  <Plus />
                </button>
              </li>
            ))}
          </ul>
          {!list.length && <p className="shelfNote">No sounds match.</p>}
        </>
      )}
      <audio ref={audio} onEnded={stop} />
    </div>
  )
}
