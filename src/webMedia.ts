import { fps, samples, type Rate, type Media, type Clip, type Project } from './model'
import { detect, mixBlocks } from './audioCore'
import { clamp, value } from './motion'
import type { Layer, State, Asset } from './shared'
const files = new Map<string, File>(),
  pcm = new Map<string, Float32Array>()
const open = new Map<string, { video: HTMLVideoElement; media: string; draw: HTMLCanvasElement }>()
export const waveforms: State['audio'] = {}
export const dynamicIds = () => [...files.keys()]
let running = false
function close(v: HTMLVideoElement) {
  v.pause()
  URL.revokeObjectURL(v.src)
  v.removeAttribute('src')
  v.load()
}
export function playback(on: boolean) {
  running = on
  if (!on) for (const { video } of open.values()) video.pause()
}
export function leave(clips: Clip[]) {
  for (const [id, d] of open)
    if (!clips.some((c) => c.id === id && c.media === d.media)) {
      close(d.video)
      open.delete(id)
    }
}
function wait(v: HTMLVideoElement, event: string) {
  return new Promise<void>((ok, fail) => {
    const finish = () => {
      clearTimeout(timer)
      v.removeEventListener(event, ready)
      v.removeEventListener('error', bad)
    }
    const ready = () => {
        finish()
        ok()
      },
      bad = () => {
        finish()
        fail(Error('Browser cannot decode this file. Try H.264 MP4 or VP9 WebM.'))
      }
    const timer = setTimeout(bad, 12000)
    v.addEventListener(event, ready)
    v.addEventListener('error', bad)
  })
}
async function load(file: File) {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  const loaded = wait(video, 'loadeddata')
  video.src = URL.createObjectURL(file)
  try {
    await loaded
    return video
  } catch (e) {
    close(video)
    throw e
  }
}
export async function ingest(file: File, rate: Rate, thumbs: Record<string, string>): Promise<Media> {
  const id = crypto.randomUUID(),
    audio = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name)
  let width = 0,
    height = 0,
    length = 0
  if (!audio) {
    const v = await load(file)
    try {
      width = v.videoWidth
      height = v.videoHeight
      length = v.duration
      if (!width || !height || !Number.isFinite(length))
        throw Error('Unsupported video duration or size.')
      const thumb = document.createElement('canvas')
      thumb.width = 280
      thumb.height = Math.round((280 * height) / width)
      thumb.getContext('2d')!.drawImage(v, 0, 0, thumb.width, thumb.height)
      thumbs[id] = thumb.toDataURL('image/jpeg', 0.82)
    } finally {
      close(v)
    }
  }
  let decoded: AudioBuffer | undefined
  // Limit encoded and decoded working sets. Large video remains seekable without decoding a soundtrack.
  const budget = 384 * 1024 ** 2 - [...pcm.values()].reduce((n, x) => n + x.byteLength, 0)
  if (file.size < 256 * 1024 ** 2 && length * 48000 * 8 < budget) {
    try {
      decoded = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await file.arrayBuffer())
    } catch {}
  }
  if (decoded && decoded.length * 8 <= budget) {
    length = length || decoded.duration
    const l = decoded.getChannelData(0),
      r = decoded.getChannelData(Math.min(decoded.numberOfChannels - 1, 1)),
      raw = new Float32Array(l.length * 2),
      wave: number[] = [],
      env: number[] = []
    let peak = 0,
      sum = 0,
      frame = 0
    for (let i = 0; i < l.length; i++) {
      raw[2 * i] = l[i]
      raw[2 * i + 1] = r[i]
      const a = Math.max(Math.abs(l[i]), Math.abs(r[i]))
      peak = Math.max(a, peak)
      sum += a * a
      if ((i + 1) % 240 === 0) {
        env.push(Math.sqrt(sum / 240))
        sum = 0
      }
      if (i + 1 >= samples(rate, frame + 1)) {
        wave.push(Math.round(peak * 255))
        peak = 0
        frame++
      }
    }
    waveforms[id] = { wave, grid: detect(env, rate) }
    pcm.set(id, raw)
  } else if (audio)
    throw Error('Unsupported sound or audio memory limit reached. Try a shorter WAV file.')
  files.set(id, file)
  return {
    id,
    kind: audio ? 'audio' : 'video',
    audio: pcm.has(id),
    width,
    height,
    path: file.name,
    name: file.name,
    frames: Math.max(1, Math.round(length * fps(rate))),
  }
}
export async function shot(c: Clip, p: Project, f: number, ratio: number): Promise<Layer> {
  let d = open.get(c.id)
  if (!d) {
    const video = await load(files.get(c.media)!)
    d = { media: c.media, video, draw: document.createElement('canvas') }
    open.set(c.id, d)
  }
  const { video: v, draw } = d
  const hz = fps(p.rate),
    t = clamp((value(c, 'source', f) + 0.15) / hz, 0, Math.max(0, v.duration - 0.001))
  const normal = running && !c.keys?.source?.length
  if (!normal || Math.abs(v.currentTime - t) > 0.065) {
    v.pause()
    if (Math.abs(v.currentTime - t) > 0.00001) {
      const done = wait(v, 'seeked')
      v.currentTime = t
      await done
    }
  }
  if (running && normal && v.paused) void v.play().catch(() => {})
  const s = Math.min(
    1,
    (Math.max(p.width, p.height) * 1.2) / ratio / Math.max(v.videoWidth, v.videoHeight),
  )
  const w = Math.max(1, Math.round(v.videoWidth * s)),
    h = Math.max(1, Math.round(v.videoHeight * s))
  if (draw.width !== w || draw.height !== h) {
    draw.width = w
    draw.height = h
  }
  const g = draw.getContext('2d', { willReadFrequently: true })!
  g.drawImage(v, 0, 0, w, h)
  return { clip: c, w, h, encoded: false, bytes: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer) }
}
export function sound(p: Project, start: number, count: number) {
  const assets: Record<string, Asset> = {}
  for (const info of p.media)
    if (pcm.has(info.id)) assets[info.id] = { info, file: '', rate: p.rate, key: info.id }
  return mixBlocks({ p, assets }, start, count, async (a, n) =>
    pcm.get(a.key)!.subarray(samples(p.rate, n * 120) * 2, samples(p.rate, (n + 1) * 120) * 2),
  )
}
