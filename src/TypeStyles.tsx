import { useEffect } from 'react'
import { collection } from './collection'
import type { Title } from './look'
const choices: [string, string, Title['animation'], string, string, number, number][] = [
  ['Impact', 'Anton', 'Crash zoom', '#fff9e6', '#16111a', 4, -0.12],
  ['Circuit', 'Orbitron', 'Tracking', '#dcfbff', '#001320', 1, 0],
  ['Ink', 'Permanent Marker', 'Whip', '#ff4a24', '#2c0603', 2, -0.14],
  ['Stencil', 'Black Ops One', 'Flicker', '#efe2b7', '#0d1516', 0, 0],
  ['Cinema', 'Playfair Display', 'Focus', '#ffdfad', '#391e16', 0, 0],
  ['Punch', 'Archivo Black', 'Elastic', '#fcfbff', '#f04d22', 9, -0.15],
  ['Wave', 'Unbounded', 'Wave', '#ffe456', '#2b1216', 3, 0],
  ['Rush', 'Barlow Condensed', 'Slide down', '#ffffff', '#242934', 4, -0.18],
]
let registered = false
export function registerFonts() {
  if (registered) return
  registered = true
  for (const [font, data] of Object.entries(collection)) {
    const face = new FontFace(
      font,
      Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0)),
    )
    document.fonts.add(face)
    void face.load()
  }
}
export function TypeStyles({ change }: { change: (x: Partial<Title>) => void }) {
  useEffect(registerFonts, [])
  return (
    <details className="tools">
      <summary>Type styles</summary>
      <div className="typeStyles">
        {choices.map(([name, font, animation, fill, stroke, depth, slant]) => (
          <button
            key={name}
            style={{ fontFamily: font, color: fill }}
            onClick={() =>
              change({
                font,
                fontData: undefined,
                animation,
                fill,
                stroke,
                depth,
                slant,
                animate: 'Character',
                interval: 2,
                duration: 14,
                width: depth ? 2 : 0,
                second: undefined,
                tracking: 0,
                path: 0,
                glow: font === 'Orbitron' ? 0.35 : 0,
                texture: 0,
                bevel: 0,
              })
            }
          >
            {name}
          </button>
        ))}
      </div>
    </details>
  )
}
