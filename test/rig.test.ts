import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expression, pose, zoomAt, zoomDefault, styles, attachParents } from '../src/rig'
import { fresh, place, type Media } from '../src/model'
import type { Layer } from '../src/shared'
test('camera motion is deterministic, parent poses compose and arithmetic expressions are restricted', () => {
  const m: Media = {
    id: 'pic',
    kind: 'image',
    name: 'Pic',
    path: 'Pic.png',
    frames: 60,
    width: 100,
    height: 100,
    audio: false,
  }
  const c = place(m, 't0', 0)
  assert.ok(Math.abs(expression('sin(t/2)*5+sqrt(4)', Math.PI) - 7) < 1e-8)
  assert.throws(() => expression('document.cookie', 0))
  for (const style of styles) {
    c.rig = { zoom: { ...zoomDefault, style } }
    for (const f of [0, 5, 12, 26, 40]) {
      const x = pose(c, f, 1080, 1080)
      assert.ok(x.scale > 0 && Number.isFinite(x.x))
      assert.deepEqual(x, pose(c, f, 1080, 1080))
    }
  }
  c.rig = { zoom: zoomDefault }
  assert.equal(zoomAt(c, 0, 1080, 1080).scale, 1)
  assert.equal(zoomAt(c, 59, 1080, 1080).scale, 1.45)
  const p = fresh(),
    control = place(m, 't1', 0)
  control.x = 20
  control.rotation = 90
  control.scale = 2
  c.rig = { parent: control.id }
  c.x = 10
  p.clips = [c, control]
  const layer = { clip: c } as Layer
  attachParents([layer], p, 0)
  const q = pose(c, 0, 1080, 1080, layer.parent)
  assert.ok(Math.abs(q.y - 20) < 0.001)
  assert.ok(Math.abs(q.x - 20) < 0.001)
})
