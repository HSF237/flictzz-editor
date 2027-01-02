import { useState } from 'react'
import { Slider } from './knob'
import { bands, reactTargets, type Band, type React as Link } from './react'
import { measure, soundSources } from './soundLevels'
import type { Panel } from './LookPanel'
import { clipBeats, velocityHints, velocityKeys, velocityStyles, type Velocity } from './velocity'
const names: Record<Link['target'], string> = {
  scale: 'Zoom',
  x: 'Move sideways',
  y: 'Move up and down',
  rotation: 'Rotation',
  opacity: 'Opacity',
  glow: 'Glow',
  lens: 'Lens distortion',
  turbulence: 'Liquid distortion',
  shock: 'Shockwave',
  echo: 'Echo trail',
  blur: 'Motion blur',
}
export function Levels({ list, from, length }: { list: number[]; from: number; length: number }) {
  return (
    <svg className="levels" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden>
      <path
        d={
          'M0 24' +
          Array.from({ length: 120 }, (_, i) => {
            const v = list[from + Math.floor((i * length) / 120)] ?? 0
            return 'L' + i + ' ' + (24 - (v / 255) * 22).toFixed(1)
          }).join('') +
          'L120 24Z'
        }
      />
    </svg>
  )
}
export function ReactPanel({ s, c, patch, warn }: Panel) {
  const m = s.p.media.find((x) => x.id === c.media)!
  const [band, setBand] = useState<Band>('Bass'),
    [target, setTarget] = useState<Link['target']>('scale'),
    [from, setFrom] = useState(''),
    [smooth, setSmooth] = useState(0.5),
    [busy, setBusy] = useState(false)
  if (!c.title && m.kind === 'audio') return null
  const links = c.rig?.react ?? [],
    sources = soundSources(s, c),
    source = sources.some((x) => x.id === from) ? from : ''
  const set = (react: Link[]) => patch({ rig: { ...c.rig, react } })
  async function run(work: () => Promise<void>) {
    setBusy(true)
    try {
      await work()
    } catch (e) {
      warn(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="tools">
      <summary>Sound reactive</summary>
      <div className="labRow">
        <select aria-label="Sound band" value={band} onChange={(e) => setBand(e.target.value as Band)}>
          {bands.options.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <span>drives</span>
        <select
          aria-label="Reactive property"
          value={target}
          onChange={(e) => setTarget(e.target.value as Link['target'])}
        >
          {reactTargets.options.map((x) => (
            <option key={x} value={x}>
              {names[x]}
            </option>
          ))}
        </select>
      </div>
      <div className="labRow">
        <span>From</span>
        <select aria-label="Sound source" value={source} onChange={(e) => setFrom(e.target.value)}>
          <option value="">Whole mix</option>
          {sources.map((x) => (
            <option key={x.id} value={x.id}>
              {s.p.media.find((m) => m.id === x.media)?.name}
            </option>
          ))}
        </select>
      </div>
      <Slider name="Smooth" v={smooth} on={setSmooth} />
      <button
        disabled={busy || links.length >= 8}
        onClick={() =>
          run(async () =>
            set([
              ...links,
              {
                band,
                target,
                smooth,
                from: source,
                amount: target === 'opacity' ? -0.5 : 0.5,
                levels: await measure(s, c, source, band, smooth),
              },
            ]),
          )
        }
      >
        {busy ? 'Listening…' : 'Connect to sound'}
      </button>
      {links.map((r, i) => (
        <div className="fx" key={i}>
          <div className="line">
            <strong>
              {r.band} → {names[r.target]}
            </strong>
            <button
              aria-label={'Remove ' + r.band + ' to ' + names[r.target]}
              onClick={() => set(links.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
          <Levels list={r.levels} from={c.base ?? 0} length={c.length} />
          <Slider
            name="Amount"
            min={-2}
            max={2}
            v={r.amount}
            on={(amount) => set(links.map((x, j) => (j === i ? { ...x, amount } : x)))}
          />
        </div>
      ))}
      {!!links.length && (
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              const next: Link[] = []
              for (const r of links)
                next.push({
                  ...r,
                  levels: await measure(
                    s,
                    c,
                    s.p.clips.some((x) => x.id === r.from) ? r.from! : '',
                    r.band,
                    r.smooth ?? 0.5,
                  ),
                })
              set(next)
            })
          }
        >
          Listen again
        </button>
      )}
      <p>
        Moved the clip or changed the song? Use Listen again. Effects can react too, in the node editor.
      </p>
    </details>
  )
}
export function VelocityPanel({ s, c, patch, warn }: Panel) {
  const m = s.p.media.find((x) => x.id === c.media)!
  const [o, set] = useState<Velocity>({ style: 'Hit', strength: 0.6, speed: 1 }),
    [accents, setAccents] = useState<'beats' | 'hits'>('beats'),
    [moments, setMoments] = useState<number[]>(),
    [busy, setBusy] = useState('')
  if (c.title || m.kind !== 'video') return null
  const beats = clipBeats(s.p, c, accents === 'hits')
  const scan = async () => {
    setBusy('Reading movement…')
    try {
      const { scanVideo, accents: peaks } = await import('./probe')
      // Read the untouched footage, not an earlier ramp.
      const plain = {
        ...c,
        keys: {},
        base: 0,
        length: Math.min(m.frames - c.offset, Math.ceil(c.length * Math.max(1, o.speed))),
      }
      const list = peaks(
        await scanVideo(s.p, plain, new AbortController().signal, (n) =>
          setBusy('Reading movement · ' + n + '%'),
        ),
        60,
      ).map((e) => c.offset + e.frame)
      if (!list.length) throw Error('No strong movement found in this clip.')
      setMoments(list)
    } catch (e) {
      warn(e)
    } finally {
      setBusy('')
    }
  }
  return (
    <details className="tools">
      <summary>Velocity ramps</summary>
      <div className="rigGrid">
        {velocityStyles.map((style) => (
          <button key={style} aria-pressed={o.style === style} onClick={() => set({ ...o, style })}>
            {style}
          </button>
        ))}
      </div>
      <p>{velocityHints[o.style]}</p>
      <Slider name="Strength" v={o.strength} on={(strength) => set({ ...o, strength })} />
      <Slider
        name="Average speed"
        min={0.25}
        max={4}
        step={0.05}
        v={o.speed}
        on={(speed) => set({ ...o, speed })}
      />
      <div className="labRow">
        <span>Follow</span>
        <select
          aria-label="Ramp accents"
          value={accents}
          onChange={(e) => setAccents(e.target.value as typeof accents)}
        >
          <option value="beats">Every beat</option>
          <option value="hits">Strong hits only</option>
        </select>
        <span>{beats.length} in this clip</span>
      </div>
      <div className="toolrow">
        {import.meta.env.MODE === 'review' && (
          <button disabled={!!busy} onClick={scan}>
            {busy || (moments ? moments.length + ' movements found' : 'Match movement to beats')}
          </button>
        )}
        <button
          disabled={!!busy}
          onClick={() => {
            try {
              patch({ keys: { ...c.keys, source: velocityKeys(c, m.frames, beats, o, moments) } })
            } catch (e) {
              warn(e)
            }
          }}
        >
          Apply ramp
        </button>
        {!!c.keys?.source?.length && (
          <button
            onClick={() =>
              patch({
                length: Math.min(c.length, m.frames - c.offset),
                keys: { ...c.keys, source: [] },
              })
            }
          >
            Normal speed
          </button>
        )}
      </div>
      {!beats.length && (
        <p>
          No beats under this clip, so the ramp covers the whole clip. To follow music, select the song,
          open Audio &amp; beats and choose Use beats.
        </p>
      )}
      <p>For extra smooth slow motion, turn on Smooth frames in Time &amp; trails.</p>
    </details>
  )
}
