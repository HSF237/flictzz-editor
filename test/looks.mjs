import { launch, dir, init, gen } from './desktop.mjs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
await init()
const src = join(dir, 'Gold.png')
gen(
  '-f',
  'lavfi',
  '-i',
  'gradients=s=640x360:c0=0x080818:c1=0xe86023:x0=0:y0=0:x1=600:y1=330',
  '-frames:v',
  '1',
  src,
)
const { app, w, shot, pick, click, ready, state } = await launch()
try {
  await pick([src])
  await click('Import media')
  await ready(1)
  await click('Append Gold.png')
  await w.locator('.inspector').getByRole('tab', { name: 'Effects', exact: true }).click()
  await w.getByLabel('Effect', { exact: true }).selectOption('Film grain')
  await click('Add effect')
  await w.getByLabel('Transition', { exact: true }).selectOption('Whip')
  await click('Sample RGB histogram')
  await shot('Effects')
  await w.locator('.inspector').getByRole('tab', { name: 'Layer', exact: true }).click()
  await w.getByText('Captions', { exact: true }).click()
  await click('Add title layer')
  await w.getByLabel('Title text').fill('IN MOTION')
  await w.getByLabel('Title text').blur()
  await w.getByLabel('Animate text').selectOption('Word')
  await w.locator('.frame').fill('24')
  await w.keyboard.press('Enter')
  await w.waitForSelector('canvas[data-frame="24"]')
  await shot('Title')
  assert.equal((await state()).p.clips[1].title.text, 'IN MOTION')
  await w.getByLabel('Font', { exact: true }).selectOption('Orbitron')
  await w.getByLabel('Text motion').selectOption('Overshoot')
  await w.getByText('Font studio', { exact: true }).click()
  await click('Row 1 column 1')
  await shot('Font')
  await click('Use typeface')
  let custom = (await state()).p.clips[1].title
  for (let n = 0; !custom.fontData && n < 100; n++) {
    await w.waitForTimeout(150)
    custom = (await state()).p.clips[1].title
  }
  assert.equal(Buffer.from(custom.fontData, 'base64').subarray(0, 4).toString(), 'OTTO')
  await w.evaluate(() => {
    HTMLAnchorElement.prototype.click = function () {
      window.saved = this.href
    }
  })
  await click('Export OTF')
  await w.waitForFunction(() => !!window.saved)
  const exported = await w.evaluate(async () => (await (await fetch(window.saved)).blob()).size)
  assert.equal(exported, Buffer.from(custom.fontData, 'base64').length)
  console.log('OTF bytes', exported)
  if (process.env.SPEECH_TEST && process.env.WHISPER_MODEL) {
    await pick([resolve(process.env.SPEECH_TEST)])
    await click('Import media')
    await ready(2)
    await click('Append Voice.wav')
    await w.getByText('Type & captions', { exact: true }).click()
    await pick([resolve(process.env.WHISPER_MODEL)])
    await click('Choose Whisper model')
    await click('Transcribe words')
    await w.getByRole('button', { name: 'Place captions' }).click({ timeout: 90000 })
    await w.waitForFunction(async () => (await window.studio.call({ type: 'state' })).p.clips.length > 3)
    const words = (await state()).p.clips.slice(3).map((x) => [x.title.text, x.start, x.length])
    console.log(words)
    assert.ok(words.length >= 2)
    await shot('Captions')
  }
  assert.equal(await w.locator('[role=alert]').count(), 0)
  console.log('Look UI passed')
} finally {
  await shot('Last')
  console.log(await w.locator('[role=alert]').allTextContents())
  await app.close()
}
