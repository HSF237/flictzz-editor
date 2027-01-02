import { Slider } from './knob'
import { FontMaker } from './FontMaker'
import { animations } from './look'
import { useState, useRef } from 'react'
import {
  dropFx,
  isGraph,
  wireFx,
  fonts,
  kinds,
  blends,
  transitions,
  parseCube,
  titles,
  type Title,
} from './look'
import { insert, local, interpolate, snapFrame } from './motion'
import type { Clip, Command } from './model'
import type { State, Request } from './shared'
import { Field } from './field'
const looks: Record<string, NonNullable<Clip['effects']>> = {
  'Punchy colour': [
    { type: 'Exposure', amount: 0.54 },
    { type: 'Saturation', amount: 0.69 },
  ],
  'Black & white': [
    { type: 'Saturation', amount: 0 },
    { type: 'Curves', amount: 0.45 },
  ],
  'Warm film': [
    { type: 'Tint', amount: 0.13, colour: '#ff9e36' },
    { type: 'Film grain', amount: 0.1 },
  ],
  'VHS tape': [
    { type: 'VHS', amount: 0.22 },
    { type: 'Colour fringe', amount: 0.11 },
  ],
}
export type Panel = {
  nodes?: () => void
  part?: 'text' | 'effects'
  s: State
  c: Clip
  f: number
  patch: (x: Partial<Clip>) => void
  edit: (...x: Command[]) => void
  call: (x: Request) => void
  warn: (e: unknown) => void
  select: (x: string[]) => void
  snap: boolean
}
export function LookPanel({ s, c, f, patch, edit, call, warn, select, snap, nodes, part }: Panel) {
  const [name, setName] = useState(''),
    [effect, choose] = useState<(typeof kinds.options)[number]>('Glow'),
    scope = useRef<HTMLCanvasElement>(null)
  // In a wired graph, new effects continue from the current output.
  const append = (items: NonNullable<Clip['effects']>) => {
    if (!isGraph(fx)) return patch({ effects: [...fx, ...items] })
    const list = wireFx(fx),
      from = list.findIndex((x) => x.out)
    patch({
      effects: [
        ...list.map((x) => ({ ...x, out: undefined })),
        ...items.map((x, i) => ({
          ...x,
          in: i ? list.length + i - 1 : from,
          out: i === items.length - 1 || undefined,
        })),
      ],
    })
  }
  const t = c.title,
    media = s.p.media.find((m) => m.id === c.media)!,
    fx = c.effects ?? [],
    change = (x: Partial<Title>) => patch({ title: { ...t!, ...x } })
  const job = [...s.jobs]
    .reverse()
    .find((j) => j.status === 'done' && j.name === 'transcribe · ' + media.name)
  const desktop = import.meta.env.MODE !== 'review'
  const ranges: Partial<Record<keyof Title, [string, number, number, number]>> = {
    width: ['Outline', 0, 60, 1],
    glow: ['Glow', 0, 1, 0.01],
    shadow: ['Shadow', 0, 1, 0.01],
    depth: ['3D depth', 0, 50, 1],
    bevel: ['Shine', 0, 1, 0.01],
    texture: ['Scan lines', 0, 1, 0.01],
    path: ['Curve', -1, 1, 0.01],
    interval: ['Letter delay', 1, 30, 1],
    duration: ['Length', 1, 120, 1],
    tracking: ['Spacing', -50, 180, 1],
    slant: ['Slant', -1, 1, 0.01],
  }
  const field = (k: keyof Title) => {
    const [name, min, max, step] = ranges[k]!
    return (
      <Slider
        key={k}
        name={name}
        min={min}
        max={max}
        step={step}
        v={Number(t?.[k])}
        on={(v) => change({ [k]: v })}
      />
    )
  }
  const colour = (k: 'fill' | 'second' | 'stroke') => (
    <label key={k} className="colourPick">
      {{ fill: 'Colour', second: 'Lower half', stroke: 'Outline' }[k]}
      <input
        aria-label={{ fill: 'Colour', second: 'Lower half colour', stroke: 'Outline colour' }[k]}
        type="color"
        value={t?.[k] ?? '#ff6633'}
        onChange={(e) => change({ [k]: e.target.value })}
      />
    </label>
  )
  function add() {
    const start = Math.max(c.start, Math.min(f, c.start + c.length - 1)),
      actions = titles(c, [{ start, end: c.start + c.length, text: 'FLICTZZ' }], {
        size: Math.round(s.p.width / 9),
      })
    const last = actions[1]
    edit(...actions)
    if (last.op === 'add') select([last.value.id])
  }
  return (
    <>
      <details className="tools" hidden={part !== 'text'} open={!!t || undefined}>
        <summary>{t ? 'Text' : 'Captions'}</summary>
        {!t && <button onClick={add}>Add title layer</button>}
        {t && (
          <>
            <textarea
              aria-label="Title text"
              key={t.text}
              defaultValue={t.text}
              onBlur={(e) => {
                if (e.target.value !== t.text) change({ text: e.target.value })
              }}
            />
            <div className="toolrow">
              <select
                aria-label="Font"
                value={t.font}
                onChange={(e) => change({ font: e.target.value, fontData: undefined })}
              >
                {[...new Set([...fonts, t.font])].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <label className="file">
                Import font
                <input
                  hidden
                  type="file"
                  accept=".otf,.ttf,.woff,.woff2"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    try {
                      const data = await file.arrayBuffer()
                      await new FontFace('CheckFont', data).load()
                      const reader = new FileReader()
                      reader.onload = () =>
                        change({
                          font: file.name.replace(/[^a-zA-Z0-9]/g, ' ').slice(0, 70),
                          fontData: String(reader.result).split(',')[1],
                        })
                      reader.readAsDataURL(file)
                    } catch {
                      warn('Choose a valid OpenType or web font.')
                    }
                  }}
                />
              </label>
            </div>
            <div className="toolrow">
              {colour('fill')}
              {colour('second')}
              {colour('stroke')}
              {t.second && <button onClick={() => change({ second: undefined })}>Solid</button>}
            </div>
            <Field
              name="Size"
              unit="px"
              value={t.size}
              reset={100}
              change={(size) => change({ size: Math.max(4, Math.min(1500, size)) })}
            />
            {(['width', 'tracking', 'slant', 'path'] as const).map(field)}
            <h3>Finish</h3>
            {(['glow', 'shadow', 'depth', 'bevel', 'texture'] as const).map(field)}
            <h3>Animation</h3>
            <select
              aria-label="Animate text"
              value={t.animate}
              onChange={(e) => change({ animate: e.target.value as Title['animate'] })}
            >
              {['None', 'Character', 'Word', 'Line'].map((x) => (
                <option key={x} value={x}>
                  {
                    {
                      None: 'No animation',
                      Character: 'Letter by letter',
                      Word: 'Word by word',
                      Line: 'Line by line',
                    }[x]
                  }
                </option>
              ))}
            </select>
            {t.animate !== 'None' && field('interval')}
            <select
              aria-label="Text motion"
              value={t.animation}
              onChange={(e) =>
                change({
                  animation: e.target.value as Title['animation'],
                  animate: t.animate === 'None' ? 'Character' : t.animate,
                })
              }
            >
              {animations.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            {field('duration')}
            <FontMaker apply={change} text={t.text} warn={warn} />
          </>
        )}
        {desktop && media.audio && !t && (
          <div className="toolrow">
            <button onClick={() => call({ type: 'model' })}>
              {s.ai?.model || 'Choose Whisper model'}
            </button>
            {s.ai?.model && (
              <button onClick={() => call({ type: 'speech', id: media.id })}>Transcribe words</button>
            )}
            {job && (
              <button
                onClick={() =>
                  call({ type: 'applyCaptions', job: job.id, id: c.id, revision: s.revision })
                }
              >
                Place captions
              </button>
            )}
          </div>
        )}
      </details>
      {part === 'effects' && (t || media.kind !== 'audio') && (
        <details className="tools" open>
          <summary>Effects &amp; colour</summary>
          <div className="toolrow">
            {Object.entries(looks).map(([name, items]) => (
              <button
                title="Append preset to effect stack"
                key={name}
                disabled={fx.length + items.length > 32}
                onClick={() => append(items)}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="toolrow">
            <select
              aria-label="Effect"
              value={effect}
              onChange={(e) => choose(e.target.value as typeof effect)}
            >
              {kinds.options
                .filter((x) => x !== 'Merge')
                .filter((x) => x !== 'Echo' || (desktop && !t && media.kind === 'video'))
                .map((x) => (
                  <option key={x}>{x}</option>
                ))}
            </select>
            <button onClick={() => append([{ type: effect, amount: 0.65 }])}>Add effect</button>
            {nodes && <button onClick={nodes}>Node editor</button>}
          </div>
          {fx.map((v, i) => {
            const update = (data: Partial<typeof v>) =>
              patch({ effects: fx.map((q, j) => (j === i ? { ...q, ...data } : q)) })
            const time = Math.max(0, local(c, snap ? snapFrame(f, s.p.grid) : f)),
              amount = interpolate(v.keys, time, v.amount)
            return (
              <div className="fx" key={i}>
                <Field
                  name={v.type}
                  value={amount}
                  reset={0.5}
                  change={(x) =>
                    update(
                      v.keys?.length
                        ? { keys: insert(v.keys, { frame: time, value: x }) }
                        : { amount: x },
                    )
                  }
                />
                <div className="toolrow">
                  <button
                    onClick={() => update({ keys: insert(v.keys, { frame: time, value: amount }) })}
                  >
                    Key {time}f
                  </button>
                  {v.keys?.length && (
                    <button onClick={() => update({ keys: undefined })}>Clear keys</button>
                  )}
                  {!!i && !isGraph(fx) && (
                    <button
                      onClick={() => {
                        const effects = fx.slice()
                        effects.splice(i, 1)
                        effects.splice(i - 1, 0, v)
                        patch({ effects })
                      }}
                    >
                      Move up
                    </button>
                  )}
                  <button onClick={() => patch({ effects: dropFx(fx, i) })}>Remove</button>
                  {[
                    'Tint',
                    'Midtones',
                    'Highlights',
                    'Shadows',
                    'Light leak',
                    'Lens flare',
                    'Outline',
                    'Drop shadow',
                  ].includes(v.type) && (
                    <input
                      aria-label="Colour"
                      type="color"
                      value={v.colour ?? '#ff8742'}
                      onChange={(e) => update({ colour: e.target.value })}
                    />
                  )}
                </div>
                {['Directional blur', 'RGB split'].includes(v.type) && (
                  <Field
                    name="Direction"
                    value={v.angle ?? 0}
                    change={(angle) => update({ angle })}
                    reset={0}
                  />
                )}
              </div>
            )
          })}
          <div className="toolrow">
            <input placeholder="Stack name" value={name} onChange={(e) => setName(e.target.value)} />
            <button
              disabled={!fx.length || !name}
              onClick={() => edit({ op: 'preset', value: { name, effects: fx } })}
            >
              Save stack
            </button>
          </div>
          <div className="toolrow">
            {s.p.presets?.map((v) => (
              <button key={v.name} onClick={() => patch({ effects: v.effects })}>
                {v.name}
              </button>
            ))}
          </div>
          <label className="stack">
            Blend
            <select
              aria-label="Blend"
              value={c.blend ?? 'Normal'}
              onChange={(e) => patch({ blend: e.target.value as Clip['blend'] })}
            >
              {blends.options.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="stack">
            Transition
            <select
              aria-label="Transition"
              value={c.transition?.type ?? ''}
              onChange={(e) =>
                patch({
                  transition: e.target.value
                    ? {
                        type: e.target.value as (typeof transitions.options)[number],
                        frames: 12,
                        edge: 'In',
                      }
                    : null,
                })
              }
            >
              <option value="">None</option>
              {transitions.options.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {c.transition && (
            <>
              <Field
                name="Frames"
                value={c.transition.frames}
                reset={12}
                change={(frames) => patch({ transition: { ...c.transition!, frames } })}
              />
              <button
                onClick={() =>
                  patch({
                    transition: { ...c.transition!, edge: c.transition?.edge === 'In' ? 'Out' : 'In' },
                  })
                }
              >
                At clip {c.transition.edge.toLowerCase()}
              </button>
            </>
          )}
          <div className="toolrow">
            <label className="file">
              Import .cube
              <input
                type="file"
                hidden
                accept=".cube"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (file)
                    try {
                      patch({ lut: parseCube(await file.text()) })
                    } catch {
                      warn('Choose a normalized 3D .cube LUT up to 65³.')
                    }
                }}
              />
            </label>
            {c.lut && <button onClick={() => patch({ lut: null })}>Clear LUT</button>}
          </div>
          {desktop && !t && (
            <div className="toolrow">
              <select
                aria-label="Colour match"
                value=""
                onChange={(e) =>
                  call({ type: 'match', id: c.id, target: e.target.value, revision: s.revision })
                }
              >
                <option value="" disabled>
                  Match colour to…
                </option>
                {s.p.clips
                  .filter(
                    (x) =>
                      x !== c &&
                      !x.title &&
                      s.p.media.some((m) => m.id === x.media && m.kind !== 'audio'),
                  )
                  .map((x) => (
                    <option value={x.id} key={x.id}>
                      {s.p.media.find((m) => m.id === x.media)?.name} · {x.start}f
                    </option>
                  ))}
              </select>
              {c.balance && <button onClick={() => patch({ balance: undefined })}>Reset</button>}
            </div>
          )}
          <button
            onClick={() => {
              const g = scope.current!.getContext('2d')!,
                pixels = document.querySelector<HTMLCanvasElement>('.screen canvas')!
              g.drawImage(pixels, 0, 0, 256, 100)
              const data = g.getImageData(0, 0, 256, 100).data
              g.fillStyle = '#0c0c10'
              g.fillRect(0, 0, 256, 100)
              for (let j = 0; j < 3; j++) {
                const bins = new Uint32Array(256)
                for (let i = j; i < data.length; i += 4) bins[data[i]]++
                g.fillStyle = ['#ff635f99', '#40f69599', '#499aff99'][j]
                for (let i = 0; i < 256; i++) g.fillRect(i, 100, 1, -Math.log2(bins[i] + 1) * 7)
              }
            }}
          >
            Sample RGB histogram
          </button>
          <canvas ref={scope} width={256} height={100} className="graph" />
        </details>
      )}
    </>
  )
}
