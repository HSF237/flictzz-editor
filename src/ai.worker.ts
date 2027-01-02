import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
// Runs the cutout and depth models on this computer. Nothing is uploaded.
export type Kind = 'people' | 'detail' | 'depth'
ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href }
// The page is not cross-origin isolated, so WebAssembly threads are unavailable.
ort.env.wasm.numThreads = 1
ort.env.logLevel = 'error'
const sessions = new Map<Kind, Promise<ort.InferenceSession>>()
function session(kind: Kind, base: string) {
  let s = sessions.get(kind)
  if (!s) {
    s = (async () => {
      const res = await fetch(new URL('models/' + kind + '.onnx', base))
      if (!res.ok) throw Error('Could not load the AI model. Check your connection and try again.')
      return ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      })
    })()
    sessions.set(kind, s)
    s.catch(() => sessions.delete(kind))
  }
  return s
}
const fit = (w: number, h: number, long: number, unit: number) => {
  const s = long / Math.max(w, h)
  return [w, h].map((n) => Math.max(unit, Math.round((n * s) / unit) * unit))
}
const spec = {
  people: { mean: [0, 0, 0], std: [1, 1, 1], size: () => [256, 256] },
  detail: {
    mean: [0.5, 0.5, 0.5],
    std: [0.5, 0.5, 0.5],
    size: (w: number, h: number) => fit(w, h, 512, 32),
  },
  depth: {
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
    size: (w: number, h: number) => fit(w, h, 336, 14),
  },
}
const canvas = new OffscreenCanvas(2, 2)
async function run(kind: Kind, image: ImageBitmap, base: string) {
  const s = await session(kind, base),
    { mean, std, size } = spec[kind],
    [w, h] = size(image.width, image.height)
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.drawImage(image, 0, 0, w, h)
  image.close()
  const px = g.getImageData(0, 0, w, h).data,
    n = w * h,
    input = new Float32Array(3 * n)
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) input[c * n + i] = (px[4 * i + c] / 255 - mean[c]) / std[c]
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, h, w]) })
  const t = out[s.outputNames[0]],
    v = t.data as Float32Array,
    dims = t.dims,
    data = new Uint8Array(v.length)
  let lo = 0,
    hi = 1
  if (kind === 'depth') {
    const sorted = Float32Array.from(v).sort()
    lo = sorted[Math.floor(v.length * 0.02)]
    hi = Math.max(lo + 1e-6, sorted[Math.floor(v.length * 0.98)])
  }
  for (let i = 0; i < v.length; i++) data[i] = Math.max(0, Math.min(1, (v[i] - lo) / (hi - lo))) * 255
  return { w: dims.at(-1)!, h: dims.at(-2)!, data }
}
let queue = Promise.resolve()
self.onmessage = ({ data: { id, kind, image, base } }) => {
  queue = queue.then(async () => {
    try {
      const plane = await run(kind, image, base)
      self.postMessage({ id, plane }, { transfer: [plane.data.buffer] })
    } catch (e) {
      self.postMessage({ id, error: e instanceof Error ? e.message : String(e) })
    }
  })
}
