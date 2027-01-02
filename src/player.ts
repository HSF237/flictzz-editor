import { fps, duration, samples } from './model'
import type { Picture, State } from './shared'
function compositor() {
  const worker = new Worker(new URL('./paint.worker.ts', import.meta.url), { type: 'module' })
  let seq = 0
  const waits = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>()
  worker.onmessage = ({ data: { id, result, error } }) => {
    const w = waits.get(id)
    waits.delete(id)
    if (error) w?.fail(Error(error))
    else w?.ok(result)
  }
  worker.onerror = (e) => {
    for (const w of waits.values()) w.fail(Error(e.message))
    waits.clear()
  }
  return <T>(pic: Picture, read = false) =>
    new Promise<T>((ok, fail) => {
      const id = ++seq
      waits.set(id, { ok, fail })
      worker.postMessage(
        { pic, id, read },
        // One encoded image can appear twice in a picture. Send only bitmaps and unique buffers.
        [
          ...new Set(
            pic.layers.flatMap((l) => [
              l.bitmap ?? l.bytes.buffer,
              ...(l.atlas ? [l.atlas] : []),
              ...(l.next?.bitmap ? [l.next.bitmap] : []),
            ]),
          ),
        ] as Transferable[],
      )
    })
}
const preview = compositor(),
  output = compositor()
