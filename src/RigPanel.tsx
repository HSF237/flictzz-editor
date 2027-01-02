import { useState } from 'react'
import { uid, place, type Clip } from './model'
import { value, insert, clamp, local, type Channel } from './motion'
import { Slider } from './knob'
import { modes, type Mode } from './Wire'
import { styles, zoomSchema, zoomDefault, expression, type Zoom, type Rig } from './rig'
import type { Panel } from './LookPanel'
type Props = Panel & { tool: Mode; setTool: (t: Mode) => void; seek: (n: number) => void }
const kept = new Set<string>([
  ...['echo', 'trail', 'delay', 'time', 'pattern', 'flow', 'step', 'react'],
  ...['ai', 'quality', 'edge', 'feather', 'focus', 'depth', 'move', 'backdrop', 'back', 'subject'],
  'expand',
])
const saved = () => {
  try {
    return Object.fromEntries(
      Object.entries(JSON.parse(localStorage.zoomPresets ?? '{}')).map(([name, z]) => [
        name,
        zoomSchema.parse(z),
      ]),
    )
  } catch {
    return {} as Record<string, Zoom>
  }
}
export function RigPanel({ s, c, f, patch, edit, select, warn, tool, setTool, seek }: Props) {
  const [bank, store] = useState(saved),
    [name, label] = useState('My move')
  const [formula, write] = useState(c.rig?.expression?.formula ?? '22 * wiggle(t / 5)')
  const [target, channel] = useState<NonNullable<Rig['expression']>['target']>(
    c.rig?.expression?.target ?? 'x',
  )
  const p = s.p,
    r = c.rig ?? {},
    z = r.zoom ?? zoomDefault,
    m = p.media.find((x) => x.id === c.media)!
  if (!c.title && m.kind === 'audio') return null
  const update = (data: Rig) => patch({ rig: { ...r, ...data } })
  const set = (part: Partial<Zoom>) => update({ zoom: { ...z, ...part } })
  const frame = clamp(f, c.start, c.start + c.length - 1)
  function wire(t: Mode) {
    if (frame !== f) seek(frame)
    setTool(t)
    if (t === 'Mesh' && !r.grid) grid(3)
  }
  function grid(n: number) {
    update({
      grid: n,
      pins: Array.from({ length: n * n }, (_, i) => ({
        x: 0.018 + (0.964 * (i % n)) / (n - 1),
        y: 0.018 + (0.964 * Math.floor(i / n)) / (n - 1),
        r: 1.2 / n,
        u: [],
        v: [],
      })),
    })
  }
  function field(k: keyof Rig, title: string, d = 0, min = 0, max = 1, step = 0.01) {
    return (
      <Slider
        name={title}
        v={Number(r[k] ?? d)}
        min={min}
        max={max}
        step={step}
        on={(n) => update({ [k]: n })}
      />
    )
  }
  function cam(k: Channel, title: string, limit: number) {
    return (
      <Slider
        name={title}
        min={-limit}
        max={limit}
        step={1}
        v={value(c, k, frame)}
        on={(n) =>
          patch({
            keys: {
              ...c.keys,
              [k]: insert(c.keys?.[k], { frame: local(c, frame), value: n, curve: [0.33, 0, 0.67, 1] }),
            },
          })
        }
      />
    )
  }
  function controller() {
    const track = uid()
    const empty: Clip = {
      ...place(m, track, c.start, c.length),
      volume: 0,
      opacity: 0,
      rig: { controller: true },
      keys: { source: [{ frame: 0, value: 0 }] },
    }
    edit(
      { op: 'track', value: { name: 'Null controller', id: track, locked: false, muted: false } },
      { op: 'add', value: empty },
      { op: 'update', id: c.id, value: { rig: { ...r, parent: empty.id } } },
    )
    select([empty.id])
    setTool('Transform')
  }
  const hint: Record<Mode, string> = {
    Transform: 'Drag to move. Corners scale, sides stretch, white handle rotates.',
    Path: 'Move the playhead, then click in the viewer to set a position key. Adjust easing in Motion & graph.',
    Anchor: 'Click a new pivot in the viewer. Then rotate with Transform.',
    Mesh: 'Drag grid points to create warp keys. Changing grid size resets points.',
    Puppet: 'Drag a body part to set a pin, then move to another frame and drag the pin again.',
    Eraser:
      'Drag a box over a small unwanted object. Neighbouring pixels fill the area. Works best on simple backgrounds.',
    Off: '',
    'Pick subject': 'Click the person to keep, then analyse the clip in AI cutout & depth.',
    '3D axes': 'Drag X or Y to move. Drag Z vertically for depth. The overlay is a 2D guide.',
  }
  return (
    <>
      <details className="tools">
        <summary>Wireframe & camera</summary>
        <div className="rigGrid">
          {modes
            .filter((key) => key !== 'Pick subject')
            .map((key) => (
              <button key={key} aria-pressed={key === tool} onClick={() => wire(key)}>
                {key === 'Off' ? 'Hide guides' : key}
              </button>
            ))}
        </div>
        <p>{hint[tool]}</p>
        {tool === 'Mesh' && (
          <div className="toolrow">
            {[2, 3, 4, 5].map((n) => (
              <button key={n} onClick={() => grid(n)}>
                {n} × {n}
              </button>
            ))}
          </div>
        )}
        {tool === 'Puppet' && !!r.pins?.length && (
          <Slider
            name="Pin radius"
            v={r.pins[0].r}
            min={0.04}
            on={(n) => update({ pins: r.pins!.map((pin) => ({ ...pin, r: n })) })}
          />
        )}
        {!!r.pins?.length && (
          <button onClick={() => update({ pins: [], grid: undefined })}>Clear deformation</button>
        )}
        {r.erase && <button onClick={() => update({ erase: null })}>Restore erased area</button>}
        <h3>Camera keys at frame {frame}</h3>
        {cam('cameraX', 'Camera X', p.width)}
        {cam('cameraY', 'Camera Y', p.height)}
        {cam('cameraZ', 'Zoom Z', Math.floor(0.8 * Math.max(p.width, p.height)))}
        {cam('tilt', 'Tilt', 85)}
        {cam('yaw', 'Yaw', 85)}
        {cam('z', 'Layer Z', Math.max(p.width, p.height))}
        <div className="labRow">
          <span>Parent</span>
          <select
            disabled={r.controller}
            value={r.parent ?? ''}
            aria-label="Parent layer"
            onChange={(e) => update({ parent: e.target.value })}
          >
            <option value="">None</option>
            {p.clips
              .filter((x) => x.id !== c.id && !x.rig?.parent && x.rig?.controller)
              .map((x, i) => (
                <option key={x.id} value={x.id}>
                  Null {i + 1} · {x.start}
                </option>
              ))}
          </select>
        </div>
        {!r.controller && <button onClick={controller}>Create null & link</button>}
        <button
          onClick={() => {
            setTool('Off')
            patch({
              // Cutout, trails and sound links live in their own panels.
              rig: Object.fromEntries(Object.entries(r).filter(([k]) => kept.has(k))),
              keys: { ...c.keys, z: [], tilt: [], yaw: [], cameraX: [], cameraY: [], cameraZ: [] },
            })
          }}
        >
          Reset rig
        </button>
      </details>
      <details className="tools">
        <summary>Zoom & transitions</summary>
        <div className="rigGrid">
          {styles.map((style) => (
            <button aria-pressed={r.zoom?.style === style} key={style} onClick={() => set({ style })}>
              {style}
            </button>
          ))}
          <button onClick={() => update({ zoom: null })}>Remove zoom</button>
        </div>
        <div className="labRow">
          <select
            aria-label="Zoom edge"
            value={z.edge}
            onChange={(e) => set({ edge: e.target.value as Zoom['edge'] })}
          >
            <option value="In">At start</option>
            <option value="Out">At end</option>
          </select>
          <select
            aria-label="Zoom easing"
            value={z.ease}
            onChange={(e) => set({ ease: e.target.value as Zoom['ease'] })}
          >
            {['Smooth', 'Fast', 'Back', 'Linear'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        <Slider
          name="Frames"
          min={1}
          max={Math.min(240, Math.max(c.length, 2))}
          step={1}
          v={Math.min(z.frames, c.length)}
          on={(frames) => set({ frames })}
        />
        <Slider name="Strength" max={3} v={z.strength} on={(strength) => set({ strength })} />
        <Slider name="Motion blur" v={z.blur} on={(blur) => set({ blur })} />
        <Slider name="Twist" min={-180} max={180} step={1} v={z.turn} on={(turn) => set({ turn })} />
        <Slider name="Distort" min={-1} v={z.warp} on={(warp) => set({ warp })} />
        <div className="toolrow">
          <input
            aria-label="Transition name"
            type="text"
            value={name}
            maxLength={60}
            onChange={(e) => label(e.target.value)}
          />
          <button
            disabled={!name.trim() || !r.zoom}
            onClick={() => {
              try {
                const next = { ...bank, [name.trim()]: z }
                localStorage.zoomPresets = JSON.stringify(next)
                store(next)
              } catch (e) {
                warn(e)
              }
            }}
          >
            Save move
          </button>
        </div>
        <div className="toolrow">
          {Object.entries(bank).map(([k, v]) => (
            <button key={k} onClick={() => set(v)}>
              {k}
            </button>
          ))}
        </div>
        <p>
          Use the same move at the end of one clip and the start of the next. Dolly and Parallax here use
          lens distortion. Real depth parallax is in AI cutout & depth.
        </p>
      </details>
      <details className="tools">
        <summary>Shake, particles & light</summary>
        <div className="labRow">
          Shake
          <select
            aria-label="Shake type"
            value={r.shake ?? 'Off'}
            onChange={(e) => update({ shake: e.target.value as Rig['shake'] })}
          >
            {['Off', 'Handheld', 'Recoil', 'Explosion', 'Impact'].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </div>
        {r.shake && r.shake !== 'Off' && (
          <>
            {field('amplitude', 'Amplitude', 0.35)}
            {field('frequency', 'Speed', 1, 0.1, 4)}
          </>
        )}
        <div className="labRow">
          Particles
          <select
            aria-label="Particles"
            value={r.particles ?? 'Off'}
            onChange={(e) => update({ particles: e.target.value as Rig['particles'] })}
          >
            {['Off', 'Sparks', 'Dust', 'Smoke', 'Snow', 'Rain', 'Shards'].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </div>
        {r.particles && r.particles !== 'Off' && field('density', 'Density', 0.5)}
        {field('lens', 'Lens', 0, -1)}
        {field('turbulence', 'Turbulence')}
        {field('shock', 'Shockwave')}
        {field('glow', 'Glow gain')}
        {field('threshold', 'Threshold', 0.65)}
        {field('radius', 'Radius', 0.4)}
        <label>
          Glow tint{' '}
          <input
            type="color"
            value={r.colour ?? '#ffffff'}
            onChange={(e) => update({ colour: e.target.value })}
          />
        </label>
        <h3>Motion expression</h3>
        <select
          aria-label="Expression target"
          value={target}
          onChange={(e) => channel(e.target.value as typeof target)}
        >
          {['x', 'y', 'rotation', 'scale', 'opacity'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <input
          style={{ width: '100%' }}
          type="text"
          aria-label="Expression"
          value={formula}
          maxLength={120}
          onChange={(e) => write(e.target.value)}
        />
        <p>
          Added to the channel value. t is the local frame. Use sin, cos, abs, wiggle, sqrt or spring.
        </p>
        <div className="toolrow">
          <button
            onClick={() => {
              try {
                expression(formula, 0)
                update({ expression: { target, formula } })
              } catch (e) {
                warn(e)
              }
            }}
          >
            Apply expression
          </button>
          <button onClick={() => update({ expression: null })}>Clear</button>
        </div>
      </details>
    </>
  )
}
