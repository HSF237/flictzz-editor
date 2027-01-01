import { useRef, useState, useEffect } from 'react'
import { behind, type XY, type Pen } from './cutout'
import { local } from './motion'
import type { Panel } from './LookPanel'
import { Field } from './field'
export function CutPanel({ s, c, f, patch, call, edit, warn, select }: Panel) {
  const [mode, choose] = useState<Pen['shape'] | 'Point' | 'Surface'>('Box'),
    [pts, set] = useState<XY[]>([]),
    [size, radius] = useState(8),
    [feather, soft] = useState(0)
  const ref = useRef<HTMLCanvasElement>(null),
    media = s.p.media.find((x) => x.id === c.media)!,
    track = mode === 'Point' || mode === 'Surface',
    brush = mode === 'Keep' || mode === 'Erase',
    desktop = import.meta.env.MODE !== 'review'
  const jobs = s.jobs.filter((j) => j.status === 'done' && j.name.startsWith('track ·'))
  const done = s.jobs.some((j) => j.status === 'done' && j.name === 'matte · ' + media.name)
  const time = Math.max(0, local(c, f))
  useEffect(() => {
    const g = ref.current?.getContext('2d')
    if (!g) return
    const img = new Image()
    img.onload = () => {
      g.drawImage(img, 0, 0, 360, 220)
      g.strokeStyle = '#ff674c'
      g.lineWidth = 3
      g.beginPath()
      for (const [x, y] of pts) {
        g.lineTo(x * 360, y * 220)
        g.fillStyle = '#fff'
        g.fillRect(x * 360 - 3, y * 220 - 3, 6, 6)
      }
      if (track || mode === 'Pen') g.closePath()
      if (pts.length === 2 && !track && !brush && mode !== 'Pen') {
        const [[x, y], [a, b]] = pts
        g.beginPath()
        if (mode === 'Ellipse')
          g.ellipse(
            (x + a) * 180,
            (y + b) * 110,
            Math.abs(x - a) * 180,
            Math.abs(y - b) * 110,
            0,
            0,
            Math.PI * 2,
          )
        else g.rect(x * 360, y * 220, (a - x) * 360, (b - y) * 220)
      }
      g.stroke()
    }
    img.src = s.thumbs[media.id] ?? ''
    return () => {
      img.onload = null
    }
  }, [pts, mode, s.thumbs, media.id])
  if (c.title || media.kind === 'audio') return null
  const point = (e: React.PointerEvent): XY => {
    const b = e.currentTarget.getBoundingClientRect()
    return [
      Math.max(0, Math.min(1, (e.clientX - b.x) / b.width)),
      Math.max(0, Math.min(1, (e.clientY - b.y) / b.height)),
    ]
  }
  const n = mode === 'Point' || brush ? 1 : mode === 'Surface' ? 4 : mode === 'Pen' ? 3 : 2
  return (
    <details className="tools">
      <summary>Cutout &amp; tracking</summary>
      {desktop && (
        <div className="toolrow">
          <button onClick={() => call({ type: 'cutModel' })}>{s.ai?.cutModel || 'Choose U2NetP'}</button>
          {s.ai?.cutModel && (
            <button onClick={() => call({ type: 'vision', id: c.id })}>Build matte</button>
          )}
          {(done || c.matte) && (
            <button onClick={() => patch({ matte: !c.matte })}>
              {c.matte ? 'Disable matte' : 'Apply matte'}
            </button>
          )}
        </div>
      )}
      <button
        onClick={() => patch({ green: c.green ? null : { threshold: 0.12, softness: 0.14, spill: 1 } })}
      >
        {c.green ? 'Disable green key' : 'Green screen'}
      </button>
      {c.green &&
        (['threshold', 'softness', 'spill'] as const).map((k) => (
          <Field
            name={k}
            key={k}
            value={c.green![k]}
            reset={k === 'spill' ? 1 : 0.12}
            change={(v) => patch({ green: { ...c.green!, [k]: v } })}
          />
        ))}
      <div className="toolrow">
        <select
          aria-label="Mask tool"
          value={mode}
          onChange={(e) => {
            choose(e.target.value as typeof mode)
            set([])
          }}
        >
          {[
            'Box',
            'Ellipse',
            'Pen',
            'Erase',
            'Keep',
            ...(desktop && media.kind === 'video' ? ['Point', 'Surface'] : []),
          ].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <button onClick={() => set([])}>Reset points</button>
      </div>
      <canvas
        className="graph"
        style={{ aspectRatio: media.width + '/' + media.height }}
        width={360}
        height={220}
        ref={ref}
        aria-label="Mask canvas"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          set([...(brush || (mode !== 'Pen' && pts.length >= n) ? [] : pts), point(e)])
        }}
        onPointerMove={(e) => {
          if (e.buttons && brush && pts.length < 1900) set([...pts, point(e)])
        }}
      />
      <p>
        {brush
          ? 'Drag to paint at this frame.'
          : mode === 'Surface'
            ? 'Select four corners clockwise from top left.'
            : mode === 'Point'
              ? 'Choose a high contrast point.'
              : mode === 'Pen'
                ? 'Click around a shape.'
                : 'Choose two opposite corners.'}{' '}
        Source thumbnail · {pts.length} points
      </p>
      {brush && <Field name="Brush %" value={size} change={radius} reset={8} />}
      {!track && <Field name="Feather %" value={feather} change={soft} reset={0} />}
      <div className="toolrow">
        <button
          disabled={pts.length < n}
          onClick={() => {
            if (mode === 'Surface' || mode === 'Point') call({ type: 'vision', id: c.id, points: pts })
            else
              patch({
                masks: [
                  ...(c.masks ?? []).filter(
                    (m) => brush || m.frame !== time || ['Erase', 'Keep'].includes(m.shape),
                  ),
                  { shape: mode, points: pts, frame: time, feather: feather / 100, size: size / 100 },
                ],
              })
            set([])
          }}
        >
          {track ? 'Start track' : 'Set mask'}
        </button>
        {!!c.masks?.length && <button onClick={() => patch({ masks: [] })}>Clear masks</button>}
        {(c.matte || c.green || !!c.masks?.length) && (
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
            Text behind subject
          </button>
        )}
      </div>
      {jobs.map((j) => (
        <button
          key={j.id}
          onClick={() => call({ type: 'attach', job: j.id, id: c.id, revision: s.revision })}
        >
          Attach to {j.name}
        </button>
      ))}
      {!!c.pin?.length && <button onClick={() => patch({ pin: [] })}>Detach</button>}
    </details>
  )
}
