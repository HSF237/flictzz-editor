import { registerFonts } from './TypeStyles'
import { useEffect, useState } from 'react'
import { duration, fps, type Clip, type Project, type Command } from './model'
import { titles, fonts } from './look'

type Kit = NonNullable<Project['kit']>
const defaults: Kit = {
  signature: 'FLICTZZ',
  outro: 'WATCH NEXT',
  font: 'Anton',
  ink: '#ffffff',
  accent: '#ff674e',
}
const corners = ['Upper left', 'Upper right', 'Lower left', 'Lower right']
function suggest(canvas: HTMLCanvasElement) {
  const mini = document.createElement('canvas')
  mini.width = 100
  mini.height = 60
  const g = mini.getContext('2d')!
  g.drawImage(canvas, 0, 0, 100, 60)
  const points = corners.map((_, i) => {
    const data = g.getImageData(i % 2 ? 73 : 4, i > 1 ? 46 : 4, 23, 10).data
    let sum = 0,
      squares = 0
    for (let j = 0; j < data.length; j += 4) {
      const y = data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114
      sum += y
      squares += y * y
    }
    const mean = sum / 230
    return Math.sqrt(Math.abs(squares / 230 - mean * mean)) + 0.1 * mean
  })
  return points.indexOf(Math.min(...points))
}
export function BrandPanel({
  p,
  c,
  edit,
  canvas,
  select,
}: {
  p: Project
  c?: Clip
  edit: (...commands: Command[]) => void
  canvas: HTMLCanvasElement | null
  select: (ids: string[]) => void
}) {
  const [corner, setCorner] = useState(3)
  const original = JSON.stringify(p.kit ?? defaults)
  const [kit, setKit] = useState<Kit>(p.kit ?? defaults)
  useEffect(() => setKit(JSON.parse(original)), [original])
  const valid = !!kit.signature.trim() && !!kit.outro.trim()
  const modified = original !== JSON.stringify(kit)
  const save = (patch: Partial<Kit>) => setKit((prev) => ({ ...prev, ...patch }))
  const kitEdit: Command = { op: 'kit', value: kit }
  const logo = p.media.find((m) => m.id === kit.logo && m.kind === 'image')
  function apply(kind: 'mark' | 'card' | 'logo') {
    if (!c) return
    const card = kind === 'card'
    const start = card ? duration(p) : c.start
    const text = card ? kit.signature + '\n' + kit.outro : kit.signature
    const w = p.width,
      h = p.height
    const size = Math.max(4, Math.round(Math.min(w, h) * (card ? 0.105 : 0.036)))
    const actions = titles(
      c,
      [{ start, end: card ? start + Math.round(2 * fps(p.rate)) : start + c.length, text }],
      {
        font: kit.font,
        fill: kit.ink,
        second: card ? kit.accent : undefined,
        stroke: '#111111',
        shadow: 0.5,
        size,
        animate: card ? 'Line' : 'None',
        animation: 'Overshoot',
        interval: 5,
      },
    )
    const track = actions[0],
      add = actions[1]
    if (track.op !== 'track' || add.op !== 'add') return
    track.value.name = card ? 'End card' : 'Watermark'
    const v = add.value
    if (!card) {
      let sw = Math.min(0.35 * w, kit.signature.length * size * 0.72),
        sh = size * 1.4
      if (kind === 'logo' && logo) {
        delete v.title
        v.media = logo.id
        const k = Math.min((0.19 * w) / logo.width, (0.11 * h) / logo.height)
        v.scale = k / Math.min(w / logo.width, h / logo.height)
        sw = logo.width * k
        sh = logo.height * k
      } else v.scale = Math.max(0.01, Math.min(1, sw / (kit.signature.length * size * 0.72)))
      v.x = Math.round((0.43 * w - sw / 2) * (corner % 2 ? 1 : -1))
      v.y = Math.round((0.43 * h - sh / 2) * (corner > 1 ? 1 : -1))
      v.opacity = 0.68
    }
    if (modified) actions.unshift(kitEdit)
    edit(...actions)
    select([v.id])
  }
  return (
    <details
      className="tools kit"
      onToggle={(e) => {
        if (e.currentTarget.open) registerFonts()
      }}
    >
      <summary>Brand kit</summary>
      <div className="brandcard" style={{ color: kit.ink, borderColor: kit.accent }}>
        <b style={{ fontFamily: kit.font }}>{kit.signature}</b>
        <small style={{ color: kit.accent }}>{kit.outro}</small>
      </div>
      {(['signature', 'outro'] as const).map((k) => (
        <label key={k} className="stack">
          {k === 'signature' ? 'Signature' : 'End card'}
          <input
            aria-label={k === 'signature' ? 'Signature' : 'End card text'}
            maxLength={32}
            value={kit[k]}
            onChange={(e) => save({ [k]: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </label>
      ))}
      <div className="toolrow">
        <select
          aria-label="Brand font"
          value={kit.font}
          onChange={(e) => save({ font: e.target.value })}
        >
          {fonts.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {(['ink', 'accent'] as const).map((k) => (
          <input
            key={k}
            type="color"
            aria-label={'Brand ' + k}
            value={kit[k]}
            onChange={(e) => save({ [k]: e.target.value })}
          />
        ))}
      </div>
      <label className="stack">
        Logo from media
        <select value={kit.logo ?? ''} onChange={(e) => save({ logo: e.target.value || undefined })}>
          <option value="">Choose an image</option>
          {p.media
            .filter((m) => m.kind === 'image')
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </select>
      </label>
      <button disabled={!valid || !modified} onClick={() => edit(kitEdit)}>
        Save kit
      </button>
      <div className="toolrow">
        <select
          aria-label="Watermark corner"
          value={corner}
          onChange={(e) => setCorner(+e.target.value)}
        >
          {corners.map((x, i) => (
            <option key={x} value={i}>
              {x}
            </option>
          ))}
        </select>
        <button disabled={!canvas || !c} onClick={() => setCorner(suggest(canvas!))}>
          Suggest corner
        </button>
      </div>
      {c ? (
        <div className="toolrow">
          <button disabled={!valid} onClick={() => apply('mark')}>
            Add signature
          </button>
          <button disabled={!logo || !valid} onClick={() => apply('logo')}>
            Add logo
          </button>
          <button disabled={!valid} onClick={() => apply('card')}>
            Append end card
          </button>
        </div>
      ) : (
        <p>Select a clip to place your brand.</p>
      )}
    </details>
  )
}
