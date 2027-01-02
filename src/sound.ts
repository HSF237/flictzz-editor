import { detect, mixBlocks } from './audioCore'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { atomic, exists, json } from './storage'
import { samples, fps, end, type Rate, type Clip } from './model'
import { clamp, value, type Grid } from './motion'
import type { Asset, Snapshot } from './shared'
const block = 120
export type Envelope = { wave: number[]; grid: Grid }
async function read(root: string, a: Asset, n: number) {
  const bytes = await readFile(join(root, 'cache', a.key, String(n), 'audio.raw'))
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
}
export async function envelope(root: string, a: Asset): Promise<Envelope> {
  const path = join(root, 'cache', a.key, 'audio.json')
  if (await exists(path)) return json(path)
  const wave: number[] = [],
    env: number[] = []
  let energy = 0,
    n = 0
  for (let f = 0; f < a.info.frames; f += block) {
    const data = await read(root, a, f / block)
    for (let i = f; i < Math.min(f + block, a.info.frames); i++) {
      let peak = 0
      for (
        let j = samples(a.rate, i) - samples(a.rate, f);
        j < samples(a.rate, i + 1) - samples(a.rate, f);
        j++
      ) {
        const v = Math.max(Math.abs(data[j * 2]), Math.abs(data[j * 2 + 1]))
        peak = Math.max(peak, v)
        energy += v * v
        if (++n === 240) {
          env.push(Math.sqrt(energy / n))
          energy = n = 0
        }
      }
      wave.push(Math.round(peak * 255))
    }
  }
  const result = { wave, grid: detect(env, a.rate) }
  await atomic(path, result)
  return result
}
export async function advancedMix(root: string, snap: Snapshot, start: number, count: number) {
  return mixBlocks(snap, start, count, (a, n) => read(root, a, n))
}
