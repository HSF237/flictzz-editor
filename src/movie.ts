import { attachParents } from './rig'
import {
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  BufferTarget,
  CanvasSource,
  AudioBufferSource,
  canEncodeVideo,
  canEncodeAudio,
  Input,
  BlobSource,
  ALL_FORMATS,
  CanvasSink,
} from 'mediabunny'
import { end, fps, type Clip, type Project } from './model'
import { value } from './motion'
import { visible } from './sequence'
import { leave, sourceFile, sound } from './webMedia'
import { seekImage } from './webFrames'
import type { Layer } from './shared'
import { needsNext, needsPast, packPast, plan as sources, seconds } from './webFrames'
import { attachAI, needsAI, prepareAI, readyShare } from './webAI'
import { renderMovieFrame } from './player'
import { audioRate, limit, plan, type Movie, type Container, type Range } from './moviePlan'

const codecs = { mp4: { video: 'avc', audio: 'aac' }, webm: { video: 'vp9', audio: 'opus' } } as const
let aac: Promise<void> | undefined
async function audioSupported(codec: 'aac' | 'opus') {
  const config = { numberOfChannels: 2, sampleRate: 48000, bitrate: audioRate }
  if (await canEncodeAudio(codec, config)) return true
  if (codec !== 'aac' || typeof WebAssembly === 'undefined') return false
  // Install the optional local AAC encoder once, only on platforms missing AAC.
  aac ??= import('@mediabunny/aac-encoder')
    .then((module) => module.registerAacEncoder())
    .catch((e) => {
      aac = undefined
      throw e
    })
  await aac
  return canEncodeAudio(codec, config)
}
export async function supported(p: Project, r: Range) {
  const { width, height, bitrate, frameRate, problem } = plan(p, r)
  if (problem) return []
  const formats: Container[] = ['mp4', 'webm']
  const ok = await Promise.all(
    formats.map(async (format) => {
      try {
        const { video, audio } = codecs[format]
        return (
          (await canEncodeVideo(video, { width, height, bitrate, frameRate })) &&
          (!r.audio || (await audioSupported(audio)))
        )
      } catch {
        return false
      }
    }),
  )
  return formats.filter((_, i) => ok[i])
}

