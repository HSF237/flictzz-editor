import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, stat, readFile, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ff, inspect, mix, proxies, Pictures, ready } from '../src/media'
import { fresh, place } from '../src/model'
const gen = (...args: string[]) => execFileSync(ff, ['-v', 'error', '-y', ...args])
const signal = new AbortController().signal
const done = async () => {}
test('rotated VFR, odd silent clip, image and audio, interrupted proxy restart', async () => {
  const root = await mkdtemp(join(tmpdir(), 'flz-media-')),
    file = join(root, 'test.flz')
  try {
    const src = join(root, 'phone.mp4'),
      mov = join(root, 'rotated.mov')
    gen(
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=161x91:rate=60:duration=4.5',
      '-vf',
      'select=not(eq(mod(n\\,5)\\,2))',
      '-fps_mode',
      'vfr',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv444p',
      src,
    )
    gen('-display_rotation:v:0', '90', '-i', src, '-map', '0', '-c', 'copy', mov)
    const a = await inspect(mov, file, '60/1'),
      m = a.info
    assert.deepEqual([m.width, m.height, m.audio], [91, 161, false])
    await assert.rejects(
      proxies(
        root,
        a,
        async () => {
          throw Error('cut power')
        },
        signal,
      ),
      /cut power/,
    )
    const stamp = async () => (await stat(join(root, 'cache', a.key, '0', 'ok'))).mtimeMs
    const t = await stamp()
    await proxies(root, a, done, signal)
    assert.equal(await stamp(), t)
    assert.ok(await ready(root, a))
    const png = join(root, 'image.png'),
      wav = join(root, 'audio.wav')
    gen('-i', mov, '-frames:v', '1', png)
    gen('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '2.12', wav)
    const img = await inspect(png, file, '60/1'),
      aud = await inspect(wav, file, '60/1')
    assert.equal(img.info.kind, 'image')
    assert.equal(aud.info.kind, 'audio')
    await proxies(root, img, done, signal)
    await proxies(root, aud, done, signal)
    const p = fresh()
    p.media = [m, aud.info]
    p.clips = [place(m, 't0', 0), place(aud.info, 't2', 0)]
    const snap = { p, assets: { [m.id]: a, [aud.info.id]: aud } }
    const pictures = new Pictures()
    try {
      const full = await pictures.get(root, snap, 2, 'full')
      assert.equal(full.layers[0].bytes.length, 91 * 161 * 4)
      assert.equal((await mix(root, snap, 96, 30)).length, 48000)
      const start = performance.now()
      for (let f = 0; f < 50; f++) await pictures.get(root, snap, f * 4, 'half')
      console.log('50 proxy disk reads, average ms', ((performance.now() - start) / 50).toFixed(2))
    } finally {
      pictures.close()
    }
  } finally {
    await rm(root, { recursive: true })
  }
})
test('50 independent imports including 4K, no decoder retained', async () => {
  const root = await mkdtemp(join(tmpdir(), 'flz-batch-'))
  try {
    const file = join(root, 'test.flz'),
      four = join(root, '4k.mp4'),
      small = join(root, 'small.mp4')
    for (const [dst, size] of [
      [four, '3840x2160'],
      [small, '128x96'],
    ])
      gen(
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=' + size + ':duration=0.1',
        '-c:v',
        'libx264',
        '-threads',
        '2',
        '-preset',
        'ultrafast',
        dst,
      )
    const before = process.memoryUsage().rss
    const p = fresh()
    for (let i = 0; i < 50; i++) {
      const path = join(root, i + '.mp4')
      await copyFile(i ? small : four, path)
      const a = await inspect(path, file, p.rate)
      await proxies(root, a, done, signal)
      p.media.push(a.info)
    }
    assert.equal(p.media[0].width, 3840)
    assert.equal(p.media.length, 50)
    const diff = (process.memoryUsage().rss - before) / 1048576
    console.log('RSS delta for 50 clips (MiB)', diff.toFixed(1))
    assert.ok(diff < 140)
  } finally {
    await rm(root, { recursive: true })
  }
})
