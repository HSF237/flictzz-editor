import { detect } from './audioCore'
import { samples, type Rate } from './model'
export function peaks(l: Float32Array, r: Float32Array, rate: Rate) {
  const raw = new Float32Array(l.length * 2),
    wave: number[] = [],
    env: number[] = []
  let peak = 0,
    sum = 0,
    frame = 0,
    next = samples(rate, 1)
  for (let i = 0; i < l.length; i++) {
    raw[2 * i] = l[i]
    raw[2 * i + 1] = r[i]
    const a = Math.max(Math.abs(l[i]), Math.abs(r[i]))
    peak = Math.max(a, peak)
    sum += a * a
    if ((i + 1) % 240 === 0) {
      env.push(Math.sqrt(sum / 240))
      sum = 0
    }
    if (i + 1 >= next) {
      wave.push(Math.round(peak * 255))
      peak = 0
      next = samples(rate, ++frame + 1)
    }
  }
  return { raw, analysis: { wave, grid: detect(env, rate) } }
}
