import { bandLevels, type Band } from './react'
import { find, type Clip } from './model'
import type { State } from './shared'
/** Measure one band for every frame of a clip. `from` is another clip, or '' for the whole mix. */
export async function measure(s: State, c: Clip, from: string, band: Band, smooth: number) {
  const base = c.base ?? 0,
    out = new Array<number>(base + c.length).fill(0)
  if (base + c.length > 36000) throw Error('Split this clip first. Sound links cover up to 10 minutes.')
  if (from) {
    const src = find(s.p.clips, from)
    const list = bandLevels(
      await window.studio.audioLab!.read(s.revision, from),
      src.length,
      band,
      smooth,
    )
    for (let i = 0; i < c.length; i++) out[base + i] = list[c.start + i - src.start] ?? 0
  } else {
    const parts: Float32Array[] = []
    for (let f = 0; f < c.length; f += 600)
      parts.push(await window.studio.mix(s.revision, c.start + f, Math.min(600, c.length - f)))
    const pcm = new Float32Array(parts.reduce((n, x) => n + x.length, 0))
    let at = 0
    for (const x of parts) {
      pcm.set(x, at)
      at += x.length
    }
    bandLevels(pcm, c.length, band, smooth).forEach((v, i) => (out[base + i] = v))
  }
  if (!out.some(Boolean))
    throw Error('No ' + band.toLowerCase() + ' found under this clip. Place it over the music first.')
  return out
}
export const soundSources = (s: State, c: Clip) =>
  window.studio.audioLab
    ? s.p.clips.filter(
        (x) =>
          !x.title &&
          x.start < c.start + c.length &&
          x.start + x.length > c.start &&
          s.p.media.find((m) => m.id === x.media)?.audio,
      )
    : []
