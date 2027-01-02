// Direct editing on the picture, template galleries and the personal library.
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { gen } from './desktop.mjs'
await mkdir('work', { recursive: true })
const folder = await mkdtemp(resolve('work', 'screen-'))
const out = (n) => join(folder, n)
gen(
  '-loop',
  '1',
  '-framerate',
  '30',
  '-i',
  'test/fixtures/Portrait.png',
  '-t',
  '4',
  '-vf',
  "scale=640:640,crop=640:360:0:'20+n'",
  '-pix_fmt',
  'yuv420p',
  out('Person.mp4'),
)
let pack = process.env.PACK
if (!pack) {
  // A small pack with the same shape as a real one: sounds, a nested font zip, presets and notes.
  const d = out('pack')
  await mkdir(join(d, 'font'), { recursive: true })
  gen('-f', 'lavfi', '-i', 'sine=d=1', join(d, 'Long Woosh.wav'))
  gen('-f', 'lavfi', '-i', 'sine=d=2', join(d, 'Hehe Boy.mp3'))
  gen('-f', 'lavfi', '-i', 'sine=d=40', join(d, 'My song - 320.mp3'))
  await writeFile(join(d, 'Zoom in.ffx'), 'x')
  execFileSync('python3', [
    '-c',
    `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]+'/face.zip','w',zipfile.ZIP_DEFLATED); z.write('node_modules/@fontsource/teko/files/teko-latin-700-normal.woff2','Display Face.woff2'); z.writestr('License.txt','x'); z.close()
p=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED)
import os
for f in os.listdir(sys.argv[1]):
  if os.path.isfile(sys.argv[1]+'/'+f): p.write(sys.argv[1]+'/'+f,f)
p.close()`,
    d,
    out('Pack.zip'),
  ])
  pack = out('Pack.zip')
}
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
w.setDefaultTimeout(30000)
const errors = []
w.on('pageerror', (e) => errors.push(e.message))
w.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text().slice(0, 300))
})
const state = () => w.evaluate(async () => (await window.studio.call({ type: 'state' })).p)
const tab = (name) => w.locator('.rail').getByRole('tab', { name, exact: true }).click()
// waitForFunction does not poll an async predicate, so poll here.
const wait = async (fn, arg, limit = 30000) => {
  const until = Date.now() + limit
  while (!(await w.evaluate(fn, arg))) {
    if (Date.now() > until) throw Error('Timed out: ' + fn)
    await new Promise((ok) => setTimeout(ok, 60))
  }
}
const clean = async () => {
  const a = w.locator('[role=alert]')
  assert.equal(await a.count(), 0, (await a.allTextContents()).join())
}
const drag = async (x, y, a, c) => {
  await w.mouse.move(x, y)
  await w.mouse.down()
  await w.mouse.move((x + a) / 2, (y + c) / 2, { steps: 3 })
  await w.mouse.move(a, c, { steps: 4 })
  await w.mouse.up()
  await w.waitForTimeout(250)
}
const centre = async (l) => {
  const r = await l.boundingBox()
  return [r.x + r.width / 2, r.y + r.height / 2]
}
try {
  await w.waitForSelector('canvas[data-frame="0"]')
  await w.getByRole('button', { name: 'New project', exact: true }).click()
  await wait(async () => !(await window.studio.call({ type: 'state' })).p.clips.length)
  // Text works before any footage is imported.
  await w.getByRole('button', { name: 'Add text (T)' }).click()
  const box = await w.locator('svg.stage').boundingBox()
  await w.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.3)
  const writer = w.getByLabel('Edit text on screen')
  await writer.waitFor()
  await writer.fill('HELLO\nWORLD')
  await w.keyboard.press('Control+Enter')
  await wait(
    async () => (await window.studio.call({ type: 'state' })).p.clips[0]?.title.text === 'HELLO\nWORLD',
  )
  let c = (await state()).clips[0]
  assert.ok(Math.abs(c.y + 216) < 12, 'placed where clicked ' + c.y)
  console.log('Click to type on an empty project passed')

  // Move, scale, rotate, nudge. One undo per gesture.
  const frame = w.locator('.stage .frameBox')
  let [x, y] = await centre(frame)
  await drag(x, y, x - 70, y + 60)
  let n = (await state()).clips[0]
  assert.ok(n.x < -80 && n.y > c.y + 60, 'moved')
  ;[x, y] = await centre(frame)
  await drag(x, y, box.x + box.width / 2 + 3, box.y + box.height / 2 - 2)
  n = (await state()).clips[0]
  assert.ok(Math.abs(n.x) <= 2 && Math.abs(n.y) <= 4, 'snapped to the middle ' + n.x + ',' + n.y)
  const corner = w.locator('.stage .corner').last()
  const before = await frame.boundingBox()
  ;[x, y] = await centre(corner)
  await drag(x, y, x + 50, y + 30)
  n = (await state()).clips[0]
  assert.ok(n.scale > 1.15, 'scaled ' + n.scale)
  const after = await frame.boundingBox()
  assert.ok(after.width > before.width * 1.1)
  const [hx, hy] = await centre(corner)
  assert.ok(Math.hypot(hx - x - 50, hy - y - 30) < 30, 'handle follows the pointer')
  ;[x, y] = await centre(w.locator('.stage .knob.turn'))
  await drag(x, y, x + 90, y + 50)
  n = (await state()).clips[0]
  assert.ok(n.rotation > 15, 'rotated ' + n.rotation)
  await w.keyboard.press('Control+z')
  await wait(async () => (await window.studio.call({ type: 'state' })).p.clips[0].rotation === 0)
  await w.locator('svg.stage').focus()
  const was = (await state()).clips[0].x
  await w.keyboard.press('Shift+ArrowRight')
  await wait(async (v) => (await window.studio.call({ type: 'state' })).p.clips[0].x === v + 10, was)
  ;[x, y] = await centre(frame)
  await w.mouse.dblclick(x, y)
  await writer.fill('FLICTZZ')
  await w.mouse.click(box.x + 10, box.y + 10)
  await wait(
    async () => (await window.studio.call({ type: 'state' })).p.clips[0].title.text === 'FLICTZZ',
  )
  await w.mouse.click(x, y)
  await w.getByRole('button', { name: 'Bigger text' }).click()
  await w.getByRole('button', { name: 'Duplicate layer' }).click()
  await wait(async () => (await window.studio.call({ type: 'state' })).p.clips.length === 2)
  await w.getByRole('button', { name: 'Delete layer' }).click()
  await wait(async () => (await window.studio.call({ type: 'state' })).p.clips.length === 1)
  await clean()
  console.log('Drag, snap, scale, rotate, nudge, retype, duplicate and delete on screen passed')

  // Every template applies, renders and undoes without an error.
  const chooser = w.waitForEvent('filechooser')
  await tab('Media')
  await w.getByRole('button', { name: 'Import media' }).click()
  await (await chooser).setFiles(out('Person.mp4'))
  await wait(async () => (await window.studio.call({ type: 'state' })).p.clips.some((c) => !c.title))
  const video = (await state()).clips.find((c) => !c.title)
  let used = 0
  for (const shelf of ['Motion', 'Effects']) {
    await tab(shelf)
    const cards = w.locator('.shelf .card')
    const total = await cards.count()
    for (let i = 0; i < total; i++) {
      const name = (await cards.nth(i).textContent()).trim()
      await cards.nth(i).click()
      await wait(
        async ([id, old]) =>
          JSON.stringify(
            (await window.studio.call({ type: 'state' })).p.clips.find((c) => c.id === id),
          ) !== old,
        [video.id, JSON.stringify(video)],
      )
      await w.evaluate(async (at) => {
        const { revision } = await window.studio.call({ type: 'state' })
        const pic = await window.studio.view(revision, at, 'quarter')
        for (const l of pic.layers) {
          l.bitmap?.close()
          l.atlas?.close()
          l.next?.bitmap?.close()
        }
      }, video.start + 30)
      await w.waitForTimeout(120)
      const alerts = await w.locator('[role=alert], .error').allTextContents()
      assert.deepEqual(alerts, [], name)
      await w.keyboard.press('Control+z')
      await wait(
        async ([id, old]) =>
          JSON.stringify(
            (await window.studio.call({ type: 'state' })).p.clips.find((c) => c.id === id),
          ) === old,
        [video.id, JSON.stringify(video)],
      )
      used++
    }
  }
  console.log(used, 'motion and effect templates applied, drawn and undone')
  await tab('Motion')
  await w.waitForTimeout(3000)
  await w.screenshot({ path: out('motion.png') })
  const lit = await w.locator('.shelf .card canvas').evaluateAll(
    (list) =>
      list.slice(0, 6).filter((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let s = 0
        for (let i = 0; i < d.length; i += 40) s += d[i]
        return s > 2000
      }).length,
  )
  assert.equal(lit, 6, 'previews show a picture')

  // Library
  await tab('Sounds')
  await w.getByLabel('Sound pack files').setInputFiles(pack)
  await w.locator('.shelfReport').waitFor({ timeout: 240000 })
  const report = await w.locator('.shelfReport').innerText()
  console.log(report.replace(/\n+/g, ' | '))
  await w.screenshot({ path: out('sounds.png') })
  await w.getByLabel('Search sounds').fill('hehe')
  await w.getByRole('button', { name: /^Add Hehe Boy at playhead/ }).click()
  await wait(async () =>
    (await window.studio.call({ type: 'state' })).p.media.some((m) => m.kind === 'audio'),
  )
  await w.getByRole('button', { name: /^Add Hehe Boy at playhead/ }).click()
  await wait(async () => {
    const { p } = await window.studio.call({ type: 'state' })
    return p.clips.filter((c) => p.media.find((m) => m.id === c.media).kind === 'audio').length === 2
  })
  assert.equal((await state()).media.filter((m) => m.kind === 'audio').length, 1, 'file stored once')
  await w.getByLabel('Sound pack files').setInputFiles(pack)
  await w.getByText('You already have everything').waitFor({ timeout: 120000 })
  await tab('Text')
  const font = w.locator('.fontList button').first()
  await font.click()
  await writer.waitFor()
  await writer.fill('My font')
  await w.keyboard.press('Control+Enter')
  await w.waitForTimeout(500)
  assert.ok((await state()).clips.some((c) => c.title?.fontData && c.title.text === 'My font'))
  await clean()
  await w.screenshot({ path: out('font.png') })
  console.log('Library import, sorting, reuse, sounds and fonts passed')
  console.log('Folder', folder)
  assert.deepEqual(errors, [])
} catch (e) {
  await w.screenshot({ path: out('error.png') })
  console.log('Folder', folder, errors)
  throw e
} finally {
  await b.close()
}
