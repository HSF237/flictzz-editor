import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Editor, place, uid, validate, samples, duration, type Media } from '../src/model'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { autosave, versions, atomic, json, rebase } from '../src/storage'
const m: Media = {
  id: uid(),
  frames: 10000,
  name: 'cut',
  path: 'clips/test.mov',
  kind: 'video',
  width: 256,
  height: 144,
  audio: false,
}
function setup() {
  const e = new Editor(),
    c = place(m, 't0', 0)
  e.edit([
    { op: 'import', value: m },
    { op: 'add', value: c },
  ])
  return { e, c }
}
test('200 random edits then 200 undos reproduce the entire starting file', () => {
  const { e, c } = setup(),
    start = JSON.stringify(e.project)
  let seed = 49
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  for (let i = 0; i < 200; i++)
    e.edit([
      {
        op: 'update',
        id: c.id,
        value: {
          start: Math.floor(random() * 90),
          x: random() * 100 - 50,
          rotation: random() * 360,
          opacity: random(),
          scale: 1 + random(),
        },
      },
    ])
  const edited = e.project
  for (let i = 0; i < 200; i++) e.travel('undo')
  assert.equal(JSON.stringify(e.project), start)
  for (let i = 0; i < 200; i++) e.travel('redo')
  assert.deepEqual(e.project, edited)
})
test('split is half-open, ripple is precise, stale edits, locked tracks and invalid batches fail atomically', () => {
  const { e, c } = setup(),
    right = uid()
  e.edit([{ op: 'split', id: c.id, at: 1348, right }])
  assert.equal(e.project.clips[1].offset, 1348)
  assert.equal(e.project.clips[0].length, 1348)
  assert.throws(() => e.edit([{ op: 'remove', id: c.id }], 1), /Stale/)
  const before = e.project
  assert.throws(
    () =>
      e.edit([
        { op: 'remove', id: c.id },
        { op: 'update', id: right, value: { length: 10001 } },
      ]),
    /past/,
  )
  assert.equal(e.project, before)
  assert.throws(() => e.edit([{ op: 'update', id: right, value: { start: 2.4 } }]))
  e.edit([{ op: 'track', value: { ...e.project.tracks[0], locked: true } }])
  assert.throws(() => e.edit([{ op: 'remove', id: c.id }]), /locked/)
  e.travel('undo')
  e.edit([{ op: 'remove', id: c.id, ripple: true }])
  assert.equal(duration(e.project), 8652)
  assert.equal(e.project.clips[0].start, 0)
  assert.equal(samples('24000/1001', 24000), 48048000)
})
test('project files are relative and the last 20 versions survive', async () => {
  const root = await mkdtemp(join(tmpdir(), 'flz-'))
  try {
    const { e } = setup(),
      file = join(root, 'demo.flz')
    await atomic(file, e.project)
    assert.deepEqual(validate(await json(file)), e.project)
    assert.equal(
      rebase(e.project, file, join(root, 'alt', 'test.flz')).media[0].path,
      '../clips/test.mov',
    )
    for (let i = 0; i < 24; i++) await autosave(root, file, e.project)
    assert.equal((await versions(root)).length, 20)
  } finally {
    await rm(root, { recursive: true })
  }
})
