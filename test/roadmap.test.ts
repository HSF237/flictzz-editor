import test from 'node:test'
import assert from 'node:assert/strict'
import { grey, opticalFlow } from '../src/opticalFlow'
import { bandLevels, levelAt, withoutLevels } from '../src/react'
import { simplify, velocityKeys, velocityStyles } from '../src/velocity'
import { keepSubject } from '../src/subject'
import { applyOrder, dropFx, isGraph, orderFx, stack, wireFx, type Fx } from '../src/look'
import { direct, readBrief } from '../src/director'
import { Editor, fresh, place, validate } from '../src/model'
import { interpolate } from '../src/motion'
import { pose } from '../src/rig'

const texture = (dx: number, dy: number, w = 128, h = 72) => {
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x - dx,
        v = y - dy
      const n =
        128 +
        50 * Math.sin(u * 0.21) * Math.cos(v * 0.17) +
        40 * Math.sin(u * 0.07 + v * 0.11) +
        25 * Math.cos(v * 0.33)
      px.set([n, n, n, 255], 4 * (x + y * w))
    }
  return grey(px, w, h)
}
test('optical flow measures known movement', () => {
  for (const [dx, dy] of [
    [0, 0],
    [3, -2],
    [-7, 4],
    [11, 0],
  ]) {
    const f = opticalFlow(texture(0, 0), texture(dx, dy))
    let ex = 0,
      ey = 0,
      n = 0
    for (let y = 16; y < 56; y++)
      for (let x = 20; x < 108; x++) {
        ex += Math.abs(f[2 * (x + y * 128)] - dx)
        ey += Math.abs(f[2 * (x + y * 128) + 1] - dy)
        n++
      }
    assert.ok(ex / n < 0.5 && ey / n < 0.5, `${dx},${dy}: ${ex / n} ${ey / n}`)
  }
})
test('sound bands separate bass from highs and ignore silence', () => {
  const pcm = new Float32Array(96000 * 2)
  for (let i = 0; i < 96000; i++) {
    const t = i / 48000,
      v = t < 1 ? 0.5 * Math.sin(2 * Math.PI * 60 * t) : 0.5 * Math.sin(2 * Math.PI * 9000 * t)
    pcm[2 * i] = pcm[2 * i + 1] = v
  }
  const bass = bandLevels(pcm, 120, 'Bass', 0),
    highs = bandLevels(pcm, 120, 'Highs', 0)
  assert.ok(bass[30] > 200 && bass[100] < 20)
  assert.ok(highs[30] < 20 && highs[100] > 200)
  assert.ok(bandLevels(new Float32Array(9600), 10, 'Level').every((x) => x === 0))
  assert.equal(levelAt([0, 255], 0.5), 0.5)
})
test('velocity ramps stay inside the footage and never run backwards', () => {
  for (const style of velocityStyles)
    for (const speed of [0.3, 1, 3]) {
      const c = { length: 180, offset: 40, base: 7 }
      const keys = velocityKeys(
        c,
        300,
        [30, 60, 90, 120, 150],
        { style, strength: 0.8, speed },
        [75, 133],
      )
      assert.equal(keys[0].frame, 7)
      assert.equal(keys.at(-1)!.frame, 186)
      let last = -1
      for (let f = 7; f <= 186; f++) {
        const v = interpolate(keys, f, 0)
        assert.ok(v >= last - 1e-6 && v >= 40 && v <= 299, style)
        last = v
      }
      assert.ok(keys.length < 110)
    }
  const hit = velocityKeys({ length: 61, offset: 0 }, 100, [30], {
    style: 'Hit',
    strength: 0.7,
    speed: 1,
  })
  const at = (f: number) => interpolate(hit, f, 0)
  assert.ok(at(34) - at(30) < 1 && at(29) - at(25) > 6)
  assert.throws(() =>
    velocityKeys({ length: 50, offset: 99 }, 100, [], { style: 'Hit', strength: 1, speed: 1 }),
  )
  assert.deepEqual(simplify([0, 1, 2, 3], 0.1), [0, 3])
})
test('follows one subject past another', () => {
  const frame = (a: number, b: number) => {
    const data = new Uint8Array(100 * 50)
    for (const x0 of [a, b])
      for (let y = 10; y < 40; y++)
        for (let x = x0; x < x0 + 14; x++) if (x < 100) data[x + y * 100] = 255
    return { w: 100, h: 50, data }
  }
  const pick = { x: 0.15, y: 0.5 }
  let prev: Uint8Array | undefined
  for (let i = 0; i < 20; i++) {
    const r = keepSubject(frame(10 + i, 80 - i), pick, prev)
    prev = r.region
    assert.equal(r.mask.data[12 + i + 25 * 100], 255)
    assert.equal(r.mask.data[85 - i + 25 * 100], 0)
  }
  const gone = keepSubject({ w: 100, h: 50, data: new Uint8Array(5000) }, pick, prev)
  assert.ok(gone.region.some(Boolean) && !gone.mask.data.some(Boolean))
})
test('node graph wiring', () => {
  const list: Fx[] = [
    { type: 'Glow', amount: 1 },
    { type: 'Tint', amount: 1 },
    { type: 'VHS', amount: 1 },
  ]
  assert.equal(isGraph(list), false)
  const wired = wireFx(list)
  assert.deepEqual(
    wired.map((x) => x.in),
    [-1, 0, 1],
  )
  assert.ok(wired[2].out)
  // First node now reads the last one's old input chain. A loop must be refused.
  assert.equal(orderFx(wired.map((x, i) => (i ? x : { ...x, in: 2 }))), undefined)
  const swapped = wired.map((x, i) =>
    i === 0 ? { ...x, in: 1 } : i === 1 ? { ...x, in: -1 } : { ...x, in: 0 },
  )
  const sorted = applyOrder(swapped, orderFx(swapped)!)
  assert.deepEqual(
    sorted.map((x) => x.type),
    ['Tint', 'Glow', 'VHS'],
  )
  stack.parse(JSON.parse(JSON.stringify(sorted)))
  const less = dropFx(wired, 2)
  assert.ok(less[1].out && less.length === 2)
  const middle = dropFx(wired, 1)
  assert.equal(middle[1].in, 0)
  const branch = wireFx([
    { type: 'Glow', amount: 1 },
    { type: 'Tint', amount: 1, in: -1 },
    { type: 'Merge', amount: 1, in: 0, with: 1 },
  ])
  const kept = dropFx(branch, 1)
  assert.equal(kept[1].with, -1)
  assert.throws(() => stack.parse([{ type: 'Glow', amount: 1, in: 0 }]))
})
test('reactive zoom follows the stored levels and survives split and trim', () => {
  const p = fresh()
  p.media = [
    { id: 'm', name: 'a', path: 'a', frames: 200, width: 100, height: 100, audio: false, kind: 'video' },
  ]
  const c = place(p.media[0], 't0', 0, 100)
  c.rig = {
    react: [
      {
        target: 'scale',
        band: 'Bass',
        amount: 1,
        levels: Array.from({ length: 100 }, (_, i) => (i === 60 ? 255 : 0)),
      },
    ],
  }
  p.clips = [c]
  const e = new Editor(p)
  assert.equal(pose(c, 60, 100, 100).scale, 1.5)
  e.edit([{ op: 'split', id: c.id, at: 50, right: 'r' }])
  assert.equal(pose(e.project.clips[1], 60, 100, 100).scale, 1.5)
  e.edit([{ op: 'update', id: 'r', value: { start: 55, offset: 55, length: 45 } }])
  assert.equal(pose(e.project.clips[1], 60, 100, 100).scale, 1.5)
  assert.equal(withoutLevels(c).rig!.react![0].levels.length, 0)
})
test('auto edit follows the brief and the drop', () => {
  const b = readBrief('Hype 12 second edit, B&W, no flash "GOAT"')
  assert.deepEqual(
    [b.mood, b.seconds, b.colour, b.flash, b.title],
    ['Hype', 12, 'Black and white', false, 'GOAT'],
  )
  const p = fresh()
  p.media = [0, 1, 2].map((i) => ({
    id: 'v' + i,
    name: 'v',
    path: 'v' + i,
    frames: i ? 900 : 40,
    width: 10,
    height: 10,
    audio: false,
    kind: 'video' as const,
  }))
  p.media.push({
    id: 'song',
    name: 's',
    path: 's',
    frames: 3600,
    width: 0,
    height: 0,
    audio: true,
    kind: 'audio',
  })
  const grid = {
    beats: Array.from({ length: 120 }, (_, i) => i * 30),
    hits: [],
    drop: 1500,
    bpm: 120,
    division: '1' as const,
  }
  for (const text of ['Hype 12 second edit "GOAT"', 'sad slow 20 seconds', '', 'fast 3 seconds no song'])
    for (const music of ['song', undefined]) {
      const e = new Editor(p)
      const plan = direct(p, { text, music, moments: { v1: [200, 400] } }, () =>
        music ? grid : undefined,
      )
      validate(e.edit(plan.commands))
      const clips = e.project.clips
        .filter((c) => e.project.tracks.find((t) => t.id === c.track)!.name === 'Director video')
        .sort((a, b) => a.start - b.start)
      clips.forEach((c, i) => assert.equal(c.start, i ? clips[i - 1].start + clips[i - 1].length : 0))
      if (music && text.startsWith('Hype')) {
        const drop = e.project.markers[0].frame
        assert.ok(clips.some((c) => c.start === drop && c.rig!.zoom!.style === 'Impact'))
        const song = e.project.clips.find((c) => c.media === 'song')!
        assert.equal(song.offset + drop, 1500)
        assert.equal(clips.at(-1)!.start + clips.at(-1)!.length, 720)
      }
      e.travel('undo')
      assert.equal(e.project.clips.length, 0)
    }
})
