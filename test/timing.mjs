import { launch, dir, profile, gen, init, waitExport, metadata } from './desktop.mjs'
import { join } from 'node:path'
import { mkdir, writeFile, readdir, stat, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fresh, place, fps, uid } from '../src/model.ts'
import { inspect } from '../src/media.ts'
await init()
let ctx
try {
  for (const rate of ['24000/1001', '25/1', '30/1', '60/1']) {
    const hz = fps(rate),
      long = hz === 60,
      n = long ? 2232 : 1358
    const tag = String(Math.round(hz)),
      file = join(dir, tag + '.flz'),
      path = join(dir, tag + '.mp4'),
      out = join(dir, 'cut-' + tag + '.mp4')
    const p = { ...fresh(), name: 'Rate ' + tag, width: 128, height: 72, rate }
    const opts = long
      ? [
          '-f',
          'lavfi',
          '-i',
          'aevalsrc=if(between(n\\,1780000\\,1780099)\\,0.8\\,0):s=48000:d=37.2',
          '-af',
          'aformat=channel_layouts=stereo',
          '-c:a',
          'aac',
        ]
      : []
    gen(
      '-f',
      'lavfi',
      '-i',
      'color=black:size=128x72:rate=' + rate + ':duration=' + (n + 5) / hz,
      ...opts,
      '-vf',
      long ? 'select=not(eq(mod(n\\,7)\\,2))' : 'null',
      '-fps_mode',
      long ? 'vfr' : 'cfr',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      path,
    )
    const white = join(dir, 'white-' + tag + '.mp4')
    gen(
      '-f',
      'lavfi',
      '-i',
      'color=white:size=128x72:rate=' + rate + ':duration=' + (n - 1348 + 4) / hz,
      '-c:v',
      'libx264',
      white,
    )
    const a = (await inspect(path, file, rate)).info,
      b = (await inspect(white, file, rate)).info
    p.media = [a, b]
    p.clips = [place(a, 't0', 0, long ? n : 1348), place(b, long ? 't1' : 't0', 1348, n - 1348)]
    await writeFile(file, JSON.stringify(p))
    if (!ctx) ctx = await launch()
    const { w, click, pick, ready, state } = ctx
    await pick([file])
    await click('Open project')
    await w.waitForFunction((n) => document.querySelector('.title').textContent.includes(n), p.name)
    await ready(2)
    await pick([out])
    await click('Export')
    if (long) {
      for (let i = 0; i < 300; i++) {
        const j = (await state()).jobs.filter((j) => j.name === 'Export · ' + p.name).at(-1)
        if (j?.status === 'failed') throw Error(j.error)
        if (j?.progress > 0.09) break
        await w.waitForTimeout(250)
      }
      const renderDir = join(profile, 'renders'),
        id = (await readdir(renderDir))[0]
      const first = join(renderDir, id, '0.ok')
      assert.ok((await stat(first)).size)
      ctx.app.process().kill('SIGKILL')
      await new Promise((r) => setTimeout(r, 1400))
      ctx = await launch()
      await ctx.w.waitForFunction(async () =>
        (await window.studio.call({ type: 'state' })).jobs.some((j) => j.name.startsWith('Export')),
      )
      console.log('Restarted Electron after SIGKILL with completed pieces on disk')
    }
    await waitExport(ctx.w, out, 300000)
    const stream = metadata(out)
    assert.equal(+stream[0].nb_frames, n)
    assert.equal(stream[0].avg_frame_rate, rate)
    const luma = gen('-i', out, '-vf', 'scale=1:1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-')
    const firstWhite = luma.findIndex((b) => b > 128)
    assert.equal(firstWhite, 1348)
    assert.equal(luma.length, n)
    assert.ok(luma.subarray(1348).every((b) => b > 240))
    console.log(rate, 'first white frame', firstWhite, 'count', n, 'duration', stream[0].duration)
    if (long) {
      const bytes = gen('-i', out, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-')
      const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
      const hit = pcm.findIndex((x) => Math.abs(x) > 0.25)
      console.log('Audio transient delta (samples)', hit - 1780000)
      assert.ok(Math.abs(hit - 1780000) < 800)
    }
  }
} catch (e) {
  if (ctx) {
    console.error((await ctx.state().catch(() => ({}))).jobs)
    await ctx.shot('failure').catch(() => {})
  }
  throw e
} finally {
  await ctx?.app.close().catch(() => {})
}
