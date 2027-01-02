import FFT from 'fft.js'
import { rate as R, clip, design, type Params, type SoundRequest } from './rack'
const tau = Math.PI * 2,
  N = 2048,
  H = N / 4,
  fft = new FFT(N)
const windowed = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((tau * i) / N))
function spectrum(input: Float32Array, ch: number, at: number, bin: Float64Array, frame: Float64Array) {
  for (let i = 0; i < N; i++) frame[i] = (input[2 * (i + at) + ch] ?? 0) * windowed[i]
  fft.realTransform(bin, frame)
}
export function spectrogram(input: Float32Array) {
  const data = new Uint8ClampedArray(480 * 160 * 4)
  const bin = new Float64Array(2 * N),
    frame = new Float64Array(N)
  for (let x = 0; x < 480; x++) {
    spectrum(input, 0, Math.floor(((x / 480) * input.length) / 2) - N / 2, bin, frame)
    for (let y = 0; y < 160; y++) {
      const k = 2 * Math.round(((1 - y / 160) ** 2 * N) / 2)
      const db = 20 * Math.log10(0.000001 + Math.hypot(bin[k], bin[k + 1]) / N)
      const a = Math.max(0, Math.min(1, (db + 96) / 78))
      data.set(
        [19 + 260 * a, 24 + 120 * a ** 3, 32 + 70 * Math.sin(a * Math.PI), 255],
        4 * (480 * y + x),
      )
    }
  }
  return data
}
// Phase vocoder with independent spectral-envelope translation and overlap-add.
export function spectral(input: Float32Array, pitch: number, formant: number, cut?: Params) {
  const out = new Float32Array(input.length),
    ratio = 2 ** (pitch / 12),
    vowel = 2 ** (formant / 12)
  const bins = new Float64Array(2 * N),
    temp = new Float64Array(2 * N),
    frame = new Float64Array(2 * N)
  for (let ch = 0; ch < 2; ch++) {
    const prior = new Float64Array(N),
      phase = new Float64Array(N),
      env = new Float64Array(N)
    for (let at = -3 * H; at < input.length / 2; at += H) {
      spectrum(input, ch, at, bins, frame)
      temp.fill(0)
      for (let k = 0; k <= N / 2; k++) env[k + 1] = env[k] + Math.hypot(bins[2 * k], bins[2 * k + 1])
      const avg = (k: number) =>
        env[Math.min(N / 2 + 1, k + 9)] - env[Math.max(0, Math.min(N / 2 + 1, k - 8))] + 1e-5
      for (let k = 0; k <= N / 2; k++) {
        const j = Math.round(k * ratio)
        if (j > N / 2) break
        const a = bins[2 * k],
          b = bins[2 * k + 1],
          hz = (k * R) / N
        const t = ((at + N / 2) * 2) / input.length
        if (cut && t >= cut.start && t <= cut.end && hz >= cut.low && hz <= cut.upper) continue
        if (ratio === 1 && vowel === 1) {
          temp[2 * k] = a
          temp[2 * k + 1] = b
          continue
        }
        const arg = Math.atan2(b, a),
          expected = (tau * k * H) / N,
          d = arg - prior[k] - expected
        phase[k] += ratio * (expected + d - tau * Math.round(d / tau))
        prior[k] = arg
        const mag = Math.hypot(a, b) * Math.min(5, avg(Math.round(j / vowel)) / avg(k))
        temp[2 * j] += mag * Math.cos(phase[k])
        temp[2 * j + 1] += mag * Math.sin(phase[k])
      }
      fft.completeSpectrum(temp)
      fft.inverseTransform(frame, temp)
      for (let i = Math.max(-at, 0); i < N && at + i < input.length / 2; i++)
        out[2 * (at + i) + ch] += (frame[2 * i] * windowed[i]) / 1.5
    }
  }
  return out
}
export function effect({ pcm, mode, opts: o, hits, length }: SoundRequest, voice?: Float32Array) {
  if (hits && length) {
    const out = new Float32Array(length)
    for (const [index, h] of hits.entries()) {
      const data = design(h.mode, {
        ...o,
        seed: o.seed + index,
        length: h.mode === 'Whoosh' ? 0.38 : 0.22,
      })
      for (let j = 0; j < data.length && h.at + j < length; j++)
        out[h.at + j] = clip(out[h.at + j] + data[j] * h.level)
    }
    return out
  }
  if (!pcm) return design(mode, o)
  const n = pcm.length / 2
  let wet = new Float32Array(pcm.length) as Float32Array
  const pitch =
    mode === 'Deep voice' ? -4 : mode === 'Monster' ? -8 : mode === 'Cinematic' ? -2 : o.pitch
  if (['Pitch & formant', 'Deep voice', 'Monster', 'Cinematic', 'Spectral erase'].includes(mode))
    wet = spectral(
      pcm,
      pitch,
      mode === 'Monster' ? -6 : mode === 'Deep voice' ? -2 : o.formant,
      mode === 'Spectral erase' ? o : undefined,
    )
  const freq = (tau * o.hz) / R,
    alpha = Math.sin(freq) / (2 * o.q),
    A = 10 ** (o.db / 40)
  const a0 = 1 + alpha / A,
    a1 = -2 * Math.cos(freq),
    a2 = 1 - alpha / A,
    b0 = 1 + alpha * A,
    b2 = 1 - alpha * A
  const beat = Math.round((60 * R) / o.tempo / o.division),
    delay = Math.round(o.time * R)
  for (let ch = 0; ch < 2; ch++) {
    const at = (k: number) => pcm[Math.floor(k) * 2 + ch] ?? 0
    let lo = 0,
      mid = 0,
      x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0,
      env = 0
    const power = [0, 0, 0],
      comp = [o.bass, o.mid, o.high]
    for (let i = 0; i < n; i++) {
      const j = 2 * i + ch,
        t = i / R,
        u = i / n,
        x = pcm[j],
        centre = (pcm[2 * i] + pcm[2 * i + 1]) / 2
      lo += 0.024 * (x - lo)
      mid += 0.32 * (x - mid)
      let v = wet[j]
      switch (mode) {
        case 'Centre vocal':
          v = centre
          break
        case 'Side instruments':
          v = x - centre
          break
        case 'Isolate speech':
          v = voice![j]
          break
        case 'Speech residual':
          v = x - voice![j]
          break
        case 'Noise reduction':
          v = voice![j] * 0.88 + x * 0.12
          break
        case 'Dialogue enhance':
          v = voice![j]
          env = Math.max(0.9999 * env, Math.abs(v))
          v = Math.tanh(v * Math.min(4, 0.56 / (0.01 + env)))
          break
        case 'Cinematic':
          v = Math.tanh(v * 1.5) + 0.19 * at(i - 2450)
          break
        case 'Monster':
          v = Math.tanh(2 * v) * (0.8 + 0.2 * Math.sin(190 * t))
          break
        case 'Robot':
          v = x * Math.sin(tau * 72 * t)
          break
        case 'Radio':
          v = Math.tanh((mid - lo) * 4) * 0.66
          break
        case 'Underwater':
          v = lo * 1.25 + 0.22 * at(i - 7400)
          break
        case 'Parametric EQ':
          v = (b0 * x + a1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
          x2 = x1
          x1 = x
          y2 = y1
          y1 = v
          break
        case 'Multiband compression': {
          v = 0
          const bands = [lo, mid - lo, x - mid]
          for (let k = 0; k < 3; k++) {
            power[k] = Math.max(0.9996 * power[k], Math.abs(bands[k]))
            v += bands[k] * Math.max(1, power[k] / 0.14) ** -comp[k]
          }
          break
        }
        case 'Spatial orbit': {
          const az = tau * t * o.time,
            pan = Math.sin(az) * (ch ? 1 : -1)
          const s = at(i - 16 * (1 - pan) * o.depth)
          v =
            ((s * 0.8 + lo * 0.2) * Math.sqrt((1 + pan * o.depth) / 2)) /
            (1 + o.depth * (1 - Math.cos(az)))
          break
        }
        case 'Doppler pass': {
          const distance = Math.hypot(0.08, u - 0.5),
            pos = i - n * o.depth * 0.38 * distance
          v =
            at(pos) *
            (0.13 / (0.05 + distance)) *
            Math.sqrt(1 + (ch ? 1 : -1) * Math.tanh((u - 0.5) * 7))
          break
        }
        case 'Beat stutter':
          v =
            at(Math.floor(i / (beat * 4)) * beat * 4 + (i % beat)) *
            Math.min(1, (beat - (i % beat)) / 80)
          break
        case 'Echo throw':
          v = x
          for (let k = 1; k < 7; k++) {
            const src = i - k * delay
            if (src >= o.start * n && src < o.end * n) v += at(src) * (0.25 + o.depth * 0.56) ** k
          }
          break
        case 'Reverse reverb':
          v = x
          for (let k = 1; k < 19; k++)
            v += at(i + Math.round((k * delay) / 6 + 74 * Math.sin(k * 15))) * 0.22 * 0.88 ** k
          break
        case 'Audio freeze': {
          const size = Math.min(4800, Math.max(128, Math.round(o.time * R * 0.2))),
            pos = Math.max(0, Math.min(n - size, Math.floor(n * o.start)))
          const a = i % size,
            b = (i + Math.floor(size / 2)) % size,
            blend = 0.5 - 0.5 * Math.cos((tau * a) / size)
          v = at(pos + a) * blend + at(pos + b) * (1 - blend)
          break
        }
      }
      wet[j] = clip(x + (v - x) * o.mix)
    }
  }
  return wet
}
