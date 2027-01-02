import { upcomingVideo } from './sequence'
import { peaks } from './peaks'
import { fps, samples, end, type Rate, type Media, type Clip, type Project } from './model'
import { mixBlocks } from './audioCore'
import { clamp, value } from './motion'
import type { Layer, State, Asset } from './shared'
const files = new Map<string, File>(),
  pcm = new Map<string, Float32Array>()
type Decoder = {
  media: string
  ready: Promise<HTMLVideoElement>
  video?: HTMLVideoElement
  request?: { f: number; moving: boolean; promise: Promise<HTMLVideoElement>; c: Clip }
  lastSeek: number
  prepared?: Clip
  preparing?: Promise<void>
}
const open = new Map<string, Decoder>()
export const waveforms: State['audio'] = {}
export const sourceFile = (id: string) => files.get(id)
export function restoreMedia(sources: Map<string, import('./webProjects').LocalSource>) {
  playback(false)
  for (const { video } of open.values()) if (video) close(video)
  open.clear()
  for (const id of files.keys()) discard(id)
  loading.clear()
  for (const [id, entry] of sources) {
    if (entry.audio) waveforms[id] = entry.audio
    files.set(id, entry.file)
  }
}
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
  if (!on) for (const { video } of open.values()) video?.pause()
}
// Cuts on the same unretimed source clock can share the decoder, including overlays.
const clock = (c: Clip) => (c.keys?.source?.length ? c.id : c.media + ':' + (c.offset - c.start))
function decoder(c: Clip) {
  const key = clock(c)
  let d = open.get(key)
  if (!d) {
    const entry: Decoder = {
      media: c.media,
      ready: Promise.resolve(take(c.media) ?? load(files.get(c.media)!)),
      lastSeek: -Infinity,
    }
    open.set(key, entry)
    entry.ready.then(
      (video) => {
        if (open.get(key) === entry) entry.video = video
        else close(video)
      },
      () => {
        if (open.get(key) === entry) open.delete(key)
      },
    )
    d = entry
  }
  return d
}
export function leave(active: Clip[], p: Project, f: number) {
  const upcoming = running ? upcomingVideo(p, f).filter((c) => files.has(c.media)) : []
  const clocks = new Set(active.map(clock))
  const prepare: Clip[] = []
  for (const c of upcoming) {
    const key = clock(c)
    if (clocks.has(key)) continue
    clocks.add(key)
    prepare.push(c)
  }
  for (const [id, d] of open)
    if (!clocks.has(id)) {
      if (d.video) close(d.video)
      open.delete(id)
    }
  for (const c of prepare) {
    const d = decoder(c)
    if (d.prepared === c) continue
    d.prepared = c
    // Seek once off the presentation path, including for trimmed or retimed cuts.
    d.preparing = d.ready
      .then(async (v) => {
        if (open.get(clock(c)) !== d || d.prepared !== c || !running) return
        v.pause()
        const t = sourceTime(c, p, c.start, v)
        if (Math.abs(v.currentTime - t) > 0.001) {
          const ready = wait(v, 'seeked')
          v.currentTime = t
          await ready
        }
      })
      .catch(() => {
        if (d.prepared === c) d.prepared = undefined
      })
  }
}
function sourceTime(c: Clip, p: Project, f: number, v: HTMLVideoElement) {
  return clamp((value(c, 'source', f) + 0.15) / fps(p.rate), 0, Math.max(0, v.duration - 0.001))
}
function wait(v: HTMLVideoElement, event: string) {
  return new Promise<void>((ok, fail) => {
    const finish = () => {
      clearTimeout(timer)
      v.removeEventListener(event, ready)
      v.removeEventListener('error', bad)
      v.removeEventListener('emptied', bad)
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
    v.addEventListener('emptied', bad)
  })
}
// Keep at most one freshly imported decoder warm for the first paint.
let warm: { id: string; video: HTMLVideoElement; timer: ReturnType<typeof setTimeout> } | undefined
function take(id: string) {
  if (!warm || warm.id !== id) return
  clearTimeout(warm.timer)
  const v = warm.video
  warm = undefined
  return v
}
function prime(id: string, video: HTMLVideoElement) {
  if (warm) close(take(warm.id)!)
  warm = {
    id,
    video,
    timer: setTimeout(() => {
      if (warm?.id === id) close(take(id)!)
    }, 8000),
  }
}
async function load(file: File, onMetadata?: (seconds: number) => void) {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  const loaded = wait(video, 'loadeddata')
  if (onMetadata)
    video.addEventListener('loadedmetadata', () => onMetadata(video.duration), { once: true })
  video.src = URL.createObjectURL(file)
  try {
    await loaded
    return video
  } catch (e) {
    close(video)
    throw e
  }
}
let reserved = 0
const available = () =>
  384 * 1024 ** 2 - reserved - [...pcm.values()].reduce((n, x) => n + x.byteLength, 0)
// Reuse the module worker across the batch, then release idle browser resources.
const idleWorkers = new Map<Worker, ReturnType<typeof setTimeout>>()
function waveWorker() {
  const idle = idleWorkers.keys().next().value
  if (idle) {
    clearTimeout(idleWorkers.get(idle))
    idleWorkers.delete(idle)
    return idle
  }
  return new Worker(new URL('./wave.worker.ts', import.meta.url), { type: 'module' })
}
async function analyse(audio: AudioBuffer, rate: Rate) {
  const l = new Float32Array(audio.length),
    r = new Float32Array(audio.length)
  audio.copyFromChannel(l, 0)
  audio.copyFromChannel(r, Math.min(1, audio.numberOfChannels - 1))
  // For very short cues worker startup costs more than the analysis.
  if (audio.length <= 144000) return peaks(l, r, rate)
  const worker = waveWorker()
  let success = false
  try {
    return await new Promise<{ raw: Float32Array; analysis: NonNullable<State['audio'][string]> }>(
      (ok, fail) => {
        worker.onmessage = (e) => {
          success = true
          ok(e.data)
        }
        worker.onerror = (e) => fail(Error(e.message))
        worker.postMessage({ l, r, rate }, [l.buffer, r.buffer])
      },
    )
  } finally {
    worker.onmessage = null
    worker.onerror = null
    if (success)
      idleWorkers.set(
        worker,
        setTimeout(() => {
          idleWorkers.delete(worker)
          worker.terminate()
        }, 12000),
      )
    else worker.terminate()
  }
}
export function discard(id: string) {
  const video = take(id)
  if (video) close(video)
  files.delete(id)
  pcm.delete(id)
  delete waveforms[id]
}
let audioDecoder: OfflineAudioContext | undefined
export async function ingest(
  file: File,
  rate: Rate,
  thumbs: Record<string, string>,
  first = false,
): Promise<Media> {
  const id = crypto.randomUUID(),
    audio = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name)
  let width = 0,
    height = 0,
    length = 0
  let sound: Promise<AudioBuffer | undefined> | undefined
  // Once duration is known, decode audio alongside the first image.
  function audioFor(seconds: number) {
    if (!sound && file.size < 256 * 1024 ** 2 && seconds * 48000 * 8 < available()) {
      const decoder = (audioDecoder ??= new OfflineAudioContext(2, 1, 48000))
      sound = file
        .arrayBuffer()
        .then((bytes) => decoder.decodeAudioData(bytes))
        .catch(() => undefined)
    }
  }
  if (!audio) {
    const v = await load(file, audioFor)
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
      thumbs[id] = thumb.toDataURL('image/jpeg', 0.78)
      if (first) prime(id, v)
    } finally {
      if (warm?.video !== v) close(v)
    }
  } else audioFor(0)
  const decoded = await sound
  if (decoded && decoded.length * 8 <= available()) {
    length = length || decoded.duration
    reserved += decoded.length * 8
    try {
      const { raw, analysis } = await analyse(decoded, rate)
      waveforms[id] = analysis
      pcm.set(id, raw)
    } finally {
      reserved -= decoded.length * 8
    }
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
export function videoAt(c: Clip, p: Project, f: number) {
  const d = decoder(c)
  if (
    d.request?.f === f &&
    d.request.moving === running &&
    (!c.keys?.source?.length || d.request.c === c)
  )
    return d.request.promise
  const promise = synchronize(c, p, f)
  d.request = { f, moving: running, promise, c }
  const clear = () => {
    if (d.request?.promise === promise) delete d.request
  }
  promise.then(clear, clear)
  return promise
}
async function synchronize(c: Clip, p: Project, f: number) {
  const d = decoder(c),
    v = d.video ?? (await d.ready)
  if (d.preparing) {
    const pending = d.preparing
    await pending
    if (d.preparing === pending) {
      d.preparing = undefined
      d.prepared = undefined
    }
  }
  const t = sourceTime(c, p, f, v)
  const normal = running && !c.keys?.source?.length
  let drift = t - v.currentTime
  const now = performance.now()
  if (!normal || (Math.abs(drift) > 0.18 && now - d.lastSeek > 400)) {
    d.lastSeek = normal ? now : -Infinity
    v.pause()
    if (Math.abs(v.currentTime - t) > 0.00001) {
      const done = wait(v, 'seeked')
      v.currentTime = t
      await done
      drift = t - v.currentTime
    }
  }
  if (running && normal) {
    const speed = Math.abs(drift) < 0.028 ? 1 : clamp(1 + drift * 0.7, 0.9, 1.1)
    if (Math.abs(v.playbackRate - speed) > 0.012 || (speed === 1 && v.playbackRate !== 1))
      v.playbackRate = speed
    if (v.paused && !v.ended) void v.play().catch(() => {})
  }
  return v
}
export async function shot(c: Clip, p: Project, f: number, ratio: number): Promise<Layer> {
  const v = await videoAt(c, p, f)
  const s = Math.min(
    1,
    (Math.max(p.width, p.height) * 1.2) / ratio / Math.max(v.videoWidth, v.videoHeight),
  )
  const w = Math.max(1, Math.round(v.videoWidth * s)),
    h = Math.max(1, Math.round(v.videoHeight * s))
  const bitmap = await createImageBitmap(v, {
    resizeWidth: w,
    resizeHeight: h,
    resizeQuality: 'low',
    premultiplyAlpha: 'none',
  })
  return { clip: c, w, h, encoded: false, bytes: new Uint8Array(), bitmap }
}
// Restored projects keep their original blobs and waveform previews. Decode
// only the soundtracks needed for the next scheduled block.
const loading = new Map<string, Promise<void>>()
async function ensureAudio(id: string, rate: Rate) {
  if (pcm.has(id)) return
  const file = files.get(id)
  if (!file) return
  let work = loading.get(id)
  if (!work) {
    work = (async () => {
      const decoder = (audioDecoder ??= new OfflineAudioContext(2, 1, 48000))
      const audio = await decoder.decodeAudioData(await file.arrayBuffer())
      if (file !== files.get(id)) return
      if (audio.length * 8 > available())
        throw Error('Audio memory limit reached. Try a shorter project.')
      reserved += audio.length * 8
      try {
        const { raw } = await analyse(audio, rate)
        if (file === files.get(id)) pcm.set(id, raw)
      } finally {
        reserved -= audio.length * 8
      }
    })()
    loading.set(id, work)
  }
  try {
    await work
  } finally {
    if (loading.get(id) === work) loading.delete(id)
  }
}
export async function sound(p: Project, start: number, count: number) {
  const missing = new Set(
    p.clips
      .filter(
        (c) =>
          !c.title &&
          c.start < start + count &&
          end(c) > start - Math.ceil(fps(p.rate) * 0.35) &&
          !pcm.has(c.media) &&
          waveforms[c.media] &&
          !p.tracks.some((t) => t.id === c.track && t.muted),
      )
      .map((c) => c.media),
  )
  for (const id of missing) await ensureAudio(id, p.rate)
  const tracks = p.clips.filter(
    (c) =>
      !c.title &&
      pcm.has(c.media) &&
      c.start < start + count &&
      end(c) > start &&
      !p.tracks.some((t) => t.id === c.track && t.muted),
  )
  if (
    !p.tracks.some((t) => t.mix) &&
    !p.clips.some((c) => c.sound?.duck) &&
    tracks.every(
      (c) =>
        !c.sound &&
        ![
          'volume',
          'pan',
          'pitch',
          'source',
          'limit',
          'bass',
          'mid',
          'treble',
          'compress',
          'reverb',
        ].some((k) => c.keys?.[k as keyof typeof c.keys]?.length),
    )
  ) {
    const from = samples(p.rate, start),
      to = samples(p.rate, start + count)
    const out = new Float32Array((to - from) * 2)
    for (const c of tracks) {
      const data = pcm.get(c.media)!,
        pos = Math.max(from, samples(p.rate, c.start))
      const src = 2 * (pos - samples(p.rate, c.start) + samples(p.rate, c.offset)),
        dst = 2 * (pos - from)
      const n = Math.min(2 * (Math.min(to, samples(p.rate, end(c))) - pos), data.length - src)
      if (n <= 0 || c.volume === 0) continue
      if (tracks.length === 1 && c.volume === 1) out.set(data.subarray(src, src + n), dst)
      else for (let i = 0; i < n; i++) out[dst + i] += clamp(data[src + i] * c.volume, -1, 1)
    }
    for (let i = 0; i < out.length; i++) out[i] = clamp(out[i], -1, 1)
    return out
  }
  const assets: Record<string, Asset> = {}
  for (const info of p.media)
    if (pcm.has(info.id)) assets[info.id] = { info, file: '', rate: p.rate, key: info.id }
  return mixBlocks({ p, assets }, start, count, async (a, n) =>
    pcm.get(a.key)!.subarray(samples(p.rate, n * 120) * 2, samples(p.rate, (n + 1) * 120) * 2),
  )
}
