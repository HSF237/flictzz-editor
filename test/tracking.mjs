import { init, dir, launch, gen, profile } from './desktop.mjs'
import { join, resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
await init()
const src = join(dir, 'Track.mp4'),
  png = join(dir, 'Subject.png')
gen(
  '-f',
  'lavfi',
  '-i',
  'color=0x00ff00:size=320x180:rate=60:duration=0.3',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=100x80:rate=60:duration=0.3',
  '-filter_complex',
  '[0:v][1:v]overlay=x=60+2*n:y=50:shortest=1',
  '-threads',
  '2',
  src,
)
gen('-i', src, '-frames:v', '1', png)
const { app, w, shot, click, pick, ready, state } = await launch()
async function complete(name) {
  for (let i = 0; i < 160; i++) {
    const job = (await state()).jobs.find((j) => j.name.startsWith(name))
    if (job?.status === 'failed') throw Error(job.error)
    if (job?.status === 'done') return job
    await w.waitForTimeout(400)
  }
  throw Error('Timeout ' + name)
}
try {
  await pick([src, png])
  await click('Import media')
  await ready(2)
  await click('Append Track.mp4')
  await w.locator('.inspector').getByRole('tab', { name: 'Cutout', exact: true }).click()
  await w.getByText('Cutout & tracking', { exact: true }).click()
  await click('Green screen')
  await w.getByLabel('Mask tool').selectOption('Surface')
  const canvas = w.getByLabel('Mask canvas')
  await canvas.scrollIntoViewIfNeeded()
  const b = await canvas.boundingBox()
  for (const [x, y] of [
    [62, 50],
    [161, 50],
    [161, 129],
    [62, 129],
  ])
    await canvas.click({ position: { x: (x * b.width) / 320, y: (y * b.height) / 180 } })
  await shot('Track')
  await click('Start track')
  const job = await complete('track')
  const { rows } = JSON.parse(await readFile(join(profile, 'analysis', job.id + '.json'), 'utf8'))
  console.log('Tracked frames', rows.length, rows.at(-1))
  assert.equal(rows.length, 18)
  assert.ok(Math.abs(rows.at(-1).points[0][0] * 320 - 96) < 8)
  await click('Text behind subject')
  await w.getByLabel('Title text').waitFor()
  await shot('Behind')
  await click('Append Subject.png')
  await w.locator('.inspector').getByRole('tab', { name: 'Cutout', exact: true }).click()
  await w.getByText('Cutout & tracking', { exact: true }).click()
  await click('Attach to track · Track.mp4')
  if (process.env.CUT_MODEL) {
    await pick([resolve(process.env.CUT_MODEL)])
    await click('Choose U2NetP')
    await click('Build matte')
    await complete('matte')
    await click('Apply matte')
    await shot('Matte')
    assert.ok((await state()).p.clips.at(-1).matte)
  }
  assert.equal(await w.locator('[role=alert]').count(), 0)
  console.log('Cutout and tracking passed')
} finally {
  await shot('Last')
  console.log(await w.locator('[role=alert]').allTextContents())
  await app.close()
}
