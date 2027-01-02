import { fps, type Project, type Clip } from './model'
import { value, clamp } from './motion'
import { sourceFile } from './webMedia'
export type MotionEvent = { frame: number; amount: number; dx: number; dy: number; cut: boolean }
export async function scanVideo(
  p: Project,
  c: Clip,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const file = sourceFile(c.media)
  if (!file || p.media.find((m) => m.id === c.media)?.kind !== 'video')
    throw Error('Choose a video clip first.')
  const v = document.createElement('video'),
    g = new OffscreenCanvas(48, 28).getContext('2d', { willReadFrequently: true })!
  const hz = fps(p.rate),
    step = Math.max(Math.ceil(c.length / 280), Math.round(hz / 9))
  const events: MotionEvent[] = []
  function wait(event: string) {
    return new Promise<void>((resolve, reject) => {
      const clean = () => {
        clearTimeout(timer)
        v.removeEventListener(event, ok)
        v.removeEventListener('error', fail)
        signal.removeEventListener('abort', fail)
      }
      const ok = () => {
        clean()
        resolve()
      }
      const fail = () => {
        clean()
        reject(Error(signal.aborted ? 'Canceled' : 'Could not read footage.'))
      }
      const timer = setTimeout(fail, 12000)
      v.addEventListener(event, ok)
      v.addEventListener('error', fail)
      signal.addEventListener('abort', fail)
    })
  }
  v.muted = true
  const url = URL.createObjectURL(file)
  try {
    const loaded = wait('loadeddata')
    v.src = url
    await loaded
    let prev: Uint8ClampedArray | undefined
    for (let i = 0; i < c.length; i += step) {
      signal.throwIfAborted()
      const time = clamp(value(c, 'source', i + c.start) / hz + 0.001, 0, v.duration - 0.001)
      if (Math.abs(time - v.currentTime) > 0.0001) {
        const done = wait('seeked')
        v.currentTime = time
        await done
      }
      g.drawImage(v, 0, 0, 48, 28)
      const buf = g.getImageData(0, 0, 48, 28).data
      if (prev) {
        let best = Infinity,
          dx = 0,
          dy = 0,
          delta = 0
        for (let a = -3; a <= 3; a++)
          for (let b = -3; b <= 3; b++) {
            let diff = 0
            for (let y = 3; y < 25; y += 2)
              for (let x = 3; x < 45; x += 2) {
                const index = 4 * (x + y * 48),
                  j = index + 4 * (a + 48 * b)
                diff +=
                  Math.abs(prev[j] - buf[index]) +
                  Math.abs(prev[j + 1] - buf[index + 1]) +
                  Math.abs(prev[j + 2] - buf[index + 2])
              }
            diff /= 11 * 21 * 3 * 255
            if (!a && !b) delta = diff
            diff += 0.001 * (a * a + b * b)
            if (diff < best) {
              best = diff
              dx = -a
              dy = -b
            }
          }
        events.push({ frame: i, amount: delta, dx, dy, cut: best > 0.28 })
      }
      prev = buf
      progress(Math.round((i / c.length) * 100))
    }
    return events
  } finally {
    v.removeAttribute('src')
    v.load()
    URL.revokeObjectURL(url)
  }
}
export function accents(events: MotionEvent[], hz: number) {
  const selected: MotionEvent[] = []
  for (const e of [...events].sort((a, b) => b.amount - a.amount)) {
    if (e.amount > 0.035 && selected.every((v) => Math.abs(e.frame - v.frame) > hz * 0.32))
      selected.push(e)
  }
  return selected.sort((a, b) => a.frame - b.frame)
}
