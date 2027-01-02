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
  await edit([{ op: 'update', id: p.clips[1].id, value: { offset: 30, length: 30 } }])
  await w.waitForSelector('canvas[data-frame="0"]')
  await w.getByLabel('Preview quality').selectOption('draft')
  await w.evaluate(() => {
    HTMLAnchorElement.prototype.click = function () {
      window.outputName = this.download
      window.download = fetch(this.href)
        .then((r) => r.blob())
        .then(
          (b) =>
            new Promise((resolve) => {
              const f = new FileReader()
              f.onload = () => resolve(f.result.split(',')[1])
              f.readAsDataURL(b)
            }),
        )
    }
  })
  await click('Export')
  await w.waitForSelector('dialog.movie[open]')
  const ready = async () => {
    await w.waitForFunction(
      () =>
        !!document.querySelector('.movie [role=alert]') ||
        !document.querySelector('[aria-label="Video format"]')?.disabled,
    )
    const error = await w.locator('.movie [role=alert]').allTextContents()
    if (error.length) throw Error(error.join(' '))
  }
  await ready()
  console.log('With audio', await w.getByLabel('Video format').textContent())
  await w.screenshot({ path: 'work/Export.png' })
  await click('Export video')
  await click('Cancel export')
  await w.waitForSelector('dialog.movie select')
  assert.equal(await w.evaluate(() => window.outputName), undefined)
  console.log('Canceled, no download')
  await w.getByLabel('First frame').fill('15')
  await w.getByLabel('Last frame').fill('44')
  await ready()
  const run = async () => {
    await click('Export video')
    await w.waitForSelector('.movieDone,.movie [role=alert]', { timeout: 45000 })
    const error = await w.locator('.movie [role=alert]').allTextContents()
    if (error.length) throw Error(error.join(' '))
    const filename = await w.evaluate(() => window.outputName)
    const path = join(folder, filename)
    await writeFile(path, Buffer.from(await w.evaluate(() => window.download), 'base64'))
    console.log(
      filename,
      metadata(path).map((s) => s.codec_name),
    )
    return path
  }
  const path = await run()
  const [v, a] = metadata(path)
  assert.equal(v.width, 320)
  assert.equal(v.height, 180)
  assert.equal(a.sample_rate, '48000')
  assert.equal(a.channels, 2)
  const pixels = gen(
    '-i',
    path,
    '-vf',
    'scale=1:1',
    '-pix_fmt',
    'rgb24',
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    '-',
  )
  assert.equal(pixels.length, 30 * 3)
  for (let i = 0; i < 30; i++)
    assert.ok(
      pixels[i * 3 + (i < 15 ? 0 : 2)] > 215,
      'Incorrect frame ' + i + ': ' + pixels.slice(i * 3, i * 3 + 3),
    )
  const pcm = gen('-i', path, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-')
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
  const pulse = samples.findIndex((x) => Math.abs(x) > 0.05)
  console.log('30 frames, cut at frame 15, audio frames', samples.length, 'cue sample', pulse)
  assert.ok(Math.abs(pulse - 24000) < 1800)
  assert.ok(Math.abs(samples.length - 48000) < 1800)
  await click('Close export')
  await edit([
    { op: 'update', id: p.clips[0].id, value: { effects: [{ type: 'Saturation', amount: 0 }] } },
  ])
  await click('Export')
  await ready()
  await w.getByLabel('Include audio', { exact: false }).uncheck()
  await w.getByRole('combobox', { name: 'Size', exact: true }).selectOption('2')
  await w.getByLabel('File name').fill('Silent')
  await ready()
  console.log('Video only', await w.getByLabel('Video format').textContent())
  const silent = await run()
  const small = metadata(silent)
  const grey = gen(
    '-i',
    silent,
    '-vf',
    'scale=1:1',
    '-pix_fmt',
    'rgb24',
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    '-',
  )
  assert.equal(grey.length, 60 * 3)
  assert.ok(
    grey[0] > 24 && Math.max(...grey.slice(0, 3)) - Math.min(...grey.slice(0, 3)) < 9,
    'Expected neutral grey with Draft preview selected',
  )
  assert.ok(grey[30 * 3 + 2] > 215)
  console.log('Whole timeline, Draft export retained saturation effect', grey.slice(0, 3))
  assert.equal(small.length, 1)
  assert.equal(small[0].width, 160)
  assert.equal(small[0].height, 90)
  await click('Change settings')
  await w.getByLabel('Include audio', { exact: false }).check()
  await ready()
  if (await w.locator('option[value="webm"]').count()) {
    await w.getByLabel('Video format').selectOption('webm')
    const webm = metadata(await run())
    assert.deepEqual(
      webm.map((x) => x.codec_name),
      ['vp9', 'opus'],
    )
  }
  await click('Close export')
  await w.keyboard.press('Control+e')
  await w.waitForSelector('dialog.movie[open]')
  await w.keyboard.press('Escape')
  await w.waitForSelector('dialog.movie', { state: 'detached' })
  await click('Play')
  await w.waitForFunction(() => +document.querySelector('.frame').value >= 34)
  await click('Pause')
  const paused = await w.evaluate(async () => {
    const canvas = document.querySelector('.screen canvas')
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(canvas, 0, 0, 100, 100)
    return [...ctx.getImageData(50, 50, 1, 1).data]
  })
  assert.ok(paused[2] > 215, 'The trimmed clip should be blue')
  console.log('Half-size silent export, keyboard and resumed playback passed')
} finally {
  await b.close()
}
