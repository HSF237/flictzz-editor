import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fresh, place, type Media } from '../src/model'
import { hasSound, plan } from '../src/moviePlan'
test('export frame intervals, audio selection and buffer limit', () => {
  const p = fresh()
  p.rate = '24000/1001'
  const m: Media = {
    kind: 'video',
    id: 'a',
    frames: 120000,
    name: 'test',
    audio: true,
    width: 1280,
    height: 720,
    path: 'a.mp4',
  }
  p.media.push(m)
  const c = place(m, p.tracks[0].id, 15)
  p.clips.push(c)
  const range = { from: 15, to: 39, ratio: 1 as const, audio: true }
  assert.ok(Math.abs(plan(p, range).seconds - 1.001) < 1e-9)
  assert.equal(plan(p, range).problem, '')
  assert.ok(plan(p, { ...range, from: 39 }).problem)
  assert.ok(plan(p, { ...range, to: 120016 }).problem)
  assert.match(plan(p, { ...range, to: 120000 }).problem, /256/)
  assert.equal(hasSound(p, 0, 15), false)
  assert.equal(hasSound(p, 15, 16), true)
  assert.equal(hasSound(p, 120015, 120016), false)
  p.tracks[0].muted = true
  assert.equal(hasSound(p, 15, 39), false)
  p.tracks[0].muted = false
  c.volume = 0
  assert.equal(hasSound(p, 15, 39), false)
})
