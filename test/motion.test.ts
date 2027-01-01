import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ff, inspect, mix, proxies } from '../src/media'
import { fresh, place, Editor } from '../src/model'
import { value, cutToBeat, snapPoints } from '../src/motion'
import { envelope } from '../src/sound'
test('120 BPM pulse train, beat cuts, motion, time remap, duck and processing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'flz-beats-'))
  try {
    const src = join(root, 'pulse.wav'),
      p = fresh()
    execFileSync(ff, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'aevalsrc=if(lt(mod(t\\,0.5)\\,0.025)\\,0.7\\,0):s=48000:d=10',
      src,
    ])
    const a = await inspect(src, join(root, 'test.flz'), p.rate)
    await proxies(root, a, async () => {}, new AbortController().signal)
    const { wave, grid } = await envelope(root, a)
    assert.equal(wave.length, 600)
    assert.equal(grid.bpm, 120)
    assert.equal(grid.beats.length, 20)
    const error = Math.max(...grid.beats.map((f, i) => (Math.abs(f - i * 30) * 1000) / 60))
    console.log('Max beat error (ms)', error)
    assert.ok(error <= 20)
    p.grid = { ...grid, division: '4' }
    assert.equal(snapPoints(p.grid).length, 77)
    const m = a.info,
      c = place(m, 't0', 0),
      snap = { p, assets: { [m.id]: a } }
    p.media = [m]
    p.clips = [c]
    assert.equal(cutToBeat(p, [m], 't1').length, 76)
    c.keys = {
      x: [
        { frame: 0, value: 0, curve: [0.3, 0, 0.7, 1] },
        { frame: 100, value: 200 },
      ],
    }
    assert.ok(Math.abs(value(c, 'x', 50) - 100) < 0.01)
    const e = new Editor(p)
    e.edit([{ op: 'split', id: c.id, at: 35, right: 'right' }])
    assert.equal(
      value(
        e.project.clips.find((x) => x.id === 'right')!,
        'x',
        50,
      ),
      value(c, 'x', 50),
    )
    c.sound = {
      limit: 0.2,
      compress: 0.4,
      reverb: 0.3,
      bass: 2,
      treble: -1,
      fadeIn: 3,
      fadeOut: 4,
      preservePitch: true,
    }
    const data = await mix(root, snap, 0, 60)
    assert.ok(data.some((x) => x > 0.1))
    assert.ok(data.every((x) => Math.abs(x) < 0.201))
    c.keys.source = [{ frame: 0, value: 20 }]
    assert.ok((await mix(root, snap, 0, 30)).every((x) => x === 0))
    c.keys.source = [
      { frame: 0, value: 59 },
      { frame: 59, value: 0 },
    ]
    assert.ok((await mix(root, snap, 0, 60)).some((x) => x > 0.05))
    c.keys = {}
    c.sound = {}
    const voice = place(m, 't1', 0)
    p.clips.push(voice)
    c.sound.duck = voice.id
    const ducked = await mix(root, snap, 0, 2)
    c.sound.duck = ''
    assert.ok(ducked[50] < (await mix(root, snap, 0, 2))[50])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
