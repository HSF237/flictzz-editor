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
import { leave, shot, sourceFile, sound } from './webMedia'
import type { Layer } from './shared'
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
async function* frames(p: Project, c: Clip, first: number, r: Range): AsyncGenerator<Layer> {
  const file = sourceFile(c.media)
  if (!file) throw Error('Missing source video. Reopen the project and try again.')
  const stop = Math.min(end(c), r.to),
    hz = fps(p.rate)
  let f = first
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (track && (await track.canDecode())) {
      const sink = new CanvasSink(track, { poolSize: 2, alpha: true })
      function* times() {
        for (let i = first; i < stop; i++) yield Math.max(0, value(c, 'source', i) / hz) + 0.001
      }
      for await (const frame of sink.canvasesAtTimestamps(times())) {
        if (!frame) break
        const { canvas } = frame
        const bitmap = await createImageBitmap(canvas, { premultiplyAlpha: 'none' })
        yield {
          clip: c,
          w: bitmap.width,
          h: bitmap.height,
          encoded: false,
          bytes: new Uint8Array(),
          bitmap,
        }
        f++
      }
    }
  } catch {
    // Some formats only work with the browser's native file player.
  } finally {
    input.dispose()
  }
  for (; f < stop; f++) yield await shot(c, p, f, r.ratio)
}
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
  const context = canvas.getContext('bitmaprenderer')!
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
        }
        const bitmap = await renderMovieFrame({
          width,
          height,
          ratio: r.ratio,
          frame: f,
          layers: attachParents(layers, p, f),
        })
        context.transferFromImageBitmap(bitmap)
      } finally {
        for (const layer of layers) layer.bitmap?.close()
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
