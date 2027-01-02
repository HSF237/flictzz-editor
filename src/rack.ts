export const sounds = [
  'Impact',
  'Bass drop',
  'Air sweep',
  'Riser',
  'Metal hit',
  'Punch',
  'Footstep',
  'Fabric',
  'Click',
  'Static',
  'Wind',
  'Glass',
  'Thunder',
  'Sub hit',
  'Whoosh',
  'Spark',
] as const
export const processors = [
  'Isolate speech',
  'Speech residual',
  'Noise reduction',
  'Dialogue enhance',
  'Centre vocal',
  'Side instruments',
  'Deep voice',
  'Robot',
  'Cinematic',
  'Monster',
  'Radio',
  'Underwater',
  'Pitch & formant',
  'Parametric EQ',
  'Multiband compression',
  'Spectral erase',
  'Spatial orbit',
  'Doppler pass',
  'Reverse reverb',
  'Beat stutter',
  'Echo throw',
  'Audio freeze',
] as const
export const defaults = {
  mix: 1,
  pitch: 0,
  formant: 0,
  hz: 1100,
  db: 6,
  q: 1,
  bass: 0.6,
  mid: 0.45,
  high: 0.3,
  start: 0,
  end: 1,
  low: 1200,
  upper: 4000,
  tempo: 120,
  division: 4,
  time: 0.23,
  depth: 0.6,
  length: 0.85,
  frequency: 85,
  noise: 0.5,
  metal: 0.25,
  seed: 71,
  from: 0,
  to: 1,
}
export type Params = typeof defaults
export type SoundRequest = {
  mode: string
  pcm?: Float32Array
  opts: Params
  hits?: { at: number; mode: string; level: number }[]
  length?: number
}
export const rate = 48000
const tau = Math.PI * 2
export const clip = (x: number) => Math.min(1, Math.max(-1, x))
export function design(mode: string, o: Params) {
  const n = Math.round(rate * o.length)
  const data = new Float32Array(n * 2)
  let seed = o.seed,
    phase = 0,
    lp = 0,
    prev = 0
  for (let i = 0; i < n; i++) {
    const t = i / rate,
      u = i / n
    const noise = 2 * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) - 1
    const sweep = Math.sin(u * Math.PI)
    lp += (noise - lp) * (0.005 + 0.3 * sweep ** 3)
    const air = noise - prev
    prev = noise
    phase +=
      (tau *
        (mode === 'Bass drop'
          ? o.frequency * (1 - u * 0.87)
          : mode === 'Riser'
            ? o.frequency * (1 + u ** 3 * 7)
            : o.frequency * (0.54 + 2.6 * Math.exp(-34 * t)))) /
      rate
    const sub = Math.sin(phase),
      metal = Math.sin(phase * 9.53) * 0.56 + Math.sin(phase * 13.19) * 0.44
    let v = 0
    switch (mode) {
      case 'Bass drop':
        v = Math.tanh((1 + o.noise * 4) * sub) * (1 - u) ** 0.7
        break
      case 'Air sweep':
        v = air * sweep ** 4
        break
      case 'Whoosh':
        v = (lp * 2 + air * 0.16) * sweep ** 6
        break
      case 'Riser':
        v = (sub * 0.5 + lp) * u ** 2
        break
      case 'Metal hit':
        v = metal * Math.exp(-4 * t) + noise * Math.exp(-90 * t)
        break
      case 'Punch':
        v = Math.tanh(3 * sub) * Math.exp(-24 * t) + noise * Math.exp(-53 * t)
        break
      case 'Footstep':
        v =
          (sub * 0.65 + lp + noise * 0.25) *
          (Math.exp(-44 * t) + (t > 0.092 ? 0.65 * Math.exp(-24 * (t - 0.092)) : 0))
        break
      case 'Fabric':
        v = (noise - lp) * sweep ** 3 * (0.38 + 0.18 * Math.cos(t * 66))
        break
      case 'Click':
        v = (metal + noise) * Math.exp(-280 * t)
        break
      case 'Static':
        v = noise * (0.5 + 0.45 * Math.sin(120 * t)) * sweep
        break
      case 'Wind':
        v = lp * sweep * (0.6 + 0.3 * Math.cos(12 * t))
        break
      case 'Glass':
        v = (Math.sin(17700 * t) + Math.sin(23321 * t) * 0.6 + noise * 0.22) * Math.exp(-9 * t)
        break
      case 'Thunder':
        v = (lp * 3 + sub * 0.32 + noise * 0.12) * Math.exp(-3 * u)
        break
      case 'Sub hit':
        v = sub * Math.exp(-9 * t)
        break
      case 'Spark':
        v = (air * 0.45 + Math.sin(43000 * t) * 0.65) * Math.exp(-39 * t)
        break
      default:
        v =
          o.bass * sub * Math.exp(-6 * t) +
          o.metal * metal * Math.exp(-11 * t) +
          o.noise * noise * Math.exp(-36 * t)
    }
    const gain = Math.min(1, i / 40, (n - i) / 220) * 0.78
    data[2 * i] = data[2 * i + 1] = clip(v * gain)
  }
  return data
}
export function waveFile(pcm: Float32Array, name: string) {
  const buf = new ArrayBuffer(44 + pcm.length * 2),
    d = new DataView(buf)
  for (const [at, s] of [
    [0, 'RIFF'],
    [8, 'WAVEfmt '],
    [36, 'data'],
  ] as const)
    new Uint8Array(buf, at, s.length).set(new TextEncoder().encode(s))
  for (const [at, n] of [
    [4, buf.byteLength - 8],
    [16, 16],
    [24, rate],
    [28, rate * 4],
    [40, buf.byteLength - 44],
  ])
    d.setUint32(at, n, true)
  for (const [at, n] of [
    [20, 1],
    [22, 2],
    [32, 4],
    [34, 16],
  ])
    d.setUint16(at, n, true)
  for (let i = 0; i < pcm.length; i++) d.setInt16(44 + i * 2, Math.round(clip(pcm[i]) * 32767), true)
  return new File([buf], name + '.wav', { type: 'audio/wav' })
}
