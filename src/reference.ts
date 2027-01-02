import { z } from 'zod'
import type { Asset, Analysis } from './shared'
import type { Clip, Command } from './model'
import type { Grid, Key } from './motion'
export const modes = z.enum(['Off', 'Side by side', 'Split', 'Difference'])
export type Mode = z.infer<typeof modes>
export const slot = z.strictObject({ start: z.int().min(0), length: z.int().positive() })
export type Shot = z.infer<typeof slot> & { fade: boolean; textBand?: 'top' | 'center' | 'bottom' }
export type PathSample = {
  frame: number
  x: number
  y: number
  rotation: number
  scale: number
  confidence: number
}
export type Study = {
  job: string
  name: string
  frames: number
  mode: Mode
  shots: Shot[]
  grid?: Grid
  matches?: { name: string; id: string; frame: number; confidence: number }[]
  camera?: PathSample[]
  search?: string
  path?: string
}
export type Compare = { asset: Asset; mode: Mode }
export type StudyTask =
  { kind: 'load'; path: string } | { kind: 'search' | 'camera'; frame: number; id?: string }
export type Desk = {
  info?: Study
  asset?: Asset
  run: (task: StudyTask, dry: boolean) => Promise<{ job_id?: string; task?: Analysis }>
}
export function cameraKeys(c: Clip, rows: PathSample[], w: number, h: number): Command {
  if (!rows.length) throw Error('Measure a camera path first.')
  const map = (fn: (r: PathSample) => number): Key[] =>
    rows.slice(0, c.length).map((r, i) => ({ frame: i + (c.base ?? 0), value: fn(r) }))
  return {
    op: 'update',
    id: c.id,
    value: {
      keys: {
        ...c.keys,
        x: map((r) => c.x + w * r.x),
        y: map((r) => c.y + h * r.y),
        rotation: map((r) => c.rotation + r.rotation),
        scale: map((r) => c.scale * r.scale),
      },
    },
  }
}
