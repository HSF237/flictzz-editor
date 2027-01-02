import { useEffect, useRef, useState } from 'react'
import {
  AlignCenter,
  Copy,
  Minus,
  MoveHorizontal,
  MoveVertical,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { collection } from './collection'
import { glyphs } from './glyphs'
import type { Title } from './look'
import { uid, type Clip, type Command, type Project } from './model'
import { clamp, insert, local, value, type Channel } from './motion'
import { getParent, pose } from './rig'
import { visible } from './sequence'
import { registerFonts } from './fontFaces'
type Box = { x: number; y: number; w: number; h: number }
const boxes = new Map<string, Promise<Box>>()
/** Painted area of a title, relative to the middle of the frame. */
function titleBox(t: Title, w: number, h: number) {
  const key = JSON.stringify([{ ...t, fontData: t.fontData?.length }, w, h])
  let box = boxes.get(key)
  if (!box) {
    box = glyphs({ ...t, animate: 'None', glow: 0, shadow: 0 }, w, h, 999).then((full) => {
      const k = Math.min(1, 480 / Math.max(w, h)),
        sw = Math.max(1, Math.round(w * k)),
        sh = Math.max(1, Math.round(h * k)),
        small = new OffscreenCanvas(sw, sh),
        g = small.getContext('2d', { willReadFrequently: true })!
      g.drawImage(full, 0, 0, sw, sh)
      const px = g.getImageData(0, 0, sw, sh).data
      let x0 = sw,
        y0 = sh,
        x1 = 0,
        y1 = 0
      for (let y = 0; y < sh; y++)
        for (let x = 0; x < sw; x++)
          if (px[4 * (x + y * sw) + 3] > 24) {
            x0 = Math.min(x0, x)
            x1 = Math.max(x1, x + 1)
            y0 = Math.min(y0, y)
            y1 = Math.max(y1, y + 1)
          }
      if (x1 <= x0) return { x: 0, y: 0, w: t.size, h: t.size }
      const pad = t.size * 0.08
      return {
        x: (x0 + x1) / 2 / k - w / 2,
        y: (y0 + y1) / 2 / k - h / 2,
        w: (x1 - x0) / k + 2 * pad,
        h: (y1 - y0) / k + 2 * pad,
      }
    })
    boxes.set(key, box)
    for (const k of [...boxes.keys()].slice(0, -60)) boxes.delete(k)
  }
  return box
}
type Shape = Box & {
  c: Clip
  rotation: number
  cx: number
  cy: number
  px: number
  py: number
  locked: boolean
}
type Drag = {
  kind: 'move' | 'scale' | 'rotate' | 'stretchX' | 'stretchY'
  start: [number, number]
  shape: Shape
  moved: boolean
  data?: Partial<Clip>
}
export function Stage({
  p,
  f,
  c,
  writing,
  stopWriting,
  editing,
  setEditing,
  select,
  patch,
  edit,
  addText,
}: {
  p: Project
  f: number
  c?: Clip
  /** The text tool is active: the next click places a text layer. */
  writing: boolean
  stopWriting: () => void
  editing: string
  setEditing: (id: string) => void
  select: (ids: string[]) => void
  patch: (x: Partial<Clip>) => void
  edit: (...x: Command[]) => void
  addText: (at: [number, number]) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  const { width: w, height: h } = p
  const [sizes, setSizes] = useState<Record<string, Box>>({}),
    [ghost, preview] = useState<Partial<Clip>>(),
    [guides, setGuides] = useState<{ x?: number; y?: number }>({}),
    [over, setOver] = useState(''),
    [scale, setScale] = useState(1)
  const drag = useRef<Drag | null>(null)
  const clips = visible(p, f).filter((x) => !x.rig?.controller && !x.pin?.length)
  useEffect(registerFonts, [])
  useEffect(() => {
    const el = svg.current!
    const watch = new ResizeObserver(() => setScale(el.clientWidth / w || 1))
    watch.observe(el)
    return () => watch.disconnect()
  }, [w])
  useEffect(() => {
    let live = true
    void Promise.all(
      clips.filter((x) => x.title).map(async (x) => [x.id, await titleBox(x.title!, w, h)] as const),
    ).then((list) => {
      if (live) setSizes(Object.fromEntries(list))
    })
    return () => {
      live = false
    }
  }, [p, f])
  function shape(raw: Clip): Shape {
    const x = raw.id === c?.id ? { ...raw, ...ghost } : raw,
      a = pose(x, f, w, h, getParent(x, p, f)),
      m = p.media.find((m) => m.id === x.media)!,
      fit = x.title ? 1 : Math.min(w / m.width, h / m.height)
    const box = x.title
      ? (sizes[x.id] ?? { x: 0, y: 0, w: w * 0.3, h: h * 0.1 })
      : { x: 0, y: 0, w: m.width * fit, h: m.height * fit }
    const sx = a.scale * (x.rig?.stretchX ?? 1),
      sy = a.scale * (x.rig?.stretchY ?? 1),
      full = x.title ? [w, h] : [m.width * fit, m.height * fit]
    const ax = (x.rig?.anchorX ?? 0) * full[0] * sx,
      ay = (x.rig?.anchorY ?? 0) * full[1] * sy
    const r = (a.rotation * Math.PI) / 180,
      cos = Math.cos(r),
      sin = Math.sin(r),
      dx = box.x * sx - ax,
      dy = box.y * sy - ay
    const px = w / 2 + a.x + ax,
      py = h / 2 + a.y + ay
    return {
      c: x,
      x: box.x,
      y: box.y,
      w: box.w * sx,
      h: box.h * sy,
      rotation: a.rotation,
      px,
      py,
      cx: px + dx * cos - dy * sin,
      cy: py + dx * sin + dy * cos,
      locked: p.tracks.find((t) => t.id === x.track)!.locked,
    }
  }
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const v = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())
    return [v.x, v.y]
  }
  const inside = (s: Shape, [x, y]: [number, number], pad = 0) => {
    const r = (-s.rotation * Math.PI) / 180,
      dx = x - s.cx,
      dy = y - s.cy
    return (
      Math.abs(dx * Math.cos(r) - dy * Math.sin(r)) <= s.w / 2 + pad &&
      Math.abs(dx * Math.sin(r) + dy * Math.cos(r)) <= s.h / 2 + pad
    )
  }
  const shapes = clips.map(shape),
    current = shapes.find((s) => s.c.id === c?.id)
  const hit = (q: [number, number]) =>
    [...shapes].reverse().find((s) => !s.locked && inside(s, q, 4 / scale))
  /** Change a key when the property is animated, otherwise the plain value. */
  const write = (raw: Clip, data: Partial<Clip>, ch: Channel, n: number) => {
    if (raw.keys?.[ch]?.length)
      data.keys = {
        ...(data.keys ?? raw.keys),
        [ch]: insert(raw.keys[ch], { frame: local(raw, f), value: n, curve: [0.33, 0, 0.67, 1] }),
      }
    else Object.assign(data, { [ch]: n })
  }
  function begin(e: React.PointerEvent, kind: Drag['kind'], s: Shape) {
    e.stopPropagation()
    svg.current!.setPointerCapture(e.pointerId)
    drag.current = { kind, start: at(e), shape: s, moved: false }
  }
  function move(e: React.PointerEvent) {
    const q = at(e),
      d = drag.current
    if (!d) {
      const next = hit(q)?.c.id ?? ''
      if (next !== over) setOver(next)
      return
    }
    const raw = p.clips.find((x) => x.id === d.shape.c.id)
    if (!raw) return
    let dx = q[0] - d.start[0],
      dy = q[1] - d.start[1]
    if (!d.moved && Math.hypot(dx, dy) * scale < 4) return
    d.moved = true
    const data: Partial<Clip> = {},
      s = d.shape
    if (d.kind === 'move') {
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0
        else dx = 0
      }
      const near = 7 / scale,
        lines: { x?: number; y?: number } = {}
      if (!e.altKey) {
        // Snap the middle and edges to the middle and edges of the frame.
        const r = (Math.abs(s.rotation) * Math.PI) / 180,
          hw = (s.w * Math.abs(Math.cos(r)) + s.h * Math.abs(Math.sin(r))) / 2,
          hh = (s.w * Math.abs(Math.sin(r)) + s.h * Math.abs(Math.cos(r))) / 2
        for (const [own, target] of [
          [0, w / 2],
          [-hw, 0],
          [hw, w],
          [-hw, w * 0.05],
          [hw, w * 0.95],
        ])
          if (Math.abs(s.cx + dx + own - target) < near) {
            dx = target - own - s.cx
            lines.x = target
            break
          }
        for (const [own, target] of [
          [0, h / 2],
          [-hh, 0],
          [hh, h],
          [-hh, h * 0.05],
          [hh, h * 0.95],
        ])
          if (Math.abs(s.cy + dy + own - target) < near) {
            dy = target - own - s.cy
            lines.y = target
            break
          }
      }
      setGuides(lines)
      write(raw, data, 'x', clamp(Math.round(value(raw, 'x', f) + dx), -20000, 20000))
      write(raw, data, 'y', clamp(Math.round(value(raw, 'y', f) + dy), -20000, 20000))
    } else if (d.kind === 'scale') {
      const k =
        Math.hypot(q[0] - s.px, q[1] - s.py) /
        Math.max(1, Math.hypot(d.start[0] - s.px, d.start[1] - s.py))
      write(raw, data, 'scale', +clamp(value(raw, 'scale', f) * k, 0.02, 20).toFixed(4))
    } else if (d.kind === 'rotate') {
      let a =
        ((Math.atan2(q[1] - s.py, q[0] - s.px) - Math.atan2(d.start[1] - s.py, d.start[0] - s.px)) *
          180) /
        Math.PI
      a = ((a + 540) % 360) - 180
      let n = value(raw, 'rotation', f) + a
      const step = e.shiftKey ? 15 : 90,
        close = Math.round(n / step) * step
      if (e.shiftKey || (!e.altKey && Math.abs(n - close) < 3)) n = close
      write(raw, data, 'rotation', +n.toFixed(2))
    } else {
      const r = (s.rotation * Math.PI) / 180,
        along = (x: number, y: number) =>
          d.kind === 'stretchX'
            ? (x - s.px) * Math.cos(r) + (y - s.py) * Math.sin(r)
            : -(x - s.px) * Math.sin(r) + (y - s.py) * Math.cos(r)
      const k = Math.abs(along(...q)) / Math.max(1, Math.abs(along(...d.start)))
      data.rig = { ...raw.rig, [d.kind]: +clamp((raw.rig?.[d.kind] ?? 1) * k, 0.05, 10).toFixed(4) }
    }
    d.data = data
    preview(data)
  }
  function finish() {
    const d = drag.current
    drag.current = null
    setGuides({})
    preview(undefined)
    if (d?.data) edit({ op: 'update', id: d.shape.c.id, value: d.data })
  }
  const unit = 1 / scale,
    size = 10 * unit
  const canEdit = current && !current.locked
  const nudge = (e: React.KeyboardEvent) => {
    if (!current || current.locked || e.target !== e.currentTarget) return
    const raw = p.clips.find((x) => x.id === current.c.id)!,
      n = e.shiftKey ? 10 : 1,
      way = (
        { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] } as Record<
          string,
          number[]
        >
      )[e.key]
    if (way) {
      e.preventDefault()
      e.stopPropagation()
      const data: Partial<Clip> = {}
      if (way[0]) write(raw, data, 'x', value(raw, 'x', f) + way[0])
      if (way[1]) write(raw, data, 'y', value(raw, 'y', f) + way[1])
      patch(data)
    } else if (e.key === 'Enter' && raw.title) {
      e.preventDefault()
      e.stopPropagation()
      setEditing(raw.id)
    }
  }
  const writingNow = current?.c.title && editing === current.c.id
  function change(t: Partial<Title>) {
    if (current?.c.title) patch({ title: { ...current.c.title, ...t } })
  }
  function centre(axis: 'x' | 'y' | 'both') {
    if (!current) return
    const raw = p.clips.find((x) => x.id === current.c.id)!,
      data: Partial<Clip> = {}
    if (axis !== 'y') write(raw, data, 'x', Math.round(value(raw, 'x', f) + w / 2 - current.cx))
    if (axis !== 'x') write(raw, data, 'y', Math.round(value(raw, 'y', f) + h / 2 - current.cy))
    patch(data)
  }
  function duplicate() {
    if (!current) return
    const raw = p.clips.find((x) => x.id === current.c.id)!,
      track = uid(),
      id = uid(),
      name = p.tracks.find((t) => t.id === raw.track)!.name
    edit(
      {
        op: 'track',
        value: {
          id: track,
          name: (name.replace(/ copy$/, '') + ' copy').slice(0, 250),
          locked: false,
          muted: false,
        },
      },
      {
        op: 'add',
        value: {
          ...structuredClone(raw),
          id,
          track,
          x: raw.x + w * 0.03,
          y: raw.y + h * 0.03,
          volume: 0,
        },
      },
    )
    select([id])
  }
  const top = current
    ? current.cy -
      (Math.abs(Math.sin((current.rotation * Math.PI) / 180)) * current.w +
        Math.abs(Math.cos((current.rotation * Math.PI) / 180)) * current.h) /
        2
    : 0
  const barBelow = top * scale < 84
  const bottom = current ? 2 * current.cy - top : 0
  return (
    <div
      className="stageBox"
      style={{ aspectRatio: w + '/' + h, width: 'min(100cqw, ' + (100 * w) / h + 'cqh)' }}
    >
      <svg
        ref={svg}
        className={'stage' + (writing ? ' writing' : '')}
        viewBox={`0 0 ${w} ${h}`}
        tabIndex={0}
        role="application"
        aria-label={
          current
            ? 'Viewer. ' +
              (current.c.title ? 'Text “' + current.c.title.text + '”' : 'Layer') +
              ' selected. Arrow keys move it' +
              (current.c.title ? ', Enter edits the text.' : '.')
            : 'Viewer. Click a layer to select it.'
        }
        onKeyDown={nudge}
        onPointerDown={(e) => {
          if (e.button) return
          const q = at(e)
          if (writing) return
          // Leaving the text box saves it. Closing it here would drop what was typed.
          if (writingNow) return
          // Keep dragging the selected layer even when another one is above it.
          const s = current && !current.locked && inside(current, q) ? current : hit(q)
          if (!s) return select([])
          const above = hit(q)
          const target = above && above !== s && above.c.title ? above : s
          if (target.c.id !== c?.id) select([target.c.id])
          begin(e, 'move', target)
        }}
        // On click, not on press: the press would take keyboard focus back from the new text.
        onClick={(e) => {
          if (!writing) return
          const q = at(e)
          stopWriting()
          addText([Math.round(q[0] - w / 2), Math.round(q[1] - h / 2)])
        }}
        onPointerMove={move}
        onPointerLeave={() => setOver('')}
        onPointerUp={finish}
        onPointerCancel={() => {
          drag.current = null
          preview(undefined)
          setGuides({})
        }}
        onDoubleClick={(e) => {
          const s = hit(at(e))
          if (s?.c.title) {
            select([s.c.id])
            setEditing(s.c.id)
          }
        }}
      >
        {shapes
          .filter((s) => s.c.id === over && s !== current && !drag.current)
          .map((s) => (
            <rect
              key={s.c.id}
              className="hover"
              x={-s.w / 2}
              y={-s.h / 2}
              width={s.w}
              height={s.h}
              transform={`translate(${s.cx} ${s.cy}) rotate(${s.rotation})`}
              strokeWidth={1.5 * unit}
            />
          ))}
        {guides.x !== undefined && (
          <line className="guide" x1={guides.x} x2={guides.x} y2={h} strokeWidth={unit} />
        )}
        {guides.y !== undefined && (
          <line className="guide" y1={guides.y} y2={guides.y} x2={w} strokeWidth={unit} />
        )}
        {current && !writingNow && (
          <g transform={`translate(${current.cx} ${current.cy}) rotate(${current.rotation})`}>
            <rect
              className={'frameBox' + (current.locked ? ' locked' : '')}
              x={-current.w / 2}
              y={-current.h / 2}
              width={current.w}
              height={current.h}
              strokeWidth={1.5 * unit}
            />
            {canEdit && (
              <>
                <line
                  y1={-current.h / 2}
                  y2={-current.h / 2 - 26 * unit}
                  className="stem"
                  strokeWidth={1.5 * unit}
                />
                <circle
                  className="knob turn"
                  aria-label="Rotate handle"
                  cy={-current.h / 2 - 26 * unit}
                  r={6.5 * unit}
                  strokeWidth={1.5 * unit}
                  onPointerDown={(e) => begin(e, 'rotate', current)}
                />
                {(['stretchX', 'stretchY'] as const).flatMap((kind) =>
                  [-1, 1].map((i) => {
                    const flat = kind === 'stretchX'
                    return (
                      <rect
                        key={kind + i}
                        className={'knob ' + kind}
                        aria-label={kind + ' handle'}
                        x={flat ? (i * current.w) / 2 - size * 0.3 : -size * 0.9}
                        y={flat ? -size * 0.9 : (i * current.h) / 2 - size * 0.3}
                        width={flat ? size * 0.6 : size * 1.8}
                        height={flat ? size * 1.8 : size * 0.6}
                        rx={size * 0.3}
                        strokeWidth={unit}
                        onPointerDown={(e) => begin(e, kind, current)}
                      />
                    )
                  }),
                )}
                {[-1, 1].flatMap((i) =>
                  [-1, 1].map((j) => (
                    <circle
                      key={i + ',' + j}
                      className={'knob corner' + (i * j > 0 ? ' a' : ' b')}
                      aria-label="Scale handle"
                      cx={(i * current.w) / 2}
                      cy={(j * current.h) / 2}
                      r={6.5 * unit}
                      strokeWidth={1.5 * unit}
                      onPointerDown={(e) => begin(e, 'scale', current)}
                    />
                  )),
                )}
              </>
            )}
          </g>
        )}
      </svg>
      {writingNow && (
        <Writer
          key={current.c.id}
          t={current.c.title!}
          x={current.px * scale}
          y={current.py * scale}
          k={scale * pose(current.c, f, w, h).scale}
          rotation={current.rotation}
          done={(text) => {
            setEditing('')
            if (text !== undefined && text.trim() && text !== current.c.title!.text) change({ text })
            svg.current?.focus({ preventScroll: true })
          }}
        />
      )}
      {canEdit && !drag.current && !writingNow && (
        <div
          className="floatBar"
          role="toolbar"
          aria-label="Selected layer"
          style={{
            left: `clamp(8px, ${current.cx * scale}px, calc(100% - 8px))`,
            top: barBelow ? Math.min(bottom * scale + 14, h * scale - 48) : top * scale - 84,
          }}
        >
          {current.c.title && (
            <>
              <button onClick={() => setEditing(current.c.id)}>
                <Pencil /> Edit text
              </button>
              <button
                aria-label="Smaller text"
                title="Smaller text"
                onClick={() => change({ size: Math.max(4, Math.round(current.c.title!.size / 1.12)) })}
              >
                <Minus />
              </button>
              <span>{Math.round(current.c.title.size)}</span>
              <button
                aria-label="Bigger text"
                title="Bigger text"
                onClick={() =>
                  change({ size: Math.min(1500, Math.round(current.c.title!.size * 1.12)) })
                }
              >
                <Plus />
              </button>
              <label className="swatch" title="Text colour" style={{ background: current.c.title.fill }}>
                <input
                  type="color"
                  aria-label="Text colour"
                  value={current.c.title.fill}
                  onChange={(e) => change({ fill: e.target.value })}
                />
              </label>
              <i />
            </>
          )}
          <button aria-label="Centre in frame" title="Centre in frame" onClick={() => centre('both')}>
            <AlignCenter />
          </button>
          <button aria-label="Centre sideways" title="Centre sideways" onClick={() => centre('x')}>
            <MoveHorizontal />
          </button>
          <button aria-label="Centre up and down" title="Centre up and down" onClick={() => centre('y')}>
            <MoveVertical />
          </button>
          <i />
          <button aria-label="Duplicate layer" title="Duplicate layer" onClick={duplicate}>
            <Copy />
          </button>
          <button
            aria-label="Delete layer"
            title="Delete layer"
            onClick={() => {
              edit({ op: 'remove', id: current.c.id })
              select([])
            }}
          >
            <Trash2 />
          </button>
        </div>
      )}
    </div>
  )
}
/** Type directly where the text sits. */
function Writer({
  t,
  x,
  y,
  k,
  rotation,
  done,
}: {
  t: Title
  x: number
  y: number
  k: number
  rotation: number
  done: (text?: string) => void
}) {
  const [text, set] = useState(t.text),
    ref = useRef<HTMLTextAreaElement>(null),
    over = useRef(false),
    [face, setFace] = useState(t.font)
  const close = (value?: string) => {
    if (over.current) return
    over.current = true
    done(value)
  }
  useEffect(() => {
    ref.current!.focus({ preventScroll: true })
    ref.current!.select()
    if (!t.fontData || collection[t.font]) return
    // A custom font inside the project may not be installed in the page yet.
    void new FontFace(
      'Flictzz writer',
      Uint8Array.from(atob(t.fontData), (c) => c.charCodeAt(0)),
    )
      .load()
      .then((font) => {
        document.fonts.add(font)
        setFace('Flictzz writer')
      })
      .catch(() => {})
  }, [])
  const lines = text.split('\n'),
    size = Math.max(11, t.size * k)
  return (
    <div
      className="writer"
      style={{ left: x, top: y, transform: `translate(-50%, -50%) rotate(${rotation}deg)` }}
    >
      <textarea
        ref={ref}
        aria-label="Edit text on screen"
        value={text}
        maxLength={1200}
        rows={lines.length}
        cols={Math.max(3, ...lines.map((l) => l.length + 1))}
        spellCheck={false}
        style={{
          fontFamily: `"${face}", sans-serif`,
          fontWeight: t.fontData || collection[t.font] ? 400 : 900,
          fontSize: size,
          lineHeight: 1.14,
          letterSpacing: t.tracking * k,
          color: t.fill,
        }}
        onChange={(e) => set(e.target.value)}
        onBlur={() => close(text)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') close()
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) close(text)
        }}
      />
      <small>Ctrl Enter to finish, Esc to cancel</small>
    </div>
  )
}
