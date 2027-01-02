// The effects that the desktop app shares with the browser, through its real MP4 export.
import assert from 'node:assert/strict'
import { init, launch, gen, dir, waitExport } from './desktop.mjs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
await init()
const src = join(dir, 'Pan.mp4')
gen(
  '-loop',
  '1',
  '-framerate',
  '30',
  '-i',
  'test/fixtures/Portrait.png',
  '-t',
  '2',
  '-vf',
  "scale=640:640,crop=640:360:0:'20+4*n'",
  '-pix_fmt',
  'yuv420p',
  src,
)
const { app, w, pick, click, ready, state } = await launch()
try {
  await w.evaluate(() =>
    window.studio.call({
      type: 'edit',
      revision: 0,
      commands: [{ op: 'settings', value: { width: 320, height: 180, rate: '30/1' } }],
    }),
  )
  await pick([src])
  await click('Import media')
  await ready(1)
  await click('Append Pan.mp4')
  await w.waitForSelector('canvas[data-frame="0"]')
  const { p, revision } = await state()
  await w.evaluate(
    async ([id, revision]) => {
      await window.studio.call({
        type: 'edit',
        revision,
        commands: [
          {
            op: 'update',
            id,
            value: {
              rig: {
                echo: 0.6,
                delay: 2,
                time: 0.5,
                flow: 0.8,
                edges: 'Mirror',
                react: [
                  {
                    target: 'scale',
                    band: 'Bass',
                    amount: 0.5,
                    levels: Array.from({ length: 60 }, (_, i) => (i % 15 < 4 ? 255 : 0)),
                  },
                ],
              },
              effects: [
                { type: 'Sharpen', amount: 0.5, in: -1 },
                { type: 'Tint', amount: 0.4, in: -1 },
                { type: 'Merge', amount: 0.5, in: 0, with: 1, mode: 'Screen', out: true },
              ],
            },
          },
        ],
      })
    },
    [p.clips[0].id, revision],
  )
  await w.waitForTimeout(1500)
  assert.equal(await w.locator('[role=alert], .error').count(), 0)
  await w.locator('.rail').getByRole('tab', { name: 'Motion' }).click()
  await w.getByRole('button', { name: 'Main shake' }).click()
  const out = join(dir, 'Stack.mp4')
  await pick([out])
  await click('Export')
  await waitExport(w, out)
  console.log(
    'Desktop export with trails, flow blur, sound link, node branch and shake:',
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-count_frames',
      '-select_streams',
      'v',
      '-show_entries',
      'stream=nb_read_frames',
      '-of',
      'csv=p=0',
      out,
    ])
      .toString()
      .trim(),
    'frames',
  )
} finally {
  await app.close()
}
