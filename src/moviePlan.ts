import { duration, end, fps, type Project } from './model'
export type Container = 'mp4' | 'webm'
export type Range = { from: number; to: number; ratio: 1 | 2; audio: boolean }
export type Movie = Range & { format: Container }
export type MovieBridge = {
  supported(r: Range): Promise<Container[]>
  render(
    rev: number,
    options: Movie,
    signal: AbortSignal,
    progress: (done: number) => void,
  ): Promise<Blob>
}
export const audioRate = 192000
export const limit = 256 * 1024 ** 2
export function hasSound(p: Project, from: number, to: number) {
  const solo = p.tracks.some((t) => t.mix?.solo)
  const muted = new Set(
    p.tracks
      .filter((t) => t.muted || t.mix?.silent || t.mix?.gain === 0 || (solo && !t.mix?.solo))
      .map((t) => t.id),
  )
  const sources = new Set(p.media.filter((m) => m.audio).map((m) => m.id))
  return p.clips.some(
    (c) =>
      !c.title &&
      sources.has(c.media) &&
      !muted.has(c.track) &&
      c.start < to &&
      end(c) > from &&
      (c.volume > 0 || !!c.keys?.volume?.length),
  )
}
export function plan(p: Project, r: Range) {
  const { from, to, ratio } = r
  const width = p.width / ratio,
    height = p.height / ratio,
    frameRate = fps(p.rate)
  const bitrate = Math.round(Math.max(800000, Math.min(45000000, width * height * frameRate * 0.14)))
  const seconds = (to - from) / frameRate
  const bytes = ((bitrate + (r.audio ? audioRate : 0)) * seconds) / 8
  const problem =
    !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > duration(p) || from >= to
      ? 'Choose a valid range of whole frames.'
      : width % 2 || height % 2 || width < 16 || height < 16
        ? 'Use full size for this project.'
        : bytes > limit
          ? 'Select a shorter range or reduce the size. The browser export limit is 256 MB.'
          : ''
  return { width, height, frameRate, bitrate, seconds, bytes, problem }
}
