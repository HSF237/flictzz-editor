import { end, fps, type Clip, type Project } from './model'

// Editor produces a new validated project on each revision. Tracks cannot
// overlap themselves, so only the preceding start can cover a given frame.
function index(p: Project) {
  const kinds = new Map(p.media.map((m) => [m.id, m.kind]))
  const tracks = new Map(p.tracks.filter((t) => !t.muted).map((t) => [t.id, [] as Clip[]]))
  const video: Clip[] = []
  for (const c of p.clips) {
    const track = tracks.get(c.track)
    if (!track) continue
    const kind = kinds.get(c.media)
    if (c.title || kind !== 'audio') track.push(c)
    if (!c.title && kind === 'video') video.push(c)
  }
  const order = (a: Clip, b: Clip) => a.start - b.start
  return {
    tracks: [...tracks.values()].filter((t) => t.length).map((t) => t.sort(order)),
    video: video.sort(order),
    ahead: fps(p.rate) * 0.55,
  }
}
const cache = new WeakMap<Project, ReturnType<typeof index>>()
function sequence(p: Project) {
  let data = cache.get(p)
  if (!data) cache.set(p, (data = index(p)))
  return data
}
function nextStart(clips: Clip[], frame: number) {
  let lo = 0,
    hi = clips.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (clips[mid].start <= frame) lo = mid + 1
    else hi = mid
  }
  return lo
}
export function visible(p: Project, f: number) {
  const layers: Clip[] = []
  for (const track of sequence(p).tracks) {
    const c = track[nextStart(track, f) - 1]
    if (c && end(c) > f) layers.push(c)
  }
  return layers
}
export function upcomingVideo(p: Project, f: number) {
  const { video, ahead } = sequence(p)
  const first = nextStart(video, f)
  let last = first
  while (last < video.length && last - first < 3 && video[last].start <= f + ahead) last++
  return video.slice(first, last)
}
