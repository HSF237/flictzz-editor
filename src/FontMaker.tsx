import { useState, useEffect, useRef } from 'react'
import { Font, Glyph, Path } from 'opentype.js'
import type { Title } from './look'
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?.-'
const starter = [
  '0e11111f111111',
  '1e11111e11111e',
  '0f10101010100f',
  '1e11111111111e',
  '1f10101e10101f',
  '1f10101e101010',
  '0f10101711110f',
  '1111111f111111',
  '1f04040404041f',
  '0702020212120c',
  '11121418141211',
  '1010101010101f',
  '111b1515111111',
  '11191513111111',
  '0e11111111110e',
  '1e11111e101010',
  '0e11111115120d',
  '1e11111e141211',
  '0f10100e01011e',
  '1f040404040404',
  '1111111111110e',
  '11111111110a04',
  '11111115151b11',
  '11110a040a1111',
  '11110a04040404',
  '1f01020408101f',
  '0e11131519110e',
  '040c040404040e',
  '0e11010204081f',
  '1e01010601011e',
  '02060a121f0202',
  '1f10101e01011e',
  '0e10101e11110e',
  '1f010204040404',
  '0e11110e11110e',
  '0e11110f01010e',
  '04040404040004',
  '0e110102040004',
  '00000000000c0c',
  '0000001f000000',
]
function design() {
  return {
    name: 'Flictzz Block',
    slant: 14,
    gap: 7,
    corner: 12,
    spacing: 70,
    rows: starter.map((str) => str.match(/../g)!.map((s) => parseInt(s, 16))),
  }
}
type Design = ReturnType<typeof design>
function make(d: Design) {
  const glyphs = [
    new Glyph({ name: '.notdef', advanceWidth: 600, path: new Path() }),
    new Glyph({ name: 'space', unicode: 32, advanceWidth: 340, path: new Path() }),
  ]
  for (const char of alphabet + 'abcdefghijklmnopqrstuvwxyz') {
    const path = new Path(),
      code = char.charCodeAt(0),
      r = d.corner,
      w = 100 - d.gap
    d.rows[alphabet.indexOf(char.toUpperCase())].forEach((row, i) => {
      for (let j = 0; j < 5; j++)
        if (row & (16 >> j)) {
          const x = j * 100 + 20,
            y = (6 - i) * 100
          ;[
            [0, r],
            [0, w - r],
            [r, w],
            [w - r, w],
            [w, w - r],
            [w, r],
            [w - r, 0],
            [r, 0],
          ].forEach(([a, b], k) => {
            const px = x + a + ((y + b) * d.slant) / 100
            if (!k) path.moveTo(px, y + b)
            else path.lineTo(px, y + b)
          })
          path.close()
        }
    })
    glyphs.push(
      new Glyph({
        name: 'uni' + code.toString(16).padStart(4, '0'),
        unicode: code,
        advanceWidth: 500 + d.spacing,
        path,
      }),
    )
  }
  return new Font({
    familyName: d.name || 'My Font',
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 850,
    descender: -150,
    glyphs,
  }).toArrayBuffer()
}
export function FontMaker({
  apply,
  text,
  warn,
}: {
  apply: (v: Partial<Title>) => void
  text: string
  warn: (e: unknown) => void
}) {
  const [d, set] = useState<Design>(() => JSON.parse(localStorage.flzGlyphs || 'null') ?? design()),
    [idx, select] = useState(0),
    [undo, back] = useState<Design[]>([]),
    view = useRef<HTMLCanvasElement>(null),
    ink = useRef(false)
  function commit(v: Partial<Design>) {
    back((a) => [...a.slice(-48), d])
    set({ ...d, ...v })
  }
  function draw(i: number, j: number, on: boolean) {
    set((prev) => {
      const rows = structuredClone(prev.rows)
      if (on) rows[idx][i] |= 16 >> j
      else rows[idx][i] &= ~(16 >> j)
      return { ...prev, rows }
    })
  }
  useEffect(() => {
    localStorage.flzGlyphs = JSON.stringify(d)
    const canvas = view.current!,
      g = canvas.getContext('2d')!
    let live = true
    const timeout = setTimeout(async () => {
      try {
        const face = await new FontFace('CustomProof', make(d)).load()
        if (!live) return
        document.fonts.add(face)
        g.clearRect(0, 0, canvas.width, canvas.height)
        g.font = '84px CustomProof'
        g.fillStyle = '#ff795b'
        g.fillText(text.slice(0, 16), 8, 92, canvas.width - 16)
        document.fonts.delete(face)
      } catch (e) {
        warn(e)
      }
    }, 80)
    return () => {
      live = false
      clearTimeout(timeout)
    }
  }, [d, text])
  async function finish(download: boolean) {
    try {
      const data = make(d)
      await new FontFace('Check', data).load()
      if (download) {
        const a = document.createElement('a')
        a.download = d.name + '.otf'
        a.href = URL.createObjectURL(new Blob([data], { type: 'font/otf' }))
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10000)
      } else {
        const reader = new FileReader()
        reader.onload = () => apply({ font: d.name, fontData: String(reader.result).split(',')[1] })
        reader.readAsDataURL(new Blob([data]))
      }
    } catch (e) {
      warn(e)
    }
  }
  return (
    <details className="tools creator">
      <summary>Font studio</summary>
      <input
        aria-label="Typeface name"
        value={d.name}
        onChange={(e) => commit({ name: e.target.value.replace(/[^a-zA-Z0-9 -]/g, '').slice(0, 42) })}
      />
      <canvas ref={view} width={600} height={122} className="graph" />
      <div className="alphabet">
        {Array.from(alphabet).map((c, i) => (
          <button key={c} aria-pressed={i === idx} onClick={() => select(i)}>
            {c}
          </button>
        ))}
      </div>
      <div className="pixelGrid">
        {d.rows[idx].map((n, i) =>
          Array.from({ length: 5 }, (_, j) => (
            <button
              aria-label={'Row ' + (i + 1) + ' column ' + (j + 1)}
              key={i * 5 + j}
              aria-pressed={!!(n & (16 >> j))}
              onPointerDown={(e) => {
                e.preventDefault()
                ink.current = !(n & (16 >> j))
                back((a) => [...a.slice(-48), d])
                draw(i, j, ink.current)
              }}
              onPointerEnter={(e) => {
                if (e.buttons === 1) draw(i, j, ink.current)
              }}
              onClick={(e) => {
                if (!e.detail) draw(i, j, !(n & (16 >> j)))
              }}
            />
          )),
        )}
      </div>
      <div className="toolrow">
        <button
          disabled={!undo.length}
          onClick={() => {
            set(undo.at(-1)!)
            back(undo.slice(0, -1))
          }}
        >
          Undo stroke
        </button>
        <button
          onClick={() => commit({ rows: d.rows.map((r, i) => (idx === i ? design().rows[i] : r)) })}
        >
          Reset letter
        </button>
      </div>
      {(['slant', 'gap', 'corner', 'spacing'] as const).map((k, i) => (
        <label className="line" key={k}>
          {k}
          <input
            type="range"
            min={0}
            max={[40, 45, 27, 250][i]}
            value={d[k]}
            onChange={(e) => commit({ [k]: +e.target.value })}
          />
          {d[k]}
        </label>
      ))}
      <div className="toolrow">
        <button disabled={!d.name.trim()} onClick={() => finish(false)}>
          Use typeface
        </button>
        <button disabled={!d.name.trim()} onClick={() => finish(true)}>
          Export OTF
        </button>
      </div>
      <p>
        Draw capitals, digits and punctuation. Lowercase uses the same letter shapes. Your draft stays on
        this device.
      </p>
    </details>
  )
}