// One forward decoder per visible video clip. The timestamp iterator also handles
// repeated frames and source keyframes. Release each decoder at the end of its cut.
async function* images(
  p: Project,
  c: Clip,
  list: Iterable<number>,
  source: (f: number) => number,
): AsyncGenerator<ImageBitmap> {
  const file = sourceFile(c.media)
  if (!file) throw Error('Missing source video. Reopen the project and try again.')
  const wanted = [...list]
  let done = 0
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (track && (await track.canDecode())) {
      const sink = new CanvasSink(track, { poolSize: 2, alpha: true })
      function* times() {
        for (const i of wanted) yield source(i)
      }
      for await (const frame of sink.canvasesAtTimestamps(times())) {
        if (!frame) break
        const { canvas } = frame
        const bitmap = await createImageBitmap(canvas, { premultiplyAlpha: 'none' })
        yield bitmap
        done++
      }
    }
  } catch {
    // Some formats only work with the browser's native file player.
  } finally {
    input.dispose()
  }
  for (; done < wanted.length; done++) yield await seekImage(c.media, source(wanted[done]))
}
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i)
/** Every layer with the earlier and following source images its effects need. */
async function* frames(p: Project, c: Clip, first: number, r: Range): AsyncGenerator<Layer> {
  const list = range(first, Math.min(end(c), r.to)),
    hz = fps(p.rate)
  const plain = (f: number) => Math.max(0, value(c, 'source', f) / hz) + 0.001
  const next = needsNext(c),
    past = needsPast(c)
  const main = images(p, c, list, next ? (f) => seconds(c, p, sources(c, p, f).now) : plain)
  const following = next ? images(p, c, list, (f) => seconds(c, p, sources(c, p, f).next)) : undefined
  const earlier = past
    ? range(0, 5).map((i) => images(p, c, list, (f) => seconds(c, p, sources(c, p, f).past[i])))
    : []
  try {
    for (const f of list) {
      const { value: bitmap } = await main.next()
      if (!bitmap) throw Error('Missing video at frame ' + f)
      const { width: w, height: h } = bitmap
      const layer: Layer = { clip: c, w, h, encoded: false, bytes: new Uint8Array(), bitmap }
      if (following) {
        const { value: b } = await following.next()
        if (b) layer.next = { bitmap: b, t: sources(c, p, f).t }
      }
      if (past) {
        const shots = (await Promise.all(earlier.map((g) => g.next()))).map((x) => x.value || undefined)
        // Trails are soft. Three quarters of full HD keeps the atlas within texture limits.
        const s = Math.min(1, 1280 / Math.max(w, h))
        layer.atlas = await packPast(shots, Math.round(w * s), Math.round(h * s))
        for (const s of shots) s?.close()
      }
      yield layer
    }
  } finally {
    for (const g of [main, following, ...earlier]) await g?.return(undefined)
  }
}
/** Average number of project frames per source image, from the file's own timestamps. */
export async function imageStep(id: string, hz: number) {
  const input = new Input({ source: new BlobSource(sourceFile(id)!), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack()
    const rate = track ? (await track.computePacketStats(120)).averagePacketRate : 0
    if (!(rate > 1)) throw Error('Could not read the frame rate of this video.')
    return Math.max(0.1, Math.min(16, +(hz / rate).toFixed(4)))
  } finally {
    input.dispose()
  }
}
/** Analyse a clip for cutout or depth before it is played or exported. */
export const prepareClip = (
  p: Project,
  c: Clip,
  signal: AbortSignal,
  progress: (share: number) => void,
  still: (c: Clip) => Promise<Layer>,
) =>
  prepareAI(
    c,
    p,
    async function* (wanted) {
      if (p.media.find((m) => m.id === c.media)?.kind === 'image') yield (await still(c)).bitmap!
      else
        yield* images(
          p,
          c,
          wanted,
          needsNext(c)
            ? (f) => seconds(c, p, sources(c, p, f).now)
            : (f) => Math.max(0, value(c, 'source', f) / fps(p.rate)) + 0.001,
        )
    },
    signal,
    progress,
  )
async function addSound(track: AudioBufferSource, p: Project, f: number, count: number) {
  const pcm = await sound(p, f, count)
  const buffer = new AudioBuffer({ numberOfChannels: 2, sampleRate: 48000, length: pcm.length / 2 })
  for (let channel = 0; channel < 2; channel++) {
    const out = buffer.getChannelData(channel)
    for (let i = 0; i < out.length; i++) out[i] = pcm[2 * i + channel]
  }
  await track.add(buffer)
}
export async function renderMovie(
  p: Project,
  r: Movie,
  signal: AbortSignal,
  progress: (done: number) => void,
  still: (c: Clip) => Promise<Layer>,
) {
  const { width, height, frameRate, bitrate, problem } = plan(p, r)
  if (problem) throw Error(problem)
  if (!(await supported(p, r)).includes(r.format))
    throw Error('Codec unavailable. Choose another format or a smaller size.')
  signal.throwIfAborted()
  const target = new BufferTarget()
  let tooLarge = false
  target.onwrite = (_, to) => {
    if (to > limit) tooLarge = true
  }
  const format = r.format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat()
  const output = new Output({ format, target })
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  // A readable 2D canvas. Handing the painter's GPU image straight to the encoder can
  // fail partway through an export when the graphics process is under load.
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
  const video = new CanvasSource(canvas, { codec: codecs[r.format].video, bitrate, keyFrameInterval: 2 })
  const audio = r.audio
    ? new AudioBufferSource({ codec: codecs[r.format].audio, bitrate: audioRate })
    : undefined
  output.addVideoTrack(video, { frameRate })
  if (audio) output.addAudioTrack(audio)
  const readers = new Map<Clip, ReturnType<typeof frames>>()
  const videos = new Set(p.media.filter((m) => m.kind === 'video').map((m) => m.id))
  const large = 'Movie exceeded 256 MB. Try a shorter range or smaller size.'
  try {
    await output.start()
    let lastUpdate = 0
    // Following one chosen subject needs the whole clip first.
    for (const c of p.clips)
      if (c.rig?.subject && needsAI(c) && c.start < r.to && end(c) > r.from && readyShare(c, p) < 1)
        await prepareClip(p, c, signal, () => {}, still)
    for (let f = r.from; f < r.to; f++) {
      signal.throwIfAborted()
      if (tooLarge) throw Error(large)
      const offset = f - r.from
      if (audio && offset % 60 === 0) await addSound(audio, p, f, Math.min(60, r.to - f))
      for (const [clip, decoder] of readers)
        if (f >= end(clip)) {
          await decoder.return(undefined)
          readers.delete(clip)
        }
      const clips = visible(p, f)
      leave(clips, p, f)
      const layers: Layer[] = []
      try {
        for (const c of clips) {
          signal.throwIfAborted()
          if (c.title || !videos.has(c.media)) layers.push(await still(c))
          else {
            let decoder = readers.get(c)
            if (!decoder) readers.set(c, (decoder = frames(p, c, f, r)))
            const result = await decoder.next()
            if (result.done) throw Error('Missing video at frame ' + f)
            layers.push(result.value)
          }
          if (needsAI(c)) await attachAI(layers.at(-1)!, p, f, false)
        }
        const bitmap = await renderMovieFrame({
          width,
          height,
          ratio: r.ratio,
          frame: f,
          layers: attachParents(layers, p, f),
        })
        context.drawImage(bitmap, 0, 0)
        bitmap.close()
      } finally {
        for (const layer of layers) {
          layer.bitmap?.close()
          layer.atlas?.close()
          layer.next?.bitmap?.close()
        }
      }
      await video.add(offset / frameRate, 1 / frameRate)
      if (performance.now() - lastUpdate > 100 || f === r.to - 1) {
        progress(offset + 1)
        lastUpdate = performance.now()
      }
    }
    signal.throwIfAborted()
    await output.finalize()
    signal.throwIfAborted()
    if (!target.buffer?.byteLength) throw Error('The encoder returned an empty file.')
    if (tooLarge || target.buffer.byteLength > limit) throw Error(large)
    return new Blob([target.buffer], { type: 'video/' + r.format })
  } finally {
    for (const decoder of readers.values()) await decoder.return(undefined).catch(() => {})
    leave([], p, 0)
    if (output.state === 'started') await output.cancel().catch(() => {})
    canvas.width = 0
  }
}
