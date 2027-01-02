import { collection } from './collection'
import type { Title } from './look'
const loaded = new Map<string, string>()
export async function glyphs(t: Title, width: number, height: number, f: number) {
  const canvas = new OffscreenCanvas(width, height),
    g = canvas.getContext('2d')!
  let face = t.font
  const data = t.fontData ?? collection[t.font]?.split(',')[1]
  if (data) {
    if (!loaded.has(data)) {
      const family = 'Flictzz' + loaded.size,
        buf = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const font = await new FontFace(family, buf).load()
      ;(typeof document === 'undefined' ? (self as any).fonts : document.fonts).add(font)
      loaded.set(data, family)
    }
    face = loaded.get(data)!
  }
  const grow =
    t.animation === 'Slow expand' && t.animate !== 'None' ? t.size * 0.0011 * Math.min(f, 900) : 0
  g.letterSpacing = t.tracking + grow + 'px'
  g.font = (data ? '400 ' : '900 ') + t.size + 'px "' + face + '", sans-serif'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.lineWidth = t.width
  const lines = t.text.split('\n'),
    lineHeight = t.size * 1.14
  let index = 0
  lines.forEach((line, i) => {
    const w = g.measureText(line).width
    let x = -w / 2
    const draw = (part: string, idx: number) => {
      const dx = g.measureText(part).width,
        u = (x + dx / 2) / Math.max(1, w),
        arc = t.path * u * u * w
      const k =
        t.animate === 'None' ? 1 : Math.min(1, Math.max(0, (f - idx * t.interval + 1) / t.duration))
      if (k > 0) {
        g.save()
        g.translate(width / 2 + x + dx / 2, height / 2 + (i - (lines.length - 1) / 2) * lineHeight + arc)
        g.rotate(Math.atan(2 * t.path * u))
        g.transform(1, 0, -t.slant, 1, 0, 0)
        const v = 1 - k,
          a = v * v,
          em = t.size
        g.globalAlpha = k
        switch (t.animation) {
          case 'Rise':
            g.translate(0, a * em * 0.6)
            break
          case 'Overshoot': {
            const b = 1 + 1.7 * a - 2.7 * a * v
            g.scale(b, b)
            break
          }
          case 'Whip':
            g.translate(-em * 2 * a, 0)
            g.transform(1, 0, -a, 1, 0, 0)
            break
          case 'Spin':
            g.rotate(Math.PI * 2 * a)
            g.scale(k, k)
            break
          case 'Focus':
            if (a > 0) g.filter = 'blur(' + a * em * 0.14 + 'px)'
            break
          case 'Flicker':
            g.globalAlpha = k === 1 ? 1 : Math.abs(Math.sin((f + idx) * 4.23))
            break
          case 'Tracking':
            g.translate(x * a, 0)
            break
          case 'Elastic':
            g.translate(0, Math.cos(k * 13) * a * em)
            break
          case 'Flip':
            g.scale(1, Math.cos(v * Math.PI))
            break
          case 'Slide down':
            g.translate(0, -em * a)
            break
          case 'Wave':
            g.translate(0, Math.sin(f * 0.23 + idx * 0.75) * em * 0.14)
            break
          case 'Typewriter':
            g.globalAlpha = 1
            break
          case 'Crash zoom':
            g.scale(1 + 3 * a, 1 + 3 * a)
            break
          case 'Slow expand':
            break
          case 'Spin pop': {
            // Linear in, then a decaying overshoot. Runs on past the fade.
            const u = Math.max(0, (f - idx * t.interval + 1) / t.duration),
              rest =
                u < 1
                  ? 1 - u
                  : -Math.sin((u - 1) * Math.PI * 0.5) / Math.exp(1.5 * (u - 1)) / (Math.PI * 0.5)
            g.globalAlpha = Math.min(1, u * 3)
            g.rotate((48 * Math.PI * rest) / 180)
            g.scale(Math.max(0, 1 - rest), Math.max(0, 1 - rest))
            break
          }
        }
        g.textAlign = 'center'
        g.fillStyle = t.stroke
        g.shadowColor = 'rgba(0,0,0,' + t.shadow + ')'
        g.shadowBlur = t.shadow * t.size * 0.16
        g.shadowOffsetY = t.shadow * t.size * 0.15
        for (let d = t.depth; d > 0; d--) g.fillText(part, d * 0.4, d)
        if (t.width) {
          g.strokeStyle = t.stroke
          g.strokeText(part, 0, 0)
        }
        g.shadowOffsetY = 0
        g.shadowColor = t.fill
        g.shadowBlur = t.glow * t.size * 0.36
        if (t.second) {
          const gradient = g.createLinearGradient(0, -t.size * 0.32, 0, t.size * 0.32)
          gradient.addColorStop(0.49, t.fill)
          gradient.addColorStop(0.51, t.second)
          g.fillStyle = gradient
        } else g.fillStyle = t.fill
        g.fillText(part, 0, 0)
        if (t.bevel) {
          g.globalCompositeOperation = 'source-atop'
          g.shadowBlur = 0
          g.lineWidth = t.bevel * 4
          g.strokeStyle = 'rgba(255,255,255,.65)'
          g.strokeText(part, 0, 1)
        }
        g.restore()
      }
      x += dx
    }
    if (!t.path && (t.animate === 'None' || t.animate === 'Line')) draw(line, i)
    else
      for (const group of line.match(/\S+\s*|\s+/gu) ?? []) {
        if (!t.path && t.animate === 'Word') draw(group, index++)
        else {
          for (const { segment: ch } of new Intl.Segmenter(undefined, {
            granularity: 'grapheme',
          }).segment(group))
            draw(ch, t.animate === 'Character' ? index++ : t.animate === 'Line' ? i : index)
          if (t.animate === 'Word') index++
        }
      }
  })
  if (t.texture) {
    g.globalCompositeOperation = 'source-atop'
    g.fillStyle = 'rgba(0,0,0,' + t.texture + ')'
    for (let y = 0; y < height; y += 5) g.fillRect(0, y, width, 1)
  }
  return canvas
}
