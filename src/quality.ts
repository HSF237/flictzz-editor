import { spawn } from 'node:child_process'
import { ff } from './media'
import { checkOutput } from './analysis'
import { exists } from './storage'
import { duration, fps, end } from './model'
import { sampleClip } from './motion'
import type { Snapshot } from './shared'

export type Report = {
  frames: number
  expected: number
  seconds: number
  cuts: number
  lufs?: number
  peak?: number
  issues: { frame: number; text: string }[]
  omitted: number
}

// Decode a bounded scan line at a time. Do not retain footage in the job history.
export async function inspectExport(
  file: string,
  { p, assets }: Snapshot,
  signal?: AbortSignal,
): Promise<Report> {
  const expected = duration(p),
    hz = fps(p.rate),
    out = await checkOutput(file, expected)
  const report: Report = {
    frames: out.frames,
    expected,
    seconds: out.seconds,
    cuts: 0,
    issues: [],
    omitted: 0,
  }
  const warn = (frame: number, text: string) => {
    if (report.issues.length < 100) report.issues.push({ frame, text })
    else report.omitted++
  }
  if (!out.match || Math.abs(out.seconds - expected / hz) > 1 / hz)
    warn(0, 'Duration or frame count differs from the export plan')
  if (out.width !== p.width || out.height !== p.height || out.rate !== p.rate)
    warn(0, 'Check the output size or frame rate')
  const active = p.clips.filter((c) => !p.tracks.some((t) => t.id === c.track && t.muted))
  const shots = active.filter((c) => !c.title && assets[c.media]?.info.kind !== 'audio')
  const track = p.tracks.find((t) => shots.some((c) => c.track === t.id))
  const planned = shots.filter((c) => c.track === track?.id && c.start > 0).map((c) => c.start)
  const grid = p.grid?.beats
  for (const f of planned)
    if (grid?.length && !grid.some((b) => Math.abs(b - f) <= 1))
      warn(f, 'Cut is more than one frame off the beat grid')
  for (const id of new Set(active.map((c) => c.media))) {
    if (!assets[id] || !(await exists(assets[id].file)))
      warn(active.find((c) => c.media === id)!.start, 'Source missing from disk')
  }
  for (const c of active) {
    if (!c.title) continue
    const t = c.title,
      lines = t.text.split('\n')
    const w = Math.max(...lines.map((x) => [...x].length * (t.size * 0.56 + t.tracking))) + t.width * 2,
      h = t.size * 1.14 * lines.length + t.width * 2
    for (let f = c.start; f < end(c); f++) {
      const v = sampleClip(c, f),
        r = (Math.PI * v.rotation) / 180,
        cos = Math.abs(Math.cos(r)),
        sin = Math.abs(Math.sin(r))
      if (
        Math.abs(v.x) + ((w * cos + h * sin) * v.scale) / 2 > 0.45 * p.width ||
        Math.abs(v.y) + ((h * cos + w * sin) * v.scale) / 2 > 0.45 * p.height
      ) {
        warn(f, 'Title may cross the 5% safe margin')
        break
      }
    }
  }
  const args = [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-protocol_whitelist',
    'file,pipe',
    '-threads',
    '2',
    '-i',
    file,
    '-map',
    '0:v:0',
    '-vf',
    'scale=48:27:flags=area',
    '-fps_mode',
    'passthrough',
    '-pix_fmt',
    'rgb24',
    '-threads',
    '1',
    '-f',
    'rawvideo',
    'pipe:1',
  ]
  if (out.audio) args.push('-map', '0:a:0', '-af', 'ebur128=peak=sample', '-f', 'null', '-')
  const child = spawn(ff, args, { windowsHide: true, signal, stdio: ['ignore', 'pipe', 'pipe'] })
  const size = 48 * 27 * 3,
    found = new Set<number>()
  let tail = '',
    n = 0,
    black = 0,
    still = 0,
    prev = Buffer.alloc(size),
    next = Buffer.alloc(size),
    used = 0
  const held = Math.max(3, Math.round(hz / 2))
  await new Promise<void>((ok, fail) => {
    child.stderr.on('data', (d) => {
      tail = (tail + d.toString()).slice(-8192)
    })
    child.stdout.on('data', (data: Buffer) => {
      let offset = 0
      while (offset < data.length) {
        const len = Math.min(data.length - offset, size - used)
        data.copy(next, used, offset, offset + len)
        offset += len
        used += len
        if (used < size) continue
        let light = 0,
          change = 0
        for (let k = 0; k < size; k++) {
          light += next[k]
          change += Math.abs(next[k] - prev[k])
        }
        if (n && change > size * 255 * 0.19) {
          report.cuts++
          for (let j = -1; j <= 1; j++) found.add(n + j)
          if (!planned.some((f) => Math.abs(f - n) <= 1))
            warn(n, 'Large image change away from a planned cut')
        }
        black = light < size * 6 ? black + 1 : 0
        still = n && change < size * 0.35 ? still + 1 : 0
        if (black === 1) warn(n, 'Near-black frame')
        if (still === held && !black) warn(n - held, 'Repeated image for at least half a second')
        ;[prev, next] = [next, prev]
        used = 0
        n++
      }
    })
    child.on('error', fail)
    child.on('close', (code) =>
      code === 0 ? ok() : fail(Error('Output scan failed. Check the file in a media player.')),
    )
  })
  if (n !== expected) warn(Math.min(n, expected - 1), 'Decoded length differs from plan')
  for (const f of planned)
    if (!found.has(f)) warn(f, 'No strong picture change within one frame of this cut')
  const lufs = tail.match(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/),
    peak = tail.match(/Peak:\s+(-?[\d.]+) dBFS/)
  if (lufs) report.lufs = Number(lufs[1])
  if (peak) {
    report.peak = Number(peak[1])
    if (report.peak >= -0.05) warn(0, 'Audio reaches full scale. Check for clipping')
  }
  report.issues.sort((a, b) => a.frame - b.frame)
  return report
}
