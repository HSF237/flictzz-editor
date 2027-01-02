import { dir, init, launch, gen } from './desktop.mjs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
await init()
const src = join(dir, 'Test.mp4')
gen(
  '-f',
  'lavfi',
  '-i',
  'testsrc2=s=192x108:r=60:d=2',
  '-f',
  'lavfi',
  '-i',
  'aevalsrc=if(lt(mod(t\\,0.5)\\,0.02)\\,0.5\\,0):s=48000:d=2',
  '-threads',
  '2',
  src,
)
const { app, w, shot, click, pick, state, ready } = await launch()
try {
  await pick([src])
  await click('Import media')
  await ready(1)
  await click('Append Test.mp4')
  await w.locator('.inspector').getByRole('tab', { name: 'Motion', exact: true }).click()
  await w.getByText('Motion & graph', { exact: true }).click()
  await w.getByLabel('Motion preset').selectOption('Quick push in')
  await w.getByLabel('Animation property').selectOption('scale')
  await click('Ease')
  await shot('Graph')
  assert.equal((await state()).p.clips[0].keys.scale.length, 2)
  await click('Build optical flow')
  await w.locator('.inspector').getByRole('tab', { name: 'Audio', exact: true }).click()
  await click('Use beats')
  await w.getByLabel('Beat division').selectOption('2')
  await shot('Beats')
  const grid = (await state()).p.grid
  console.log(grid)
  assert.equal(grid.bpm, 120)
  // An async predicate is not polled by waitForFunction.
  for (let n = 0; n < 300; n++) {
    if ((await state()).jobs.every((j) => ['done', 'failed'].includes(j.status))) break
    await w.waitForTimeout(300)
  }
  const jobs = (await state()).jobs
  console.log(jobs.map((x) => x.error || x.name))
  assert.ok(jobs.every((j) => j.status === 'done'))
  assert.equal(await w.locator('[role=alert]').count(), 0)
} finally {
  await shot('Final')
  await app.close()
}
