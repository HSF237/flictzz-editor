// Timeline scroll bars.
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { resolve } from 'node:path'
await mkdir('work', { recursive: true })
const folder = await mkdtemp(resolve('work', 'scroll-'))
const b = await _electron.launch({
  args: [
    'test/chromium.cjs',
    '--user-data-dir=' + folder,
    '--no-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
})
const w = await b.firstWindow()
w.setDefaultTimeout(15000)
try {
  await w.waitForSelector('canvas[data-frame="0"]')
  const bar = w.getByRole('scrollbar', { name: 'Scroll timeline' }),
    tracks = w.getByRole('scrollbar', { name: 'Scroll tracks' })
  const now = async (l = bar) => +(await l.getAttribute('aria-valuenow'))
  for (let i = 0; i < 3; i++) await w.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await w.waitForTimeout(200)
  assert.equal(await bar.getAttribute('aria-disabled'), 'false')
  const r = await bar.boundingBox(),
    h = await bar.locator('div').boundingBox()
  assert.ok(h.width < r.width * 0.6 && Math.abs(h.x - r.x) < 2)
  // The handle stays under the pointer.
  await w.mouse.move(h.x + 20, h.y + h.height / 2)
  await w.mouse.down()
  await w.mouse.move(h.x + 220, h.y + h.height / 2, { steps: 6 })
  await w.mouse.up()
  const moved = await bar.locator('div').boundingBox()
  assert.ok(Math.abs(moved.x - h.x - 200) < 3, 'followed ' + (moved.x - h.x))
  assert.equal(await w.evaluate(() => document.querySelector('.frame').value), '0', 'playhead stays')
  await w.screenshot({ path: folder + '/middle.png' })
  await w.mouse.click(r.x + r.width - 3, r.y + r.height / 2)
  assert.equal(await now(), 100)
  await w.screenshot({ path: folder + '/end.png' })
  await bar.press('Home')
  assert.equal(await now(), 0)
  await bar.press('PageDown')
  assert.ok((await now()) > 0)
  // Wheel and bar share one position.
  const t = await w.locator('#timelineCanvas').boundingBox()
  await bar.press('Home')
  await w.mouse.move(t.x + 500, t.y + 60)
  await w.keyboard.down('Shift')
  await w.mouse.wheel(0, 400)
  await w.keyboard.up('Shift')
  await w.waitForTimeout(200)
  assert.ok((await now()) > 0)
  for (let i = 0; i < 9; i++) await w.getByRole('button', { name: 'Zoom out', exact: true }).click()
  await w.waitForTimeout(200)
  assert.equal(await bar.getAttribute('aria-disabled'), 'true')
  for (let i = 0; i < 4; i++) await w.getByRole('button', { name: 'Add track' }).click()
  await w.waitForTimeout(200)
  await tracks.press('End')
  assert.equal(await now(tracks), 100)
  assert.equal(await w.locator('[role=alert]').count(), 0)
  console.log('Timeline and track scroll bars passed', folder)
} finally {
  await b.close()
}
