import { useState } from 'react'
import type { Command, Clip } from './model'
import type { State, Request } from './shared'
import { modes, cameraKeys, type Mode } from './reference'
export function ReferencePanel({
  s,
  call,
  edit,
  seek,
  single,
  f,
}: {
  s: State
  call: (r: Request) => void
  edit: (...c: Command[]) => void
  seek: (n: number) => void
  single?: Clip
  f: number
}) {
  const r = s.reference,
    [slot, choose] = useState(0)
  return (
    <details className="tools">
      <summary>Reference study</summary>
      <button onClick={() => call({ type: 'reference' })}>
        {r ? 'Replace reference' : 'Load reference'}
      </button>
      {r && (
        <>
          <p>
            {r.name} · {r.frames}f · Study only
          </p>
          {!r.shots.length ? (
            <p>See Jobs for scan status.</p>
          ) : (
            <>
              <div className="toolrow">
                <select
                  aria-label="Compare mode"
                  value={r.mode}
                  onChange={(e) => call({ type: 'compare', mode: e.target.value as Mode })}
                >
                  {modes.options.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <button
                  onClick={() =>
                    edit({ op: 'slots', value: r.shots.map(({ start, length }) => ({ start, length })) })
                  }
                >
                  Copy slots
                </button>
                {r.grid && (
                  <button onClick={() => edit({ op: 'beats', value: r.grid! })}>
                    Use {r.grid.bpm} BPM grid
                  </button>
                )}
              </div>
              <div className="shotlist">
                {r.shots.map((x, i) => (
                  <button
                    key={x.start}
                    aria-pressed={f >= x.start && f < x.start + x.length}
                    onClick={() => {
                      seek(x.start)
                      choose(i)
                    }}
                  >
                    Shot {i + 1} · {x.start}f · {x.length} frames {x.fade ? '· fade' : ''}
                    {x.textBand ? '· detail ' + x.textBand : ''}
                  </button>
                ))}
              </div>
              <div className="toolrow">
                <button
                  onClick={() =>
                    call({ type: 'measure', kind: 'search', frame: r.shots[slot]?.start ?? 0 })
                  }
                >
                  Find shot {slot + 1}
                </button>
                <button
                  onClick={() =>
                    call({ type: 'measure', kind: 'camera', frame: r.shots[slot]?.start ?? 0 })
                  }
                >
                  Measure move
                </button>
              </div>
              {r.matches?.slice(0, 8).map((m) => (
                <p key={m.id}>
                  {m.name} · {m.frame}f · {(m.confidence * 100).toFixed(1)}%
                </p>
              ))}
              {r.camera && (
                <>
                  <p>
                    {r.camera.length} positions ·{' '}
                    {Math.round(
                      (100 * r.camera.reduce((a, x) => a + x.confidence, 0)) / r.camera.length,
                    )}
                    % features tracked
                  </p>
                  <button
                    disabled={!single}
                    onClick={() => edit(cameraKeys(single!, r.camera!, s.p.width, s.p.height))}
                  >
                    Apply motion to selection
                  </button>
                </>
              )}
            </>
          )}
          <button onClick={() => call({ type: 'closeReference' })}>Unload reference</button>
        </>
      )}
    </details>
  )
}