export const renderMovieFrame = (pic: Picture) => output<ImageBitmap>(pic)
window.studio.render((pic) => output<Uint8Array>(pic, true))
export type Mode = 'half' | 'quarter' | 'full'
export class Player {
  generation = 0
  frame = 0
  playing = false
  busy = false
  pending = false
  draft = false
  mode: Mode = 'half'
  current: Mode = 'half'
  audio?: AudioContext
  nodes = new Set<AudioBufferSourceNode>()
  state!: State
  private lastUI = 0
  private meter: number[] = []
  private slow = 0
  constructor(
    public canvas: HTMLCanvasElement,
    public update: (f: number, playing: boolean, mode: Mode) => void,
    public error: (e: unknown) => void,
  ) {}
  async paint() {
    if (this.busy) {
      this.pending = true
      return
    }
    this.busy = true
    const start = performance.now(),
      token = this.generation,
      f = this.frame,
      s = this.state
    try {
      const valid = () => token === this.generation
      const direct = await window.studio.direct?.(s.revision, f, this.current, this.canvas, valid)
      if (!direct) {
        const pic = await window.studio.view(s.revision, f, this.current)
        if (!valid()) {
          for (const l of pic.layers) {
            l.bitmap?.close()
            l.atlas?.close()
            l.next?.bitmap?.close()
          }
          return
        }
        if (this.playing && this.draft)
          for (const layer of pic.layers)
            layer.clip = {
              ...layer.clip,
              effects: [],
              balance: undefined,
              lut: undefined,
              transition: undefined,
            }
        const bmp = await preview<ImageBitmap>(pic)
        if (!valid()) {
          bmp.close()
          return
        }
        if (this.canvas.width !== bmp.width) this.canvas.width = bmp.width
        if (this.canvas.height !== bmp.height) this.canvas.height = bmp.height
        if (window.studio.direct) {
          this.canvas.getContext('2d', { alpha: false })!.drawImage(bmp, 0, 0)
          bmp.close()
        } else this.canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bmp)
      }
      if (!valid()) return
      const now = performance.now(),
        cost = now - start
      this.canvas.dataset.frame = String(f)
      this.canvas.dataset.renderMs = cost.toFixed(1)
      if (this.playing) {
        this.meter.push(now)
        while (this.meter.length > 1 && this.meter[0] < now - 1000) this.meter.shift()
        this.slow = Math.max(0, this.slow + (cost > 32 ? 1 : -1))
        if (this.slow >= 2 && this.current === 'half') this.current = 'quarter'
      }
    } catch (e) {
      // A live edit invalidates an outstanding read. The corresponding state event requests a new frame.
      if (String(e).includes('Stale revision')) return
      if (token === this.generation) {
        this.stop()
        this.error(e)
      }
    } finally {
      this.busy = false
      if (this.pending) {
        this.pending = false
        void this.paint()
      }
    }
  }
  get presentations() {
    return this.meter.length
  }
  stop() {
    window.studio.playback?.(false)
    this.generation++
    this.playing = false
    this.meter = []
    this.slow = 0
    for (const n of this.nodes) {
      n.stop()
      n.disconnect()
    }
    this.nodes.clear()
    this.update(this.frame, false, this.current)
  }
  seek(f: number) {
    this.stop()
    this.frame = Math.max(0, Math.round(f))
    this.current = this.mode
    this.update(this.frame, false, this.current)
    if (this.state.p.clips.every((c) => this.state.ready.includes(c.media))) void this.paint()
    else {
      this.pending = false
      if (window.studio.direct) this.canvas.width = this.canvas.width
      else this.canvas.getContext('bitmaprenderer')?.transferFromImageBitmap(null)
      delete this.canvas.dataset.frame
    }
  }
  async play() {
    if (this.playing) {
      this.seek(this.frame)
      return
    }
    const { revision, p, ready } = this.state,
      total = Math.max(duration(p), this.state.reference?.frames ?? 0)
    if (!total) return
    if (p.clips.some((c) => !ready.includes(c.media)))
      return this.error('Wait for proxies or relink missing files.')
    if (this.frame >= total - 1) this.frame = 0
    const token = ++this.generation,
      start = this.frame,
      hz = fps(p.rate)
    this.playing = true
    window.studio.playback?.(true, this.draft)
    this.current = this.draft ? 'quarter' : this.mode === 'full' ? 'half' : this.mode
    this.update(this.frame, true, this.current)
    const audio = (this.audio ??= new AudioContext({ sampleRate: 48000 }))
    try {
      await audio.resume()
      let next = start,
        origin = 0,
        filling = false
      const schedule = async () => {
        if (filling || next >= total) return
        filling = true
        const count = Math.min(120, total - next)
        const pcm = await window.studio.mix(revision, next, count)
        if (token !== this.generation) return
        const buffer = audio.createBuffer(2, pcm.length / 2, 48000)
        const left = buffer.getChannelData(0),
          right = buffer.getChannelData(1)
        for (let i = 0; i < left.length; i++) {
          left[i] = pcm[2 * i]
          right[i] = pcm[2 * i + 1]
        }
        const node = audio.createBufferSource()
        node.buffer = buffer
        node.connect(audio.destination)
        this.nodes.add(node)
        node.onended = () => {
          this.nodes.delete(node)
          node.disconnect()
        }
        if (next === start) origin = audio.currentTime + 0.06
        const at = origin + (samples(p.rate, next) - samples(p.rate, start)) / 48000
        // Keep the project clock running after a delayed callback. Discard only late samples.
        const skip = Math.max(0, audio.currentTime - at)
        if (skip < buffer.duration) node.start(at + skip, skip)
        else {
          node.disconnect()
          this.nodes.delete(node)
        }
        next += count
        filling = false
      }
      const fail = (e: unknown) => {
        if (token === this.generation) {
          this.stop()
          this.error(e)
        }
      }
      await schedule()
      if (token !== this.generation) return
      void this.paint()
      const tick = () => {
        if (token !== this.generation) return
        const elapsed = Math.max(0, audio.currentTime - origin - (audio.outputLatency || 0))
        const f = start + Math.floor(elapsed * hz)
        if (f >= total) {
          this.seek(total - 1)
          return
        }
        if (next - f < hz) void schedule().catch(fail)
        if (this.frame !== f) {
          this.frame = f
          window.dispatchEvent(new CustomEvent('flictzz-playhead', { detail: f }))
          const now = performance.now()
          if (now - this.lastUI >= 90) {
            this.lastUI = now
            this.update(f, true, this.current)
          }
          void this.paint()
        }
        requestAnimationFrame(tick)
      }
      tick()
    } catch (e) {
      if (token === this.generation) {
        this.stop()
        this.error(e)
      }
    }
  }
}
