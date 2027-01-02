// Cutout, depth, optical flow, trails, sound links, nodes and auto edit in real Chromium.
import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { gen } from './desktop.mjs'
await mkdir('work', { recursive: true })
const folder = await mkdtemp(resolve('work', 'effects-'))
const out = (n) => join(folder, n)
// A 30 fps pan over a real photo, with a matching 60 fps version as the ground truth.
const pan = (rate, file) =>
  gen(
    '-loop',
    '1',
    '-framerate',
    String(rate),
    '-i',
    'test/fixtures/Portrait.png',
    '-t',
    '2',
    '-vf',
    `scale=640:640,crop=640:360:0:'20+${120 / rate}*n'`,
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '12',
    file,
  )
pan(30, out('Person.mp4'))
pan(60, out('Truth.mp4'))
gen(
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=60:sample_rate=48000:duration=4',
  '-af',
  "volume='if(lt(mod(t,0.5),0.12),0.9,0)':eval=frame",
  out('Beat.wav'),
)
gen('-f', 'lavfi', '-i', 'color=0x2040ff:s=640x360', '-frames:v', '1', out('Blue.png'))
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
w.setDefaultTimeout(60000)
const errors = []
w.on('pageerror', (e) => errors.push(e.message))
w.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text().slice(0, 300))
})
const click = (name) => w.getByRole('button', { name, exact: true }).click()
const state = () =>
  w.evaluate(async () => {
    const { p, revision } = await window.studio.call({ type: 'state' })
    return { p, revision }
  })
const edit = (commands) =>
  w.evaluate(async (commands) => {
    const { revision } = await window.studio.call({ type: 'state' })
    await window.studio.call({ type: 'edit', revision, commands })
  }, commands)
