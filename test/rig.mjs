import { _electron } from 'playwright-core'
import { gen, metadata } from './desktop.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
const folder = await mkdtemp(resolve('work', 'movie-'))
const files = ['red.mp4', 'trim.mp4', 'cue.wav'].map((n) => join(folder, n))
gen('-f', 'lavfi', '-i', 'color=red:s=320x180:r=30:d=1', '-threads', '2', files[0])
gen(
  '-f',
  'lavfi',
  '-i',
  'color=lime:s=320x180:r=30:d=1',
  '-f',
  'lavfi',
  '-i',
  'color=blue:s=320x180:r=30:d=1',
  '-filter_complex',
  '[0:v][1:v]concat=n=2:v=1:a=0',
  '-threads',
  '2',
  files[1],
)
gen(
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=660:sample_rate=48000:duration=2',
  '-af',
  "volume=enable='lt(t,1)':volume=0",
  files[2],
)
const b = await _electron.launch({
  args: [
    'test/chromium.cjs',
    ...(process.env.EXTRA?.split(' ') || []),
    '--user-data-dir=' + folder,
    '--no-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
})
const w = await b.firstWindow()
const click = (name) => w.getByRole('button', { name, exact: true }).click()
const state = () => w.evaluate(() => window.studio.call({ type: 'state' }))
const edit = (commands) =>
  w.evaluate(async (commands) => {
    const { revision } = await window.studio.call({ type: 'state' })
    await window.studio.call({ type: 'edit', revision, commands })
  }, commands)
w.on('pageerror', (e) => console.log('Window error', e.message))
w.on('console', (e) => {
  if (e.type() === 'error') console.log(e.text().slice(0, 150))
})
try {
  await w.waitForSelector('canvas[data-frame="0"]')
  await click('New project')
  await w.waitForFunction(async () => !(await window.studio.call({ type: 'state' })).p.clips.length)
  await edit([{ op: 'settings', value: { width: 320, height: 180, rate: '30/1', name: 'Test movie' } }])
  const chooser = w.waitForEvent('filechooser')
  await click('Import media')
  await (await chooser).setFiles(files)
  await w.waitForFunction(() => document.querySelectorAll('.asset').length === 3)
  const { p } = await state()
  w.setDefaultTimeout(13000)
  const selected = async () => (await state()).p.clips[0]
  const expand = (name) =>
    w
      .locator('summary')
      .getByText(name, { exact: true })
      .count()
      .then(() => w.locator('summary').filter({ hasText: name }).first().click())
  const drag = async (x, y, a, b) => {
    await w.mouse.move(x, y)
    await w.mouse.down()
    await w.mouse.move(a, b, { steps: 5 })
    await w.mouse.up()
  }
  const wire = w.locator('svg.stage')
  await wire.waitFor()
  const box = await wire.boundingBox()
  const X = box.x + box.width / 2,
    Y = box.y + box.height / 2
  await drag(X, Y, X + 40, Y - 18)
  assert.ok((await selected()).x > 0)
  await w.keyboard.press('Control+z')
  await w.waitForFunction(async () => (await window.studio.call({ type: 'state' })).p.clips[0].x === 0)
  await w.locator('.inspector').getByRole('tab', { name: 'Motion', exact: true }).click()
  await expand('Wireframe & camera')
  await click('Path')
  await w.mouse.click(X - 20, Y + 12)
  assert.ok((await selected()).keys.x[0].value < 0)
  await click('Mesh')
  const pin = w.locator('svg.wireStage').locator('[aria-label="pin handle"]').nth(4)
  await pin.waitFor()
  const r = await pin.boundingBox()
  await drag(r.x + r.width / 2, r.y + r.height / 2, r.x + 21, r.y + 15)
  assert.ok((await selected()).rig.pins[4].u.length)
  await w.screenshot({ path: 'work/wire.png' })
  await click('Hide guides')
  await expand('Zoom & transitions')
  await click('Impact')
  await click('Save move')
  await click('Smooth out')
  await click('My move')
  assert.equal((await selected()).rig.zoom.style, 'Impact')
  await expand('Shake, particles & light')
  await w.getByLabel('Particles', { exact: true }).selectOption('Snow')
  await click('Apply expression')
  assert.equal((await selected()).rig.particles, 'Snow')
  await w.waitForTimeout(700)
  assert.equal(await w.locator('[role=alert]').count(), 0)
  console.log('Wire drag, undo, path, mesh, zoom preset, particle and expression passed')
  await click('Create null & link')
  assert.ok((await selected()).rig.parent)
  assert.ok((await state()).p.clips.at(-1).rig.controller)
  console.log('Created null and linked layer')
} catch (e) {
  await w.screenshot({ path: 'work/rigError.png' })
  throw e
} finally {
  await b.close()
}
