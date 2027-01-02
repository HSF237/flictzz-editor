import { useEffect, useRef, useState } from 'react'
import { Check, Download, Film, X } from 'lucide-react'
import { duration } from './model'
import { hasSound, plan, type Container } from './moviePlan'
import type { State } from './shared'

const size = (n: number) => (n / 1048576).toFixed(1) + ' MB'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
export function MovieDialog({ s, playhead, close }: { s: State; playhead: number; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const api = window.studio.movie!
  const { p, revision } = s
  const total = duration(p)
  const [name, rename] = useState(p.name)
  const [ratio, scale] = useState<1 | 2>(1)
  const [start, setStart] = useState('0'),
    [last, setLast] = useState(String(total - 1))
  const [muted, mute] = useState(false)
  const [formats, choices] = useState<Container[]>()
  const [preferred, prefer] = useState<Container>('mp4')
  const [task, setTask] = useState<AbortController>()
  const [progress, update] = useState(0)
  const [result, setResult] = useState<{ url: string; file: string; bytes: number }>()
  const [error, warn] = useState('')
  const [canceling, cancel] = useState(false)
  const from = start === '' ? NaN : Number(start),
    to = last === '' ? NaN : Number(last) + 1
  const audible = hasSound(p, from, to)
  const audio = audible && !muted
  const range = { from, to, ratio, audio }
  const { seconds, bytes, frameRate, problem } = plan(p, range)
  const format = formats?.includes(preferred) ? preferred : formats?.[0]
  useEffect(() => {
    const d = box.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    if (!result) return
    return () => {
      setTimeout(() => URL.revokeObjectURL(result.url), 30000)
    }
  }, [result])
  useEffect(() => {
    let active = true
    choices(undefined)
    warn('')
    if (!problem)
      void api
        .supported(range)
        .then((items) => {
          if (active) choices(items)
        })
        .catch((e) => {
          if (active) warn(message(e))
        })
    return () => {
      active = false
    }
  }, [from, to, ratio, audio, revision])
  function download(url: string, file: string) {
    const a = document.createElement('a')
    a.href = url
    a.download = file
    a.click()
  }
  async function run() {
    if (!format || task || problem || !name.trim()) return
    const controller = new AbortController()
    setTask(controller)
    cancel(false)
    warn('')
    update(0)
    try {
      const blob = await api.render(revision, { ...range, format }, controller.signal, update)
      controller.signal.throwIfAborted()
      const file =
        (name
          .trim()
          .replace(/[\\/:*?"<>|]/g, '-')
          .slice(0, 130)
          .replace(/\.(mp4|webm)$/i, '') || 'Flictzz') +
        '.' +
        format
      const url = URL.createObjectURL(blob)
      setResult({ url, file, bytes: blob.size })
      download(url, file)
    } catch (e) {
      if (!controller.signal.aborted) warn(message(e))
    } finally {
      setTask(undefined)
    }
  }
  return (
    <dialog
      className="movie"
      role="dialog"
      ref={box}
      aria-labelledby="movieName"
      onCancel={(e) => {
        e.preventDefault()
        if (!task) close()
      }}
    >
      <div className="bar">
        <Film />
        <strong id="movieName">Export video</strong>
        <div className="grow" />
        <button aria-label="Close export" disabled={!!task} onClick={close}>
          <X />
        </button>
      </div>
      <div className="movieBody">
        {result ? (
          <>
            <div className="movieDone">
              <Check /> Video ready
            </div>
            <p>
              {result.file} · {size(result.bytes)}
            </p>
            <div className="movieActions">
              <button onClick={() => setResult(undefined)}>Change settings</button>
              <button className="primary" onClick={() => download(result.url, result.file)}>
                <Download />
                Download again
              </button>
            </div>
          </>
        ) : task ? (
          <>
            <strong>
              {canceling
                ? 'Canceling…'
                : progress === to - from
                  ? 'Finalizing video…'
                  : 'Rendering ' + format?.toUpperCase()}
            </strong>
            <progress max={to - from} value={progress} />
            <div className="line" role="status">
              <span>
                {progress} of {to - from} frames
              </span>
              <strong>{Math.floor((100 * progress) / (to - from))}%</strong>
            </div>
            <p>Keep this tab open until the download starts.</p>
            <div className="movieActions">
              <button
                className="outline"
                disabled={canceling}
                onClick={() => {
                  cancel(true)
                  task.abort()
                }}
              >
                Cancel export
              </button>
            </div>
          </>
        ) : (
          <>
            <label>
              File name
              <input value={name} maxLength={130} onChange={(e) => rename(e.target.value)} />
            </label>
            <div className="movieRow">
              <label>
                Size
                <select
                  aria-label="Size"
                  value={ratio}
                  onChange={(e) => scale(e.target.value === '1' ? 1 : 2)}
                >
                  <option value="1">
                    {p.width} × {p.height} · Full
                  </option>
                  {p.width % 4 === 0 && p.height % 4 === 0 && Math.min(p.width, p.height) >= 32 && (
                    <option value="2">
                      {p.width / 2} × {p.height / 2} · Half
                    </option>
                  )}
                </select>
              </label>
              <label>
                Format
                <select
                  aria-label="Video format"
                  disabled={!formats?.length}
                  value={format ?? ''}
                  onChange={(e) => prefer(e.target.value as Container)}
                >
                  {!format && (
                    <option value="">
                      {problem ? '—' : formats || error ? 'Unavailable' : 'Checking…'}
                    </option>
                  )}
                  {formats?.map((v) => (
                    <option key={v} value={v}>
                      {v === 'mp4' ? 'MP4 · H.264' : 'WebM · VP9'}
                      {audio ? (v === 'mp4' ? ' + AAC' : ' + Opus') : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="movieRow">
              <label>
                First frame
                <input
                  type="number"
                  min={0}
                  max={total - 1}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label>
                Last frame
                <input
                  type="number"
                  min={0}
                  max={total - 1}
                  value={last}
                  onChange={(e) => setLast(e.target.value)}
                />
              </label>
            </div>
            <div className="movieRange">
              <button onClick={() => setStart(String(playhead))}>Start here</button>
              <button onClick={() => setLast(String(playhead))}>End here</button>
              <button
                onClick={() => {
                  setStart('0')
                  setLast(String(total - 1))
                }}
              >
                Entire timeline
              </button>
            </div>
            <label className="movieAudio">
              <input
                type="checkbox"
                checked={audio}
                disabled={!audible}
                onChange={(e) => mute(!e.target.checked)}
              />
              {audible ? 'Include audio · 48 kHz stereo' : 'No active audio in this range'}
            </label>
            {problem || error || formats?.length === 0 ? (
              <p role="alert">
                {problem || error || 'No supported encoder. Try half size or use the desktop editor.'}
              </p>
            ) : (
              <p>
                Renders locally with effects, even in Draft. The first and last frames are included.
                Available formats depend on your browser.
              </p>
            )}
            <div className="movieActions">
              <div>
                {!problem && (
                  <>
                    <strong>
                      {seconds.toFixed(2)} s · {+frameRate.toFixed(3)} fps
                    </strong>
                    <small>
                      {to - from} frames · About {size(bytes)}
                    </small>
                  </>
                )}
              </div>
              <button className="primary" disabled={!format || !!problem || !name.trim()} onClick={run}>
                <Download />
                Export video
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  )
}
