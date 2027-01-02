import { useEffect, useRef, useState } from 'react'
import {
  channel,
  clamp,
  ease,
  insert,
  interpolate,
  linear,
  local,
  motions,
  preset,
  shifted,
  snapFrame,
  cutToBeat,
  value,
  type Channel,
  type Key,
} from './motion'
import type { Clip, Command } from './model'
import type { State, Request } from './shared'
import { Field } from './field'
type Props = {
  c: Clip
  s: State
  f: number
  snap: boolean
  seek: (f: number) => void
  patch: (x: Partial<Clip>) => void
  edit: (...a: Command[]) => void
  call: (req: Request) => void
  warn: (e: unknown) => void
  part: 'motion' | 'audio'
}
const smooth: Key['curve'] = [0.33, 0, 0.67, 1]
export function MotionPanel({ c, s, f, seek, patch, edit, call, warn, snap, part }: Props) {
  const m = s.p.media.find((m) => m.id === c.media)!,
    env = s.audio[c.media]
  const [ch, setChannel] = useState<Channel>('scale'),
    [drag, preview] = useState<Key[] | null>(null)
  const ref = useRef<HTMLCanvasElement>(null),
    hit = useRef<number>(-1)
  const base = c.base ?? 0,
    n = Math.max(1, c.length - 1)
  const time = clamp(local(c, snap && s.p.grid ? snapFrame(f, s.p.grid) : f), base, base + n)
  const [opened, show] = useState(false)
  const keys = drag ?? c.keys?.[ch] ?? []
  const [num, setNum] = useState('1')
  const [curves, setCurves] = useState<Record<string, NonNullable<Key['curve']>>>(
    JSON.parse(localStorage.curves || '{}'),
  )
  const [label, setLabel] = useState('')
  const set = (points: Key[], k = ch) => patch({ keys: { ...c.keys, [k]: points } })
  const segment = Math.max(
    0,
    Math.min(
      keys.length - 2,
      keys.findLastIndex((k) => k.frame <= time),
    ),
  )
  const start = keys[segment],
    next = keys[segment + 1],
    curve = start?.curve ?? linear
  const a = Math.min(0, ...keys.map((k) => k.value)),
    b = Math.max(a + 1, ...keys.map((k) => k.value))
  const X = (t: number) => 18 + ((t - base) * 364) / n,
    Y = (v: number) => 172 - ((v - a) * 142) / (b - a)
  const handles =
    start && next
      ? [0, 2].map((i) => [
          X(start.frame + (next.frame - start.frame) * curve[i]),
          Y(start.value + (next.value - start.value) * curve[i + 1]),
        ])
      : []
  function changeCurve(h: Key['curve']) {
    set(keys.map((k, i) => (i === segment ? { ...k, curve: h } : k)))
  }
  useEffect(() => {
    setNum(String(+value(c, ch, c.start + time - base).toFixed(3)))
  }, [ch, time, c])
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx || !ref.current?.closest('details')?.open) return
    ctx.clearRect(0, 0, 400, 200)
    ctx.strokeStyle = '#30353b'
    ctx.lineWidth = 1
    for (let x = 18; x <= 382; x += 52) ctx.strokeRect(x, 30, 0, 142)
    for (let y = 30; y <= 172; y += 35.5) ctx.strokeRect(18, y, 364, 0)
    ctx.strokeStyle = '#ff7057'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let x = 0; x <= 364; x++) {
      const t = base + (n * x) / 364
      ctx.lineTo(x + 18, Y(interpolate(keys, t, value(c, ch, f))))
    }
    ctx.stroke()
    ctx.fillStyle = '#ddd'
    ctx.fillRect(X(time), 2, 1, 186)
    for (const [i, [x, y]] of handles.entries()) {
      const k = keys[segment + i]
      ctx.beginPath()
      ctx.moveTo(X(k.frame), Y(k.value))
      ctx.lineTo(x, y)
      ctx.strokeStyle = '#b5bbc2'
      ctx.stroke()
      ctx.fillRect(x - 5, y - 5, 10, 10)
    }
    for (const k of keys) {
      ctx.beginPath()
      ctx.arc(X(k.frame), Y(k.value), 6, 0, Math.PI * 2)
      ctx.fillStyle = k.frame === time ? '#fff' : '#ff765b'
      ctx.fill()
    }
  }, [keys, time, ch, c, f, opened])
  const source = (from: number, to: number, length = c.length) =>
    patch({
      length,
      base: 0,
      keys: {
        ...c.keys,
        source:
          length < 2
            ? [{ frame: 0, value: from }]
            : [
                { frame: 0, value: from },
                { frame: length - 1, value: to },
              ],
      },
    })
  const sound = c.sound ?? {}
  return (
    <>
      <details className="tools" hidden={part !== 'motion'} onToggle={(e) => show(e.currentTarget.open)}>
        <summary>Motion &amp; graph</summary>
        <label className="stack">
          Motion preset
          <select
            value=""
            aria-label="Motion preset"
            onChange={(e) =>
              patch({
                keys: preset(
                  c,
                  e.target.value,
                  Math.max(c.start, Math.min(f, c.start + c.length - 1)),
                  s.p.width,
                ),
              })
            }
          >
            <option value="" disabled>
              Apply at playhead
            </option>
            {motions.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <div className="line">
          <select
            aria-label="Animation property"
            value={ch}
            onChange={(e) => setChannel(e.target.value as Channel)}
          >
            {channel.options.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <span>Frame {time - base}</span>
        </div>
        <canvas
          ref={ref}
          width="400"
          height="200"
          aria-label="Keyframe graph"
          className="graph"
          onPointerDown={(e) => {
            const el = e.currentTarget
            el.setPointerCapture(e.pointerId)
            const x = (e.nativeEvent.offsetX * 400) / el.clientWidth,
              y = (e.nativeEvent.offsetY * 200) / el.clientHeight
            hit.current = handles.findIndex(([u, v]) => Math.hypot(u - x, v - y) < 14)
            if (hit.current < 0) seek(c.start + Math.round(n * clamp((x - 18) / 364, 0, 1)))
          }}
          onPointerMove={(e) => {
            if (hit.current < 0 || !next || !start) return
            const v = e.currentTarget,
              ix = hit.current * 2,
              h = [...curve] as NonNullable<Key['curve']>
            h[ix] = clamp(
              ((e.nativeEvent.offsetX * 400) / v.clientWidth - X(start.frame)) /
                (X(next.frame) - X(start.frame)),
              0,
              1,
            )
            h[ix + 1] = clamp(
              ((e.nativeEvent.offsetY * 200) / v.clientHeight - Y(start.value)) /
                (Y(next.value) - Y(start.value) || 1),
              -2,
              3,
            )
            preview(keys.map((k, i) => (i === segment ? { ...k, curve: h } : k)))
          }}
          onPointerUp={() => {
            if (drag) set(drag)
            preview(null)
            hit.current = -1
          }}
          onPointerCancel={() => {
            preview(null)
            hit.current = -1
          }}
        />
        <div className="toolrow">
          <input
            type="number"
            aria-label="Key value"
            value={num}
            onChange={(e) => setNum(e.target.value)}
          />
          <button
            onClick={() =>
              set(
                insert(keys, {
                  frame: time,
                  value: +num,
                  curve: keys.find((k) => k.frame === time)?.curve,
                }),
              )
            }
          >
            Set key
          </button>
          <button
            disabled={!keys.some((k) => k.frame === time)}
            onClick={() => set(keys.filter((k) => k.frame !== time))}
          >
            Delete
          </button>
        </div>
        <div className="toolrow">
          {keys.slice(0, 18).map((k) => (
            <button key={k.frame} onClick={() => seek(c.start + k.frame - base)}>
              {k.frame - base}f
            </button>
          ))}
        </div>
        {next && (
          <>
            <div className="toolrow">
              <button onClick={() => changeCurve(linear)}>Linear</button>
              <button onClick={() => changeCurve(smooth)}>Ease</button>
              {Object.entries(curves).map(([key, h]) => (
                <button key={key} onClick={() => changeCurve(h)}>
                  {key}
                </button>
              ))}
            </div>
            <div className="toolrow">
              <input placeholder="Curve name" value={label} onChange={(e) => setLabel(e.target.value)} />
              <button
                disabled={!label}
                onClick={() => {
                  const x = { ...curves, [label]: curve }
                  localStorage.curves = JSON.stringify(x)
                  setCurves(x)
                  setLabel('')
                }}
              >
                Save curve
              </button>
            </div>
          </>
        )}
        <p>
          Click the graph to seek. Drag square handles to shape motion. Source keys map local time to
          source frames.
        </p>
        {m.kind !== 'image' && (
          <>
            <div className="toolrow">
              <button onClick={() => source(Math.min(m.frames - 1, c.offset + c.length - 1), c.offset)}>
                Reverse
              </button>
              <button
                onClick={() =>
                  source(
                    Math.round(clamp(value(c, 'source', f), 0, m.frames - 1)),
                    Math.round(clamp(value(c, 'source', f), 0, m.frames - 1)),
                  )
                }
              >
                Freeze
              </button>
              <button
                onClick={() =>
                  source(c.offset, Math.min(m.frames - 1, c.offset + c.length - 1), 2 * c.length)
                }
              >
                ½ speed
              </button>
              <button
                onClick={() =>
                  source(
                    c.offset,
                    Math.min(m.frames - 1, c.offset + c.length - 1),
                    Math.ceil(c.length / 2),
                  )
                }
              >
                2×
              </button>
              <button
                onClick={() =>
                  patch({
                    length: Math.min(c.length, m.frames - c.offset),
                    keys: { ...c.keys, source: [] },
                  })
                }
              >
                Reset timing
              </button>
            </div>
            {import.meta.env.MODE !== 'review' && m.kind === 'video' && (
              <button
                className="outline"
                onClick={() => {
                  patch({ smooth: !c.smooth })
                  if (!c.smooth) call({ type: 'flow', id: m.id })
                }}
              >
                {c.smooth ? 'Disable optical flow' : 'Build optical flow'}
              </button>
            )}
          </>
        )}
      </details>
      {part === 'audio' && m.audio && !c.title && (
        <details className="tools" open>
          <summary>Audio &amp; beats</summary>
          {env && (
            <>
              <div className="line">
                {env.grid.bpm} BPM · {env.grid.beats.length} beats
                <button
                  className="outline"
                  disabled={!env.grid.beats.length}
                  onClick={() => edit({ op: 'beats', value: shifted(env.grid, c.start - c.offset) })}
                >
                  Use beats
                </button>
              </div>
              {s.p.grid && (
                <>
                  <div className="toolrow">
                    {[-1, 1].map((d) => (
                      <button
                        key={d}
                        onClick={() => edit({ op: 'beats', value: shifted(s.p.grid!, d) })}
                      >
                        {d === 1 ? '+1' : '−1'} fr
                      </button>
                    ))}
                    <select
                      aria-label="Beat division"
                      value={s.p.grid.division}
                      onChange={(e) =>
                        edit({
                          op: 'beats',
                          value: { ...s.p.grid!, division: e.target.value as '1' | '2' | '4' },
                        })
                      }
                    >
                      <option value="1">Beat</option>
                      <option value="2">Half</option>
                      <option value="4">Quarter</option>
                    </select>
                  </div>
                  <div className="toolrow">
                    <button
                      onClick={() => {
                        try {
                          const t = s.p.tracks.find(
                            (t) => !t.locked && !s.p.clips.some((c) => c.track === t.id),
                          )
                          if (!t) throw Error('Add an empty track first.')
                          edit(
                            ...cutToBeat(
                              s.p,
                              s.p.media.filter((i) => i.kind !== 'audio' && i.id !== c.media),
                              t.id,
                            ),
                          )
                        } catch (e) {
                          warn(e)
                        }
                      }}
                    >
                      Cut bin to beats
                    </button>
                    <button onClick={() => edit({ op: 'beats', value: null })}>Clear grid</button>
                  </div>
                </>
              )}
            </>
          )}
          {(['fadeIn', 'fadeOut', 'bass', 'mid', 'treble', 'compress', 'reverb', 'limit'] as const).map(
            (k) => {
              const scale = ['compress', 'reverb', 'limit'].includes(k) ? 100 : 1
              return (
                <Field
                  key={k}
                  name={k}
                  value={(sound[k] ?? (k === 'limit' ? 1 : 0)) * scale}
                  reset={k === 'limit' ? 100 : 0}
                  unit={scale === 100 ? '%' : k.startsWith('fade') ? 'fr' : 'dB'}
                  change={(v) => patch({ sound: { ...sound, [k]: v / scale } })}
                />
              )
            },
          )}
          <label className="stack">
            Duck under
            <select
              value={sound.duck ?? ''}
              onChange={(e) => patch({ sound: { ...sound, duck: e.target.value } })}
            >
              <option value="">No voice track</option>
              {s.p.clips
                .filter((x) => x.id !== c.id && s.p.media.find((m) => m.id === x.media)?.audio)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {s.p.media.find((m) => m.id === x.media)?.name} · {x.start}f
                  </option>
                ))}
            </select>
          </label>
          <label className="line">
            Preserve pitch
            <input
              type="checkbox"
              checked={sound.preservePitch ?? false}
              onChange={(e) => patch({ sound: { ...sound, preservePitch: e.target.checked } })}
            />
          </label>
        </details>
      )}
    </>
  )
}
