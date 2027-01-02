import { useState } from 'react'
import { Slider } from './knob'
import type { Rig } from './rig'
import type { Panel } from './LookPanel'
export function TimePanel({ s, c, patch, warn }: Panel) {
  const m = s.p.media.find((x) => x.id === c.media)!,
    r = c.rig ?? {},
    video = !c.title && m.kind === 'video'
  const [busy, setBusy] = useState(false)
  if (!c.title && m.kind === 'audio') return null
  const update = (data: Rig, more = {}) => patch({ rig: { ...r, ...data }, ...more })
  async function withStep(then: (step: number) => void) {
    setBusy(true)
    try {
      then(window.studio.imageStep ? await window.studio.imageStep(m.id) : 1)
    } catch (e) {
      warn(e)
    } finally {
      setBusy(false)
    }
  }
  const review = import.meta.env.MODE === 'review'
  return (
    <details className="tools">
      <summary>Time &amp; trails</summary>
      <h3>Echo trail</h3>
      <div className="labRow">
        <select
          aria-label="Echo style"
          value={r.trail ?? 'Trail'}
          onChange={(e) => update({ trail: e.target.value as Rig['trail'] })}
        >
          <option value="Trail">Light trail</option>
          <option value="Ghost">Ghost</option>
        </select>
      </div>
      <Slider name="Echo" v={r.echo ?? 0} on={(echo) => update({ echo })} />
      <Slider
        name="Spacing"
        min={1}
        max={30}
        step={1}
        v={r.delay ?? 3}
        on={(delay) => update({ delay })}
      />
      <p>
        {video
          ? 'Repeats earlier frames. If the layer moves, its path leaves copies too.'
          : 'Leaves copies along the path of this layer. Animate its position, zoom or rotation first.'}
      </p>
      {video && (
        <>
          <h3>Time displacement</h3>
          <div className="labRow">
            <select
              aria-label="Displacement pattern"
              value={r.pattern ?? 'Rows'}
              onChange={(e) => update({ pattern: e.target.value as Rig['pattern'] })}
            >
              <option value="Rows">Top to bottom</option>
              <option value="Columns">Left to right</option>
              <option value="Radial">Centre outwards</option>
              <option value="Bright">Bright areas</option>
            </select>
          </div>
          <Slider name="Displace" v={r.time ?? 0} on={(time) => update({ time })} />
          <p>Parts of the picture run late. Spacing sets how late.</p>
          <h3>Optical flow</h3>
          <Slider
            name="Real motion blur"
            v={r.flow ?? 0}
            on={(flow) => (flow ? withStep((step) => update({ flow, step })) : update({ flow }))}
          />
          {review && (
            <button
              disabled={busy}
              aria-pressed={!!c.smooth}
              onClick={() =>
                c.smooth
                  ? patch({ smooth: false })
                  : withStep((step) => update({ step }, { smooth: true }))
              }
            >
              {busy ? 'Reading frame rate…' : c.smooth ? 'Smooth frames on' : 'Smooth frames'}
            </button>
          )}
          <p>
            {review
              ? 'Smooth frames draws the missing frames for slow motion and for 30 fps footage in a 60 fps project. You see it when paused and in the export, not during playback.'
              : 'Blurs along real movement in the footage. Slow motion frames are in Motion & graph.'}
          </p>
        </>
      )}
    </details>
  )
}
