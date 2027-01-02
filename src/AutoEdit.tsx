import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { direct } from './director'
import { fps, place, type Command } from './model'
import type { State } from './shared'
const ideas = [
  'Hype 15 second edit, black and white',
  'Slow cinematic edit, 20 seconds, warm film look',
  'Fast 10 second edit, VHS, no flash, title "FLICTZZ"',
]
export function Director({
  s,
  edit,
  seek,
  close,
}: {
  s: State
  edit: (...x: Command[]) => void
  seek: (f: number) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    cancel = useRef<AbortController>(null)
  const visuals = s.p.media.filter((m) => m.kind !== 'audio'),
    songs = s.p.media.filter((m) => m.audio)
  const [text, write] = useState(ideas[0]),
    [skip, setSkip] = useState<string[]>([]),
    [music, setMusic] = useState(s.p.media.find((m) => m.kind === 'audio')?.id ?? ''),
    [scan, setScan] = useState(true),
    [busy, setBusy] = useState(''),
    [error, warn] = useState(''),
    [plan, setPlan] = useState<ReturnType<typeof direct>>()
  const review = import.meta.env.MODE === 'review'
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => {
      cancel.current?.abort()
      d.close()
    }
  }, [])
  const change =
    <T,>(set: (x: T) => void) =>
    (x: T) => {
      set(x)
      setPlan(undefined)
    }
  async function make() {
    const controller = new AbortController()
    cancel.current = controller
    warn('')
    setBusy('Planning…')
    try {
      const media = visuals.filter((m) => !skip.includes(m.id)),
        moments: Record<string, number[]> = {}
      if (!media.length) throw Error('Tick at least one video or image.')
      if (scan && review) {
        const { scanVideo, accents } = await import('./probe')
        const videos = media.filter((m) => m.kind === 'video')
        for (const [i, m] of videos.entries()) {
          // Long files are sampled over their first two minutes.
          const c = place(m, s.p.tracks[0].id, 0, Math.min(m.frames, Math.round(120 * fps(s.p.rate))))
          const events = await scanVideo(s.p, c, controller.signal, (n) =>
            setBusy(`Watching ${m.name} · ${i + 1} of ${videos.length} · ${n}%`),
          )
          moments[m.id] = accents(events, fps(s.p.rate))
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 12)
            .map((e) => e.frame)
        }
      }
      setPlan(
        direct(
          s.p,
          { text, media: media.map((m) => m.id), music: music || undefined, moments },
          (id) => s.audio[id]?.grid,
        ),
      )
    } catch (e) {
      if (!controller.signal.aborted) warn(String(e).replace(/^Error: /, ''))
    } finally {
      setBusy('')
    }
  }
  return (
    <dialog
      ref={dialog}
      className="studioDialog directorDialog"
      aria-label="Auto edit"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="bar">
        <strong>Auto edit</strong>
        <div className="grow" />
        <button aria-label="Close auto edit" onClick={close}>
          <X />
        </button>
      </div>
      <div className="studioBody">
        {!visuals.length ? (
          <p>Import your clips and a song first, then describe the edit here.</p>
        ) : (
          <>
            <label htmlFor="brief">Describe the edit</label>
            <textarea
              id="brief"
              value={text}
              maxLength={600}
              rows={3}
              onChange={(e) => change(write)(e.target.value)}
            />
            <div className="toolrow">
              {ideas.map((x) => (
                <button key={x} onClick={() => change(write)(x)}>
                  {x}
                </button>
              ))}
            </div>
            <label htmlFor="song">Song</label>
            <select id="song" value={music} onChange={(e) => change(setMusic)(e.target.value)}>
              <option value="">No song</option>
              {songs.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <fieldset className="pickList">
              <legend>Clips to use</legend>
              {visuals.map((m) => (
                <label key={m.id}>
                  <input
                    type="checkbox"
                    checked={!skip.includes(m.id)}
                    onChange={(e) =>
                      change(setSkip)(
                        e.target.checked ? skip.filter((x) => x !== m.id) : [...skip, m.id],
                      )
                    }
                  />
                  {s.thumbs[m.id] && <img src={s.thumbs[m.id]} alt="" />}
                  <span>{m.name}</span>
                </label>
              ))}
            </fieldset>
            {review && (
              <label className="labRow">
                <input
                  type="checkbox"
                  checked={scan}
                  onChange={(e) => change(setScan)(e.target.checked)}
                />
                Find the strongest movement in each video first
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            {plan && (
              <ul className="plan">
                {plan.notes.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
            <div className="movieActions">
              {busy ? (
                <>
                  <span role="status">{busy}</span>
                  <button onClick={() => cancel.current?.abort()}>Cancel</button>
                </>
              ) : (
                <>
                  <button onClick={make}>{plan ? 'Plan again' : 'Plan the edit'}</button>
                  {plan && (
                    <button
                      className="primary"
                      onClick={() => {
                        edit(...plan.commands)
                        close()
                        setTimeout(() => seek(plan.start), 120)
                      }}
                    >
                      Add to timeline
                    </button>
                  )}
                </>
              )}
            </div>
            <p>
              {s.p.clips.length
                ? 'It goes after your current edit on new tracks. One undo removes it.'
                : 'Every cut, zoom and speed ramp stays editable.'}{' '}
              Planning uses fixed rules on this computer. For a smarter pass, pair Claude under AI.
            </p>
          </>
        )}
      </div>
    </dialog>
  )
}
