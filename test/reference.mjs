import { launch, init, dir, gen, waitExport } from './desktop.mjs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
await init()
const study = join(dir, 'Study.mp4'),
  original = join(dir, 'Base.mp4'),
  out = join(dir, 'Safe.mp4')
gen(
  '-f',
  'lavfi',
  '-i',
  'color=red:s=192x108:r=60:d=0.3',
  '-f',
  'lavfi',
  '-i',
  'color=blue:s=192x108:r=60:d=0.2',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=s=192x108:r=60:d=0.3',
  '-filter_complex',
  '[0:v][1:v][2:v]concat=n=3:v=1:a=0',
  '-threads',
  '2',
  study,
)
gen('-f', 'lavfi', '-i', 'color=blue:s=192x108:r=60:d=0.8', '-threads', '2', original)
const { app, w, pick, click, shot, state, ready } = await launch()
try {
  await w.evaluate(() =>
    window.studio.call({
      type: 'edit',
      revision: 0,
      commands: [{ op: 'settings', value: { width: 192, height: 108 } }],
    }),
  )
  await pick([original])
  await click('Import media')
  await ready(1)
  await click('Append Base.mp4')
  await w.getByText('Reference study', { exact: true }).click()
  await pick([study])
  await click('Load reference')
  await w.getByRole('button', { name: 'Copy slots' }).waitFor({ timeout: 70000 })
  const r = (await state()).reference
  console.log('Shots', r.shots)
  assert.deepEqual(
    r.shots.map((x) => x.start),
    [0, 18, 30],
  )
  assert.equal((await state()).p.media.length, 1)
  const pixels = async (mode) =>
    w.waitForFunction(
      (mode) => {
        const src = document.querySelector('.screen canvas'),
          g = document.createElement('canvas').getContext('2d')
        g.drawImage(src, 0, 0, 100, 60)
        const rgb = (x, y = 30) => g.getImageData(x, y, 1, 1).data
        const l = rgb(20),
          r = rgb(80)
        if (mode === 'Difference') return l[0] > 220 && l[2] > 220
        return (
          l[2] > 220 &&
          r[0] > 220 &&
          r[2] < 30 &&
          (mode === 'Split' ? rgb(80, 4)[0] > 220 : rgb(80, 4)[0] < 15)
        )
      },
      mode,
      { timeout: 9000 },
    )
  await pixels('Side by side')
  await click('Copy slots')
  await shot('Shots')
  assert.equal((await state()).p.slots.length, 3)
  await w.getByRole('button', { name: /Shot 2 ·/ }).click()
  await click('Find shot 2')
  await w.getByText(/Base.mp4 · 0f/).waitFor({ timeout: 60000 })
  const match = (await state()).reference.matches[0]
  console.log(match)
  assert.ok(match.confidence > 0.99)
  await w.getByRole('button', { name: /Shot 3 ·/ }).click()
  await click('Measure move')
  await w.getByRole('button', { name: 'Apply motion to selection' }).waitFor({ timeout: 60000 })
  assert.equal((await state()).reference.camera.length, 18)
  await click('Apply motion to selection')
  await w.waitForTimeout(350)
  assert.equal((await state()).p.clips[0].keys.scale.length, 18)
  await click('Undo')
  await w.getByLabel('Compare mode').selectOption('Difference')
  await w.getByRole('button', { name: /Shot 1 ·/ }).click()
  await w.waitForSelector('canvas[data-frame="0"]')
  await pixels('Difference')
  await shot('Difference')
  await w.getByLabel('Compare mode').selectOption('Split')
  await pixels('Split')
  await shot('Split')
  await pick([out])
  await click('Export')
  await waitExport(w, out)
  const rgb = gen('-i', out, '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1')
  assert.equal(rgb.length, 144)
  for (let i = 0; i < rgb.length; i += 3) assert.ok(rgb[i] < 15 && rgb[i + 2] > 230)
  assert.equal(await w.locator('[role=alert]').count(), 0)
  console.log('All 48 export frames stayed blue with reference enabled.')
} finally {
  console.log(await w.locator('[role=alert]').allTextContents())
  await shot('Last')
  await app.close()
}
