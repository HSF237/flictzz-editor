import { useRef, useState } from 'react'
import { clamp, insert, local, value, type Channel } from './motion'
import type { Clip, Project } from './model'
import { sourceImage } from './webAI'
import { getParent, pinAt, pose, tau, type WarpPin } from './rig'
export const modes = [
  'Off',
  'Transform',
  '3D axes',
  'Path',
  'Anchor',
  'Mesh',
  'Puppet',
  'Eraser',
  'Pick subject',
] as const
export type Mode = (typeof modes)[number]
type XY = [number, number]
export function Wire({
  p,
  c,
  f,
  mode,
  patch,
}: {
  p: Project
  c: Clip
  f: number
  mode: Mode
  patch: (a: Partial<Clip>) => void
}) {
  const { width: w, height: h } = p,
    m = p.media.find((x) => x.id === c.media)!
  const ref = useRef<SVGSVGElement>(null)
  const [ghost, preview] = useState<Partial<Clip>>({})
  const active = { ...c, ...ghost },
    r = active.rig ?? {},
    a = pose(active, f, w, h, getParent(c, p, f))
  const fit = c.title ? 1 : Math.min(w / m.width, h / m.height),
    t = local(c, f)
  const dw = (c.title ? w : m.width * fit) * a.scale * (r.stretchX ?? 1),
    dh = (c.title ? h : m.height * fit) * a.scale * (r.stretchY ?? 1)
  const rad = (a.rotation * tau) / 360,
    cos = Math.cos(rad),
    sin = Math.sin(rad),
    ax = r.anchorX ?? 0,
    ay = r.anchorY ?? 0
  const pivotX = w / 2 + a.x + ax * dw,
    pivotY = h / 2 + a.y + ay * dh
  const centerX = pivotX - ax * dw * cos + ay * dh * sin,
    centerY = pivotY - ax * dw * sin - ay * dh * cos
  const pen = Math.max(w, h) / 560,
    handle = 5.8 * pen
  const drag = useRef<{
    kind: string
    point: XY
    offset: XY
    index: number
    pin?: WarpPin
    data?: Partial<Clip>
  } | null>(null)
  function point(e: React.PointerEvent): XY {
    const v = new DOMPoint(e.clientX, e.clientY).matrixTransform(ref.current!.getScreenCTM()!.inverse())
    return [v.x, v.y]
  }
  function norm([x, y]: XY): XY {
    const base = pose(c, f, w, h, getParent(c, p, f)),
      u = (base.rotation * tau) / 360
    const sx = dw / (a.scale / base.scale) / ((r.stretchX ?? 1) / (c.rig?.stretchX ?? 1)),
      sy = dh / (a.scale / base.scale) / ((r.stretchY ?? 1) / (c.rig?.stretchY ?? 1))
    const dx = x - w / 2 - base.x - (c.rig?.anchorX ?? 0) * sx,
      dy = y - h / 2 - base.y - (c.rig?.anchorY ?? 0) * sy
    return [
      clamp(0.5 + (c.rig?.anchorX ?? 0) + (dx * Math.cos(u) + dy * Math.sin(u)) / sx, 0, 1),
      clamp(0.5 + (c.rig?.anchorY ?? 0) + (-dx * Math.sin(u) + dy * Math.cos(u)) / sy, 0, 1),
    ]
  }
  function start(e: React.PointerEvent, kind: string, index = -1) {
    e.stopPropagation()
    const q = point(e),
      u = norm(q)
    if (kind === 'pin' && index < 0 && (r.pins?.length ?? 0) >= 25) return
    drag.current = {
      kind,
      point: q,
      offset: u,
      index,
      pin: kind === 'pin' ? (r.pins?.[index] ?? { x: u[0], y: u[1], r: 0.24, u: [], v: [] }) : undefined,
    }
    ref.current!.setPointerCapture(e.pointerId)
  }
  function move(e: React.PointerEvent) {
    const d = drag.current
    if (!d) return
    const q = point(e),
      [x, y] = q,
      dx = x - d.point[0],
      dy = y - d.point[1],
      uv = norm(q)
    const data: Partial<Clip> = {}
    function set(ch: Channel, n: number, key = false) {
      if (key || c.keys?.[ch]?.length || ch === 'z') {
        data.keys = {
          ...(data.keys ?? c.keys),
          [ch]: insert(c.keys?.[ch], { frame: t, value: n, curve: [0.33, 0, 0.67, 1] }),
        }
      } else Object.assign(data, { [ch]: n })
    }
    const original = pose(c, f, w, h, getParent(c, p, f))
    const bx = w / 2 + original.x,
      by = h / 2 + original.y
    if (d.kind === 'scale') {
      const k = Math.hypot(x - bx, y - by) / Math.max(1, Math.hypot(d.point[0] - bx, d.point[1] - by))
      set('scale', clamp(value(c, 'scale', f) * k, 0.01, 20))
    } else if (d.kind === 'rotate') {
      const delta = Math.atan2(y - by, x - bx) - Math.atan2(d.point[1] - by, d.point[0] - bx)
      set(
        'rotation',
        value(c, 'rotation', f) + (Math.atan2(Math.sin(delta), Math.cos(delta)) * 360) / tau,
      )
    } else if (d.kind === 'stretchX' || d.kind === 'stretchY') {
      const sx = d.kind === 'stretchX'
      const axis = (x: number, y: number) =>
        sx ? (x - bx) * cos + (y - by) * sin : -(x - bx) * sin + (y - by) * cos
      data.rig = {
        ...c.rig,
        [d.kind]: clamp(
          ((c.rig?.[d.kind] ?? 1) * Math.abs(axis(x, y))) / Math.max(1, Math.abs(axis(...d.point))),
          0.05,
          10,
        ),
      }
    } else if (d.kind === 'anchor') data.rig = { ...c.rig, anchorX: uv[0] - 0.5, anchorY: uv[1] - 0.5 }
    else if (d.kind === 'erase')
      data.rig = {
        ...c.rig,
        erase: [
          Math.min(d.offset[0], uv[0]),
          Math.min(d.offset[1], uv[1]),
          Math.max(d.offset[0], uv[0]),
          Math.max(d.offset[1], uv[1]),
        ],
      }
    else if (d.kind === 'pick')
      data.rig = {
        ...c.rig,
        ai: c.rig?.ai === 'Background' ? 'Background' : 'Subject',
        subject: { x: uv[0], y: uv[1], frame: sourceImage(c, p, f) },
      }
    else if (d.kind === 'pin' && d.pin) {
      const pins = [...(c.rig?.pins ?? [])],
        a = d.pin
      pins[d.index < 0 ? pins.length : d.index] = {
        ...a,
        u: insert(a.u, { frame: t, value: uv[0] - a.x }),
        v: insert(a.v, { frame: t, value: uv[1] - a.y }),
      }
      data.rig = { ...c.rig, pins }
    } else if (d.kind === 'z') set('z', clamp(value(c, 'z', f) - dy * 2, -Math.max(w, h) * 0.82, 5000))
    else if (d.kind === 'path') {
      set('x', x - w / 2, true)
      set('y', y - h / 2, true)
    } else {
      if (d.kind !== 'y') set('x', clamp(value(c, 'x', f) + dx, -20000, 20000))
      if (d.kind !== 'x') set('y', clamp(value(c, 'y', f) + dy, -20000, 20000))
    }
    d.data = data
    preview(data)
  }
  const pins = r.pins ?? [],
    grid = r.grid ?? 0
  const marks = pins.map((k) => {
    const [u, v] = pinAt(k, t)
    return [(k.x + u - 0.5) * dw, (k.y + v - 0.5) * dh]
  })
  const modeKey =
    mode === 'Path'
      ? 'path'
      : mode === 'Anchor'
        ? 'anchor'
        : mode === 'Puppet'
          ? 'pin'
          : mode === 'Eraser'
            ? 'erase'
            : mode === 'Pick subject'
              ? 'pick'
              : 'move'
  const keyTimes = Array.from(new Set([...(c.keys?.x ?? []), ...(c.keys?.y ?? [])].map((k) => k.frame)))
  const z = modo()
  function modo() {
    return Math.max(44 * pen, Math.min(80 * pen, Math.min(dw, dh) * 0.35))
  }
  const knob = (x: number, y: number, kind: string, i = -1, colour = '#ff775a') => (
    <circle
      key={kind + x + ',' + y + ',' + i}
      aria-label={kind + ' handle'}
      cx={x}
      cy={y}
      r={handle}
      stroke="#251813"
      strokeWidth={pen}
      fill={colour}
      onPointerDown={(e) => start(e, kind, i)}
      style={{ cursor: 'grab' }}
    />
  )
  return (
    <svg
      ref={ref}
      className="wireStage"
      aria-label="Layer wireframe"
      viewBox={'0 0 ' + w + ' ' + h}
      style={{ aspectRatio: w + '/' + h, width: 'min(100cqw, ' + (100 * w) / h + 'cqh)' }}
      onPointerDown={(e) => start(e, modeKey)}
      onPointerMove={move}
      onPointerCancel={() => {
        drag.current = null
        preview({})
      }}
      onPointerUp={(e) => {
        if (!drag.current) return
        move(e)
        const v = drag.current.data
        drag.current = null
        preview({})
        if (v) patch(v)
      }}
    >
      {mode === 'Path' && (
        <>
          <polyline
            fill="none"
            stroke="#ff8263"
            strokeWidth={2 * pen}
            points={Array.from({ length: 121 }, (_, i) => {
              const k = c.start + ((c.length - 1) * i) / 120
              return w / 2 + value(active, 'x', k) + ',' + (h / 2 + value(active, 'y', k))
            }).join(' ')}
          />
          {keyTimes.map((k) => (
            <circle
              key={k}
              cx={w / 2 + value(c, 'x', k + c.start - (c.base ?? 0))}
              cy={h / 2 + value(c, 'y', k + c.start - (c.base ?? 0))}
              fill="#ff7556"
              r={handle}
            />
          ))}
        </>
      )}
      <g transform={'translate(' + centerX + ' ' + centerY + ') rotate(' + a.rotation + ')'}>
        <rect
          x={-dw / 2}
          y={-dh / 2}
          width={dw}
          height={dh}
          stroke="#ff8563"
          strokeWidth={1.5 * pen}
          fill="#ff6e4a08"
        />
        {mode === 'Transform' && (
          <>
            {[-1, 1].flatMap((i) =>
              [-1, 1].map((j) => knob(i * (dw / 2 - handle), j * (dh / 2 - handle), 'scale')),
            )}
            {[-1, 1].map((i) => knob(i * (dw / 2 - handle), 0, 'stretchX'))}
            {[-1, 1].map((i) => knob(0, i * (dh / 2 - handle), 'stretchY'))}
            <path d={'M0 ' + -dh / 2 + 'v' + 25 * pen} stroke="coral" strokeWidth={pen} />
            {knob(0, -dh / 2 + 25 * pen, 'rotate', -1, 'white')}
          </>
        )}
        {mode === '3D axes' && (
          <>
            {[
              ['x', z, 0, '#ff634e'],
              ['y', 0, -z, '#69eba3'],
              ['z', -z * 0.65, z * 0.65, '#65afff'],
            ].map(([k, x, y, col]) => (
              <g key={k}>
                <line x2={x} y2={y} stroke={String(col)} strokeWidth={2.5 * pen} />
                {knob(+x, +y, String(k), -1, String(col))}
                <text x={+x + 9 * pen} y={+y - 5 * pen} fill={String(col)} fontSize={14 * pen}>
                  {k}
                </text>
              </g>
            ))}
          </>
        )}
        {(mode === 'Mesh' || mode === 'Puppet') && (
          <>
            {mode === 'Mesh' &&
              grid > 0 &&
              marks.map(([x, y], i) => (
                <path
                  key={i}
                  stroke="#ff8668"
                  strokeWidth={pen}
                  d={
                    'M' +
                    x +
                    ' ' +
                    y +
                    (i % grid && marks[i - 1] ? 'L' + marks[i - 1].join(' ') : '') +
                    'M' +
                    x +
                    ' ' +
                    y +
                    (i >= grid ? 'L' + marks[i - grid].join(' ') : '')
                  }
                />
              ))}
            {marks.map(([x, y], i) => knob(x, y, 'pin', i))}
          </>
        )}
        {mode === 'Eraser' && r.erase && (
          <rect
            x={(r.erase[0] - 0.5) * dw}
            y={(r.erase[1] - 0.5) * dh}
            width={(r.erase[2] - r.erase[0]) * dw}
            height={(r.erase[3] - r.erase[1]) * dh}
            fill="#fc755633"
            stroke="coral"
            strokeWidth={pen}
          />
        )}
        {mode === 'Pick subject' && r.subject && (
          <circle
            cx={(r.subject.x - 0.5) * dw}
            cy={(r.subject.y - 0.5) * dh}
            r={handle * 1.8}
            fill="#ff7a5a66"
            stroke="white"
            strokeWidth={1.5 * pen}
          />
        )}
        <circle
          cx={ax * dw}
          cy={ay * dh}
          fill="none"
          stroke="white"
          r={handle * 0.8}
          strokeWidth={pen}
        />
      </g>
    </svg>
  )
}
