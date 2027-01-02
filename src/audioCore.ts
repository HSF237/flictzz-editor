import { samples, fps, end, type Rate, type Clip } from './model'
import { clamp, value, type Grid } from './motion'
import type { Asset, Snapshot } from './shared'
const block = 120
// Five-ms energy envelope with adaptive rise detection and tempo voting.
export function detect(env: number[], rate: Rate): Grid {
  const onsets: { i: number; v: number }[] = []
  let level = 0
  for (let i = 0; i < env.length; i++) {
    const v = env[i],
      delta = Math.max(0, v - level)
    if (delta > 0.012 && v > level * 1.38) {
      const last = onsets.at(-1)
      if (!last || i - last.i > 20) onsets.push({ i, v: delta })
      else if (delta > last.v * 1.5) {
        last.v = delta
        last.i = i
      }
    }
    level = 0.89 * level + 0.11 * v
  }
  const hist = new Map<number, number>()
  for (let i = 0; i < onsets.length; i++)
    for (let j = i + 1; j < Math.min(onsets.length, i + 6); j++) {
      let gap = onsets[j].i - onsets[i].i
      while (gap < 60) gap *= 2
      while (gap > 200) gap /= 2
      gap = Math.round(gap)
      hist.set(gap, (hist.get(gap) ?? 0) + Math.sqrt(onsets[i].v * onsets[j].v) / (j - i) ** 2)
    }
  const peak = Array.from(hist).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
  const near = [...hist].filter(([x]) => Math.abs(x - peak) <= 3)
  const period = peak
    ? Math.round(near.reduce((s, [x, v]) => s + x * v, 0) / near.reduce((s, [, v]) => s + v, 0))
    : 0
  const toFrame = (i: number) => Math.round((i * fps(rate)) / 200)
  const loud = [...onsets].sort((a, b) => b.v - a.v)
  const beats: number[] = []
  if (period) {
    let phase = loud[0].i % period,
      ptr = 0
    if (period - phase < 4) phase = 0
    for (let t = phase; t < env.length; t += period) {
      while (onsets[ptr + 1] && Math.abs(onsets[ptr + 1].i - t) < Math.abs(onsets[ptr].i - t)) ptr++
      const i = onsets[ptr].i
      beats.push(toFrame(Math.abs(i - t) <= period * 0.17 ? i : t))
    }
  }
  const drop =
    loud
      .filter((x) => x.i > 200)
      .sort((a, b) => {
        const score = (i: number) =>
          env.slice(i, i + 100).reduce((s, x) => s + x, 0) -
          env.slice(i - 100, i).reduce((s, x) => s + x, 0)
        return score(b.i) - score(a.i)
      })[0] ?? loud[0]
  return {
    beats,
    hits: loud
      .slice(0, Math.ceil(loud.length / 3))
      .map((o) => toFrame(o.i))
      .sort((a, b) => a - b),
    drop: drop ? toFrame(drop.i) : null,
    bpm: period ? Math.round(120000 / period) / 10 : 0,
    division: '1',
  }
}
export async function mixBlocks(
  snap: Snapshot,
  start: number,
  count: number,
  read: (a: Asset, n: number) => Promise<Float32Array>,
) {
  const { p, assets } = snap,
    rate = p.rate,
    hz = fps(rate),
    per = 48000 / hz
  const first = samples(rate, start),
    last = samples(rate, start + count)
  const out = new Float32Array((last - first) * 2)
  const base = Math.max(0, start - Math.ceil(hz * 0.35)),
    origin = samples(rate, base)
  const solo = p.tracks.some((t) => t.mix?.solo)
  const buses = new Map<string, Float32Array>()
  for (const c of p.clips) {
    const a = assets[c.media]
    if (
      c.title ||
      !a?.info.audio ||
      c.start >= start + count ||
      end(c) <= base ||
      p.tracks.some(
        (t) =>
          t.id === c.track && (t.muted || t.mix?.silent || (solo && !t.mix?.solo) || t.mix?.gain === 0),
      )
    )
      continue
    const mix = p.tracks.find((t) => t.id === c.track)?.mix
    const sound = c.sound ?? {},
      buffer = new Float32Array((last - origin) * 2),
      cache = new Map<number, Float32Array>()
    const low = [0, 0],
      high = [0, 0]
    for (let f = Math.max(base, c.start); f < Math.min(start + count, end(c)); f++) {
      const position = value(c, 'source', f),
        next = value(c, 'source', f + 1)
      const speed =
        f === end(c) - 1 && c.keys?.source?.length
          ? position - value(c, 'source', f - 1)
          : next - position
      if (!speed) continue
      const access = (x: number) =>
        clamp(Math.floor(x / per / block), 0, Math.floor((a.info.frames - 1) / block))
      const seek = (position + (speed < 0 ? 1 : 0)) * per
      const min = access(Math.min(seek, seek + speed * per) - 2048),
        max = access(Math.max(seek, seek + speed * per) + 2048)
      if (max - min > 16) throw Error('Speed ramp too steep. Add intermediate keys.')
      for (const b of cache.keys()) if (b < min || b > max) cache.delete(b)
      for (let b = min; b <= max; b++) if (!cache.has(b)) cache.set(b, await read(a, b))
      const at = (x: number, ch: number) => {
        const b = access(x)
        return cache.get(b)?.[2 * (Math.floor(x) - samples(rate, b * block)) + ch] ?? 0
      }
      const gain = clamp(value(c, 'volume', f), 0, 4),
        g1 = clamp(value(c, 'volume', f + 1), 0, 4)
      const [bass, mid, treble] = (['bass', 'mid', 'treble'] as const).map(
        (k) => 10 ** (clamp(value(c, k, f), -24, 24) / 20),
      )
      const pan = clamp(value(c, 'pan', f) + (mix?.pan ?? 0), -1, 1)
      const pitch = 2 ** (clamp(value(c, 'pitch', f), -12, 12) / 12)
      const reverb = clamp(value(c, 'reverb', f) + (mix?.send ?? 0), 0, 1),
        compress = clamp(value(c, 'compress', f), 0, 1),
        limit = clamp(value(c, 'limit', f), 0, 1)
      const begin = samples(rate, f),
        len = samples(rate, f + 1) - begin
      for (let i = 0; i < len; i++) {
        const absolute = begin + i,
          l = absolute - samples(rate, c.start)
        const fade = Math.min(
          1,
          sound.fadeIn ? l / samples(rate, sound.fadeIn) : 1,
          sound.fadeOut ? (samples(rate, end(c)) - absolute) / samples(rate, sound.fadeOut) : 1,
        )
        const x = seek + i * speed - (speed < 0 ? 1 : 0),
          phase = (l % 960) / 960
        for (let ch = 0; ch < 2; ch++) {
          const j = 2 * (absolute - origin) + ch
          let v = at(x, ch)
          if (pitch !== 1 || (sound.preservePitch && Math.abs(speed) !== 1)) {
            const diff = (sound.preservePitch ? Math.sign(speed) : speed) * pitch - speed
            v =
              at(x + phase * 960 * diff, ch) * (1 - phase) + at(x + (phase - 1) * 960 * diff, ch) * phase
          }
          low[ch] += 0.025 * (v - low[ch])
          high[ch] += 0.42 * (v - high[ch])
          v =
            (low[ch] * bass + (high[ch] - low[ch]) * mid + (v - high[ch]) * treble) *
            fade *
            (mix?.gain ?? 1) *
            Math.sqrt(1 + Math.min(0, ch ? pan : -pan)) *
            (gain + ((g1 - gain) * i) / len)
          v +=
            reverb *
            ((buffer[j - 3510] ?? 0) * 0.38 +
              (buffer[j - 6438] ?? 0) * 0.23 +
              (buffer[j - 10568] ?? 0) * 0.14)
          if (Math.abs(v) > 0.35) v = Math.sign(v) * (0.35 + (Math.abs(v) - 0.35) * (1 - 0.8 * compress))
          buffer[j] = clamp(v, -limit, limit)
        }
      }
    }
    buses.set(c.id, buffer)
  }
  for (const [id, buf] of buses) {
    const duck = buses.get(p.clips.find((c) => c.id === id)?.sound?.duck ?? '')
    let envelope = 0
    for (let i = 0; i < buf.length; i++) {
      envelope = Math.max(envelope * 0.99984, Math.abs(duck?.[i] ?? 0))
      const dst = i - 2 * (first - origin)
      if (dst >= 0) out[dst] += buf[i] / (1 + Math.min(4, envelope * 24))
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = clamp(out[i], -1, 1)
  return out
}
