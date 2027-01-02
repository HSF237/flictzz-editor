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
  await click('Sound studio')
  await click('Voice & EQ')
  await click('Audition')
  await w.waitForSelector('dialog [role=status]')
  await w.waitForFunction(
    () => !document.querySelector('dialog [role=status]')?.textContent.includes('Processing'),
  )
  console.log(await w.locator('dialog [role=status]').innerText())
  await w.waitForSelector('dialog audio')
  console.log('RNNoise speech audition OK')
  await w.getByLabel('Sound effect', { exact: true }).selectOption('Spectral erase')
  await w.waitForFunction(
    () => document.querySelector('.spectrum canvas')?.getContext('2d').getImageData(4, 4, 1, 1).data[3],
  )
  await w.screenshot({ path: 'work/spectrum.png' })
  await click('Automation')
  const box = await w.locator('.automation').boundingBox()
  await w.mouse.move(box.x + 3, box.y + 25)
  await w.mouse.down()
  await w.mouse.move(box.x + box.width - 5, box.y + 120, { steps: 7 })
  await w.mouse.up()
  await w.waitForFunction(
    async () => (await window.studio.call({ type: 'state' })).p.clips[2].keys.volume.length >= 6,
  )
  await click('Library')
  await click('Punch')
  await click('Add to timeline')
  await w.waitForSelector('dialog.studioDialog', { state: 'detached' })
  const saved = await state()
  assert.equal(saved.p.media.at(-1).name, 'Punch.wav')
  assert.ok(
    await w.evaluate(
      async (rev) => (await window.studio.mix(rev, 0, 4)).some((x) => Math.abs(x) > 0.05),
      saved.revision,
    ),
  )
  await w.keyboard.press('Control+z')
  await w.waitForFunction(async () => (await window.studio.call({ type: 'state' })).p.media.length === 3)
  console.log('Spectral view, waveform automation, synthesis and undo passed')
  await click('Sound studio')
  await click('Foley')
  await w.getByLabel('Sound source').selectOption({ index: 1 })
  await click('Audition')
  await w.waitForSelector('dialog audio')
  console.log('Motion Foley', await w.locator('dialog [role=status]').innerText())
  await click('Close sound')
} catch (e) {
  await w.screenshot({ path: 'work/studioError.png' })
  throw e
} finally {
  await b.close()
}
