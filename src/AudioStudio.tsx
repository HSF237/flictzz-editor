import { useState, useRef, useEffect } from 'react'
import { Headphones, X, Play, Plus } from 'lucide-react'
import { defaults, processors, sounds, waveFile, type SoundRequest, type Params } from './rack'
import { fps, samples, type Command } from './model'
import { Slider } from './knob'
import { Mixer, Automation } from './Mixer'
import type { State } from './shared'
function compute<T>(request: SoundRequest, signal: AbortSignal) {
  return new Promise<T>((ok, fail) => {
    const worker = new Worker(new URL('./audio.worker.ts', import.meta.url), { type: 'module' })
    const stop = () => {
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      stop()
      fail(Error('Canceled'))
    }
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort)
    worker.onmessage = ({ data }) => {
      stop()
      if (data.error) fail(Error(data.error))
      else ok(data.result)
    }
    worker.onerror = (e) => {
      stop()
      fail(Error(e.message))
    }
    worker.postMessage(request)
  })
}
const tabs = ['Mixer', 'Automation', 'Voice & EQ', 'Sound design', 'Library', 'Foley'] as const
type Tab = (typeof tabs)[number]
export function AudioStudio({
  s,
  id,
  close,
  edit,
  at,
  select,
}: {
  s: State
  id?: string
  close: () => void
  edit: (...commands: Command[]) => void
  at: number
  select: (ids: string[]) => void
}) {
  const api = window.studio.audioLab
  const dlg = useRef<HTMLDialogElement>(null),
    player = useRef<HTMLAudioElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const [tab, open] = useState<Tab>('Mixer'),
    [mode, choose] = useState<string>('Isolate speech')
  const [o, change] = useState(defaults),
    [message, say] = useState(''),
    [busy, setBusy] = useState(false)
  const [keep, retain] = useState(false),
    [query, search] = useState('')
  const [target, set] = useState(id ?? '')
  const [url, listen] = useState('')
  const cancel = useRef<AbortController>(null)
  const p = s.p,
    list = p.clips.filter(
      (c) => !c.title && p.media.find((m) => m.id === c.media)?.[tab === 'Foley' ? 'width' : 'audio'],
    )
  const c = list.find((c) => c.id === target) ?? list[0]
  const initial = useRef<[number, number]>([0, 0])
  const library = tab === 'Library',
    generator = library || tab === 'Sound design',
    foley = tab === 'Foley'
  const spec = mode === 'Spectral erase'
  useEffect(() => {
    const d = dlg.current!
    d.showModal()
    return () => {
      cancel.current?.abort()
      d.close()
    }
  }, [])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  useEffect(() => {
    if (!api || !spec || !canvas.current || !c) return
    const controller = new AbortController(),
      g = canvas.current.getContext('2d')!
    void api
      .read(s.revision, c.id)
      .then((pcm) =>
        compute<Uint8ClampedArray<ArrayBuffer>>(
          { mode: 'spectrum', pcm, opts: defaults },
          controller.signal,
        ),
      )
      .then((data) => g.putImageData(new ImageData(data, 480, 160), 0, 0))
      .catch((e) => {
        if (!controller.signal.aborted) say(String(e))
      })
    return () => controller.abort()
  }, [spec, c?.id, s.revision])
  function setting(k: keyof Params, name: string, min = 0, max = 1, step = 0.01) {
    return (
      <Slider
        v={o[k]}
        name={name}
        min={min}
        max={max}
        step={step}
        on={(v) => change({ ...o, [k]: v })}
      />
    )
  }
  function option(name: string) {
    choose(name)
    change(defaults)
    say('')
    listen('')
  }
  async function run(add: boolean) {
    if (!api || busy) return
    const controller = new AbortController()
    cancel.current = controller
    setBusy(true)
    say('Processing locally…')
    listen('')
    try {
      const req: SoundRequest = { mode, opts: o }
      if (foley) {
        const { scanVideo, accents } = await import('./probe')
        if (c.length > 90 * fps(p.rate)) throw Error('Split the clip into sections under 90 seconds.')
        const events = accents(
          await scanVideo(p, c, controller.signal, (n) => say('Reading motion · ' + n + '%')),
          fps(p.rate),
        )
        if (!events.length) throw Error('No strong motion detected. Try adding a sound from Library.')
        req.length = 2 * samples(p.rate, c.length)
        req.hits = events.map((e) => ({
          mode: e.cut
            ? 'Impact'
            : Math.abs(e.dx) > Math.abs(e.dy)
              ? 'Whoosh'
              : e.dy
                ? 'Footstep'
                : 'Fabric',
          at: 2 * samples(p.rate, e.frame),
          level: Math.min(1, e.amount * 5),
        }))
      } else if (!generator) req.pcm = await api.read(s.revision, c.id)
      const result = await compute<Float32Array>(req, controller.signal)
      const file = waveFile(result, foley ? 'Motion Foley' : mode)
      if (add) {
        const next = await api.insert(
          s.revision,
          file,
          generator ? at : c.start,
          keep || generator || foley ? undefined : c.id,
        )
        select([next])
        close()
      } else {
        listen(URL.createObjectURL(file))
        say(req.hits ? req.hits.length + ' motion cues' : 'Preview ready')
      }
    } catch (e) {
      say(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const point = (e: React.PointerEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    return [
      Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)),
      Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)),
    ] as [number, number]
  }
  function draw(e: React.PointerEvent) {
    const [x, y] = point(e),
      [a, b] = initial.current
    if (spec)
      change({
        ...o,
        start: Math.min(x, a),
        end: Math.max(x, a),
        low: Math.round(24000 * (1 - Math.max(y, b)) ** 2),
        upper: Math.round(24000 * (1 - Math.min(y, b)) ** 2),
      })
    else change({ ...o, hz: Math.round(40 * 400 ** x), db: Math.round(18 - y * 36) })
  }
  return (
    <dialog
      ref={dlg}
      role="dialog"
      aria-label="Sound studio"
      className="studioDialog"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="bar">
        <Headphones />
        <strong>Sound studio</strong>
        <div className="grow" />
        <button aria-label="Close sound" onClick={close} disabled={busy}>
          <X />
        </button>
      </div>
      <div className="studioGrid">
        <nav>
          {tabs.slice(0, api ? 6 : 2).map((t) => (
            <button
              disabled={busy}
              key={t}
              aria-pressed={t === tab}
              onClick={() => {
                open(t)
                option(
                  t === 'Sound design' || t === 'Library'
                    ? 'Impact'
                    : t === 'Foley'
                      ? 'Foley'
                      : 'Isolate speech',
                )
              }}
            >
              {t}
            </button>
          ))}
        </nav>
        <div className="studioBody">
          {tab === 'Mixer' ? (
            <>
              <h2>Track mixer</h2>
              <p>Solo, mute and route track sound without hiding the picture.</p>
              <Mixer p={p} edit={edit} />
            </>
          ) : (
            <>
              {!generator && (
                <select
                  aria-label="Sound source"
                  value={c?.id ?? ''}
                  disabled={busy}
                  onChange={(e) => {
                    set(e.target.value)
                    listen('')
                  }}
                >
                  {list.map((x) => (
                    <option key={x.id} value={x.id}>
                      {p.media.find((m) => m.id === x.media)?.name} · frame {x.start}
                    </option>
                  ))}
                </select>
              )}
              {!c && !generator ? (
                <p>Import a {foley ? 'video' : 'clip with sound'} first.</p>
              ) : tab === 'Automation' ? (
                <Automation key={c.id} c={c} s={s} edit={edit} />
              ) : (
                <>
                  <fieldset disabled={busy}>
                    {library ? (
                      <>
                        <input
                          type="search"
                          placeholder="Search sounds"
                          aria-label="Search sounds"
                          value={query}
                          onChange={(e) => search(e.target.value)}
                        />
                        <div className="soundGrid">
                          {sounds
                            .filter((x) => x.toLowerCase().includes(query.toLowerCase()))
                            .map((x) => (
                              <button key={x} aria-pressed={mode === x} onClick={() => option(x)}>
                                {x}
                              </button>
                            ))}
                        </div>
                      </>
                    ) : foley ? (
                      <p>
                        Detect cuts and strong motion to place impacts, footsteps, swishes and fabric
                        sounds. This estimates events from movement. Audition the result first.
                      </p>
                    ) : (
                      <select
                        aria-label="Sound effect"
                        value={mode}
                        onChange={(e) => option(e.target.value)}
                      >
                        {(generator ? sounds : processors).map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    )}
                    {generator ? (
                      <>
                        {setting('length', 'Duration · s', 0.1, 4, 0.05)}
                        {setting('frequency', 'Frequency · Hz', 28, 330, 1)}
                        {mode === 'Impact' && (
                          <>
                            {setting('bass', 'Sub layer')}
                            {setting('noise', 'Punch')}
                            {setting('metal', 'Metal')}
                          </>
                        )}
                        <p>Original synthesized effects. Inserts at frame {at}.</p>
                      </>
                    ) : (
                      !foley && (
                        <>
                          {[
                            'Isolate speech',
                            'Speech residual',
                            'Noise reduction',
                            'Dialogue enhance',
                          ].includes(mode) && (
                            <p>
                              RNNoise focuses on spoken voice. Use Speech residual to hear what was
                              removed. Results vary with music and overlapping voices.
                            </p>
                          )}
                          {mode === 'Pitch & formant' && (
                            <>
                              {setting('pitch', 'Pitch · st', -12, 12, 0.25)}
                              {setting('formant', 'Formant · st', -8, 8, 0.25)}
                            </>
                          )}
                          {(spec || mode === 'Parametric EQ') && (
                            <>
                              <div
                                className="spectrum"
                                onPointerDown={(e) => {
                                  initial.current = point(e)
                                  e.currentTarget.setPointerCapture(e.pointerId)
                                  draw(e)
                                }}
                                onPointerMove={(e) => {
                                  if (e.currentTarget.hasPointerCapture(e.pointerId)) draw(e)
                                }}
                                onPointerUp={draw}
                              >
                                {spec ? (
                                  <>
                                    <canvas ref={canvas} width={480} height={160} />
                                    <div
                                      style={{
                                        position: 'absolute',
                                        background: '#ff73463b',
                                        border: '1px solid coral',
                                        left: o.start * 100 + '%',
                                        width: (o.end - o.start) * 100 + '%',
                                        top: (1 - Math.sqrt(o.upper / 24000)) * 100 + '%',
                                        height:
                                          (Math.sqrt(o.upper / 24000) - Math.sqrt(o.low / 24000)) * 100 +
                                          '%',
                                      }}
                                    />
                                  </>
                                ) : (
                                  <svg viewBox="0 0 480 160" preserveAspectRatio="none">
                                    <path d="M0 80H480" stroke="#6b7077" />
                                    <polyline
                                      fill="none"
                                      stroke="coral"
                                      strokeWidth={2}
                                      points={Array.from({ length: 481 }, (_, i) => {
                                        const k = (40 * 400 ** (i / 480)) / o.hz,
                                          w = o.q * (k - 1 / k),
                                          A = 10 ** (o.db / 40)
                                        return (
                                          i +
                                          ',' +
                                          (80 -
                                            (80 / 18) *
                                              10 *
                                              Math.log10((w * w + A * A) / (w * w + 1 / A ** 2)))
                                        )
                                      }).join(' ')}
                                    />
                                  </svg>
                                )}
                              </div>
                              {spec ? (
                                <p>
                                  Drag across the spectrum to remove {o.low}–{o.upper} Hz between{' '}
                                  {Math.round(o.start * 100)}% and {Math.round(o.end * 100)}% of the
                                  clip.
                                </p>
                              ) : (
                                <>
                                  {setting('hz', 'Frequency · Hz', 40, 16000, 1)}
                                  {setting('db', 'Gain · dB', -18, 18, 0.5)}
                                  {setting('q', 'Q', 0.2, 12, 0.1)}
                                </>
                              )}
                            </>
                          )}
                          {mode === 'Multiband compression' && (
                            <>
                              {setting('bass', 'Low')}
                              {setting('mid', 'Mid')}
                              {setting('high', 'High')}
                            </>
                          )}
                          {['Spatial orbit', 'Doppler pass', 'Echo throw'].includes(mode) &&
                            setting('depth', 'Depth')}
                          {['Echo throw', 'Audio freeze'].includes(mode) &&
                            setting('start', 'Start fraction')}
                          {mode === 'Echo throw' && setting('end', 'End fraction', o.start, 1)}
                          {['Echo throw', 'Spatial orbit', 'Reverse reverb', 'Audio freeze'].includes(
                            mode,
                          ) &&
                            setting(
                              'time',
                              mode === 'Spatial orbit' ? 'Orbits / sec' : 'Time · s',
                              0.02,
                              1,
                            )}
                          {mode === 'Beat stutter' && (
                            <>
                              {setting('tempo', 'BPM', 50, 240, 1)}
                              {setting('division', 'Repeats / beat', 1, 12, 1)}
                            </>
                          )}
                          {setting('mix', 'Wet mix')}
                          <label>
                            <input
                              type="checkbox"
                              checked={keep}
                              onChange={(e) => retain(e.target.checked)}
                            />{' '}
                            Keep original sound audible
                          </label>
                          <p>Process up to 90 seconds. The original remains on the timeline.</p>
                        </>
                      )
                    )}
                  </fieldset>
                  <div className="labRow">
                    <button disabled={busy} className="outline" onClick={() => run(false)}>
                      <Play />
                      Audition
                    </button>
                    {busy ? (
                      <button onClick={() => cancel.current?.abort()}>Cancel</button>
                    ) : (
                      <button className="primary" onClick={() => run(true)}>
                        <Plus />
                        Add to timeline
                      </button>
                    )}
                  </div>
                  {message && <p role="status">{message}</p>}
                  {url && <audio ref={player} src={url} controls autoPlay />}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
