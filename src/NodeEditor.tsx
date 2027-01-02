import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { applyOrder, dropFx, kinds, orderFx, wireFx, type Fx } from './look'
import { Slider } from './knob'
import { bands, type Band } from './react'
import { Levels } from './ReactPanel'
import { measure } from './soundLevels'
import type { Clip } from './model'
import type { State } from './shared'
const W = 148,
  H = 62
type XY = [number, number]
const tinted = [
  'Tint',
  'Midtones',
  'Highlights',
  'Shadows',
  'Light leak',
  'Lens flare',
  'Outline',
  'Drop shadow',
]
/** Wire effects into branches, limit them to a mask and drive them with sound. */
export function NodeEditor({
  s,
  c,
  patch,
  close,
}: {
  s: State
  c: Clip
  patch: (x: Partial<Clip>) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    board = useRef<SVGSVGElement>(null),
    screen = useRef<HTMLCanvasElement>(null)
  const list = wireFx(c.effects ?? []),
    output = list.findIndex((x) => x.out)
  const [chosen, choose] = useState(output),
    [kind, setKind] = useState<Fx['type']>('Glow'),
    [message, say] = useState(''),
    [busy, setBusy] = useState(false)
  const [moved, setMoved] = useState<{ i: number; at: XY }>()
  const [wire, setWire] = useState<{ from: number; to: XY }>()
  const drag = useRef<{ i: number; grab: XY } | null>(null)
  const node = list[chosen] as Fx | undefined
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  // Mirror the real viewer, so every change shows its actual result here.
  useEffect(() => {
    let id = 0
    const stop = performance.now() + 2500
    const copy = () => {
      const from = document.querySelector<HTMLCanvasElement>('.screen canvas'),
        to = screen.current
      if (from?.width && to) {
        to.height = Math.round((to.width * from.height) / from.width)
        to.getContext('2d')!.drawImage(from, 0, 0, to.width, to.height)
      }
      if (performance.now() < stop) id = requestAnimationFrame(copy)
    }
    copy()
    return () => cancelAnimationFrame(id)
  }, [s.revision])
  const depth = list.reduce<number[]>((d, x) => {
    d.push(1 + Math.max(x.in! < 0 ? 0 : d[x.in!], x.with === undefined || x.with < 0 ? 0 : d[x.with]))
    return d
  }, [])
  const place = (i: number): XY => {
    if (moved?.i === i) return moved.at
    if (i < 0) return [24, 150]
    if (i === list.length) return [Math.max(560, ...list.map((_, k) => place(k)[0] + W + 70)), 150]
    const row = list.slice(0, i).filter((_, k) => depth[k] === depth[i]).length
    return list[i].at ?? [24 + depth[i] * (W + 46), 150 + (row % 2 ? 1 : -1) * Math.ceil(row / 2) * 100]
  }
  const width = place(list.length)[0] + 130
  const bottom = Math.max(390, ...list.map((_, i) => place(i)[1] + H + 40))
  function commit(next: Fx[], keep?: number) {
    const order = orderFx(next)
    if (!order) return say('That wire would make a loop. Connect a different node.')
    say('')
    patch({ effects: applyOrder(next, order) })
    if (keep !== undefined) choose(order.indexOf(keep))
  }
  const update = (data: Partial<Fx>) =>
    commit(
      list.map((x, i) => (i === chosen ? { ...x, ...data } : x)),
      chosen,
    )
  function connect(from: number, to: number, port: 'in' | 'with') {
    if (to === list.length) {
      if (from < 0)
        return say('Connect an effect to the output. Delete all effects to show the plain clip.')
      return commit(
        list.map((x, i) => ({ ...x, out: i === from || undefined })),
        chosen,
      )
    }
    if (from === to) return say('A node cannot read from itself.')
    commit(
      list.map((x, i) => (i === to ? { ...x, [port]: from } : x)),
      chosen,
    )
  }
  function add(type: Fx['type']) {
    if (list.length >= 32) return say('A clip can have up to 32 effects.')
    const from = node ? chosen : output,
      end = from === output
    const [x, y] = from < 0 ? [24, 150] : place(from)
    const fresh: Fx = {
      type,
      amount: type === 'Merge' ? 0.5 : 0.6,
      in: from,
      at: [x + W + 46, end ? y : y + 100],
      ...(type === 'Merge' ? { with: -1, mode: 'Screen' as const } : {}),
      out: end || undefined,
    }
    commit([...list.map((x) => ({ ...x, out: end ? undefined : x.out })), fresh], list.length)
  }
  function remove(i: number) {
    commit(dropFx(list, i))
    choose(-1)
  }
  const spot = (e: React.PointerEvent): XY => {
    const v = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      board.current!.getScreenCTM()!.inverse(),
    )
    return [v.x, v.y]
  }
  const curve = ([x, y]: XY, [u, v]: XY) => {
    const k = Math.max(30, Math.abs(u - x) / 2)
    return `M${x} ${y}C${x + k} ${y} ${u - k} ${v} ${u} ${v}`
  }
  const outPort = (i: number): XY => {
    const [x, y] = place(i)
    return [x + (i < 0 ? 90 : W), y + H / 2]
  }
  const inPort = (i: number, port: 'in' | 'with' = 'in'): XY => {
    const [x, y] = place(i)
    return [x, y + (list[i]?.type === 'Merge' ? (port === 'in' ? H * 0.3 : H * 0.75) : H / 2)]
  }
  const ports: { to: number; port: 'in' | 'with' }[] = [
    ...list.flatMap((x, i) => [
      { to: i, port: 'in' as const },
      ...(x.type === 'Merge' ? [{ to: i, port: 'with' as const }] : []),
    ]),
    { to: list.length, port: 'in' },
  ]
  function finish(e: React.PointerEvent) {
    if (wire) {
      const [x, y] = spot(e)
      const hit = ports.find(({ to, port }) => {
        const [u, v] = inPort(to, port)
        return Math.hypot(u - x, v - y) < 22
      })
      // Dropping anywhere on a node with one input connects it too.
      const body = list.findIndex((n, i) => {
        const [u, v] = place(i)
        return n.type !== 'Merge' && x > u && x < u + W && y > v && y < v + H
      })
      if (hit) connect(wire.from, hit.to, hit.port)
      else if (body >= 0) connect(wire.from, body, 'in')
      setWire(undefined)
    }
    if (drag.current && moved) {
      const { i, at } = moved
      commit(
        list.map((x, k) => (k === i ? { ...x, at: [Math.round(at[0]), Math.round(at[1])] as XY } : x)),
        chosen,
      )
    }
    drag.current = null
    setMoved(undefined)
  }
  async function listen(band: Band) {
    setBusy(true)
    try {
      const from = ''
      update({
        react: {
          band,
          amount: node?.react?.amount ?? 0.6,
          from,
          smooth: 0.5,
          levels: await measure(s, c, from, band, 0.5),
        },
      })
    } catch (e) {
      say(String(e).replace(/^Error: /, ''))
    } finally {
      setBusy(false)
    }
  }
  const box = (i: number, label: string, note: string, w = W) => {
    const [x, y] = place(i),
      fixed = i < 0 || i === list.length
    return (
      <g
        key={i}
        className={'node' + (i === chosen && !fixed ? ' on' : '')}
        transform={`translate(${x} ${y})`}
        tabIndex={fixed ? undefined : 0}
        role={fixed ? undefined : 'button'}
        aria-label={label + ' node'}
        onKeyDown={(e) => {
          if (fixed) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            choose(i)
          }
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.stopPropagation()
            remove(i)
          }
        }}
        onPointerDown={(e) => {
          if (fixed) return choose(-1)
          const [a, b] = spot(e)
          choose(i)
          drag.current = { i, grab: [a - x, b - y] }
          board.current!.setPointerCapture(e.pointerId)
        }}
      >
        <rect width={w} height={H} rx={6} />
        <text x={14} y={26}>
          {label}
        </text>
        <text x={14} y={45} className="note">
          {note}
        </text>
      </g>
    )
  }
  return (
    <dialog
      ref={dialog}
      className="studioDialog nodeDialog"
      aria-label="Node editor"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="bar">
        <strong>Node editor</strong>
        <div className="grow" />
        <select
          aria-label="New node"
          value={kind}
          onChange={(e) => setKind(e.target.value as Fx['type'])}
        >
          {kinds.options
            .filter((x) => x !== 'Echo')
            .map((x) => (
              <option key={x}>{x}</option>
            ))}
        </select>
        <button onClick={() => add(kind)}>Add node</button>
        <button aria-label="Close node editor" onClick={close}>
          <X />
        </button>
      </div>
      <div className="nodeGrid">
        <div className="nodeBoard">
          <svg
            ref={board}
            width={width}
            height={bottom}
            viewBox={`0 0 ${width} ${bottom}`}
            onPointerMove={(e) => {
              if (wire) setWire({ ...wire, to: spot(e) })
              if (drag.current) {
                const [x, y] = spot(e),
                  { i, grab } = drag.current
                setMoved({ i, at: [Math.max(0, x - grab[0]), Math.max(0, y - grab[1])] })
              }
            }}
            onPointerUp={finish}
            onPointerCancel={() => {
              drag.current = null
              setMoved(undefined)
              setWire(undefined)
            }}
          >
            {list.map((x, i) => (
              <g key={i} className="wire">
                <path d={curve(outPort(x.in!), inPort(i))} />
                {x.type === 'Merge' && <path d={curve(outPort(x.with!), inPort(i, 'with'))} />}
              </g>
            ))}
            <path className="wire end" d={curve(outPort(output), inPort(list.length))} />
            {wire && <path className="wire live" d={curve(outPort(wire.from), wire.to)} />}
            {box(-1, 'Clip', 'Source', 90)}
            {list.map((x, i) =>
              box(
                i,
                x.type,
                [
                  Math.round(x.amount * 100) + '%',
                  x.type === 'Merge' ? x.mode : x.mask && x.mask !== 'All' ? x.mask : '',
                  x.react ? x.react.band : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
              ),
            )}
            {box(list.length, 'Output', 'Viewer', 100)}
            {[-1, ...list.keys()].map((i) => {
              const [x, y] = outPort(i)
              return (
                <circle
                  key={'o' + i}
                  className="port"
                  aria-label={(list[i]?.type ?? 'Clip') + ' output'}
                  cx={x}
                  cy={y}
                  r={7}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    board.current!.setPointerCapture(e.pointerId)
                    setWire({ from: i, to: spot(e) })
                  }}
                />
              )
            })}
            {ports.map(({ to, port }) => {
              const [x, y] = inPort(to, port)
              return <circle key={port + to} className="port in" cx={x} cy={y} r={6} />
            })}
          </svg>
        </div>
        <aside className="tools">
          <canvas ref={screen} width={300} height={169} aria-label="Result" />
          {message && <p role="alert">{message}</p>}
          {!node ? (
            <p>
              Choose a node to change it. Drag from the dot on the right of a node to the dot on the left
              of another one to connect them. Merge combines two branches.
            </p>
          ) : (
            <>
              <h3>{node.type}</h3>
              <Slider name="Amount" v={node.amount} on={(amount) => update({ amount })} />
              {!!node.keys?.length && <p>This amount is animated. Edit its keys in Effects & colour.</p>}
              {node.type === 'Merge' && (
                <div className="labRow">
                  <span>Mode</span>
                  <select
                    aria-label="Merge mode"
                    value={node.mode ?? 'Mix'}
                    onChange={(e) => update({ mode: e.target.value as Fx['mode'] })}
                  >
                    {['Mix', 'Add', 'Screen', 'Multiply', 'Lighten'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </div>
              )}
              {['Directional blur', 'RGB split'].includes(node.type) && (
                <Slider
                  name="Direction"
                  min={-180}
                  max={180}
                  step={1}
                  v={node.angle ?? 0}
                  on={(angle) => update({ angle })}
                />
              )}
              {tinted.includes(node.type) && (
                <label className="labRow">
                  <span>Colour</span>
                  <input
                    type="color"
                    value={node.colour ?? '#ff8742'}
                    onChange={(e) => update({ colour: e.target.value })}
                  />
                </label>
              )}
              <div className="labRow">
                <span>Apply to</span>
                <select
                  aria-label="Effect area"
                  value={node.mask ?? 'All'}
                  onChange={(e) => update({ mask: e.target.value as Fx['mask'] })}
                >
                  <option value="All">Whole picture</option>
                  {!c.title && <option value="Subject">Person only</option>}
                  {!c.title && <option value="Background">Background only</option>}
                  {!!c.masks?.length && <option value="Shape">Drawn mask</option>}
                </select>
              </div>
              <div className="labRow">
                <span>Sound</span>
                <select
                  aria-label="Effect sound"
                  disabled={busy}
                  value={node.react?.band ?? ''}
                  onChange={(e) =>
                    e.target.value ? void listen(e.target.value as Band) : update({ react: undefined })
                  }
                >
                  <option value="">Not connected</option>
                  {bands.options.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </div>
              {node.react && (
                <>
                  <Levels list={node.react.levels} from={c.base ?? 0} length={c.length} />
                  <Slider
                    name="Reaction"
                    min={-1}
                    v={node.react.amount}
                    on={(amount) => update({ react: { ...node.react!, amount } })}
                  />
                </>
              )}
              <button onClick={() => remove(chosen)}>Delete node</button>
            </>
          )}
        </aside>
      </div>
    </dialog>
  )
}
