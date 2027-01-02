import { attachParents } from './rig'
import { advancedMix } from './sound'
import { value, clamp } from './motion'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { mkdir, readFile, rename, rm, stat, writeFile, readdir } from 'node:fs/promises'
import { createReadStream, createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { isDeepStrictEqual } from 'node:util'
import { cpus, totalmem } from 'node:os'
import { end, fps, layers, samples, duration, uid, media, type Rate, type Media } from './model'
import type { Asset, Snapshot, Picture, Layer } from './shared'
import { exists, relativePath, atomic } from './storage'
import binary from 'ffmpeg-static'
import ffprobe from '@ffprobe-installer/ffprobe'
export const ff = binary!
const probe = ffprobe.path
const run = promisify(execFile)
const base = ['-hide_banner', '-v', 'error', '-nostdin']
const input = (a: Asset) => ['-protocol_whitelist', 'file,pipe', '-threads', '2', '-i', a.file]
const chunk = 120
const dir = (root: string, a: Asset) => join(root, 'cache', a.key)
const part = (root: string, a: Asset, f: number) => join(dir(root, a), String(Math.floor(f / chunk)))
export const ready = (root: string, a: Asset) => exists(join(dir(root, a), 'ready.json'))
export async function capabilities() {
  const check = async (args: string[]) =>
    run(ff, [...base, ...args, '-f', 'null', '-'], { windowsHide: true, timeout: 6000 }).then(
      () => true,
      () => false,
    )
  const src = ['-f', 'lavfi', '-i', 'color=size=256x256', '-frames:v', '1']
  const cuda = await check([
    '-init_hw_device',
    'cuda',
    ...src,
    '-vf',
    'format=nv12,hwupload_cuda,hwdownload,format=nv12',
  ])
  for (const enc of ['h264_nvenc', 'h264_qsv', 'h264_amf'])
    if (await check([...src, '-c:v', enc]))
      return { cpu: cpus()[0].model, ram: totalmem(), cuda, encoder: enc }
  return { cpu: cpus()[0].model, ram: totalmem(), cuda, encoder: 'CPU' }
}
export async function asset(info: Media, file: string, rate: Rate): Promise<Asset> {
  const s = await stat(file)
  if (!s.isFile()) throw Error('Choose a media file.')
  const key = createHash('sha256')
    .update(JSON.stringify([file, s.size, s.mtimeMs, rate, info.frames, info.kind, 'v1']))
    .digest('hex')
  return { file, key, info, rate }
}
export async function inspect(file: string, project: string, rate: Rate, id = uid() as string) {
  if (!/\.(mp4|mkv|mov|m4v|avi|webm|mp3|wav|m4a|aac|ogg|flac|opus|png|jpe?g|webp|bmp)$/i.test(file))
    throw Error('Choose a local video, image or audio file.')
  const { stdout } = await run(
    probe,
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      file,
    ],
    { windowsHide: true, timeout: 30000 },
  )
  const data = JSON.parse(stdout)
  const video = data.streams.find(
    (s: { codec_type: string; disposition?: { attached_pic?: number } }) =>
      s.codec_type === 'video' && !s.disposition?.attached_pic,
  )
  const audio = data.streams.some((s: { codec_type: string }) => s.codec_type === 'audio')
  if (!video && !audio) throw Error('No readable audio or video in ' + basename(file))
  const image = video && /\.(png|jpe?g|webp|bmp)$/i.test(file)
  const rotation = Number(
    video?.side_data_list?.find((x: { rotation?: number }) => x.rotation != null)?.rotation ??
      video?.tags?.rotate ??
      0,
  )
  const swap = Math.abs(rotation) % 180 === 90
  const seconds = image ? 5 : Number(video?.duration ?? data.format.duration)
  if (!Number.isFinite(seconds) || seconds <= 0)
    throw Error('No duration for ' + basename(file) + '. Remux it to MP4 or WAV.')
  const info = media.parse({
    id,
    name: basename(file),
    path: relativePath(project, file),
    kind: image ? 'image' : video ? 'video' : 'audio',
    audio,
    frames: Math.max(1, Math.round(seconds * fps(rate))),
    width: (swap ? video?.height : video?.width) ?? 0,
    height: (swap ? video?.width : video?.height) ?? 0,
  })
  return asset(info, file, rate)
}
function filter(a: Asset, start: number, count: number) {
  return a.info.kind === 'image'
    ? 'null'
    : 'fps=' +
        a.rate +
        ':start_time=0:round=near,tpad=stop_mode=clone:stop_duration=1,trim=start_frame=' +
        start +
        ':end_frame=' +
        (start + count)
}
type Progress = (value: number) => Promise<void>
export async function proxies(root: string, a: Asset, progress: Progress, signal: AbortSignal) {
  const total = a.info.kind === 'image' ? 1 : a.info.frames
  await mkdir(dir(root, a), { recursive: true })
  for (let f = 0; f < total; f += chunk) {
    signal.throwIfAborted()
    const dst = part(root, a, f),
      temp = dst + '.partial',
      n = Math.min(chunk, total - f)
    if (!(await exists(join(dst, 'ok')))) {
      await rm(temp, { recursive: true, force: true })
      await mkdir(temp)
      const args = [...base, '-filter_threads', '2', ...input(a)]
      if (a.info.kind !== 'audio') {
        const ratio = Math.min(1, 960 / Math.max(a.info.width, a.info.height))
        const w = Math.max(1, Math.round(a.info.width * ratio)),
          h = Math.max(1, Math.round(a.info.height * ratio))
        args.push(
          '-map',
          '0:V:0',
          '-vf',
          filter(a, f, n) + ',scale=' + w + ':' + h + ':flags=bicubic',
          '-fps_mode',
          'passthrough',
          '-threads',
          '2',
          '-compression_level',
          '1',
          '-start_number',
          '0',
          join(temp, '%d.png'),
        )
      }
      if (a.info.audio) {
        const first = samples(a.rate, f),
          last = samples(a.rate, f + n)
        args.push(
          '-map',
          '0:a:0',
          '-af',
          'aresample=48000:async=1:first_pts=0,apad,atrim=start_sample=' + first + ':end_sample=' + last,
          '-ar',
          '48000',
          '-ac',
          '2',
          '-f',
          'f32le',
          join(temp, 'audio.raw'),
        )
      }
      await run(ff, args, { windowsHide: true, signal })
      if (a.info.kind !== 'audio' && !(await exists(join(temp, n - 1 + '.png'))))
        throw Error('Incomplete video proxy for ' + a.info.name + '. Check the clip duration.')
      if (
        a.info.audio &&
        (await stat(join(temp, 'audio.raw'))).size !== 8 * (samples(a.rate, f + n) - samples(a.rate, f))
      )
        throw Error('Incomplete audio. Check the source and retry.')
      await writeFile(join(temp, 'ok'), '')
      await rename(temp, dst)
    }
    await progress((f + n) / total)
  }
  if (a.info.kind !== 'audio')
    await run(
      ff,
      [
        ...base,
        '-y',
        '-i',
        join(part(root, a, 0), '0.png'),
        '-vf',
        'scale=240:-1',
        '-frames:v',
        '1',
        join(dir(root, a), 'thumb.jpg'),
      ],
      { windowsHide: true, signal },
    )
  await atomic(join(dir(root, a), 'ready.json'), { total })
}
export async function thumb(root: string, a: Asset) {
  if (a.info.kind === 'audio') return ''
  return 'data:image/jpeg;base64,' + (await readFile(join(dir(root, a), 'thumb.jpg'), 'base64'))
}
// Absolute sample boundaries keep the fractional frame rates exact at edits.
export async function mix(root: string, { p, assets }: Snapshot, f: number, count: number) {
  if (p.clips.some((c) => c.keys || c.sound)) return advancedMix(root, { p, assets }, f, count)
  const sample = (frame: number) => samples(p.rate, frame)
  const out = new Float32Array((sample(f + count) - sample(f)) * 2)
  for (const c of p.clips) {
    const a = assets[c.media]
    if (c.title || !a?.info.audio || !c.volume || p.tracks.some((t) => t.id === c.track && t.muted))
      continue
    for (let i = Math.max(f, c.start); i < Math.min(f + count, end(c));) {
      const src = i - c.start + c.offset,
        base = src - (src % chunk)
      const n = Math.min(chunk - (src % chunk), f + count - i, end(c) - i)
      const data = await readFile(join(part(root, a, src), 'audio.raw'))
      const pcm = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
      const to = 2 * (sample(i) - sample(f)),
        from = 2 * (sample(src) - sample(base)),
        len = 2 * (sample(i + n) - sample(i))
      for (let j = 0; j < len; j++) out[to + j] += (pcm[from + j] ?? 0) * c.volume
      i += n
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i]))
  return out
}
// Bounded, forward-only reader. FFmpeg owns frame-rate conversion and rotation.
class Decoder {
  proc
  iter
  pending = Buffer.alloc(0) as Buffer
  error = ''
  constructor(
    public a: Asset,
    public next: number,
  ) {
    this.proc = spawn(
      ff,
      [
        ...base,
        '-filter_threads',
        '2',
        ...input(a),
        '-map',
        '0:V:0',
        '-vf',
        filter(a, next, a.info.frames - next),
        '-fps_mode',
        'passthrough',
        '-threads',
        '2',
        '-pix_fmt',
        'rgba',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { windowsHide: true },
    )
    this.proc.stderr.on('data', (b) => (this.error = String(b)))
    this.proc.on('error', (e) => (this.error = e.message))
    this.iter = this.proc.stdout[Symbol.asyncIterator]()
  }
  async read() {
    const bytes = new Uint8Array(this.a.info.width * this.a.info.height * 4)
    for (let i = 0; i < bytes.length;) {
      if (!this.pending.length) {
        const value = await this.iter.next()
        if (value.done) throw Error(this.error || 'Unexpected end of ' + this.a.info.name)
        this.pending = value.value
      }
      const n = Math.min(bytes.length - i, this.pending.length)
      bytes.set(this.pending.subarray(0, n), i)
      i += n
      this.pending = this.pending.subarray(n)
    }
    this.next++
    return bytes
  }
  close() {
    this.proc.kill()
    this.proc.stdout.destroy()
  }
}
export class Pictures {
  decoders = new Map<string, Decoder>()
  stills = new Map<string, Uint8Array>()
  close() {
    for (const d of this.decoders.values()) d.close()
    this.decoders.clear()
    this.stills.clear()
  }
  async get(
    root: string,
    { p, assets }: Snapshot,
    f: number,
    mode: 'half' | 'quarter' | 'full',
  ): Promise<Picture> {
    const active = layers(p, f).filter((c) => c.title || assets[c.media]?.info.kind !== 'audio')
    for (const [id, d] of this.decoders)
      if (!active.some((c) => c.id === id)) {
        d.close()
        this.decoders.delete(id)
      }
    for (const id of this.stills.keys()) if (!active.some((c) => c.id === id)) this.stills.delete(id)
    const result: Layer[] = []
    for (const clip of active) {
      const a = assets[clip.media]
      if (!a) throw Error('Missing media. Relink it in the bin.')
      if (clip.title) {
        result.push({ clip, w: p.width, h: p.height, encoded: false, bytes: new Uint8Array() })
        continue
      }
      const { width: w, height: h, kind } = a.info,
        time = kind === 'image' ? 0 : clamp(value(clip, 'source', f), 0, a.info.frames - 1),
        src = Math.round(time)
      if (clip.smooth && Math.abs(time - src) > 0.25) {
        const i = Math.floor(time),
          path = join(part(root, a, i), (i % chunk) + '.png.flow')
        if (await exists(path)) {
          result.push({ clip, w, h, encoded: true, bytes: await readFile(path) })
          continue
        }
      }
      if (mode !== 'full') {
        const bytes = await readFile(join(part(root, a, src), (src % chunk) + '.png'))
        result.push({ clip, w, h, encoded: true, bytes })
      } else {
        if (kind === 'image' && this.stills.has(clip.id)) {
          result.push({ clip, w, h, encoded: false, bytes: this.stills.get(clip.id)! })
          continue
        }
        let d = this.decoders.get(clip.id)
        if (!d || d.next !== src || d.a.key !== a.key) {
          d?.close()
          d = new Decoder(a, src)
          this.decoders.set(clip.id, d)
        }
        const bytes = await d.read()
        result.push({ clip, w, h, encoded: false, bytes })
        if (kind === 'image') this.stills.set(clip.id, bytes)
        if (kind === 'image' || f + 1 === end(clip)) {
          d.close()
          this.decoders.delete(clip.id)
        }
      }
    }
    for (const l of result)
      if (!l.clip.title && l.clip.effects?.some((x) => x.type === 'Echo')) {
        const a = assets[l.clip.media],
          i =
            a.info.kind === 'image'
              ? 0
              : clamp(
                  Math.round(value(l.clip, 'source', Math.max(l.clip.start, f - 5))),
                  0,
                  a.info.frames - 1,
                )
        l.echo = await readFile(join(part(root, a, i), (i % chunk) + '.png'))
      }
    for (const l of result)
      if (
        l.clip.matte ||
        (!l.clip.title &&
          (['Subject', 'Background'].includes(l.clip.rig?.ai ?? '') ||
            l.clip.effects?.some((x) => x.mask === 'Subject' || x.mask === 'Background')))
      ) {
        const a = assets[l.clip.media],
          i =
            a.info.kind === 'image'
              ? 0
              : clamp(Math.round(value(l.clip, 'source', f)), 0, a.info.frames - 1)
        const path = join(part(root, a, i), (i % chunk) + '.png.matte')
        if (!(await exists(path))) throw Error('Matte not ready. Build the subject matte first.')
        l.mask = await readFile(path)
      }
    // Echo, time displacement and motion blur read neighbouring proxy images.
    for (const l of result) {
      const c = l.clip,
        a = assets[c.media]
      if (c.title || a.info.kind !== 'video') continue
      const still = (src: number) => {
        const i = clamp(Math.round(src), 0, a.info.frames - 1)
        return readFile(join(part(root, a, i), (i % chunk) + '.png'))
      }
      const echo =
        (c.rig?.echo ?? 0) > 0 || c.rig?.react?.some((r) => r.target === 'echo' && r.amount > 0)
      if (echo || (c.rig?.time ?? 0) > 0)
        l.past = await Promise.all(
          Array.from({ length: 5 }, (_, i) =>
            still(value(c, 'source', Math.max(c.start, f - (i + 1) * (c.rig?.delay ?? 3)))),
          ),
        )
      if ((c.rig?.flow ?? 0) > 0) {
        const src = value(c, 'source', f)
        l.next = { bytes: await still(src + Math.max(1, c.rig?.step ?? 1)), t: 0 }
      }
    }
    const scale = mode === 'full' ? 1 : mode === 'half' ? 2 : 4
    return {
      ratio: scale,
      frame: f,
      width: Math.ceil(p.width / scale),
      height: Math.ceil(p.height / scale),
      layers: attachParents(result, p, f),
    }
  }
}
type Render = (pic: Picture) => Promise<Uint8Array>
export async function encode(
  root: string,
  id: string,
  snap: Snapshot,
  dest: string,
  overwrite: boolean,
  render: Render,
  progress: Progress,
  signal: AbortSignal,
) {
  const { p } = snap,
    total = duration(p)
  if (!total) throw Error('Place a clip before exporting.')
  if (!overwrite && (await exists(dest))) throw Error('Choose a new export name.')
  const folder = join(root, 'renders', id)
  await mkdir(folder, { recursive: true })
  const pictures = new Pictures(),
    list: string[] = []
  const timescale = p.rate.split('/')[0]
  let completed = 0,
    previous: Picture | undefined,
    last: Uint8Array | undefined
  try {
    for (let f = 0; f < total; f += chunk) {
      const n = Math.min(chunk, total - f),
        path = join(folder, String(f))
      signal.throwIfAborted()
      list.push("file '" + f + ".mp4'")
      if (!(await exists(path + '.ok'))) {
        const proc = spawn(
          ff,
          [
            ...base,
            '-y',
            '-f',
            'rawvideo',
            '-pixel_format',
            'rgba',
            '-video_size',
            p.width + 'x' + p.height,
            '-framerate',
            p.rate,
            '-i',
            'pipe:0',
            '-vf',
            'vflip,format=yuv420p',
            '-c:v',
            'libx264',
            '-threads',
            '4',
            '-preset',
            'fast',
            '-crf',
            '14',
            '-bf',
            '0',
            '-video_track_timescale',
            timescale,
            path + '.mp4',
          ],
          { windowsHide: true, signal },
        )
        let error = ''
        proc.stderr.on('data', (b) => (error += String(b)))
        proc.stdin.on('error', () => {})
        const closed = new Promise<number | null>((resolve) => {
          proc.on('error', (e) => {
            error = e.message
            resolve(-1)
          })
          proc.on('close', resolve)
        })
        try {
          for (let i = f; i < f + n; i++) {
            signal.throwIfAborted()
            const picture = await pictures.get(root, snap, i, 'full')
            // Frozen images and contiguous identical frames can reuse exact RGBA pixels.
            const same =
              previous &&
              picture.layers.length === previous.layers.length &&
              picture.layers.every((l, k) => {
                const old = previous!.layers[k]
                return (
                  !l.clip.rig &&
                  !l.clip.pin &&
                  !l.clip.masks &&
                  !l.clip.keys &&
                  !l.clip.title &&
                  !l.clip.effects?.length &&
                  !l.clip.transition &&
                  old.clip === l.clip &&
                  (l.bytes === old.bytes || isDeepStrictEqual(l.bytes, old.bytes))
                )
              })
            const pixels: Uint8Array = same && last ? last : await render(picture)
            previous = picture
            last = pixels
            if (pixels.length !== p.width * p.height * 4)
              throw Error('Renderer returned an invalid frame.')
            if (proc.stdin.destroyed) throw Error(error || 'Encoder stopped. Check free disk space.')
            await new Promise<void>((ok, fail) => proc.stdin.write(pixels, (e) => (e ? fail(e) : ok())))
            if ((i + 1) % 12 === 0) await progress((i + 1) / (total + 1))
          }
          proc.stdin.end()
          if ((await closed) !== 0) throw Error(error || 'Encoder stopped.')
        } finally {
          if (proc.exitCode === null) proc.kill()
        }
        const pcm = await mix(root, snap, f, n)
        await writeFile(path + '.pcm', Buffer.from(pcm.buffer))
        await atomic(path + '.ok', { frames: n })
      }
      completed += n
      await progress(completed / (total + 1))
    }
  } finally {
    pictures.close()
  }
  // Encode audio just once so AAC priming cannot accumulate at piece boundaries.
  await writeFile(join(folder, 'list.txt'), list.join('\n') + '\n')
  async function* audio() {
    for (let i = 0; i < total; i += chunk) yield* createReadStream(join(folder, i + '.pcm'))
  }
  await pipeline(audio(), createWriteStream(join(folder, 'mix.raw')), { signal })
  const tmp = dest + '.' + id + '.partial.mp4'
  const hasAudio = p.clips.some((c) => snap.assets[c.media].info.audio)
  const sound = hasAudio
    ? ['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', 'mix.raw', '-c:a', 'aac', '-b:a', '256k']
    : []
  await run(
    ff,
    [
      ...base,
      '-y',
      '-f',
      'concat',
      '-i',
      'list.txt',
      ...sound,
      '-c:v',
      'copy',
      '-video_track_timescale',
      timescale,
      '-movflags',
      '+faststart',
      tmp,
    ],
    { cwd: folder, windowsHide: true, signal },
  )
  const { stdout } = await run(
    probe,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=nb_frames',
      '-of',
      'csv=p=0',
      tmp,
    ],
    { windowsHide: true },
  )
  if (Number(stdout) !== total) throw Error('Frame count mismatch. Keep the source files and retry.')
  signal.throwIfAborted()
  if (overwrite) await rename(tmp, dest)
  else {
    const { link, unlink } = await import('node:fs/promises')
    await link(tmp, dest)
    await unlink(tmp)
  }
  await rm(folder, { recursive: true, force: true })
}
