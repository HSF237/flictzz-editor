import type { Plane } from './shared'
// Follow one chosen person or object through a run of masks by overlap.
export type Region = Uint8Array
function regions({ w, h, data }: Plane) {
  const label = new Int32Array(w * h),
    queue = new Int32Array(w * h)
  let count = 0
  for (let s = 0; s < label.length; s++) {
    if (label[s] || data[s] < 128) continue
    label[s] = ++count
    let a = 0,
      b = 1
    queue[0] = s
    while (a < b) {
      const i = queue[a++],
        x = i % w
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < label.length && !label[j] && data[j] >= 128) {
          label[j] = count
          queue[b++] = j
        }
    }
  }
  // Give soft edge pixels to the closest region, so hair is kept.
  let edge: number[] = []
  for (let i = 0; i < label.length; i++) if (label[i]) edge.push(i)
  for (let step = 0; step < 14 && edge.length; step++) {
    const next: number[] = []
    for (const i of edge) {
      const x = i % w
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < label.length && !label[j] && data[j] > 12) {
          label[j] = label[i]
          next.push(j)
        }
    }
    edge = next
  }
  return { label, count }
}
/** Keep one region. `prev` is the region on the neighbouring frame, `pick` a 0–1 point. */
export function keepSubject(mask: Plane, pick: { x: number; y: number }, prev?: Region) {
  const { w, h, data } = mask,
    { label, count } = regions(mask),
    region: Region = new Uint8Array(w * h)
  let id = 0
  if (prev) {
    const overlap = new Uint32Array(count + 1)
    for (let i = 0; i < label.length; i++) if (prev[i] && label[i]) overlap[label[i]]++
    for (let k = 1; k <= count; k++) if (overlap[k] > (id ? overlap[id] : 0)) id = k
  } else {
    let best = Infinity
    const px = pick.x * (w - 1),
      py = pick.y * (h - 1)
    for (let i = 0; i < label.length; i++)
      if (label[i]) {
        const d = (i % w) - px,
          e = Math.floor(i / w) - py
        if (d * d + e * e < best) {
          best = d * d + e * e
          id = label[i]
        }
      }
  }
  const out = new Uint8Array(w * h)
  if (id)
    for (let i = 0; i < out.length; i++)
      if (label[i] === id) {
        out[i] = data[i]
        region[i] = 1
      }
  // Hidden for a moment: remember the last place so the subject is found again.
  return { mask: { w, h, data: out }, region: id ? region : (prev ?? region) }
}