const open = async (name) => {
  const s = w.locator('summary').filter({ hasText: name }).first()
  if (!(await s.evaluate((x) => x.parentElement.open))) await s.click()
}
const wait = async (fn, arg, limit = 60000) => {
  const until = Date.now() + limit
  while (!(await w.evaluate(fn, arg))) {
    if (Date.now() > until) throw Error('Timed out: ' + fn)
    await new Promise((ok) => setTimeout(ok, 60))
  }
}
const tab = (name) => w.locator('.inspector').getByRole('tab', { name, exact: true }).click()
const clean = async () => {
  const a = w.locator('[role=alert]')
  assert.equal(await a.count(), 0, (await a.allTextContents()).join())
}
/** Wait until the viewer has painted the current revision, then read its pixels. */
const shot = async (f, name) => {
  // Visit another frame first. Asking for the current frame again would not repaint.
  for (const n of [f ? f - 1 : 1, f]) {
    await w.evaluate(() => delete document.querySelector('.screen canvas').dataset.frame)
    await w.getByLabel('Frame', { exact: true }).fill(String(n))
    await w.keyboard.press('Enter')
    await w.waitForFunction(
      (n) => document.querySelector('.screen canvas').dataset.frame === String(n),
      n,
    )
  }
  await w.waitForTimeout(250)
  await clean()
  const r = await w.evaluate(() => {
    const c = document.querySelector('.screen canvas')
    return {
      url: c.toDataURL(),
      w: c.width,
      h: c.height,
      px: [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data],
    }
  })
  if (name) await writeFile(out(name + '.png'), Buffer.from(r.url.split(',')[1], 'base64'))
  return r
}
const at = (s, x, y) => {
  const i = 4 * (Math.round(x * (s.w - 1)) + Math.round(y * (s.h - 1)) * s.w)
  return s.px.slice(i, i + 3)
}
const diff = (a, b) => {
  let n = 0
  for (let i = 0; i < a.px.length; i++) n += Math.abs(a.px[i] - b.px[i])
  return n / a.px.length
}
const exportMovie = async (name) => {
  await w.evaluate(() => {
    HTMLAnchorElement.prototype.click = function () {
      window.movieURL = this.href
    }
    window.movieURL = ''
  })
  await click('Export')
  const dialog = w.getByRole('dialog')
  const go = dialog.getByRole('button', { name: /^Export/ }).last()
  await go.waitFor()
  await w.waitForFunction(() =>
    [...document.querySelectorAll('dialog button')].some(
      (x) => /^Export/.test(x.textContent.trim()) && !x.disabled,
    ),
  )
  await go.click()
  await w.waitForFunction(
    () => window.movieURL || document.querySelector('dialog [role=alert]'),
    undefined,
    { timeout: 300000 },
  )
  const text = await w.locator('dialog [role=alert]').allTextContents()
  assert.equal(text.join(), '')
  const data = await w.evaluate(async () => {
    const r = new FileReader()
    r.readAsDataURL(await (await fetch(window.movieURL)).blob())
    await new Promise((ok) => (r.onload = ok))
    return r.result
  })
  await writeFile(out(name), Buffer.from(data.split(',')[1], 'base64'))
  await w.getByRole('button', { name: 'Close export' }).click()
}
try {
  await w.waitForSelector('canvas[data-frame="0"]')
  await click('New project')
  await wait(async () => !(await window.studio.call({ type: 'state' })).p.clips.length)
  await edit([{ op: 'settings', value: { width: 640, height: 360, rate: '60/1', name: 'Effects' } }])
  const chooser = w.waitForEvent('filechooser')
  await click('Import media')
  await (await chooser).setFiles([out('Person.mp4'), out('Beat.wav'), out('Blue.png')])
  await w.waitForFunction(() => document.querySelectorAll('.asset').length === 3)
  await w.getByLabel('Preview quality').selectOption('full')
  let { p } = await state()
  const id = p.clips.find((c) => p.media.find((m) => m.id === c.media).name === 'Person.mp4').id
  const blue = p.clips.find((c) => p.media.find((m) => m.id === c.media).name === 'Blue.png').id
  const clip = async () => (await state()).p.clips.find((c) => c.id === id)
  const rig = async (data, more = {}) => edit([{ op: 'update', id, value: { rig: data, ...more } }])
  await edit([{ op: 'remove', id: blue }])
  const plain = await shot(40, 'plain')

  // 27 · optical flow frames
  await tab('Motion')
  await open('Time & trails')
  await click('Smooth frames')
  await w.getByRole('button', { name: 'Smooth frames on' }).waitFor()
  assert.equal((await clip()).rig.step, 2)
  await shot(41, 'tween')
  await exportMovie('Smooth.mp4')
  const psnr = (a, b) =>
    +/average:([\d.]+|inf)/.exec(
      execFileSync('sh', [
        '-c',
        `ffmpeg -hide_banner -i "${a}" -i "${b}" -lavfi "[0]select='eq(mod(n,2),1)*lt(n,116)'[x];[1]select='eq(mod(n,2),1)*lt(n,116)'[y];[x][y]psnr" -f null - 2>&1`,
      ]).toString(),
    )[1]
  gen('-i', out('Person.mp4'), '-r', '60', '-crf', '12', out('Repeated.mp4'))
  const smooth = psnr(out('Smooth.mp4'), out('Truth.mp4')),
    repeated = psnr(out('Repeated.mp4'), out('Truth.mp4'))
  console.log(
    'Missing frames against the true 60 fps video: optical flow',
    smooth,
    'dB, repeated frames',
    repeated,
    'dB',
  )
  assert.ok(smooth > repeated + 2)

  // 55 · motion blur, 59 · echo, 26 · time displacement
  await rig({ step: 2, flow: 1 }, { smooth: false })
  assert.ok(diff(plain, await shot(40, 'flowblur')) > 1)
  for (const [name, data] of [
    ['trail', { echo: 0.8, delay: 8 }],
    ['ghost', { echo: 0.8, delay: 8, trail: 'Ghost' }],
    ['displace', { time: 1, delay: 8 }],
    ['radial', { time: 1, delay: 8, pattern: 'Radial' }],
  ]) {
    await rig(data)
    assert.ok(diff(plain, await shot(70, name)) > 1, name)
  }
  await rig({ echo: 0.7, delay: 6, time: 0.5 })
  await exportMovie('Trails.mp4')
  await rig(
    { echo: 0.8, delay: 4 },
    {
      scale: 0.3,
      keys: {
        x: [
          { frame: 0, value: -220 },
          { frame: 80, value: 220 },
        ],
      },
    },
  )
  const path = await shot(60, 'path')
  assert.ok(
    at(path, 0.5 + (110 - 75) / 640, 0.5).some((v) => v > 15),
    'copies along the path',
  )
  await edit([{ op: 'update', id, value: { scale: 1, keys: {}, rig: {} } }])
  console.log('Motion blur, trails, ghost, displacement and path copies passed')

  // 47–50, 53 · cutout
  await tab('Cutout')
  await open('AI cutout & depth')
  await click('Remove background')
  const cut = await shot(40, 'cutout')
  assert.ok(
    at(cut, 0.03, 0.9).every((v) => v < 30),
    'background removed ' + at(cut, 0.03, 0.9),
  )
  assert.ok(diff(plain, cut) > 8)
  const face = at(cut, 0.44, 0.3),
    was = at(plain, 0.44, 0.3)
  assert.ok(
    face.every((v, i) => Math.abs(v - was[i]) < 14),
    'face kept',
  )
  await w.getByLabel('Cutout quality').selectOption('Detailed')
  await shot(40, 'detailed')
  await w.getByLabel('Cutout background', { exact: true }).selectOption('Blur')
  await shot(40, 'portraitblur')
  await w.getByLabel('Cutout background', { exact: true }).selectOption('None')
  await w.getByLabel('Cutout quality').selectOption('Fast')
  await click('Analyse clip')
  await w.getByRole('button', { name: 'Clip analysed' }).waitFor({ timeout: 120000 })
  await click('Keep only one person')
  const wire = w.locator('svg.wireStage')
  const box = await wire.boundingBox()
  await w.mouse.click(box.x + box.width * 0.44, box.y + box.height * 0.3)
  await wait(
    async (id) =>
      (await window.studio.call({ type: 'state' })).p.clips.find((c) => c.id === id).rig.subject,
    id,
  )
  await click('Analyse clip')
  await w.getByRole('button', { name: 'Clip analysed' }).waitFor({ timeout: 120000 })
  await w.screenshot({ path: out('panel.png') })
  await w.getByLabel('Replace background').selectOption({ label: 'Blue.png' })
  await w.waitForTimeout(300)
  const replaced = await shot(40, 'replaced')
  const corner = at(replaced, 0.03, 0.9)
  assert.ok(corner[2] > 200 && corner[0] < 90, 'blue behind ' + corner)
  await exportMovie('Cutout.mp4')
  await w.keyboard.press('Control+z')
  await edit([{ op: 'update', id, value: { rig: { ai: 'Subject' } } }])
  await shot(40)
  console.log('Background removal, hair detail, follow, replacement and export passed')

  // 54 · depth
  await rig({ ai: 'Depth' })
  const depth = await shot(40, 'depth')
  assert.ok(at(depth, 0.44, 0.4)[0] > at(depth, 0.03, 0.1)[0] + 40, 'person is nearer')
  await rig({ ai: 'Focus', depth: 1, focus: 0.9 })
  assert.ok(diff(plain, await shot(40, 'focus')) > 0.8)
  await rig({ ai: 'Parallax', depth: 1, focus: 0.5, move: 'Slide' })
  const left = await shot(0, 'parallax')
  assert.ok(diff(left, await shot(110)) > 1)
  await rig({})
  console.log('Depth, depth blur and parallax passed')

  // 21 · sound links, 22 · velocity
  // Undo removed the selected copy, so choose the clip again on the picture.
  const view = await w.locator('svg.stage').boundingBox()
  await w.mouse.click(view.x + view.width / 2, view.y + view.height / 2)
  await tab('Effects')
  await open('Sound reactive')
  await click('Connect to sound')
  await w.getByText('Bass → Zoom').waitFor()
  const link = (await clip()).rig.react[0]
  assert.ok(link.levels[2] > 150 && link.levels[22] < 60, 'kick ' + link.levels.slice(0, 30))
  await shot(2, 'kick')
  await tab('Motion')
  await open('Velocity ramps')
  await click('Pulse')
  await click('Apply ramp')
  assert.ok((await clip()).keys.source.length > 2)
  await shot(50)
  await edit([{ op: 'update', id, value: { rig: {}, keys: {} } }])
  console.log('Sound link and velocity ramp passed')

  // 30 · node graph
  await tab('Effects')
  await open('Effects & colour')
  await click('Node editor')
  const dialog = w.getByRole('dialog', { name: 'Node editor' })
  await dialog.getByLabel('New node').selectOption('Tint')
  await dialog.getByRole('button', { name: 'Add node' }).click()
  await dialog.getByLabel('New node').selectOption('Merge')
  await dialog.getByRole('button', { name: 'Add node' }).click()
  await dialog.getByLabel('Merge mode').selectOption('Multiply')
  let fx = (await clip()).effects
  assert.deepEqual(
    fx.map((x) => [x.type, x.in, x.with]),
    [
      ['Tint', -1, undefined],
      ['Merge', 0, -1],
    ],
  )
  // Drag a wire from the clip to the first input of Merge.
  const port = await dialog.getByLabel('Clip output').boundingBox()
  const merge = await dialog.getByRole('button', { name: 'Merge node' }).boundingBox()
  await w.mouse.move(port.x + port.width / 2, port.y + port.height / 2)
  await w.mouse.down()
  await w.mouse.move(merge.x + 2, merge.y + merge.height * 0.3, { steps: 6 })
  await w.mouse.up()
  await wait(
    async (id) =>
      (await window.studio.call({ type: 'state' })).p.clips.find((c) => c.id === id).effects.at(-1)
        .in === -1,
    id,
  )
  await dialog.getByRole('button', { name: 'Merge node' }).click()
  await dialog.getByLabel('New node').selectOption('Exposure')
  await dialog.getByRole('button', { name: 'Add node' }).click()
  await dialog.getByLabel('Effect area').selectOption('Background')
  await dialog.getByLabel('Effect sound').selectOption('Bass')
  await wait(
    async (id) =>
      (await window.studio.call({ type: 'state' })).p.clips.find((c) => c.id === id).effects.at(-1)
        .react,
    id,
  )
  await w.waitForTimeout(1500)
  await w.screenshot({ path: out('nodes.png') })
  assert.equal(await dialog.locator('[role=alert]').count(), 0)
  await dialog.getByRole('button', { name: 'Close node editor' }).click()
  await shot(40, 'graph')
  await exportMovie('Graph.mp4')
  await edit([{ op: 'update', id, value: { effects: [] } }])
  console.log('Node branches, wire drag, masked and sound driven effect passed')

  // 29 · auto edit
  await click('Auto edit')
  const auto = w.getByRole('dialog', { name: 'Auto edit' })
  await auto.getByLabel('Describe the edit').fill('Hype 3 second edit, punchy, title "FLICTZZ"')
  await auto.getByRole('button', { name: 'Plan the edit' }).click()
  await auto.getByRole('button', { name: 'Add to timeline' }).waitFor()
  await w.screenshot({ path: out('director.png') })
  const before = (await state()).p.clips.length
  await auto.getByRole('button', { name: 'Add to timeline' }).click()
  await wait(async (n) => (await window.studio.call({ type: 'state' })).p.clips.length > n + 3, before)
  await w.waitForTimeout(600)
  await clean()
  await w.screenshot({ path: out('autoedit.png') })
  await w.keyboard.press('Control+z')
  await wait(async (n) => (await window.studio.call({ type: 'state' })).p.clips.length === n, before)
  console.log('Auto edit plan, insert and undo passed')
  // Playback with everything on must not stall or raise an error.
  await rig({ ai: 'Subject', backdrop: 'Blur', echo: 0.5 })
  await shot(0)
  await w.keyboard.press('Space')
  await w.waitForFunction(() => +document.querySelector('.frame').value > 90)
  await clean()
  console.log('Folder', folder)
  assert.deepEqual(errors, [])
} catch (e) {
  await w.screenshot({ path: out('error.png') })
  console.log('Folder', folder, errors)
  throw e
} finally {
  await b.close()
}
