import { dir, init, launch, gen } from './desktop.mjs'
import { join } from 'node:path'
import { rename, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
await init()
const src = join(dir, 'Frames.mp4'),
  newPath = join(dir, 'Moved.mp4'),
  file = join(dir, 'Practice.flz')
gen('-f', 'lavfi', '-i', 'testsrc2=size=320x180:duration=4:rate=30', '-threads', '2', src)
const { app, w, shot, click, pick, state, ready } = await launch()
const revision = async (n) =>
  w.waitForFunction(
    (n) => +document.querySelector('footer .grow+span').textContent.split(' ')[1] >= n,
    n,
    { timeout: 20000 },
  )
try {
  await w.getByLabel('Frame rate').selectOption('30/1')
  await revision(1)
  await click('1920 × 1080')
  await revision(2)
  await pick([src])
  await click('Import media')
  await ready(1)
  await click('Append Frames.mp4')
  await revision(4)
  const tl = await w.locator('.timeline').boundingBox()
  const at = (x, y) => w.mouse.move(tl.x + 164 + x, tl.y + y)
  await at(84, 18)
  await w.mouse.down()
  await w.mouse.up()
  await w.waitForFunction(() => document.querySelector('.frame').value === '30')
  await w.keyboard.press('s')
  await revision(5)
  assert.deepEqual(
    (await state()).p.clips.map((c) => c.length),
    [30, 90],
  )
  await w.keyboard.press('Control+z')
  await revision(6)
  await at(334, 110)
  await w.mouse.down()
  await at(278, 110)
  await w.waitForTimeout(130)
  await w.mouse.up()
  await revision(7)
  assert.equal((await state()).p.clips[0].length, 100)
  await at(44, 110)
  await w.mouse.down()
  await at(100, 55)
  await w.waitForTimeout(100)
  await w.mouse.up()
  await revision(8)
  let c = (await state()).p.clips[0]
  assert.deepEqual([c.start, c.track], [20, 't1'])
  await w.getByLabel('Scale', { exact: true }).fill('40+10')
  await w.keyboard.press('Enter')
  await revision(9)
  assert.equal((await state()).p.clips[0].scale, 0.5)
  const latencies = [],
    renders = []
  for (let i = 0; i < 12; i++) {
    const n = 22 + i * 7
    const frame = w.locator('.frame')
    await frame.fill(String(n))
    const t = performance.now()
    await w.keyboard.press('Enter')
    await w.waitForFunction((n) => document.querySelector('canvas').dataset.frame === String(n), n)
    latencies.push(Math.round(performance.now() - t))
    renders.push(
      await w
        .locator('canvas')
        .first()
        .evaluate((c) => Number(c.dataset.renderMs)),
    )
  }
  console.log('Read, IPC, decode and WebGL2 (ms)', renders)
  console.log('Proxy seek, keyboard to canvas incl. automation (ms)', latencies)
  await pick([file])
  await click('Save project')
  await w.waitForFunction(() => document.querySelector('.title').textContent.includes('Practice.flz'))
  assert.equal(JSON.parse(await readFile(file, 'utf8')).media[0].path, 'Frames.mp4')
  await rename(src, newPath)
  await click('Open project')
  await w.getByText('Relink', { exact: true }).waitFor()
  await shot('07-missing')
  await pick([newPath])
  await w.getByText('Relink', { exact: true }).click()
  await ready(1)
  assert.equal((await state()).p.media[0].path, 'Moved.mp4')
  await w.keyboard.press('Control+k')
  await w.locator('[role=dialog] input').fill('Save panel')
  await w.keyboard.press('Enter')
  await shot('08-layout')
  await click('Close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1010, 680))
  await shot('09-compact')
  console.log('Timeline, math, save, relink and layout checks passed')
} catch (e) {
  console.log((await state()).p)
  await shot('error')
  throw e
} finally {
  await app.close()
}
