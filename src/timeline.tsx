import { snapPoints, value } from './motion'
import { useRef, useEffect, useState, type PointerEvent } from 'react'
import { end, fps, timecode, duration, find, type Command, type Clip, type Project } from './model'
import type { State } from './shared'
type Props = {
  s: State
  f: number
  selected: string[]
  select: (ids: string[]) => void
  seek: (f: number) => void
  edit: (...cmd: Command[]) => void
  zoom: number
  snap: boolean
  drop: (id: string, t: string, f: number) => void
}
const left = 164,
  top = 32,
  row = 56

/** Scroll bar for the timeline. Drag it, click beside it, or use the keyboard. */
function ScrollBar({
  axis,
  value,
  max,
  view,
  on,
}: {
  axis: 'x' | 'y'
  value: number
  max: number
  view: number
  on: (n: number) => void
}) {
  const track = useRef<HTMLDivElement>(null),
    grab = useRef<number | null>(null)
  const across = axis === 'x',
    share = max > 0 ? Math.max(0.06, view / (view + max)) : 1,
    at = max > 0 ? Math.min(1, value / max) : 0
  const set = (n: number) => on(Math.max(0, Math.min(max, n)))
  const spot = (e: PointerEvent) => {
    const r = track.current!.getBoundingClientRect()
    return across ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height
  }
  const go = (p: number) => set(((p - grab.current!) / Math.max(0.001, 1 - share)) * max)
  return (
    <div
      ref={track}
      className={'scrollBar ' + axis}
      role="scrollbar"
      aria-label={across ? 'Scroll timeline' : 'Scroll tracks'}
      aria-orientation={across ? 'horizontal' : 'vertical'}
      aria-controls="timelineCanvas"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(at * 100)}
      aria-disabled={max <= 0}
      tabIndex={max > 0 ? 0 : -1}
      onKeyDown={(e) => {
        const step = {
          [across ? 'ArrowLeft' : 'ArrowUp']: -60,
          [across ? 'ArrowRight' : 'ArrowDown']: 60,
          PageUp: -view * 0.8,
          PageDown: view * 0.8,
          Home: -max,
          End: max,
        }[e.key]
        if (!step) return
        e.preventDefault()
        e.stopPropagation()
        set(value + step)
      }}
      onPointerDown={(e) => {
        if (e.button || max <= 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = spot(e),
          start = at * (1 - share)
        // Outside the handle, bring its middle to the pointer.
        grab.current = p >= start && p <= start + share ? p - start : share / 2
        go(p)
      }}
      onPointerMove={(e) => {
        if (grab.current !== null) go(spot(e))
      }}
      onPointerUp={() => (grab.current = null)}
      onPointerCancel={() => (grab.current = null)}
    >
      <div
        style={{
          [across ? 'width' : 'height']: share * 100 + '%',
          [across ? 'left' : 'top']: at * (1 - share) * 100 + '%',
        }}
      />
    </div>
  )
}
export function Timeline({ s, f, selected, select, seek, edit, zoom, snap, drop }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const images = useRef(new Map<string, HTMLImageElement>()).current
  useEffect(() => {
    for (const key of images.keys()) if (!Object.values(s.thumbs).includes(key)) images.delete(key)
  }, [s.thumbs])
  const { p } = s,
    hz = fps(p.rate),
    step = zoom / hz
  const [scroll, setScroll] = useState(0),
    [y, setY] = useState(0)
  const [ghost, setGhost] = useState<Clip[]>([])
  const drag = useRef<{
    type: 'move' | 'trimL' | 'trimR' | 'seek'
    x: number
    index: number
    clips: Clip[]
    anchor?: Clip
  } | null>(null)
  const [area, setArea] = useState({ w: 0, h: 0 })
  // Leave some empty room after the last clip.
  const maxX = Math.max(0, duration(p) * step - area.w * 0.8),
    maxY = Math.max(0, p.tracks.length * row - area.h)
  useEffect(() => {
    const canvas = ref.current!
    const measure = () =>
      setArea({ w: Math.max(0, canvas.clientWidth - left), h: Math.max(0, canvas.clientHeight - top) })
    const watch = new ResizeObserver(measure)
    watch.observe(canvas)
    return () => watch.disconnect()
  }, [])
  // Zooming out or deleting clips can leave the view past the end.
  useEffect(() => {
    if (!area.w) return
    setScroll((n) => Math.min(n, maxX))
    setY((n) => Math.min(n, maxY))
  }, [maxX, maxY, area.w])
  const startX = (n: number) => left + n * step - scroll
  const line = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const move = (e: Event) => {
      if (line.current)
        line.current.style.transform =
          'translate3d(' + Math.round(startX((e as CustomEvent<number>).detail)) + 'px,0,0)'
    }
    window.addEventListener('flictzz-playhead', move)
    return () => window.removeEventListener('flictzz-playhead', move)
  }, [scroll, step])
  const tracks = [...p.tracks].sort(
    (a, b) =>
      Number(a.name.startsWith('Audio')) - Number(b.name.startsWith('Audio')) ||
      p.tracks.indexOf(b) - p.tracks.indexOf(a),
  )
  const startY = (index: number) => top + index * row - y
  const timeAt = (x: number) => Math.max(0, Math.round((x - left + scroll) / step))
  const rowAt = (v: number) => Math.floor((v - top + y) / row)
  useEffect(() => {
    const canvas = ref.current!
    if (startX(f) > canvas.clientWidth - 12 || startX(f) < left)
      setScroll(Math.max(0, f * step - (canvas.clientWidth - left) * 0.23))
  }, [f, zoom])
  useEffect(() => {
    const canvas = ref.current!
    const draw = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        d = devicePixelRatio
      if (!w || !h) return
      canvas.width = w * d
      canvas.height = h * d
      const g = canvas.getContext('2d')!
      g.scale(d, d)
      g.font = '500 12px "Inter Variable","Segoe UI",sans-serif'
      const rect = (x: number, v: number, a: number, b: number, c: string) => {
        g.fillStyle = c
        g.fillRect(x, v, a, b)
      }
      const text = (t: string, x: number, v: number, c = '#a0a4ae') => {
        g.fillStyle = c
        g.fillText(t, x, v)
      }
      rect(0, 0, w, h, '#0f1115')
      g.save()
      g.beginPath()
      g.rect(0, top, w, h - top)
      g.clip()
      tracks.forEach((t, i) => {
        const sy = startY(i)
        if (sy + row < top || sy > h) return
        rect(0, sy, w, row - 1, '#15171c')
        rect(0, sy, left - 1, row - 1, '#1b1e24')
        rect(12, sy + 17, 24, 21, '#30343a')
        const audio = t.name.startsWith('Audio')
        text(
          t.name.startsWith('Text')
            ? 'T' + (t.name.match(/\d+/)?.[0] ?? '')
            : (audio ? 'A' : 'V') + (t.name.match(/\d+$/)?.[0] ?? i + 1),
          17,
          sy + 31,
          '#ced0d6',
        )
        g.save()
        g.beginPath()
        g.rect(42, sy, 64, row)
        g.clip()
        text(t.name, 44, sy + 32, '#d1d3db')
        g.restore()
        g.strokeStyle = t.locked ? '#ff634b' : '#9399a2'
        g.lineWidth = 1.4
        g.beginPath()
        g.roundRect(139, sy + 26, 10, 8, 1)
        g.stroke()
        g.beginPath()
        g.arc(t.locked ? 144 : 147, sy + 25, 3.5, Math.PI, Math.PI * 2)
        g.stroke()
        g.strokeStyle = t.muted ? '#ff634b' : '#9399a2'
        g.beginPath()
        g.ellipse(117, sy + 28, 7, 4.5, 0, 0, 2 * Math.PI)
        g.stroke()
        rect(115, sy + 26, 4, 4, t.muted ? '#ff634b' : '#9399a2')
        if (t.muted) {
          g.beginPath()
          g.moveTo(110, sy + 35)
          g.lineTo(124, sy + 21)
          g.stroke()
        }
      })
      g.beginPath()
      g.rect(left, top, w - left, h - top)
      g.clip()
      for (const c of p.clips.filter((c) => !ghost.some((b) => b.id === c.id)).concat(ghost)) {
        const sy = startY(tracks.findIndex((t) => t.id === c.track)) + 4
        const x = startX(c.start),
          cw = Math.max(2, c.length * step - 1)
        if (sy + row <= top || sy > h || x + cw < left || x > w) continue
        const m = find(p.media, c.media),
          audio = m.kind === 'audio',
          active = selected.includes(c.id)
        g.save()
        g.beginPath()
        g.roundRect(x, sy, cw, row - 9, 4)
        g.clip()
        rect(
          x,
          sy,
          cw,
          row - 9,
          active ? '#8a4636' : c.title ? '#5a4680' : audio ? '#22605a' : '#34506f',
        )
        const thumb = c.title ? undefined : s.thumbs[m.id]
        if (thumb) {
          if (!images.has(thumb)) {
            const img = new Image()
            images.set(thumb, img)
            img.onload = draw
            img.src = thumb
          }
          const img = images.get(thumb)!
          if (img.naturalWidth) {
            const tw = (30 * img.naturalWidth) / img.naturalHeight
            g.globalAlpha = 0.8
            for (
              let dx = x + Math.max(0, Math.floor((left - x) / tw)) * tw;
              dx < Math.min(w, x + cw);
              dx += tw
            )
              g.drawImage(img, dx, sy + 17, tw, 30)
            g.globalAlpha = 1
          }
        }
        const wave = c.title ? undefined : s.audio[m.id]?.wave
        if (wave)
          for (let dx = Math.max(0, Math.floor(left - x)); dx < Math.min(w - x, cw); dx += 2) {
            const peak = (wave[Math.round(value(c, 'source', c.start + dx / step))] ?? 0) / 255
            rect(x + dx, sy + 32 - peak * 12, 1, 1 + peak * 24, '#d4e6e4')
          }
        text(c.title?.text ?? m.name, Math.max(x + 7, left + 4), sy + 12, '#f0f1f4')
        if (active) {
          g.strokeStyle = '#ff7359'
          g.lineWidth = 3
          g.stroke()
          rect(x, sy + 16, 4, 16, '#ff8269')
          rect(x + cw - 4, sy + 16, 4, 16, '#ff8269')
        }
        g.restore()
      }
      if (!p.clips.length && w > 500) {
        g.textAlign = 'center'
        text(
          'Drag media here or double-click a clip in the bin',
          left + (w - left) / 2,
          top + row + 32,
          '#838995',
        )
        g.textAlign = 'left'
      }
      g.restore()
      rect(0, 0, w, top, '#15171c')
      text('Tracks', 16, 20)
      g.save()
      g.beginPath()
      g.rect(left - 7, 0, w - left + 7, h)
      g.clip()
      const interval =
        [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3000, 6000].find((n) => n * step >= 84) ?? 12000
      for (let n = Math.floor(timeAt(left) / interval) * interval; startX(n) < w; n += interval) {
        const x = startX(n)
        text(timecode(n, p.rate).slice(3), x + 4, 15)
        for (let j = 0; j < 5; j++)
          rect(Math.round(x + (j * interval * step) / 5), j ? 27 : 22, 1, j ? 5 : 10, '#565a63')
      }
      for (const t of snapPoints(p.grid)) {
        const x = startX(t)
        if (x < left || x > w) continue
        rect(x, top - 6, 1, h, p.grid?.hits.includes(t) ? '#ff7a545f' : '#efe7d629')
        if (t === p.grid?.drop) text('DROP', x + 3, 27, '#ff745b')
      }
      for (const [i, slot] of (p.slots ?? []).entries()) {
        const x = startX(slot.start)
        if (x > w || x + slot.length * step < left) continue
        rect(x, top - 5, slot.length * step - 1, 5, '#9eabbc')
        rect(x, top, 1, h, '#a7b6c488')
        if (slot.length * step > 55) text('S' + (i + 1), x + 4, 26)
      }
      for (const m of p.markers) {
        const x = startX(m.frame)
        rect(x, 21, 1, h, '#9d5144')
        rect(x - 3, 18, 7, 7, '#ff745b')
        text(m.label, x + 7, 25, '#ffc2b8')
      }
      g.restore()
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [p, s.thumbs, s.audio, selected, scroll, y, zoom, ghost])
  function down(e: PointerEvent<HTMLCanvasElement>) {
    const { offsetX: x, offsetY: v } = e.nativeEvent,
      index = rowAt(v),
      t = tracks[index]
    if (x < left) {
      if (t && v > top && x > 103)
        edit({ op: 'track', value: x < 131 ? { ...t, muted: !t.muted } : { ...t, locked: !t.locked } })
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    const c =
      v >= top
        ? p.clips.find((c) => c.track === t?.id && x >= startX(c.start) && x < startX(end(c)))
        : undefined
    if (!c) {
      if (v >= top) select([])
      drag.current = { type: 'seek', x, index, clips: [] }
      seek(timeAt(x))
      return
    }
    const ids = e.shiftKey
      ? selected.includes(c.id)
        ? selected.filter((id) => id !== c.id)
        : [...selected, c.id]
      : selected.includes(c.id)
        ? selected
        : [c.id]
    select(ids)
    if (t.locked || !ids.includes(c.id)) return
    const edge = Math.min(8, (step * c.length) / 4)
    const type = x - startX(c.start) < edge ? 'trimL' : startX(end(c)) - x < edge ? 'trimR' : 'move'
    drag.current = {
      x,
      index,
      type,
      clips: type === 'move' ? p.clips.filter((b) => ids.includes(b.id)) : [c],
      anchor: c,
    }
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const d = drag.current,
      { offsetX: x, offsetY: v } = e.nativeEvent
    if (!d) {
      e.currentTarget.title =
        x < left && x > 103
          ? x < 131
            ? 'Toggle track visibility and audio'
            : 'Toggle track lock'
          : 'Drag to move · Pull an edge to trim · Shift to select more'
      return
    }
    if (d.type === 'seek') {
      seek(timeAt(x))
      return
    }
    let delta = Math.round((x - d.x) / step)
    const a = d.anchor!,
      base = d.type === 'trimR' ? end(a) : a.start
    if (snap && !e.altKey) {
      const points = [
        0,
        f,
        ...snapPoints(p.grid),
        ...(p.slots ?? []).flatMap((x) => [x.start, x.start + x.length]),
        ...p.markers.map((m) => m.frame),
        ...p.clips.filter((c) => !d.clips.includes(c)).flatMap((c) => [c.start, end(c)]),
      ]
      const close = points
        .flatMap((n) => (d.type === 'move' ? [n - base, n - end(a)] : [n - base]))
        .sort((a, b) => Math.abs(delta - a) - Math.abs(delta - b))[0]
      if (Math.abs(delta - close) * step < 7) delta = close
    }
    const change = rowAt(v) - d.index
    setGhost(
      d.clips.map((c) => {
        if (d.type === 'trimL') {
          const n = Math.max(-c.offset, -c.start, Math.min(delta, c.length - 1))
          return { ...c, start: c.start + n, offset: c.offset + n, length: c.length - n }
        }
        if (d.type === 'trimR') return { ...c, length: Math.max(1, c.length + delta) }
        const target = tracks[tracks.findIndex((t) => t.id === c.track) + change]
        return {
          ...c,
          start: c.start + Math.max(delta, -Math.min(...d.clips.map((c) => c.start))),
          track: target?.id ?? c.track,
        }
      }),
    )
  }
  return (
    <div className="timeline-area">
      <div
        ref={line}
        className="cursorline"
        style={{
          transform: 'translate3d(' + Math.round(startX(f)) + 'px,0,0)',
          visibility: startX(f) < left ? 'hidden' : 'visible',
        }}
      />
      <canvas
        ref={ref}
        id="timelineCanvas"
        aria-label="Timeline"
        className="timeline"
        onPointerDown={down}
        onPointerMove={move}
        onPointerCancel={() => {
          drag.current = null
          setGhost([])
        }}
        onPointerUp={() => {
          if (ghost.length)
            edit(
              ...ghost.map(({ id, start, offset, length, track }): Command => ({
                op: 'update',
                id,
                value: { start, offset, length, track },
              })),
            )
          drag.current = null
          setGhost([])
        }}
        onWheel={(e) => {
          if (e.shiftKey || e.deltaX || tracks.length * row <= e.currentTarget.clientHeight - top)
            setScroll(Math.max(0, Math.min(maxX, scroll + (e.deltaX || e.deltaY))))
          else setY(Math.max(0, Math.min(maxY, y + e.deltaY)))
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const t = tracks[rowAt(e.nativeEvent.offsetY)],
            id = e.dataTransfer.getData('application/x-flz')
          if (t && id) drop(id, t.id, timeAt(e.nativeEvent.offsetX))
        }}
      />
      <ScrollBar axis="y" value={y} max={maxY} view={area.h} on={setY} />
      <ScrollBar axis="x" value={scroll} max={maxX} view={area.w} on={setScroll} />
    </div>
  )
}
