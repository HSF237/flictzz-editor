import { dir, init, launch, gen, metadata } from './desktop.mjs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { join, resolve } from 'node:path'
import { readFile, writeFile, mkdir, symlink } from 'node:fs/promises'
import assert from 'node:assert/strict'
await init()
const media = join(dir, 'footage')
await mkdir(media)
const a = join(media, 'Sunset.png'),
  b = join(media, 'Night.png'),
  movie = join(media, 'Test.mp4'),
  out = join(media, 'Ten seconds.mp4'),
  wave = join(media, 'Silent.wav')
gen(
  '-f',
  'lavfi',
  '-i',
  'gradients=s=320x180:c0=0x181220:c1=0xf5522c:x0=0:y0=20:x1=310:y1=180',
  '-frames:v',
  '1',
  a,
)
gen(
  '-f',
  'lavfi',
  '-i',
  'gradients=s=320x180:c0=0x192b4a:c1=0x56c1ff:x0=0:y0=0:x1=90:y1=180',
  '-frames:v',
  '1',
  b,
)
gen(
  '-f',
  'lavfi',
  '-i',
  'color=black:s=128x72:r=30:d=0.5',
  '-f',
  'lavfi',
  '-i',
  'color=white:s=128x72:r=30:d=0.5',
  '-filter_complex',
  '[0:v][1:v]concat=n=2:v=1:a=0',
  '-c:v',
  'libx264',
  movie,
)
gen('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '2', wave)
const { app, w, shot, click, pick, ready, state } = await launch()
const clients = []
const connect = async (agent) => {
  const client = new Client({ name: 'flictzz-verification', version: '1' }, { capabilities: {} })
  clients.push(client)
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve('extension/bridge.cjs'), agent],
      env: { ...process.env, HOME: dir, USERPROFILE: dir },
    }),
  )
  return client
}
let revision = 0
try {
  await click('Connect an AI')
  await click('Test connection')
  await w.getByText('Authenticated local ping passed.').waitFor()
  const token = JSON.parse(await readFile(join(dir, '.flictzz', 'Codex.json'), 'utf8'))
  const bad = await fetch('http://127.0.0.1:' + token.port + '/mcp', { method: 'POST', body: '{}' })
  assert.equal(bad.status, 401)
  await pick([media])
  await click('Approve folder')
  if (process.env.WHISPER_MODEL) {
    await pick([resolve(process.env.WHISPER_MODEL)])
    await click('Choose GGML model')
  }
  const codex = await connect('Codex'),
    claude = await connect('Claude')
  const gravity = await connect('Antigravity')
  assert.equal((await gravity.listTools()).tools.length, (await claude.listTools()).tools.length)
  const list = await codex.listTools()
  console.log('Tools', list.tools.length)
  assert.ok(list.tools.length >= 65)
  assert.ok(list.tools.every((t) => t.inputSchema.additionalProperties === false))
  assert.ok(
    (await claude.readResource({ uri: 'flictzz://guide' })).contents[0].text.includes('untrusted'),
  )
  const call = async (name, args = {}, error, client = codex) => {
    const response = await client.callTool({ name, arguments: args }, undefined, { timeout: 90000 })
    const text = response.content[0].text
    if (error) {
      assert.ok(response.isError, name + ': ' + text)
      assert.match(text, error)
      return
    }
    assert.ok(!response.isError, name + ': ' + text)
    const result = JSON.parse(text)
    if (response.content[1]) result.png = Buffer.from(response.content[1].data, 'base64')
    revision = result.revision
    return result
  }
  const change = (name, args = {}, error) => call(name, { revision, ...args }, error)
  const job = async (id) => {
    for (let k = 0; k < 400; k++) {
      const result = await call('job_status', { job_id: id })
      if (result.job.status === 'failed') throw Error(result.job.error)
      if (result.job.status === 'done') return result
      await w.waitForTimeout(300)
    }
    throw Error('Job timeout')
  }
  await call('project_get')
  const settings = { name: 'TEN SECONDS', width: 320, height: 180, rate: '30/1' }
  await change('project_create', settings, /Suggest only/)
  await change('project_create', { ...settings, dry_run: true })
  assert.equal(revision, 0)
  await w.getByLabel('Codex permission').selectOption('edit')
  await w.getByLabel('Claude permission').selectOption('edit')
  await w.getByLabel('Antigravity permission').selectOption('edit')
  await shot('10-connect')
  await click('Close')
  await change('project_create', settings)
  await call('project_settings_set', { revision: 0, settings: { name: 'Old' } }, /Stale/)
  await change('project_settings_set', { settings: { width: 47 } }, /schema/)
  await change('media_import', { paths: [resolve('package.json')] }, /approved/)
  if (process.platform !== 'win32') {
    await symlink(resolve('package.json'), join(media, 'trick.mp4'))
    await change('media_import', { paths: [join(media, 'trick.mp4')] }, /approved/)
  }
  console.log('Token, schema, permissions, dry run, stale revision and folder checks passed')
  const imported = await change('media_import', { paths: [a, b, movie, wave] })
  await ready(4)
  const [first, second, test, silent] = imported.items.map((x) => x.id)
  assert.equal((await call('media_list')).total, 4)
  assert.equal((await call('media_info', { id: test })).media.frames, 30)
  const trick = { media: first, track: 't0', start: 0, length: 150 }
  await change('clips_add', { clips: [trick, trick] }, /overlap/)
  assert.equal((await call('timeline_get')).total, 0)
  const clips = await change('clips_add', { clips: [trick, { ...trick, media: second, start: 150 }] })
  assert.equal(clips.duration, 300)
  const id = clips.ids[0],
    keys = [
      { frame: 0, value: 0 },
      { frame: 149, value: 5 },
    ]
  await change('keyframes_set', { id, property: 'x', keys })
  assert.equal((await call('keyframes_get', { id, property: 'x' })).total, 2)
  await change('curve_apply', { id, property: 'x', frame: 0, curve: [0.2, 0, 0.7, 1] })
  await change('speed_ramp_set', { id, keys: [{ frame: 0, value: 0 }], dry_run: true })
  await change('camera_path_apply', { id, keys: { cameraY: keys }, dry_run: true })
  await change('audio_update', { id, sound: { fadeIn: 5 }, dry_run: true })
  await change('audio_duck', { id, voice: clips.ids[1], dry_run: true })
  await call('audio_analyze', { id: silent })
  await change('beats_adjust', {
    grid: { beats: [0, 150], bpm: 12, division: '1', hits: [], drop: null },
  })
  await call('clips_update', { updates: [{ id, value: { opacity: 1 } }], revision }, null, gravity)
  await change('key_green', { id, green: { threshold: 0.2, softness: 0.1, spill: 1 }, dry_run: true })
  const effect = { type: 'Glow', amount: 0.2 }
  await call('effects_list')
  await call('fonts_list')
  await change('effect_add', { id, effect })
  await change('effect_update', { id, index: 0, effect: { ...effect, amount: 0.08 } })
  await change('preset_save', { id, name: 'Night' })
  await change('effect_remove', { id, index: 0 })
  await change('preset_apply', { id, name: 'Night' })
  await change('transition_set', { id, transition: { type: 'White fade', frames: 5, edge: 'In' } })
  await change('color_match', { id, target: clips.ids[1], dry_run: true })
  const titleLayer = await change('text_add', {
    id,
    start: 0,
    length: 60,
    title: { text: 'DUSK', size: 44 },
  })
  await change('text_update', {
    id: titleLayer.ids[1],
    title: { text: 'SUNSET', size: 38, animate: 'Character' },
  })
  assert.equal((await call('beats_get')).beats.total, 2)
  await change('tracks_manage', { put: [{ id: 't1', name: 'Video 2', locked: true, muted: false }] })
  await change('clips_add', { clips: [{ ...trick, track: 't1' }] }, /locked/)
  await change(
    'tracks_manage',
    { put: [{ id: 't1', name: 'Video 2', locked: false, muted: false }] },
    /locked/,
  )
  const checkpoint = await change('checkpoint_create', { name: 'Full cut' })
  const marker = { id: 'm1', label: 'Change', frame: 150 }
  const rev = revision
  const race = await Promise.all([
    codex.callTool({ name: 'markers_manage', arguments: { revision: rev, put: [marker] } }),
    w.evaluate(async (revision) => {
      try {
        await window.studio.call({
          type: 'edit',
          commands: [{ op: 'marker', value: { id: 'h', label: 'By hand', frame: 149 } }],
          revision,
        })
        return 'ok'
      } catch {
        return 'stale'
      }
    }, rev),
  ])
  assert.equal(Number(!race[0].isError) + Number(race[1] === 'ok'), 1)
  await call('project_get')
  await change('checkpoint_restore', { id: checkpoint.id })
  await change('clips_update', { updates: [{ id: clips.ids[0], value: { scale: 1.2 } }] })
  await change('clip_replace', { id: clips.ids[0], media: second })
  await change('undo')
  await change('redo')
  await change('undo')
  const right = await change('clips_split', { cuts: [{ id: clips.ids[0], at: 70 }] })
  await change('clips_remove', { ids: right.ids })
  await change('checkpoint_restore', { id: checkpoint.id })
  await call('markers_manage', { revision, put: [marker] }, null, claude)
  const hist = (await call('history_list')).items
  assert.ok(hist.some((x) => x.actor === 'Claude') && hist.some((x) => x.actor === 'Codex'))
  console.log('Transactions, human race, undo/redo and locks passed')
  for (const [tool, args] of [
    ['frame_render', { frame: 0 }],
    ['frames_sheet', { frames: [0, 149, 150, 299] }],
    ['compare_frames', { first: 55, second: 170 }],
    ['range_preview', { start: 40, end: 210, count: 3 }],
    ['media_contact_sheet', { id: test, frames: [0, 15] }],
  ]) {
    const r = await call(tool, args)
    assert.equal(r.png.subarray(1, 4).toString(), 'PNG')
    await writeFile(join(dir, tool + '.png'), r.png)
  }
  console.log('Numbered frame tools passed')
  const cuts = await job((await change('media_detect_shots', { id: test })).job_id)
  assert.equal(cuts.items[0].frame, 15)
  const match = await job(
    (await change('media_find_scene', { id: test, reference: test, frame: 20 })).job_id,
  )
  assert.equal(match.items[0].confidence, 1)
  if (process.env.WHISPER_MODEL) {
    const words = await job((await change('media_transcribe', { id: silent })).job_id)
    console.log('Speech model loaded, silence segment count', words.total)
  }
  await call(
    'markers_manage',
    { revision, put: [{ id: 'm2', frame: 193, label: 'Review' }] },
    null,
    claude,
  )
  await call('undo', { revision, whole_session: true }, null, claude)
  assert.equal((await call('timeline_get')).markers.length, 0)
  await call('redo', { revision, whole_session: true }, null, claude)
  assert.equal((await call('timeline_get')).markers.length, 2)
  await change('project_save', { path: join(media, 'Ten.flz') })
  const aborted = (await change('export_start', { path: join(media, 'cancel.mp4') })).job_id
  await change('job_cancel', { job_id: aborted })
  for (let k = 0; k < 80; k++) {
    const status = (await call('job_status', { job_id: aborted })).job.status
    if (status === 'canceled') break
    await w.waitForTimeout(100)
  }
  assert.equal((await call('job_status', { job_id: aborted })).job.status, 'canceled')
  const j = (await change('export_start', { path: out })).job_id
  await change('job_cancel', { job_id: j, dry_run: true })
  await job(j)
  const check = await call('export_check', { job_id: j })
  assert.equal(check.check.match, true)
  await change('export_start', { path: out }, /new .mp4/)
  const info = metadata(out)[0]
  assert.equal(+info.duration, 10)
  assert.equal(+info.nb_frames, 300)
  assert.equal(await w.locator('[role=alert]').count(), 0)
  await shot('11-agent-edit')
  console.log('Completed 10 second edit over stdio', info.duration, 'seconds', info.nb_frames, 'frames')
} catch (e) {
  await shot('failed').catch(() => {})
  console.log((await state().catch(() => ({}))).jobs)
  throw e
} finally {
  for (const client of clients) await client.close().catch(() => {})
  await app.close().catch(() => {})
}
