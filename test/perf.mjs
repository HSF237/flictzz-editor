import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await _electron.launch({
  args: [
    'test/chromium.cjs',
    '--user-data-dir=' + process.cwd() + '/work/web-profile',
    '--no-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
})
try {
  const w = await b.firstWindow()
  w.on('pageerror', (e) => console.log('error', e.message))
  w.on('console', (e) => {
    if (e.type() === 'error') console.log(e.text().slice(0, 180))
  })
  await w.reload()
  await w.waitForSelector('canvas[data-frame="0"]', { timeout: 25000 })
  const { gen } = await import('./desktop.mjs')
  const path = process.cwd() + '/work/'
  const files = [path + 'One.mp4', path + 'Two.mp4', path + 'Three.mp4']
  gen(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1920x1080:duration=2:rate=30',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=mono',
    '-t',
    '2',
    '-preset',
    'ultrafast',
    '-threads',
    '3',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    files[0],
  )
  const { copyFile } = await import('node:fs/promises')
  for (const f of files.slice(1)) await copyFile(files[0], f)
  const picker = w.waitForEvent('filechooser')
  await w.getByRole('button', { name: 'Import media', exact: true }).click()
  const fc = await picker
  const t = Date.now()
  await fc.setFiles(files)
  await w.waitForFunction(() => document.querySelectorAll('.asset').length === 3)
  console.log('Import ms', Date.now() - t)
  await w.waitForTimeout(750)
  const sample = async () => {
    await w.evaluate(() => {
      const c = document.querySelector('.screen canvas')
      window.stats = []
      window.observer = new MutationObserver(() =>
        window.stats.push([performance.now(), +c.dataset.frame, +c.dataset.renderMs, c.width]),
      )
      window.observer.observe(c, { attributes: true, attributeFilter: ['data-frame'] })
    })
    await w.keyboard.press('Space')
    await w.waitForFunction(() => +document.querySelector('.frame').value >= 340, null, {
      timeout: 22000,
    })
    await w.keyboard.press('Space')
    const data = await w.evaluate(() => {
      window.observer.disconnect()
      return window.stats
    })
    const ms = data.map((x) => x[2]).sort((x, y) => x - y),
      gaps = data.slice(1).map((x, i) => x[0] - data[i][0])
    console.log(
      'Presented frames',
      data.length,
      'first',
      data[0],
      'last',
      data.at(-1),
      'median render',
      ms[ms.length >> 1],
      'max gap',
      Math.round(Math.max(...gaps)),
      'fps',
      (((data.length - 1) * 1000) / (data.at(-1)[0] - data[0][0])).toFixed(1),
    )
  }
  await sample()
  assert.equal(await w.locator('[role=alert]').count(), 0)
} finally {
  await b.close()
}
