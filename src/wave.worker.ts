import { peaks } from './peaks'
import type { Rate } from './model'
self.onmessage = ({
  data: { l, r, rate },
}: MessageEvent<{ l: Float32Array; r: Float32Array; rate: Rate }>) => {
  const result = peaks(l, r, rate)
  self.postMessage(result, { transfer: [result.raw.buffer] })
}
