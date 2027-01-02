import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await _electron.launch({
  args: [
    'test/chromium.cjs',
    ...(process.env.EXTRA?.split(' ') || []),
    '--user-data-dir=' + process.cwd() + '/work/benchmark-' + (process.env.PROFILE || 'current'),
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
  if (process.env.FX) {
    await w.evaluate(async (heavy) => {
      const { p, revision } = await window.studio.call({ type: 'state' })
      const commands = []
      for (const c of p.clips) {
        commands.push({
          op: 'update',
          id: c.id,
          value: {
            effects: [
              { type: 'Exposure', amount: 0.57 },
              { type: 'Saturation', amount: 0.7 },
            ],
          },
        })
        if (heavy)
          for (const [index, x] of [
            [1, -340],
            [2, 340],
          ])
            commands.push({
              op: 'add',
              value: {
                ...c,
                track: p.tracks[index].id,
                id: crypto.randomUUID(),
                scale: 0.32,
                x,
                volume: 0,
              },
            })
      }
      commands.push(
        { op: 'track', value: { id: 'titles', name: 'Titles', muted: false, locked: false } },
        {
          op: 'add',
          value: {
            ...p.clips[0],
            track: 'titles',
            id: crypto.randomUUID(),
            length: 360,
            volume: 0,
            title: { text: 'FLICTZZ', animate: 'Character' },
          },
        },
      )
      await window.studio.call({ type: 'edit', commands, revision })
      // Add an empty audio cue through the normal import path to refresh the browser view.
      const h = new Uint8Array(1004),
        d = new DataView(h.buffer)
      for (const [off, name] of [
        [0, 'RIFF'],
        [8, 'WAVEfmt '],
        [36, 'data'],
      ])
        h.set(new TextEncoder().encode(name), off)
      for (const [off, n] of [
        [4, h.length - 8],
        [16, 16],
        [20, 65537],
        [24, 48000],
        [28, 96000],
        [32, 1048578],
        [40, h.length - 44],
      ])
        d.setUint32(off, n, true)
      await window.studio.drop([new File([h], 'cue.wav', { type: 'audio/wav' })])
    }, process.env.FX === 'heavy')
    await w.waitForFunction(() => document.querySelectorAll('.asset').length === 4)
  }
  if (process.env.DRAFT) await w.getByLabel('Preview quality').selectOption('draft')
  await w.evaluate(() => document.activeElement.blur())
  await w.waitForFunction(() => document.querySelector('.screen canvas').dataset.frame === '0')
  await w.waitForTimeout(750)
  const sample = async () => {
    await w.evaluate(() => {
      const c = document.querySelector('.screen canvas')
      window.stats = []
      window.long = []
      new PerformanceObserver((entries) => {
        for (const e of entries.getEntries()) window.long.push(Math.round(e.duration))
      }).observe({ type: 'longtask' })
      window.record = []
      const loop = (now) => {
        window.record.push(Math.round(now))
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
      window.observer = new MutationObserver(() =>
        window.stats.push([performance.now(), +c.dataset.frame, +c.dataset.renderMs, c.width]),
      )
      window.observer.observe(c, { attributes: true, attributeFilter: ['data-frame'] })
    })
    await w.waitForTimeout(1000)
    console.log('Idle RAF', await w.evaluate(() => window.record.length))
    await w.keyboard.press('Space')
    await w.waitForFunction(() => +document.querySelector('.frame').value >= 340, null, {
      timeout: 22000,
    })
    await w.keyboard.press('Space')
    const data = await w.evaluate(() => {
      window.observer.disconnect()
      return window.stats
    })
    console.log(
      'During playback',
      await w.evaluate(() => [
        window.record.length,
        window.long.length,
        window.long.slice(0, 12).join(','),
      ]),
      'frame numbers',
      data
        .slice(0, 24)
        .map((x) => x[1])
        .join(','),
    )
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
