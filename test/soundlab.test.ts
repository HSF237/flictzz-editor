import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effect, spectrogram } from '../src/dsp'
import { defaults, processors, sounds, design, waveFile } from '../src/rack'
import { fresh, place, type Media } from '../src/model'
import { mixBlocks } from '../src/audioCore'
const pcm = Float32Array.from(
  { length: 48000 },
  (_, i) => 0.3 * Math.sin((2 * Math.PI * 660 * Math.floor(i / 2)) / 48000),
)
test('offline DSP is bounded, spectral removal attenuates a chosen band, pitch moves frequency', () => {
  for (const mode of processors) {
    const result = effect({ mode, pcm, opts: defaults }, pcm)
    assert.equal(result.length, pcm.length)
    assert.ok(
      result.every((x) => Math.abs(x) <= 1),
      mode,
    )
  }
  const out = effect({ mode: 'Spectral erase', pcm, opts: { ...defaults, low: 450, upper: 800 } })
  assert.ok(out.slice(6000, -6000).every((x) => Math.abs(x) < 0.01))
  const up = effect({ mode: 'Pitch & formant', pcm, opts: { ...defaults, pitch: 12, formant: 12 } })
  let count = 0
  for (let i = 4000; i < 44000; i += 2) if (up[i] < 0 && up[i + 2] >= 0) count++
  assert.ok(Math.abs(count - 550) < 8, 'Pitch raised one octave, zero crossings ' + count)
  assert.equal(spectrogram(pcm).length, 480 * 160 * 4)
})
test('all synthesized sound effects produce valid stereo WAV data', () => {
  for (const mode of sounds) {
    const data = design(mode, defaults)
    assert.ok(data.some((x) => x > 0.01))
    assert.ok(data.every((x) => Math.abs(x) <= 1))
    assert.equal(waveFile(data, mode).size, 44 + 2 * data.length)
  }
})
test('mixer balances, solos and silences track audio independently of picture', async () => {
  const p = fresh()
  const info: Media = {
    id: 'a',
    audio: true,
    frames: 30,
    width: 0,
    height: 0,
    name: 'a',
    kind: 'audio',
    path: 'a.wav',
  }
  p.media.push(info)
  p.clips.push(place(info, 't0', 0), place(info, 't1', 0))
  p.tracks[0].mix = { gain: 1, pan: -1, solo: true, send: 0, silent: false }
  const run = () =>
    mixBlocks({ p, assets: { a: { file: '', key: '', info, rate: p.rate } } }, 0, 10, async () => pcm)
  const result = await run()
  assert.ok(result.some((x) => x > 0.1))
  assert.ok(result.every((x, i) => i % 2 === 0 || x === 0))
  p.tracks[0].mix.silent = true
  assert.ok((await run()).every((x) => x === 0))
})
