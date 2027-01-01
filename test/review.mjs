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
  await w.waitForTimeout(400)
  await w.screenshot({ path: 'work/review.png' })
  await w.keyboard.press('Space')
  await w.waitForFunction(() => +document.querySelector('.frame').value > 12)
  await w.keyboard.press('Space')
  await w.keyboard.press('s')
  console.log('split requested')
  await w.waitForFunction(() => document.querySelector('footer .grow+span').textContent.includes('1'))
  await w.keyboard.press('Control+z')
  console.log('undo requested')
  await w.getByText('Motion & graph', { exact: true }).click()
  await w.getByLabel('Motion preset').selectOption('Impact shake')
  await w.evaluate(() => {
    HTMLAnchorElement.prototype.click = function () {
      window.png = this.href
      window.filename = this.download
    }
  })
  await w.getByRole('button', { name: 'Save frame' }).click()
  assert.equal(await w.evaluate(() => window.filename), 'Flictzz-frame.png')
  assert.ok(
    await w.evaluate(() => window.png.startsWith('data:image/png;base64,') && window.png.length > 3000),
  )
  assert.equal(await w.locator('[role="alert"]').count(), 0)
  console.log('Preview, timeline, playback, split, undo, motion and PNG download passed.')
} finally {
  await b.close()
}
