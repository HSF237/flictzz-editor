import { useState, useRef } from 'react'
import { Slider } from './knob'
import { clamp, local, type Key } from './motion'
import { type Project, type Command, type Clip } from './model'
import type { State } from './shared'
const controls = {
  volume: [0, 2, 1],
  pan: [-1, 1, 0],
  pitch: [-12, 12, 0],
  reverb: [0, 1, 0],
  bass: [-18, 18, 0],
  treble: [-18, 18, 0],
}
export function Automation({ c, s, edit }: { c: Clip; s: State; edit: (...x: Command[]) => void }) {
  const [ch, set] = useState<keyof typeof controls>('volume')
  const [min, max, base] = controls[ch]
  const offset = local(c, c.start)
  const wave = s.audio[c.media]?.wave ?? []
  const [drawing, preview] = useState<Key[]>()
  const stroke = useRef(new Map<number, Key>())
  const keys = drawing ?? c.keys?.[ch] ?? []
  const coords = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const frame = Math.round(clamp((e.clientX - box.x) / box.width, 0, 1) * (c.length - 1)) + offset
    const value = clamp(+(max - ((e.clientY - box.y) / box.height) * (max - min)).toFixed(3), min, max)
    stroke.current.set(frame, { frame, value })
    preview([...stroke.current.values()].sort((a, b) => a.frame - b.frame))
  }
  const apply = (points: Key[]) =>
    edit({ op: 'update', id: c.id, value: { keys: { ...c.keys, [ch]: points } } })
  return (
    <>
      <div className="labRow">
        <strong>Draw automation</strong>
        <select
          aria-label="Automation parameter"
          value={ch}
          onChange={(e) => set(e.target.value as keyof typeof controls)}
        >
          {Object.keys(controls).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <button onClick={() => apply([])}>Clear</button>
      </div>
      <svg
        className="automation"
        aria-label="Draw clip automation"
        viewBox="0 0 500 120"
        preserveAspectRatio="none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          stroke.current.clear()
          coords(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) coords(e)
        }}
        onPointerUp={(e) => {
          coords(e)
          apply([...stroke.current.values()].sort((a, b) => a.frame - b.frame))
          preview(undefined)
        }}
        onPointerCancel={() => preview(undefined)}
      >
        {Array.from({ length: 250 }, (_, i) => {
          const a = (wave[c.offset + Math.floor((i * c.length) / 250)] / 255) * 57 || 0
          return <path key={i} stroke="#4f6369" d={'M' + i * 2 + ' ' + (60 - a) + 'v' + a * 2} />
        })}
        <path
          stroke="#748185"
          strokeDasharray="4,4"
          d={'M0 ' + (120 * (max - base)) / (max - min) + 'h500'}
        />
        <polyline
          fill="none"
          stroke="#ff8063"
          strokeWidth="2.5"
          points={(keys.length
            ? [
                { frame: offset, value: keys[0].value },
                ...keys,
                { frame: offset + c.length - 1, value: keys.at(-1)!.value },
              ]
            : [
                { frame: offset, value: base },
                { frame: offset + c.length, value: base },
              ]
          )
            .map(
              (k) =>
                ((k.frame - offset) / Math.max(1, c.length - 1)) * 500 +
                ',' +
                ((max - k.value) / (max - min)) * 120,
            )
            .join(' ')}
        />
      </svg>
      <small>Draw across the waveform to replace this curve. Undo restores the previous curve.</small>
    </>
  )
}
export function Mixer({ p, edit }: { p: Project; edit: (...c: Command[]) => void }) {
  return (
    <div className="mixerList">
      {p.tracks.map((t) => {
        const mix = t.mix ?? { gain: 1, pan: 0, send: 0, solo: false, silent: false }
        const set = (v: Partial<typeof mix>) =>
          edit({ op: 'track', value: { ...t, mix: { ...mix, ...v } } })
        return (
          <section key={t.id}>
            <div className="labRow">
              <strong>{t.name}</strong>
              {t.muted && <small>Track hidden</small>}
              <div className="grow" />
              <button
                disabled={t.locked}
                aria-pressed={mix.solo}
                onClick={() => set({ solo: !mix.solo })}
              >
                Solo
              </button>
              <button
                disabled={t.locked}
                aria-pressed={mix.silent}
                onClick={() => set({ silent: !mix.silent })}
              >
                Mute
              </button>
            </div>
            <fieldset disabled={t.locked}>
              <Slider name="Gain" v={mix.gain} max={3} on={(gain) => set({ gain })} />
              <Slider name="Pan" v={mix.pan} min={-1} on={(pan) => set({ pan })} />
              <Slider name="Reverb send" v={mix.send} on={(send) => set({ send })} />
            </fieldset>
          </section>
        )
      })}
    </div>
  )
}
