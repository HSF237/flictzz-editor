import { launch, dir, gen, init, capture, similarity, waitExport, metadata } from './desktop.mjs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
await init()
const a = join(dir, 'Chromatic study.mp4'),
  b = join(dir, 'Rings.mp4')
gen(
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=1080x1080:rate=60:duration=0.5',
  '-threads',
  '3',
  '-c:v',
  'libx264',
  '-crf',
  '12',
  a,
)
gen('-f', 'lavfi', '-i', 'smptebars=size=480x480:rate=60:duration=0.5', '-c:v', 'libx264', b)
const { app, w, shot, click, pick, state, ready } = await launch()
try {
  await shot('01-empty')
  await pick([a, b])
  await click('Import media')
  await ready(2)
  await w.locator('.asset').first().dblclick()
  await w.waitForSelector('[aria-label="Scale"]')
  await w.locator('.asset').last().dblclick()
  await w.waitForFunction(() => document.querySelector('.frame').value === '30')
  await w.keyboard.press('Home')
  await w.keyboard.press('ArrowRight')
  await w.waitForTimeout(200)
  await w.keyboard.press('m')
  await w.waitForTimeout(300)
  assert.equal((await state()).p.markers[0].frame, 1)
  await w.locator('[aria-label="Preview quality"]').selectOption('full')
  await w.waitForFunction(() => document.querySelector('canvas').width === 1080)
  await capture(w, 1, 'still')
  await shot('02-editor')
  await w.keyboard.press('Control+k')
  await shot('03-commands')
  await click('Close')
  await click('History')
  await shot('04-history')
  await click('Close')
  await click('Jobs')
  await shot('05-jobs')
  await click('Close')
  await w.locator('footer button').first().click()
  await shot('06-system')
  await click('Close')
  const file = join(dir, 'Example.flz'),
    out = join(dir, 'Composite.mp4')
  await pick([file])
  await w.keyboard.press('Control+s')
  await w.waitForFunction(() => document.querySelector('.title').textContent.includes('Example.flz'))
  await pick([out])
  await click('Export')
  await waitExport(w, out)
  assert.equal(+metadata(out)[0].nb_frames, 60)
  similarity(out, 1, 'still')
  await w.locator('[aria-label="Preview quality"]').selectOption('half')
  await click('Play')
  await w.waitForFunction(() => document.querySelector('.frame').value === '59')
  await w.keyboard.press('Home')
  await pick([file])
  await w.keyboard.press('Control+o')
  await w.waitForTimeout(500)
  assert.equal((await state()).p.clips.length, 2)
  console.log('UI checks passed')
} catch (e) {
  await shot('failure')
  console.log(await w.locator('body').innerText())
  throw e
} finally {
  await app.close()
}
