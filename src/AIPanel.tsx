import { useEffect, useRef, useState } from 'react'
import { Slider } from './knob'
import { behind } from './cutout'
import { find, type Command } from './model'
import type { Rig } from './rig'
import type { Panel } from './LookPanel'
import type { Mode } from './Wire'
type Props = Panel & {
  tool: Mode
  setTool: (t: Mode) => void
  seek: (n: number) => void
  repaint: () => void
}
const modes: [NonNullable<Rig['ai']>, string][] = [
  ['Off', 'Off'],
  ['Subject', 'Remove background'],
  ['Background', 'Remove person'],
  ['Focus', 'Depth blur'],
  ['Parallax', '3D parallax'],
  ['Depth', 'Show depth'],
]
export function AIPanel({ s, c, f, patch, edit, select, warn, tool, setTool, seek, repaint }: Props) {
  const m = s.p.media.find((x) => x.id === c.media)!,
    r = c.rig ?? {},
    ai = r.ai ?? 'Off',
    cut = ai === 'Subject' || ai === 'Background',
    depth = ai === 'Focus' || ai === 'Parallax' || ai === 'Depth'
  const [progress, setProgress] = useState<number>(),
    [share, setShare] = useState(0)
  const cancel = useRef<AbortController>(null)
  const masked = c.effects?.some((x) => x.mask === 'Subject' || x.mask === 'Background')
  const used = cut || depth || masked
  useEffect(() => () => cancel.current?.abort(), [])
  useEffect(() => {
    if (used && progress === undefined) setShare(window.studio.ai?.share(c.id) ?? 0)
  }, [c, f, used, progress])
  if (c.title || m.kind === 'audio' || !window.studio.ai) return null
  const update = (data: Rig) => patch({ rig: { ...r, ...data } })
  async function analyse() {
    const controller = new AbortController()
    cancel.current = controller
    setProgress(0)
    try {
      await window.studio.ai!.prepare(s.revision, c.id, controller.signal, setProgress)
      repaint()
    } catch (e) {
      if (!controller.signal.aborted) warn(e)
    } finally {
      setProgress(undefined)
    }
  }
  function background(id: string) {
    const b = find(s.p.media, id),
      track = crypto.randomUUID(),
      subject = crypto.randomUUID()
    if (b.kind === 'video' && b.frames < c.length)
      return warn('That video is shorter than this clip. Choose a longer one or an image.')
    const actions: Command[] = [
      {
        op: 'update',
        id: c.id,
        value: {
          volume: 0,
          offset: 0,
          keys: {},
          effects: [],
          rig: {},
          smooth: false,
          masks: [],
          matte: false,
          green: null,
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          base: 0,
        },
      },
      { op: 'replace', id: c.id, media: id },
      { op: 'track', value: { id: track, name: 'Subject', locked: false, muted: false } },
      { op: 'add', value: { ...c, id: subject, track, rig: { ...r, ai: 'Subject', backdrop: 'None' } } },
    ]
    edit(...actions)
    select([subject])
  }
  return (
    <details className="tools" open>
      <summary>AI cutout &amp; depth</summary>
      <div className="rigGrid">
        {modes.map(([k, label]) => (
          <button
            key={k}
            aria-pressed={ai === k}
            onClick={() =>
              update({
                ai: k,
                ...(k === 'Parallax' ? { focus: 0.5 } : k === 'Focus' ? { focus: r.focus ?? 0.85 } : {}),
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {cut && (
        <>
          <div className="labRow">
            <span>Quality</span>
            <select
              aria-label="Cutout quality"
              value={r.quality ?? 'Fast'}
              onChange={(e) => update({ quality: e.target.value as Rig['quality'] })}
            >
              <option value="Fast">Fast</option>
              <option value="Detailed">Detailed hair, slower</option>
            </select>
          </div>
          <Slider name="Edge" min={-1} v={r.edge ?? 0} on={(edge) => update({ edge })} />
          <Slider name="Soft edge" v={r.feather ?? 0.1} on={(feather) => update({ feather })} />
          <div className="labRow">
            <span>Behind</span>
            <select
              aria-label="Cutout background"
              value={r.backdrop ?? 'None'}
              onChange={(e) => update({ backdrop: e.target.value as Rig['backdrop'] })}
            >
              <option value="None">Layers below</option>
              <option value="Colour">Solid colour</option>
              <option value="Blur">Blurred original</option>
              <option value="Grey">Black and white original</option>
            </select>
            {r.backdrop === 'Colour' && (
              <input
                type="color"
                aria-label="Background colour"
                value={r.back ?? '#16181d'}
                onChange={(e) => update({ back: e.target.value })}
              />
            )}
          </div>
          {ai === 'Subject' && (
            <div className="labRow">
              <select
                aria-label="Replace background"
                value=""
                onChange={(e) => background(e.target.value)}
              >
                <option value="" disabled>
                  Replace background with…
                </option>
                {s.p.media
                  .filter((x) => x.kind !== 'audio' && x.id !== m.id)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div className="toolrow">
            <button
              aria-pressed={tool === 'Pick subject'}
              onClick={() => {
                if (f < c.start || f >= c.start + c.length) seek(c.start)
                setTool(tool === 'Pick subject' ? 'Off' : 'Pick subject')
              }}
            >
              {r.subject ? 'Pick another person' : 'Keep only one person'}
            </button>
            {r.subject && (
              <button
                onClick={() => {
                  setTool('Off')
                  update({ subject: null })
                }}
              >
                Keep everyone
              </button>
            )}
            {ai === 'Subject' && (
              <button
                onClick={() => {
                  try {
                    const cmds = behind(c, 'FLICTZZ')
                    edit(...cmds)
                    const a = cmds[2]
                    if (a.op === 'add') select([a.value.id])
                  } catch (e) {
                    warn(e)
                  }
                }}
              >
                Text behind person
              </button>
            )}
          </div>
          {tool === 'Pick subject' && <p>Click the person in the viewer.</p>}
          {r.subject && (
            <p>Analyse the clip so the cutout follows this person, even when others walk past.</p>
          )}
        </>
      )}
      {(ai === 'Focus' || ai === 'Parallax') && (
        <>
          <Slider name="Strength" v={r.depth ?? 0.6} on={(depth) => update({ depth })} />
          <Slider
            name={ai === 'Focus' ? 'Focus near' : 'Still point'}
            v={r.focus ?? 0.8}
            on={(focus) => update({ focus })}
          />
        </>
      )}
      {ai === 'Parallax' && (
        <div className="labRow">
          <span>Camera</span>
          <select
            aria-label="Parallax move"
            value={r.move ?? 'Push'}
            onChange={(e) => update({ move: e.target.value as Rig['move'] })}
          >
            <option value="Push">Push in</option>
            <option value="Slide">Slide</option>
            <option value="Orbit">Orbit</option>
          </select>
        </div>
      )}
      {used && m.kind === 'video' && (
        <>
          {progress === undefined ? (
            <button disabled={share === 1} onClick={analyse}>
              {share === 1 ? 'Clip analysed' : 'Analyse clip'}
            </button>
          ) : (
            <>
              <progress value={progress} max={1} />
              <div className="line">
                <span role="status">
                  {progress
                    ? 'Analysing · ' + Math.round(progress * 100) + '%'
                    : 'Loading the AI model…'}
                </span>
                <button onClick={() => cancel.current?.abort()}>Cancel</button>
              </div>
            </>
          )}
          <p>
            Analysing first makes playback follow the movement exactly. Export does it by itself, but
            takes longer.
          </p>
        </>
      )}
      <p>
        {used
          ? 'Runs on this computer. Your footage is never uploaded.'
          : 'Cuts out people and estimates depth on this computer. For objects, use Green screen or masks below.'}
      </p>
    </details>
  )
}
