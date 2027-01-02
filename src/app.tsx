import { Wire, type Mode as GuideMode } from './Wire'
import { RigPanel } from './RigPanel'
import './studio.css'
import { AudioStudio } from './AudioStudio'
import { AIPanel } from './AIPanel'
import { TimePanel } from './TimePanel'
import { ReactPanel, VelocityPanel } from './ReactPanel'
import { NodeEditor } from './NodeEditor'
import { Director } from './AutoEdit'
import { Stage } from './Stage'
import { SoundShelf, Templates, TextShelf, textLayer } from './Shelf'
import {
  Crosshair,
  Eraser,
  Grid3x3,
  Headphones,
  MousePointer2,
  Move3d,
  Pin,
  Sparkles,
  Spline,
  Type,
} from 'lucide-react'
import { MovieDialog } from './MovieDialog'
import { ProjectsPanel } from './ProjectsPanel'
import { BrandPanel } from './BrandPanel'
import { ReferencePanel } from './ReferencePanel'
import { CutPanel } from './CutPanel'
import { ReviewAgent } from './ReviewAgent'
import { LookPanel } from './LookPanel'
import { MotionPanel } from './MotionPanel'
import { insert, local, value, type Channel } from './motion'
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import {
  FolderOpen,
  FilePlus2,
  Save,
  Upload,
  Undo2,
  Redo2,
  History,
  Search,
  Plus,
  Film,
  Layers,
  Image as Still,
  Music2,
  Clapperboard,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Scissors,
  Trash2,
  Magnet,
  BookmarkPlus,
  Minus,
  Maximize,
  Settings2,
  ChevronDown,
  ChevronRight,
  Check,
  RefreshCw,
  X,
  ArrowUpRight,
  SlidersHorizontal,
  HardDrive,
  Grid2x2,
  Rows3,
  PanelTop,
  Square,
  Monitor,
  RectangleVertical,
  FolderInput,
  Replace,
  LocateFixed,
  LoaderCircle,
  Command as Keys,
} from 'lucide-react'
import {
  duration,
  timecode,
  fps,
  find,
  place,
  uid,
  end,
  type Clip,
  type Media,
  type Rate,
  type Command,
} from './model'
import type { Request, State } from './shared'
import { Player, type Mode } from './player'
import { Field } from './field'
import { Timeline } from './timeline'
import './app.css'
import './ui.css'
const review = import.meta.env.MODE === 'review'
const api = window.studio
function Btn({
  label,
  children,
  on,
  disabled,
  active,
  styleName = '',
}: {
  label: string
  children: ReactNode
  on: () => void
  disabled?: boolean
  active?: boolean
  styleName?: string
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={on}
      disabled={disabled}
      className={styleName + (active ? ' active' : '')}
    >
      {children}
    </button>
  )
}
const sizes = [
  [1080, 1080],
  [1080, 1920],
  [1920, 1080],
]
type Shelf = 'Media' | 'Text' | 'Motion' | 'Effects' | 'Sounds'
const shelves: [Shelf, ReactNode][] = [
  ['Media', <FolderOpen />],
  ['Text', <Type />],
  ['Motion', <Move3d />],
  ['Effects', <Sparkles />],
  ['Sounds', <Music2 />],
]
type Tab = 'Text' | 'Layer' | 'Motion' | 'Effects' | 'Cutout' | 'Audio'
const tabIcons: Record<Tab, ReactNode> = {
  Text: <Type />,
  Layer: <SlidersHorizontal />,
  Motion: <Move3d />,
  Effects: <Sparkles />,
  Cutout: <Scissors />,
  Audio: <Headphones />,
}
const guideTools: [GuideMode, string, ReactNode][] = [
  ['Path', 'Draw a motion path', <Spline />],
  ['Anchor', 'Move the pivot point', <Crosshair />],
  ['3D axes', 'Move in 3D', <Move3d />],
  ['Mesh', 'Warp with a grid', <Grid3x3 />],
  ['Puppet', 'Bend with pins', <Pin />],
  ['Eraser', 'Erase a small object', <Eraser />],
]
const rateText = (r: Rate) => String(+fps(r).toFixed(3))
const dialogs = ['Export video', 'Sound studio', 'Node editor', 'Auto edit']
function App({ initial }: { initial: State }) {
  const [s, setState] = useState(initial),
    [ids, select] = useState<string[]>(review && initial.p.clips.length ? [initial.p.clips[0].id] : []),
    [f, setF] = useState(0),
    [playing, setPlaying] = useState(false)
  const [mode, setMode] = useState<Mode | 'draft'>(() =>
      localStorage.getItem('flictzz-preview') === 'draft' ? 'draft' : 'half',
    ),
    [quality, setQuality] = useState<Mode>('half')
  const [tool, setTool] = useState<GuideMode>('Off'),
    [writing, setWriting] = useState(false),
    [editing, setEditing] = useState(''),
    [shelf, setShelf] = useState<Shelf>('Media'),
    [tab, setTab] = useState<Tab>('Layer'),
    [incoming, setIncoming] = useState<File[]>([]),
    [toast, setToast] = useState('')
  const [zoom, setZoom] = useState(84),
    [snap, setSnap] = useState(true),
    [grid, setGrid] = useState(true)
  const [filter, setFilter] = useState(''),
    [modal, setModal] = useState(''),
    [query, setQuery] = useState(''),
    [error, setError] = useState('')
  const [layout, resize] = useState<number[]>(JSON.parse(localStorage.layout || '[372,330,286]'))
  const [webgpu, setGpu] = useState('Checking'),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState('')
  const player = useRef<Player | null>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const { p, revision } = s,
    total = Math.max(duration(p), s.reference?.frames ?? 0),
    single = ids.length === 1 ? p.clips.find((c) => c.id === ids[0]) : undefined
  const source = single ? find(p.media, single.media) : undefined
  const job = s.jobs.find((j) => j.status === 'running'),
    blocked = p.clips.some((c) => !s.ready.includes(c.media))
  const chosen = p.clips.filter((c) => ids.includes(c.id))
  const active = p.clips.filter(
    (c) => c.start < f && end(c) > f && (!chosen.length || ids.includes(c.id)),
  )
  const warn = (e: unknown) =>
    setError(
      String(e)
        .replace(/^.*?Error: (Error: )?/, '')
        .slice(0, 270),
    )
  useEffect(() => {
    api.listen(setState)
    api.progress?.((done, total) =>
      setProgress(total ? 'Reading ' + done + ' / ' + total + ' files…' : ''),
    )
    player.current = new Player(
      canvas.current!,
      (frame, play, q) => {
        setF(frame)
        setPlaying(play)
        setQuality(q)
      },
      warn,
    )
    void api.call({ type: 'state' }).then(setState)
    const gpu = (
      navigator as Navigator & {
        gpu?: {
          requestAdapter: () => Promise<{ requestDevice: () => Promise<{ destroy: () => void }> } | null>
        }
      }
    ).gpu
    if (!gpu) setGpu('Unavailable')
    else
      gpu
        .requestAdapter()
        .then(async (a) => {
          if (!a) throw Error()
          ;(await a.requestDevice()).destroy()
          setGpu('Available')
        })
        .catch(() => setGpu('Unavailable'))
  }, [])
  useEffect(() => {
    const x = player.current!
    x.state = s
    x.draft = mode === 'draft'
    x.mode = x.draft ? 'half' : (mode as Mode)
    localStorage.setItem('flictzz-preview', mode)
    x.seek(x.frame)
    select((old) => old.filter((id) => p.clips.some((c) => c.id === id)))
  }, [revision, s.ready.join(','), mode, s.reference?.mode, s.reference?.job])
  async function call(req: Request) {
    setError('')
    if (req.type === 'import') setBusy(true)
    try {
      const next = await api.call(req)
      setState(next)
      if (review && ['import', 'new'].includes(req.type) && next.revision !== s.revision) {
        const first = next.p.clips.find((x) => !p.clips.some((c) => c.id === x.id))
        select(first ? [first.id] : [])
        seek(first?.start ?? 0)
      }
    } catch (e) {
      warn(e)
    } finally {
      setBusy(false)
    }
  }
  const edit = (...commands: Command[]) => {
    void call({ type: 'edit', commands, revision })
  }
  const patch = (value: Partial<Clip>) => {
    if (single) edit({ op: 'update', id: single.id, value })
  }
  const seek = (n: number) => player.current!.seek(n)
  const play = () => void player.current!.play().catch(warn)
  function add(id: string, track?: string, start?: number) {
    const m = find(p.media, id)
    const t =
      track ??
      p.tracks.find((t) => !t.locked && t.name.startsWith('Audio') === (m.kind === 'audio'))?.id ??
      p.tracks.find((t) => !t.locked)?.id
    if (!t) return warn('Unlock a track first.')
    const at = start ?? Math.max(0, ...p.clips.filter((c) => c.track === t).map(end))
    const c = place(m, t, at)
    void call({ type: 'edit', revision, commands: [{ op: 'add', value: c }] }).then(() => {
      select([c.id])
      seek(at)
    })
  }
  function split() {
    if (active.length)
      edit(...active.map((c): Command => ({ op: 'split', id: c.id, at: f, right: uid() })))
  }
  function remove(ripple = false) {
    if (chosen.length)
      edit(
        ...chosen
          .sort((a, b) => b.start - a.start)
          .map((c): Command => ({ op: 'remove', id: c.id, ripple })),
      )
  }
  const mark = p.markers.find((m) => m.frame === f)
  function marker() {
    edit(
      mark
        ? { op: 'dropMarker', id: mark.id }
        : { op: 'marker', value: { id: uid(), label: 'M' + (p.markers.length + 1), frame: f } },
    )
  }
  function track() {
    const n = p.tracks.filter((t) => !t.name.startsWith('Audio')).length + 1
    edit({ op: 'track', value: { id: uid(), name: 'Video ' + n, muted: false, locked: false } })
  }
  const projects = () => {
    if (playing) seek(player.current!.frame)
    setModal('Projects')
  }
  const movie = () => {
    if (busy || !duration(p) || blocked) return
    if (playing) seek(player.current!.frame)
    setModal('Export video')
  }
  function openPanel(name: string) {
    if (playing) seek(player.current!.frame)
    setModal(name)
  }
  function studio() {
    if (playing) seek(player.current!.frame)
    setModal('Sound studio')
  }
  const commands: [string, string, () => void][] = [
    [
      'Select and move',
      'V',
      () => {
        setTool('Off')
        setWriting(false)
      },
    ],
    [
      'Add text',
      'T',
      () => {
        if (playing) seek(f)
        setTool('Off')
        setWriting(true)
      },
    ],
    [
      'Duplicate clip',
      'Ctrl+D',
      () => {
        if (!single) return
        const track = uid(),
          id = uid(),
          old = find(p.tracks, single.track)
        edit(
          {
            op: 'track',
            value: { id: track, name: (old.name + ' copy').slice(0, 250), locked: false, muted: false },
          },
          { op: 'add', value: { ...structuredClone(single), id, track } },
        )
        select([id])
      },
    ],
    ['Sound studio', 'Shift+A', studio],
    ['Auto edit', '', () => openPanel('Auto edit')],
    ...(single
      ? [['Node editor', '', () => openPanel('Node editor')] as [string, string, () => void]]
      : []),
    ['New project', 'Ctrl+N', () => call({ type: 'new' })],
    ['Open project', 'Ctrl+O', review ? projects : () => call({ type: 'open' })],
    ['Save project', 'Ctrl+S', () => call({ type: 'save' })],
    ['Save as', 'Ctrl+Shift+S', review ? projects : () => call({ type: 'saveAs' })],
    ['Import media', 'Ctrl+I', () => call({ type: 'import' })],
    [
      review ? 'Export video' : 'Export H.264',
      'Ctrl+E',
      review ? movie : () => call({ type: 'export' }),
    ],
    ...(review
      ? [['Save frame', 'Ctrl+Shift+E', () => call({ type: 'export' })] as [string, string, () => void]]
      : []),
    ['Undo', 'Ctrl+Z', () => call({ type: 'undo', revision })],
    ['Redo', 'Ctrl+Shift+Z', () => call({ type: 'redo', revision })],
    ['Play / pause', 'Space', play],
    ['Next frame', 'ArrowRight', () => seek(f + 1)],
    ['Previous frame', 'ArrowLeft', () => seek(f - 1)],
    ['Beginning', 'Home', () => seek(0)],
    ['Last frame', 'End', () => seek(total - 1)],
    ['Split at playhead', 'S', split],
    ['Toggle marker', 'M', marker],
    ['Remove clips', 'Delete', () => remove()],
    ['Ripple delete', 'Shift+Delete', () => remove(true)],
    ['Toggle snapping', 'N', () => setSnap(!snap)],
    ['Add track', 'Ctrl+T', track],
    ['Connect an AI', '', () => setModal('Connect an AI')],
    ['History & recovery', 'Ctrl+H', () => setModal('History')],
    ['Background jobs', 'Ctrl+J', () => setModal('Jobs')],
    [
      'Save panel sizes',
      '',
      () => {
        localStorage.layout = JSON.stringify(layout)
        setModal('Layout saved')
      },
    ],
    [
      'Reset panel sizes',
      '',
      () => {
        localStorage.removeItem('layout')
        resize([282, 282, 294])
      },
    ],
    ...p.media.map((m): [string, string, () => void] => ['Append · ' + m.name, '', () => add(m.id)]),
    ...p.markers.map((m): [string, string, () => void] => [
      'Go to ' + m.label + ' · ' + m.frame,
      '',
      () => seek(m.frame),
    ]),
  ]
  if (review)
    for (let i = commands.length - 1; i >= 0; i--)
      if (['Background jobs'].includes(commands[i][0])) commands.splice(i, 1)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (dialogs.includes(modal)) return
      if (e.key === 'Escape') {
        setWriting(false)
        setTool('Off')
        setModal('')
        setError('')
        return
      }
      if (e.ctrlKey && e.key === 'k') {
        e.preventDefault()
        setModal('Commands')
        setQuery('')
        return
      }
      if (modal || ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return
      const chord =
        (e.ctrlKey ? 'Ctrl+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.key === ' ' ? 'Space' : e.key)
      const item = commands.find((c) => c[1].toLowerCase() === chord.toLowerCase())
      if (item) {
        e.preventDefault()
        item[2]()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function divider(index: number) {
    return (
      <div
        className={'divider d' + index}
        onPointerDown={(e) => {
          const { clientX, clientY } = e
          const move = (v: PointerEvent) => {
            const next = [...layout]
            next[index] = Math.max(
              index === 2 ? 176 : 222,
              Math.min(
                index === 2 ? window.innerHeight - 452 : window.innerWidth * 0.32,
                layout[index] +
                  (index === 2 ? clientY - v.clientY : (v.clientX - clientX) * (index ? -1 : 1)),
              ),
            )
            resize(next)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), {
            once: true,
          })
        }}
      />
    )
  }
  // Tabs that make sense for the selected layer.
  const sound = !!source && source.kind === 'audio' && !single?.title
  const tabs: Tab[] = !single
    ? []
    : single.title
      ? ['Text', 'Layer', 'Motion', 'Effects']
      : sound
        ? ['Layer', 'Audio']
        : ['Layer', 'Motion', 'Effects', 'Cutout', ...(source!.audio ? (['Audio'] as const) : [])]
  const shown: Tab = tabs.includes(tab) ? tab : tabs[0]
  useEffect(() => {
    if (single?.title) setTab('Text')
    setTool('Off')
  }, [single?.id])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(''), 3200)
    return () => clearTimeout(id)
  }, [toast])
  const shelfProps = {
    s,
    f,
    c: single,
    edit,
    patch,
    select,
    warn,
    applied: (name: string) => setToast(name + ' added'),
  }
  function addText(at?: [number, number]) {
    try {
      const { commands, id } = textLayer(
        s,
        f,
        { font: 'Archivo Black', size: Math.round(p.width / 11), animate: 'None', width: 0 },
        'Your text',
        at,
      )
      edit(...commands)
      select([id])
      setEditing(id)
    } catch (e) {
      warn(e)
    }
  }
  const filtered = p.media.filter(
    (m) => m.id !== 'demoBlank' && m.name.toLowerCase().includes(filter.toLowerCase()),
  )
  const matches = commands.filter((c) => c[0].toLowerCase().includes(query.toLowerCase()))
  const style = {
    '--a': Math.min(layout[0], innerWidth * 0.3) + 'px',
    '--b': Math.min(layout[1], innerWidth * 0.3) + 'px',
    '--c': Math.min(layout[2], innerHeight - 430) + 'px',
  } as CSSProperties
  return (
    <main
      style={style}
      onDragOver={(e) => {
        if (review && e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDropCapture={async (e) => {
        if (!api.drop || !e.dataTransfer.files.length) return
        e.preventDefault()
        e.stopPropagation()
        if (busy || modal) return
        const files = [...e.dataTransfer.files]
        if (files.some((x) => /\.(zip|ttf|otf|woff2?)$/i.test(x.name))) {
          setShelf('Sounds')
          setIncoming(files)
          return
        }
        setBusy(true)
        setError('')
        try {
          const next = await api.drop(files)
          setState(next)
          const first = next.p.clips.find((x) => !p.clips.some((c) => c.id === x.id))
          if (first) {
            select([first.id])
            seek(first.start)
          }
        } catch (e) {
          warn(e)
        } finally {
          setBusy(false)
        }
      }}
    >
      <header>
        <div className="brand">
          <svg width="33" height="28" viewBox="0 0 36 30">
            <path fill="currentColor" d="M8 2h28l-6 6H6zm-3 10h22l-6 6H3zm-3 10h11l-6 6H0z" />
          </svg>
          FLICTZZ
        </div>
        <i />
        <Btn label={'New project'} on={() => call({ type: 'new' })}>
          <FilePlus2 />
        </Btn>
        {review ? (
          <>
            <Btn label="Projects" on={projects} disabled={busy}>
              <FolderOpen /> Projects
            </Btn>
            <Btn
              label="Save project"
              on={() => call({ type: 'save' })}
              disabled={s.local?.phase === 'saving' || busy}
            >
              <Save />
            </Btn>
          </>
        ) : (
          <>
            <Btn label="Open project" on={() => call({ type: 'open' })}>
              <FolderOpen />
            </Btn>
            <Btn label="Save project" on={() => call({ type: 'save' })}>
              <Save />
            </Btn>
          </>
        )}
        <i />
        <Btn label="Undo" disabled={!s.undo} on={() => call({ type: 'undo', revision })}>
          <Undo2 />
        </Btn>
        <Btn label="Redo" disabled={!s.redo} on={() => call({ type: 'redo', revision })}>
          <Redo2 />
        </Btn>
        <div className="title">
          {s.dirty && <b />}
          <strong title={p.name}>{p.name}</strong>
          <span>{s.recovered ? 'Recovered' : s.file || 'Project'}</span>
        </div>
        <div className="grow" />
        <Btn
          label="Search commands"
          styleName="keys"
          on={() => {
            setQuery('')
            setModal('Commands')
          }}
        >
          <Search />
          Ctrl K
        </Btn>
        <Btn label="Connect an AI" on={() => setModal('Connect an AI')}>
          <Keys />
          AI
        </Btn>
        {review && (
          <a
            className="sourceLink"
            href="https://github.com/HSF237/flictzz-editor"
            target="_blank"
            rel="noreferrer"
          >
            Desktop source ↗
          </a>
        )}
        <Btn label="Auto edit" on={() => openPanel('Auto edit')} disabled={busy}>
          <Clapperboard />
          Auto edit
        </Btn>
        <Btn label="Sound studio" on={studio} disabled={busy}>
          <Headphones />
          Sound
        </Btn>
        <Btn label="History" on={() => setModal('History')}>
          <History />
        </Btn>
        {review && (
          <Btn
            label="Save frame"
            disabled={!duration(p) || blocked || playing || busy}
            on={() => call({ type: 'export' })}
          >
            <Still />
          </Btn>
        )}
        <Btn
          label="Export"
          styleName="primary"
          disabled={!duration(p) || blocked || busy}
          on={review ? movie : () => call({ type: 'export' })}
        >
          <ArrowUpRight /> Export
        </Btn>
      </header>
      <section className="workspace">
        <aside className="bin">
          <div className="rail" role="tablist" aria-label="Library" aria-orientation="vertical">
            {shelves
              .filter(([k]) => review || k !== 'Sounds')
              .map(([k, icon], i, all) => (
                <button
                  key={k}
                  role="tab"
                  id={'shelf-' + k}
                  aria-selected={shelf === k}
                  aria-controls="shelfPanel"
                  tabIndex={shelf === k ? 0 : -1}
                  onClick={() => setShelf(k)}
                  onKeyDown={(e) => {
                    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]
                    if (!d) return
                    e.preventDefault()
                    e.stopPropagation()
                    const next = all[(i + d + all.length) % all.length][0]
                    setShelf(next)
                    document.getElementById('shelf-' + next)?.focus()
                  }}
                >
                  {icon}
                  {k}
                </button>
              ))}
          </div>
          <div className="shelfPanel" id="shelfPanel" role="tabpanel" aria-labelledby={'shelf-' + shelf}>
            <div className="bar">
              <strong>{shelf}</strong>
              {shelf === 'Media' && <span className="count">{filtered.length}</span>}
              <div className="grow" />
              {shelf === 'Media' && (
                <Btn label="Toggle list or grid" on={() => setGrid(!grid)}>
                  {grid ? <Rows3 /> : <Grid2x2 />}
                </Btn>
              )}
            </div>
            {shelf === 'Text' && <TextShelf {...shelfProps} startEditing={setEditing} />}
            {shelf === 'Motion' && <Templates key="motion" {...shelfProps} kind="motion" />}
            {shelf === 'Effects' && <Templates key="effects" {...shelfProps} kind="effects" />}
            {shelf === 'Sounds' && (
              <SoundShelf {...shelfProps} incoming={incoming} taken={() => setIncoming([])} />
            )}
            {shelf === 'Media' && (
              <>
                <div className="binTools">
                  <label className="search">
                    <Search />
                    <input
                      placeholder="Search media"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  </label>
                  <Btn
                    label={'Import media'}
                    on={() => call({ type: 'import' })}
                    disabled={busy}
                    styleName="outline"
                  >
                    {busy ? <LoaderCircle /> : <Plus />}Import
                  </Btn>
                </div>
                {!p.media.some((m) => m.id !== 'demoBlank') ? (
                  <div className="empty">
                    <div className="emptyIcon">
                      <FolderInput size={33} />
                    </div>
                    <strong>Bring in your footage</strong>
                    <span>Video, images and audio</span>
                    <button disabled={busy} onClick={() => call({ type: 'import' })}>
                      Choose files <kbd>Ctrl I</kbd>
                    </button>
                  </div>
                ) : (
                  <div className={'mediaList ' + (grid ? 'grid' : '')}>
                    {filtered.map((m) => {
                      const lost = s.missing.includes(m.id),
                        ok = s.ready.includes(m.id)
                      return (
                        <div
                          key={m.id}
                          className="asset"
                          draggable={ok}
                          onDragStart={(e) => e.dataTransfer.setData('application/x-flz', m.id)}
                          onDoubleClick={() => ok && add(m.id)}
                          title={
                            m.name + ' · ' + m.width + ' × ' + m.height + ' · ' + m.frames + ' frames'
                          }
                        >
                          <div className="thumb">
                            {s.thumbs[m.id] ? (
                              <img src={s.thumbs[m.id]} />
                            ) : m.kind === 'audio' ? (
                              <Music2 />
                            ) : m.kind === 'image' ? (
                              <Still />
                            ) : (
                              <Film />
                            )}
                            <small>
                              {ok ? timecode(m.frames, p.rate).slice(3) : lost ? 'Missing' : 'Proxy'}
                            </small>
                          </div>
                          <span>
                            {m.name}
                            {review && m.kind === 'video' && !m.audio ? ' · No audio' : ''}
                          </span>
                          {lost ? (
                            <button onClick={() => call({ type: 'relink', id: m.id })}>Relink</button>
                          ) : (
                            <Btn label={'Append ' + m.name} disabled={!ok} on={() => add(m.id)}>
                              <Plus />
                            </Btn>
                          )}
                        </div>
                      )
                    })}
                    {!filtered.length && <p>No matching media.</p>}
                  </div>
                )}
                <div className="hint">
                  {review
                    ? busy
                      ? progress || 'Reading local files…'
                      : 'Drop videos, audio or images here'
                    : p.media.length
                      ? 'Double-click to append to a track'
                      : 'Local media only'}
                </div>
              </>
            )}
          </div>
        </aside>
        {divider(0)}
        <section className="viewer">
          <div className="bar">
            <div className="toolset" role="toolbar" aria-label="Viewer tools">
              <Btn
                label="Select and move (V)"
                active={tool === 'Off' && !writing}
                on={() => {
                  setTool('Off')
                  setWriting(false)
                }}
              >
                <MousePointer2 />
              </Btn>
              <Btn
                label="Add text (T)"
                active={writing}
                on={() => {
                  if (playing) seek(f)
                  setTool('Off')
                  setWriting(!writing)
                }}
              >
                <Type />
              </Btn>
              <i />
              {guideTools.map(([k, label, icon]) => (
                <Btn
                  key={k}
                  label={label}
                  active={tool === k}
                  disabled={!single || sound || !!single.rig?.controller}
                  on={() => {
                    if (playing) seek(f)
                    setWriting(false)
                    if (single && (f < single.start || f >= end(single))) seek(single.start)
                    setTool(tool === k ? 'Off' : k)
                    if (k === 'Mesh' && !single!.rig?.grid)
                      patch({
                        rig: {
                          ...single!.rig,
                          grid: 3,
                          pins: Array.from({ length: 9 }, (_, n) => ({
                            x: 0.018 + (0.964 * (n % 3)) / 2,
                            y: 0.018 + (0.964 * Math.floor(n / 3)) / 2,
                            r: 0.4,
                            u: [],
                            v: [],
                          })),
                        },
                      })
                  }}
                >
                  {icon}
                </Btn>
              ))}
            </div>
            {playing && (
              <span title="Canvas frames presented in the last second" className="fps">
                {player.current?.presentations} fps
              </span>
            )}
            <div className="grow" />
            <span>
              {p.width} × {p.height}
            </span>
            <i />
            <select
              aria-label="Preview quality"
              value={mode}
              onChange={(e) => setMode(e.target.value as Mode | 'draft')}
            >
              <option value="full">Full still</option>
              <option value="half">½ Proxy</option>
              <option value="quarter">¼ Proxy</option>
              <option value="draft">Draft · skip FX</option>
            </select>
            <Btn
              label="Full screen"
              on={() =>
                document.fullscreenElement
                  ? void document.exitFullscreen()
                  : void document.querySelector('.viewer')!.requestFullscreen()
              }
            >
              <Maximize />
            </Btn>
          </div>
          <div className="screen">
            <canvas
              aria-label="Preview"
              ref={canvas}
              className={(!total && !s.reference?.shots.length) || blocked ? 'unavailable' : ''}
              style={{
                aspectRatio: p.width + '/' + p.height,
                width: 'min(100cqw, ' + (100 * p.width) / p.height + 'cqh)',
              }}
            />
            {!blocked && !playing && tool === 'Off' && (total > 0 || writing) && (
              <Stage
                {...{ p, f, c: single, writing, editing, setEditing, select, patch, edit, addText }}
                stopWriting={() => setWriting(false)}
              />
            )}
            {single &&
              !blocked &&
              !playing &&
              tool !== 'Off' &&
              (single.title || source?.kind !== 'audio') &&
              f >= single.start &&
              f < end(single) && (
                <Wire key={single.id} p={p} c={single} f={f} mode={tool} patch={patch} />
              )}
            {((!total && !writing && !s.reference?.shots.length) || blocked) && (
              <div className="placeholder">
                <Clapperboard size={32} />
                <strong>
                  {s.missing.length
                    ? 'Relink missing media'
                    : blocked
                      ? 'Preparing proxies'
                      : 'No clips on the timeline'}
                </strong>
                <span>
                  {s.missing.length
                    ? 'Use Relink in the media bin'
                    : blocked
                      ? 'Check progress in Jobs'
                      : 'Add media to see your edit here'}
                </span>
              </div>
            )}
          </div>
          <div className="transport">
            <span>{timecode(f, p.rate)}</span>
            <Btn label="Start" on={() => seek(0)}>
              <SkipBack />
            </Btn>
            <Btn label="Previous frame" on={() => seek(f - 1)}>
              <StepBack />
            </Btn>
            <Btn
              label={playing ? 'Pause' : 'Play'}
              disabled={!total || blocked}
              styleName="play"
              on={play}
            >
              {playing ? <Pause /> : <Play />}
            </Btn>
            <Btn label="Next frame" on={() => seek(f + 1)}>
              <StepForward />
            </Btn>
            <Btn label="End" on={() => seek(total - 1)}>
              <SkipForward />
            </Btn>
            <span>{timecode(total, p.rate)}</span>
          </div>
        </section>
        {divider(1)}
        <aside className="inspector">
          <div className="bar">
            <SlidersHorizontal />
            <strong>Properties</strong>
            <div className="grow" />
            {single && (
              <Btn label="Project settings" on={() => select([])}>
                <Settings2 />
              </Btn>
            )}
          </div>
          {single && (
            <div className="tabs" role="tablist" aria-label="Properties">
              {tabs.map((k, i) => (
                <button
                  key={k}
                  role="tab"
                  id={'tab-' + k}
                  aria-selected={shown === k}
                  aria-controls="tabPanel"
                  tabIndex={shown === k ? 0 : -1}
                  onClick={() => setTab(k)}
                  onKeyDown={(e) => {
                    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
                    if (!d) return
                    e.preventDefault()
                    e.stopPropagation()
                    const next = tabs[(i + d + tabs.length) % tabs.length]
                    setTab(next)
                    document.getElementById('tab-' + next)?.focus()
                  }}
                >
                  {tabIcons[k]}
                  {k}
                </button>
              ))}
            </div>
          )}
          <div
            className="properties"
            id="tabPanel"
            role={single ? 'tabpanel' : undefined}
            aria-labelledby={single ? 'tab-' + shown : undefined}
          >
            <div hidden={!!single && shown !== 'Layer'}>
              <BrandPanel p={p} c={single} edit={edit} canvas={canvas.current} select={select} />
            </div>
            {!review && (!single || shown === 'Layer') && (
              <ReferencePanel {...{ s, edit, call, seek, f, single }} />
            )}
            {single && source ? (
              <div
                key={single.id}
                onContextMenu={(e) => {
                  const label =
                    (e.target as HTMLElement)
                      .closest('label')
                      ?.querySelector('input')
                      ?.getAttribute('aria-label') ?? ''
                  const ch = (
                    {
                      'Position X': 'x',
                      'Position Y': 'y',
                      Scale: 'scale',
                      Rotation: 'rotation',
                      Opacity: 'opacity',
                      Volume: 'volume',
                    } as Record<string, Channel>
                  )[label]
                  if (!ch) return
                  e.preventDefault()
                  const frame = local(single, f)
                  if (frame < 0 || f >= end(single)) return warn('Move inside the clip first.')
                  patch({
                    keys: {
                      ...single.keys,
                      [ch]: insert(single.keys?.[ch], { frame, value: value(single, ch, f) }),
                    },
                  })
                }}
              >
                <div className="identity">
                  <Film />
                  <strong>{single.title?.text ?? source.name}</strong>
                </div>
                {shown === 'Motion' && (
                  <>
                    <RigPanel
                      {...{
                        s,
                        c: single,
                        f,
                        seek,
                        edit,
                        patch,
                        call,
                        warn,
                        snap,
                        select,
                        tool,
                        setTool,
                      }}
                    />
                    <MotionPanel
                      part="motion"
                      {...{ s, c: single, f, seek, edit, patch, call, warn, snap }}
                    />
                    <VelocityPanel {...{ s, c: single, f, patch, edit, call, warn, select, snap }} />
                    <TimePanel {...{ s, c: single, f, patch, edit, call, warn, select, snap }} />
                  </>
                )}
                {shown === 'Audio' && (
                  <>
                    <MotionPanel
                      part="audio"
                      {...{ s, c: single, f, seek, edit, patch, call, warn, snap }}
                    />
                    <button className="wide" onClick={studio}>
                      <Headphones /> Open sound studio
                    </button>
                  </>
                )}
                {shown === 'Cutout' && (
                  <>
                    <AIPanel
                      {...{
                        s,
                        c: single,
                        f,
                        patch,
                        edit,
                        call,
                        warn,
                        select,
                        snap,
                        tool,
                        setTool,
                        seek,
                      }}
                      repaint={() => void player.current!.paint()}
                    />
                    <CutPanel {...{ s, c: single, f, patch, edit, call, warn, select, snap }} />
                  </>
                )}
                {(shown === 'Text' || shown === 'Effects') && (
                  <LookPanel
                    key={shown}
                    part={shown === 'Text' ? 'text' : 'effects'}
                    {...{ s, c: single, f, patch, edit, call, warn, select, snap }}
                    nodes={() => openPanel('Node editor')}
                  />
                )}
                {shown === 'Effects' && (
                  <ReactPanel {...{ s, c: single, f, patch, edit, call, warn, select, snap }} />
                )}
                {shown === 'Layer' && (
                  <>
                    <h3>Transform</h3>
                    <Field
                      name="Position X"
                      unit="px"
                      value={single.x}
                      reset={0}
                      change={(x) => patch({ x })}
                    />
                    <Field
                      name="Position Y"
                      unit="px"
                      value={single.y}
                      reset={0}
                      change={(y) => patch({ y })}
                    />
                    <Field
                      name="Scale"
                      unit="%"
                      value={single.scale * 100}
                      reset={100}
                      change={(v) => patch({ scale: v / 100 })}
                    />
                    <Field
                      name="Rotation"
                      unit="°"
                      value={single.rotation}
                      reset={0}
                      change={(rotation) => patch({ rotation })}
                    />
                    <Field
                      name="Opacity"
                      unit="%"
                      value={single.opacity * 100}
                      reset={100}
                      change={(v) => patch({ opacity: v / 100 })}
                    />
                    {source.audio && (
                      <Field
                        name="Volume"
                        unit="%"
                        value={single.volume * 100}
                        reset={100}
                        change={(v) => patch({ volume: v / 100 })}
                      />
                    )}
                    <h3>Timing</h3>
                    <Field
                      name="Start"
                      unit="fr"
                      value={single.start}
                      reset={0}
                      change={(start) => patch({ start })}
                    />
                    <Field
                      name="Duration"
                      unit="fr"
                      value={single.length}
                      reset={source.frames - single.offset}
                      change={(length) => patch({ length })}
                    />
                    {source.kind !== 'image' && (
                      <Field
                        name="Source in"
                        unit="fr"
                        value={single.offset}
                        reset={0}
                        change={(offset) => patch({ offset })}
                      />
                    )}
                    {p.media.length > 1 && (
                      <label className="stack">
                        Replace source
                        <select
                          value={single.media}
                          onChange={(e) => edit({ op: 'replace', id: single.id, media: e.target.value })}
                        >
                          {p.media.map((m) => (
                            <option value={m.id} key={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {!single.title && !sound && (
                      <LookPanel
                        key="captions"
                        part="text"
                        {...{ s, c: single, f, patch, edit, call, warn, select, snap }}
                      />
                    )}
                  </>
                )}
              </div>
            ) : (
              <>
                <h3>Project</h3>
                <label className="stack">
                  Project name
                  <input
                    key={p.name}
                    defaultValue={p.name}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                    }}
                    onBlur={(e) => {
                      if (e.target.value !== p.name)
                        edit({ op: 'settings', value: { name: e.target.value } })
                    }}
                  />
                </label>
                <label className="stack">Canvas size</label>
                <div className="formats">
                  {sizes.map(([width, height], i) => (
                    <Btn
                      key={i}
                      label={width + ' × ' + height}
                      active={width === p.width && height === p.height}
                      on={() => edit({ op: 'settings', value: { width, height } })}
                    >
                      {[<Square />, <RectangleVertical />, <Monitor />][i]}
                      {['1:1', '9:16', '16:9'][i]}
                    </Btn>
                  ))}
                </div>
                <div className="line">
                  <span>Resolution</span>
                  <em>
                    {p.width} × {p.height}
                  </em>
                </div>
                <div className="line">
                  <span>Frame rate</span>
                  <select
                    aria-label="Frame rate"
                    disabled={!!p.media.length}
                    value={p.rate}
                    onChange={(e) => edit({ op: 'settings', value: { rate: e.target.value as Rate } })}
                  >
                    {(['24000/1001', '25/1', '30/1', '60/1'] as Rate[]).map((r) => (
                      <option value={r} key={r}>
                        {rateText(r)} fps
                      </option>
                    ))}
                  </select>
                </div>
                <p>
                  {p.media.length
                    ? 'Frame rate locked after import.'
                    : 'Choose a frame rate before importing.'}
                </p>
                <h3>Sequence</h3>
                <div className="line">
                  Duration<em>{timecode(total, p.rate)}</em>
                </div>
                <div className="line">
                  Total frames<em>{total}</em>
                </div>
                <div className="line">
                  Clips<em>{p.clips.length}</em>
                </div>
                {chosen.length > 1 && <p>{chosen.length} clips selected</p>}
              </>
            )}
          </div>
        </aside>
      </section>
      {divider(2)}
      <section className="sequence">
        <div className="bar">
          <Layers />
          <strong>Timeline</strong>
          <i />
          <Btn label="Add track" on={track}>
            <Plus />
          </Btn>
          <Btn label="Split at playhead (S)" disabled={!active.length} on={split}>
            <Scissors />
          </Btn>
          <Btn label="Remove selected clips" disabled={!chosen.length} on={() => remove()}>
            <Trash2 />
          </Btn>
          <Btn label="Toggle marker (M)" active={!!mark} on={marker}>
            <BookmarkPlus />
          </Btn>
          <Btn label="Snap to edges and markers (N)" active={snap} on={() => setSnap(!snap)}>
            <Magnet />
          </Btn>
          <div className="grow" />
          <span>Frame</span>
          <input
            aria-label="Frame"
            className="frame"
            key={f}
            defaultValue={f}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={(e) => {
              const n = Number(e.target.value)
              if (Number.isSafeInteger(n) && n !== f) seek(n)
            }}
          />
          <i />
          <Btn label="Zoom out" on={() => setZoom(Math.max(8, zoom / 1.5))}>
            <Minus />
          </Btn>
          <input
            type="range"
            aria-label="Timeline zoom"
            min={8}
            max={600}
            value={zoom}
            onChange={(e) => setZoom(+e.target.value)}
          />
          <Btn label="Zoom in" on={() => setZoom(Math.min(600, zoom * 1.5))}>
            <Plus />
          </Btn>
        </div>
        <Timeline
          s={s}
          f={f}
          selected={ids}
          select={select}
          seek={seek}
          edit={edit}
          zoom={zoom}
          snap={snap}
          drop={add}
        />
      </section>
      <footer>
        <button onClick={() => setModal(review ? 'Browser preview' : 'System')}>
          <span className="dot" />
          {rateText(p.rate)} fps ·{' '}
          {mode === 'draft' && playing
            ? 'Draft · FX bypassed'
            : quality === 'full'
              ? 'Full resolution'
              : quality === 'half'
                ? '½ Proxy'
                : '¼ Proxy'}
        </button>
        <span>
          {review ? (
            <button
              className={'saveStatus ' + s.local?.phase}
              onClick={projects}
              title={s.local?.message}
            >
              {s.local?.phase === 'error' ? 'Not saved · ' + s.local?.message : s.local?.message}
            </button>
          ) : s.recovered ? (
            'Recovered session · Save to keep changes'
          ) : s.dirty ? (
            'Recovery copy saved'
          ) : s.file ? (
            'Saved'
          ) : (
            'Ready'
          )}
        </span>
        <div className="grow" />
        <span>Revision {revision}</span>
        {!review && (
          <>
            <button onClick={() => setModal('Jobs')}>
              <HardDrive />
              {job
                ? job.name + ' · ' + Math.floor(job.progress * 100) + '%'
                : s.jobs.some((j) => j.status === 'failed')
                  ? 'Job failed · Review'
                  : 'Jobs'}
              <ChevronRight />
            </button>
          </>
        )}
      </footer>
      {review && modal === 'Export video' && (
        <MovieDialog s={s} playhead={f} close={() => setModal('')} />
      )}
      {modal === 'Sound studio' && (
        <AudioStudio
          s={s}
          id={single?.id}
          at={f}
          edit={edit}
          select={select}
          close={() => setModal('')}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          <button
            onClick={() => {
              void call({ type: 'undo', revision })
              setToast('')
            }}
          >
            Undo
          </button>
        </div>
      )}
      {modal === 'Node editor' && single && source && (single.title || source.kind !== 'audio') && (
        <NodeEditor s={s} c={single} patch={patch} close={() => setModal('')} />
      )}
      {modal === 'Auto edit' && <Director {...{ s, edit, seek }} close={() => setModal('')} />}
      {modal && !dialogs.includes(modal) && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModal('')
          }}
        >
          <section role="dialog">
            <div className="bar">
              <strong>{modal}</strong>
              <div className="grow" />
              <Btn label="Close" on={() => setModal('')}>
                <X />
              </Btn>
            </div>
            <div className="content">
              {modal === 'Projects' && review && (
                <ProjectsPanel
                  s={s}
                  opened={() => {
                    setModal('')
                    setError('')
                    select([])
                    seek(0)
                  }}
                />
              )}
              {modal === 'Commands' && (
                <>
                  <input
                    autoFocus
                    placeholder="Find a command, marker or clip"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && matches.length) {
                        setModal('')
                        matches[0][2]()
                      }
                    }}
                  />
                  {matches.map(([label, key, fn], i) => (
                    <button
                      key={i}
                      className="item"
                      onClick={() => {
                        setModal('')
                        fn()
                      }}
                    >
                      {label}
                      <kbd>{key}</kbd>
                    </button>
                  ))}
                </>
              )}
              {modal === 'Jobs' && (
                <>
                  {!s.jobs.length && <p>Imports and exports will appear here.</p>}
                  {[...s.jobs].reverse().map((j) => (
                    <div key={j.id}>
                      <div className="line">
                        {j.name}
                        <span>
                          {j.status} · {Math.floor(j.progress * 100)}%
                        </span>
                        {['running', 'queued'].includes(j.status) ? (
                          <button onClick={() => call({ type: 'cancel', id: j.id })}>Cancel</button>
                        ) : j.status !== 'done' ? (
                          <button onClick={() => call({ type: 'retry', id: j.id })}>Resume</button>
                        ) : (
                          <Check />
                        )}
                      </div>
                      {j.status === 'running' && <p>{j.eta ?? '…'} s remaining</p>}
                      {j.scanError && <p>{j.scanError}</p>}
                      {j.report && (
                        <details className="quality">
                          <summary>
                            Quality check · {j.report.issues.length + j.report.omitted} flags
                          </summary>
                          <p>
                            {j.report.frames} / {j.report.expected} frames ·{' '}
                            {j.report.seconds.toFixed(3)} s · {j.report.cuts} visible cuts
                          </p>
                          {j.report.lufs !== undefined && (
                            <p>
                              {j.report.lufs} LUFS ·{' '}
                              {j.report.peak === undefined
                                ? 'No measured peak'
                                : j.report.peak + ' dBFS peak'}
                            </p>
                          )}
                          {j.report.issues.map(({ frame, text }, i) => (
                            <button
                              key={i}
                              onClick={() => {
                                setModal('')
                                seek(frame)
                              }}
                            >
                              Frame {frame} · {text}
                            </button>
                          ))}
                          {j.report.omitted > 0 && <p>{j.report.omitted} more flags</p>}
                        </details>
                      )}
                      {j.error && j.status === 'failed' && <p>{j.error}</p>}
                    </div>
                  ))}
                </>
              )}
              {modal === 'Connect an AI' && review && <ReviewAgent />}
              {modal === 'Connect an AI' && s.ai && (
                <div className="connect">
                  <div className="line">
                    <strong>
                      <b className={'signal ' + (s.ai.running ? 'live' : '')} />
                      {s.ai.running ? 'Local server running' : 'Server unavailable'}
                    </strong>
                    <button className="outline" onClick={() => call({ type: 'testAI' })}>
                      Test connection
                    </button>
                  </div>
                  {s.ai.tested != null && (
                    <p>
                      {s.ai.tested
                        ? 'Authenticated local ping passed.'
                        : 'Ping failed. Restart the editor.'}
                    </p>
                  )}
                  <h3>Access this session</h3>
                  {(['Claude', 'Codex', 'Antigravity'] as const).map((agent) => (
                    <div className="line" key={agent}>
                      {agent}
                      <select
                        aria-label={agent + ' permission'}
                        value={s.ai!.edit[agent] ? 'edit' : 'suggest'}
                        onChange={(e) =>
                          call({ type: 'permit', agent, edit: e.target.value === 'edit' })
                        }
                      >
                        <option value="suggest">Suggest only</option>
                        <option value="edit">Can edit</option>
                      </select>
                    </div>
                  ))}
                  <p>
                    Suggest only allows inspection and dry runs. Approved media can be returned to the
                    client as images or text. Keep private folders out of the list.
                  </p>
                  {s.ai.folders.map((path) => (
                    <div key={path} className="line">
                      {path}
                      <button onClick={() => call({ type: 'revoke', path })}>Remove</button>
                    </div>
                  ))}
                  <button className="outline" onClick={() => call({ type: 'approve' })}>
                    Approve folder
                  </button>
                  <button onClick={() => call({ type: 'disconnect' })}>Reset access</button>
                  <h3>Setup</h3>
                  <p>
                    Install Flictzz.mcpb in Claude Desktop. For Codex, run this command in a terminal.
                  </p>
                  <code>{s.ai.codex}</code>
                  <p>Antigravity · Add to mcp_config.json</p>
                  <code>
                    {JSON.stringify(
                      {
                        mcpServers: {
                          flictzz: { command: 'node', args: [s.ai.codex.split('"')[1], 'Antigravity'] },
                        },
                      },
                      null,
                      2,
                    )}
                  </code>
                  <div className="line">
                    Speech model
                    <button className="outline" onClick={() => call({ type: 'model' })}>
                      {s.ai.model || 'Choose GGML model'}
                    </button>
                  </div>
                </div>
              )}
              {modal === 'History' && (
                <>
                  <h3>Changes</h3>
                  {s.sessionUndo && (
                    <button
                      className="outline"
                      onClick={() => call({ type: 'undo', revision, session: true })}
                    >
                      Undo latest agent session
                    </button>
                  )}
                  {!s.history.length && <p>Changes in this session will appear here.</p>}
                  {[...s.history].reverse().map((h) => (
                    <div className="line" key={h.revision}>
                      {h.revision} · {h.label}
                      <span>{h.actor}</span>
                    </div>
                  ))}
                  {review ? (
                    <button className="outline" onClick={projects}>
                      Open saved projects
                    </button>
                  ) : (
                    <>
                      <h3>Autosaves</h3>
                      {!s.versions.length && <p>Versions appear every 30 seconds while editing.</p>}
                      {s.versions.map((v) => (
                        <button
                          key={v}
                          className="item"
                          onClick={() => {
                            setModal('')
                            void call({ type: 'restore', id: v })
                          }}
                        >
                          {new Date(+v.split('-')[0]).toLocaleString()}
                          <span>Restore</span>
                        </button>
                      ))}
                    </>
                  )}
                </>
              )}
              {modal === 'System' && (
                <>
                  <p>{s.caps?.cpu}</p>
                  <div className="line">
                    RAM<em>{((s.caps?.ram ?? 0) / 1073741824).toFixed(1)} GiB</em>
                  </div>
                  <div className="line">
                    Hardware encoder
                    <em>
                      {s.caps?.encoder === 'CPU' ? 'Unavailable' : (s.caps?.encoder ?? 'Checking')}
                    </em>
                  </div>
                  <div className="line">
                    CUDA<em>{s.caps?.cuda ? 'Available' : 'Unavailable'}</em>
                  </div>
                  <div className="line">
                    WebGPU<em>{webgpu}</em>
                  </div>
                  <p>WebGL2 compositor · H.264 software export</p>
                </>
              )}
              {modal === 'Browser preview' && (
                <p>
                  Import videos, sound files and images. Projects autosave to this browser. Open Projects
                  to switch edits or save a copy. Clearing site data removes local projects. Export video
                  downloads a local movie in a format supported by this browser. Use desktop for portable
                  project files.{' '}
                  <a className="sourceLink" href="./MEDIA-LICENSES.txt" target="_blank" rel="noreferrer">
                    Media licenses ↗
                  </a>
                </p>
              )}
              {modal === 'Layout saved' && <p>Panel sizes will be restored at launch.</p>}
            </div>
          </section>
        </div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
          <button onClick={() => setError('')}>
            <X />
          </button>
        </div>
      )}
    </main>
  )
}
api
  .call({ type: 'state' })
  .then((initial) => createRoot(document.getElementById('root')!).render(<App initial={initial} />))
