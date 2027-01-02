import { _electron } from 'playwright-core'
import { gen } from './desktop.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, unlink } from 'node:fs/promises'
import { resolve, join } from 'node:path'
const folder = await mkdtemp(resolve('work', 'projects-'))
const files = ['red.mp4', 'cover.png', 'tone.wav'].map((f) => join(folder, f))
gen('-f', 'lavfi', '-i', 'color=red:s=320x180:r=30:d=1', '-threads', '2', files[0])
gen('-f', 'lavfi', '-i', 'color=lime:s=320x180', '-frames:v', '1', '-threads', '1', files[1])
gen('-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=4', files[2])
const args = [
  'test/chromium.cjs',
  ...(process.env.EXTRA?.split(' ') || []),
  '--user-data-dir=' + folder,
  '--no-sandbox',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
]
let b = await _electron.launch({ args }),
  w = await b.firstWindow()
const click = (name, page = w) => page.getByRole('button', { name, exact: true }).click()
const state = (page = w) => page.evaluate(() => window.studio.call({ type: 'state' }))
const saved = async (page = w) => page.waitForSelector('.saveStatus.saved')
const jump = async (n) => {
  await w.getByLabel('Frame', { exact: true }).fill(String(n))
  await w.keyboard.press('Enter')
  await w.waitForSelector('canvas[data-frame="' + n + '"]')
}
const pixel = () =>
  w.evaluate(() => {
    const g = document.createElement('canvas').getContext('2d')
    g.drawImage(document.querySelector('.screen canvas'), 0, 0, 80, 80)
    return [...g.getImageData(40, 40, 1, 1).data]
  })
try {
  await w.waitForSelector('canvas[data-frame="0"]')
  const chooser = w.waitForEvent('filechooser')
  await click('Import media')
  await (await chooser).setFiles(files)
  await w.waitForFunction(() => document.querySelectorAll('.asset').length === 3)
  await saved()
  await jump(30)
  await w.keyboard.press('s')
  await w.waitForFunction(async () => (await window.studio.call({ type: 'state' })).p.clips.length === 4)
  await saved()
  const p = (await state()).p
  for (const file of files) await unlink(file)
  await w.reload()
  await w.waitForSelector('canvas[data-frame="0"]')
  await saved()
  assert.deepEqual((await state()).p, p)
  assert.ok((await pixel())[0] > 230)
  await jump(60)
  assert.ok((await pixel())[1] > 230)
  assert.ok(
    await w.evaluate(async () => {
      const s = await window.studio.call({ type: 'state' })
      return (await window.studio.mix(s.revision, 0, 120)).some((n) => n > 0.05)
    }),
  )
  console.log('Restored a split, video, image and 4 s of audio after original fixtures were removed')
  await click('Projects')
  await w.getByLabel('Copy name').fill('Second cut')
  await click('Save a copy')
  await w.waitForSelector('[role=dialog]', { state: 'hidden' })
  await click('Projects')
  await w.screenshot({ path: 'work/Shelf.png' })
  await click('Delete New edit')
  await click('Delete')
  await w.waitForFunction(() => document.querySelectorAll('.projectEntry').length === 1)
  await click('Close')
  await b.close()
  b = await _electron.launch({ args })
  w = await b.firstWindow()
  await click('Projects')
  await click('Open Second cut')
  await w.waitForFunction(() => document.querySelector('.title strong').textContent === 'Second cut')
  await jump(15)
  assert.ok((await pixel())[0] > 230)
  console.log('Copy retained shared media after delete and a full browser restart')
  const pageReady = b.waitForEvent('window')
  await b.evaluate(({ BrowserWindow }) => {
    global.other = new BrowserWindow({ width: 1360, height: 860, webPreferences: { sandbox: true } })
    void global.other.loadURL(global.window.webContents.getURL())
  })
  const other = await pageReady
  await click('Projects', other)
  await click('Open Second cut', other)
  await other.waitForFunction(() => document.querySelector('.title strong').textContent === 'Second cut')
  const mark = (page) =>
    page.evaluate(async () => {
      const { revision } = await window.studio.call({ type: 'state' })
      await window.studio.call({
        type: 'edit',
        revision,
        commands: [{ op: 'marker', value: { id: crypto.randomUUID(), frame: 12, label: 'Point' } }],
      })
    })
  await mark(w)
  await saved(w)
  await mark(other)
  await other.waitForSelector('.saveStatus.error')
  assert.match(await other.locator('.saveStatus').innerText(), /another tab/)
  await click('Projects', other)
  await other.getByLabel('Copy name').fill('Other edit')
  await click('Save a copy', other)
  await saved(other)
  assert.equal((await state(other)).p.name, 'Other edit')
  console.log('Stale tab rejected, local conflict recovered into an independent copy')
} catch (e) {
  console.log(
    'Last status',
    await w
      .locator('footer')
      .innerText({ timeout: 1000 })
      .catch(() => ''),
    await w
      .locator('[role=alert]')
      .allTextContents()
      .catch(() => []),
  )
  await w.screenshot({ path: 'work/projects-failed.png' }).catch(() => {})
  throw e
} finally {
  await b.close()
}
