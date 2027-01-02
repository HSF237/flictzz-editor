import { spectrogram, effect } from './dsp'
import type { SoundRequest } from './rack'
import create from '@jitsi/rnnoise-wasm/dist/rnnoise.js'
import url from '@jitsi/rnnoise-wasm/dist/rnnoise.wasm?url'
async function denoise(input: Float32Array) {
  const wasmBinary = await (await fetch(url)).arrayBuffer()
  const m = await create({ wasmBinary })
  const s = m._rnnoise_create(0),
    ptr = m._malloc(480 * 4),
    buf = m.HEAPF32.subarray(ptr / 4, ptr / 4 + 480)
  const out = new Float32Array(input.length)
  try {
    for (let at = 0; at < input.length / 2 + 480; at += 480) {
      for (let i = 0; i < 480; i++)
        buf[i] = ((input[2 * (at + i)] ?? 0) + (input[2 * (at + i) + 1] ?? 0)) * 16384
      m._rnnoise_process_frame(s, ptr, ptr)
      for (let i = 0; i < 480 && at >= 480; i++) {
        const j = 2 * (at - 480 + i)
        if (j < out.length) out[j] = out[j + 1] = buf[i] / 32768
      }
    }
    return out
  } finally {
    m._free(ptr)
    m._rnnoise_destroy(s)
  }
}
self.onmessage = async ({ data: r }: { data: SoundRequest }) => {
  try {
    const v = ['Isolate speech', 'Speech residual', 'Noise reduction', 'Dialogue enhance'].includes(
      r.mode,
    )
      ? await denoise(r.pcm!)
      : undefined
    const result = r.mode === 'spectrum' ? spectrogram(r.pcm!) : effect(r, v)
    self.postMessage({ result }, { transfer: [result.buffer] })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
