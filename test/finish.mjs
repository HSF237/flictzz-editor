import { launch, init, dir, gen, waitExport } from './desktop.mjs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
await init()
const video = join(dir, 'Roll.mp4'),
  logo = join(dir, 'Logo.png'),
  out = join(dir, 'Delivery.mp4')
gen(
  '-f',
  'lavfi',
  '-i',
  'color=black:s=384x216:r=30:d=0.4',
  '-f',
  'lavfi',
  '-i',
  'color=blue:s=384x216:r=30:d=0.6',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=330:sample_rate=48000:duration=1',
  '-filter_complex',
  '[0:v][1:v]concat=n=2:v=1:a=0[v]',
  '-map',
  '[v]',
  '-map',
  '2:a',
  '-threads',
  '2',
  video,
)
gen('-f', 'lavfi', '-i', 'color=orange:s=80x40', '-frames:v', '1', '-threads', '1', logo)
const { app, w, click, shot, pick, state, ready } = await launch()
try {
  await w.evaluate(() =>
    window.studio.call({
      type: 'edit',
      revision: 0,
      commands: [{ op: 'settings', value: { width: 384, height: 216, rate: '30/1' } }],
    }),
  )
  await pick([video, logo])
  await click('Import media')
  await ready(2)
  await click('Append Roll.mp4')
  await w.waitForSelector('canvas[data-frame="0"]')
  await w.getByText('Brand kit', { exact: true }).click()
  await w.getByLabel('Signature', { exact: true }).fill('FZ')
  await w.keyboard.press('Enter')
  await w.getByLabel('Logo from media').selectOption({ label: 'Logo.png' })
  await click('Save kit')
  await w.waitForFunction(() =>
    [...document.querySelectorAll('.kit button')].some(
      (x) => x.textContent === 'Save kit' && x.disabled,
    ),
  )
  await click('Suggest corner')
  await click('Add logo')
  await w.waitForFunction(async () => (await window.studio.call({ type: 'state' })).p.clips.length === 2)
  await w.waitForFunction(() => {
    const g = document.createElement('canvas').getContext('2d')
    g.drawImage(document.querySelector('.screen canvas'), 0, 0, 192, 108)
    return g.getImageData(27, 12, 1, 1).data[0] > 100
  })
  await shot('LogoPlacement')
  await click('Add signature')
  await w.waitForFunction(async () => (await window.studio.call({ type: 'state' })).p.clips.length === 3)
  await w.getByText('Revision 6', { exact: true }).waitFor()
  await w.locator('.inspector').getByRole('tab', { name: 'Layer', exact: true }).click()
  await click('Append end card')
  await w.waitForFunction(async () => (await window.studio.call({ type: 'state' })).p.clips.length === 4)
  const project = (await state()).p
  assert.equal(project.clips[3].title.text, 'FZ\nWATCH NEXT')
  assert.equal(project.clips[3].start, 30)
  assert.equal(project.clips[1].media, project.kit.logo)
  await w.getByLabel('Frame', { exact: true }).fill('55')
  await w.keyboard.press('Enter')
  await w.waitForSelector('canvas[data-frame="55"]')
  await shot('Card')
  await pick([out])
  await click('Export')
  await waitExport(w, out)
  const job = (await state()).jobs.find((j) => j.name.startsWith('Export'))
  console.log('Report', job.report, job.scanError)
  assert.equal(job.report?.frames, 90)
  assert.ok(Math.abs(job.report.lufs + 22.5) < 0.3)
  assert.ok(job.report.issues.some((i) => i.frame === 12))
  await w.keyboard.press('Control+j')
  await w.getByText(/Quality check ·/).click()
  await shot('QC')
  await w
    .getByRole('button', { name: /Frame 12 ·/ })
    .first()
    .click()
  await w.waitForSelector('canvas[data-frame="12"]')
  assert.equal(await w.locator('[role=alert]').count(), 0)
  console.log('Kit, logo, signature, end card, export report and jump passed')
} finally {
  console.log(await w.locator('[role=alert]').allTextContents())
  await shot('Last')
  await app.close()
}
