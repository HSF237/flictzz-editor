import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await _electron.launch({
  args: [
    'test/chromium.cjs',
    ...(process.env.EXTRA?.split(' ') || []),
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
  await w.evaluate(() => localStorage.removeItem('flictzz-preview'))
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
  await w.locator('.inspector').getByRole('tab', { name: 'Motion', exact: true }).click()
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
  await w.locator('.inspector').getByRole('tab', { name: 'Layer', exact: true }).click()
  await w.getByText('Captions', { exact: true }).click()
  await w.getByRole('button', { name: 'Add title layer' }).click()
  await w.locator('.rail').getByRole('tab', { name: 'Text', exact: true }).click()
  await w.getByRole('button', { name: 'Neon sign', exact: true }).click()
  await w.getByLabel('Frame', { exact: true }).fill('90')
  await w.keyboard.press('Enter')
  await w.waitForSelector('canvas[data-frame="90"]')
  assert.equal(await w.getByLabel('Font', { exact: true }).inputValue(), 'Orbitron')
  await w.screenshot({ path: 'work/WebFonts.png' })
  assert.equal(await w.locator('[role="alert"]').count(), 0)
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
  const { readdir, mkdir } = await import('node:fs/promises')
  const home = process.cwd() + '/work/review-agent-' + Date.now()
  await mkdir(home)
  const agent = new Client({ name: 'test', version: '1' })
  try {
    await agent.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['review-agent.mjs', 'Claude'],
        env: { ...process.env, HOME: home, USERPROFILE: home, FLICTZZ_TEST: '1' },
      }),
    )
    await w.getByRole('button', { name: 'Connect an AI' }).click()
    const file = (await readdir(home + '/.flictzz'))[0]
    await w.getByLabel('Pair agent').setInputFiles(home + '/.flictzz/' + file)
    await w.getByLabel('Review permission').waitFor()
    const result = await agent.callTool({ name: 'project_get', arguments: {} })
    assert.ok(!result.isError)
    const { revision, project } = JSON.parse(result.content[0].text)
    const args = {
      revision,
      dry_run: false,
      commands: [{ op: 'update', id: project.clips[0].id, value: { x: 13 } }],
    }
    const edit = () => agent.callTool({ name: 'timeline_edit', arguments: args })
    assert.ok((await edit()).isError)
    await w.getByLabel('Review permission').selectOption('edit')
    assert.ok(!(await edit()).isError)
    assert.ok((await edit()).isError)
    assert.equal(
      await w.evaluate(async () => (await window.studio.call({ type: 'state' })).p.clips[0].x),
      13,
    )
    await w.getByRole('button', { name: 'Disconnect' }).click()
    console.log('Browser MCP pairing, grant, live edit and stale rejection passed')
  } finally {
    await agent.close()
  }
  await w.keyboard.press('Escape')
  await w.getByRole('button', { name: 'New project', exact: true }).click()
  const { gen } = await import('./desktop.mjs')
  const media = process.cwd() + '/work/'
  gen(
    '-f',
    'lavfi',
    '-i',
    'color=red:s=160x90:r=30:d=1',
    '-f',
    'lavfi',
    '-i',
    'aevalsrc=if(lt(mod(t\\,0.5)\\,0.025)\\,0.6\\,0):s=48000:d=1',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    media + 'Red.mp4',
  )
  gen('-f', 'lavfi', '-i', 'color=blue:s=160x90:r=30:d=1', '-c:v', 'libvpx-vp9', media + 'Blue.webm')
  gen('-f', 'lavfi', '-i', 'color=yellow:s=160x90', '-frames:v', '1', media + 'Still.png')
  gen('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '2', media + 'Silence.wav')
  await w.locator('.rail').getByRole('tab', { name: 'Media', exact: true }).click()
  const chooser = w.waitForEvent('filechooser')
  await w.getByRole('button', { name: 'Import media', exact: true }).click()
  const picker = await chooser
  assert.ok(picker.isMultiple())
  await picker.setFiles(['Red.mp4', 'Blue.webm', 'Still.png', 'Silence.wav'].map((x) => media + x))
  await w.waitForFunction(() => document.querySelectorAll('.asset').length === 4, null, {
    timeout: 30000,
  })
  const initial = await w.evaluate(() => window.studio.call({ type: 'state' }))
  console.log(
    'Browser clips',
    initial.p.media.map((x) => [x.name, x.frames, x.audio]),
  )
  assert.equal(initial.p.clips.length, 4)
  assert.ok(initial.p.media[0].audio)
  assert.ok(
    await w.evaluate(
      async (rev) => (await window.studio.mix(rev, 0, 60)).some((v) => Math.abs(v) > 0.15),
      initial.revision,
    ),
  )
  await w.keyboard.press('Space')
  await w.waitForFunction(() => +document.querySelector('.frame').value > 60)
  await w.keyboard.press('Space')
  const frame = w.getByLabel('Frame', { exact: true })
  for (const [f, channel] of [
    [59, 0],
    [60, 2],
  ]) {
    await frame.fill(String(f))
    await w.keyboard.press('Enter')
    await w.waitForSelector('canvas[data-frame="' + f + '"]')
    const pixel = await w.evaluate(() => {
      const c = document.createElement('canvas'),
        g = c.getContext('2d')
      g.drawImage(document.querySelector('.screen canvas'), 0, 0, 100, 100)
      return [...g.getImageData(50, 50, 1, 1).data]
    })
    console.log('Video frame', f, pixel)
    assert.ok(pixel[channel] > 200)
  }
  await w.screenshot({ path: 'work/Videos.png' })
  await w.getByLabel('Preview quality').selectOption('draft')
  await w.getByRole('button', { name: 'Start', exact: true }).click()
  await w.locator('.inspector').getByRole('tab', { name: 'Effects', exact: true }).click()
  await w.getByLabel('Effect', { exact: true }).selectOption('Hue')
  await w.getByRole('button', { name: 'Add effect', exact: true }).click()
  console.log('Test width', initial.p.width)
  const verifyColour = async (moving) =>
    w.waitForFunction(
      (moving) => {
        const c = document.querySelector('.screen canvas')
        if (c.width !== (moving ? 270 : 540)) return false
        const g = document.createElement('canvas').getContext('2d')
        g.drawImage(c, 0, 0, 40, 40)
        const [r, green] = g.getImageData(20, 20, 1, 1).data
        return moving ? r > 235 && green < 15 : green > 70
      },
      moving,
      { timeout: 14000 },
    )
  await verifyColour(false)
  await w.getByRole('button', { name: 'Play', exact: true }).click()
  await verifyColour(true)
  await w.keyboard.press('Space')
  await verifyColour(false)
  console.log('Draft skipped hue while playing and restored it on pause')
  await w.getByRole('button', { name: 'Undo', exact: true }).click()

  assert.equal(await w.locator('[role=alert]').count(), 0)
  await w.getByRole('button', { name: 'Undo', exact: true }).click()
  await w.waitForFunction(() => !document.querySelectorAll('.asset').length)
  console.log('Multiple video import, sound, cut and batch undo passed')
  await w.getByRole('button', { name: 'Redo', exact: true }).click()
  await w.getByRole('button', { name: 'Append Red.mp4', exact: true }).click()
  await w.locator('.inspector').getByRole('tab', { name: 'Effects', exact: true }).click()
  await w.getByRole('button', { name: 'Black & white', exact: true }).click()
  await w.waitForFunction(
    async () => (await window.studio.call({ type: 'state' })).p.clips.at(-1).effects?.length === 2,
  )
  await w.waitForFunction(() => {
    const c = document.querySelector('.screen canvas'),
      g = document.createElement('canvas').getContext('2d')
    g.drawImage(c, 0, 0, 40, 40)
    const [r, g1, b] = g.getImageData(20, 20, 1, 1).data
    return Math.abs(r - g1) < 6 && Math.abs(g1 - b) < 6 && r > 25
  })
  console.log('Black and white effect stack passed')
} finally {
  await b.close()
}
