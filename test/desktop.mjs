import { _electron } from 'playwright-core'
import { mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import ff from 'ffmpeg-static'
import probe from '@ffprobe-installer/ffprobe'
const folder = process.env.RUN || 'desktop'
if (
  ![
    'desktop',
    'interactions',
    'timing',
    'proof',
    'proof60',
    'mcp',
    'motion',
    'looks',
    'tracking',
    'reference',
    'finish',
    'stack',
  ].includes(folder)
)
  throw Error('Use a dedicated test profile.')
export const dir = resolve('work', folder)
export const profile = join(dir, 'profile')
export const gen = (...args) =>
  execFileSync(ff, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    maxBuffer: 32 * 1024 * 1024,
  })
export async function init() {
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
}
export async function launch() {
  const flags =
    process.platform === 'linux' && process.env.VIRTUAL_DISPLAY
      ? ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
      : []
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + profile, ...flags],
    timeout: 30000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir },
  })
  const w = await app.firstWindow()
  w.on('pageerror', (e) => console.log('PAGE ERROR', e))
  w.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 350))
  })
  w.setDefaultTimeout(15000)
  await w.waitForSelector('main')
  const shot = async (name) => {
    await w.waitForTimeout(250)
    await w.screenshot({ path: join(dir, name + '.png') })
  }
  const click = (name) => w.getByRole('button', { name, exact: true }).click()
  const pick = async (files) =>
    app.evaluate(({ dialog }, files) => {
      dialog.showOpenDialog = async () => ({ filePaths: files, canceled: false })
      dialog.showSaveDialog = async () => ({ filePath: files[0], canceled: false })
      dialog.showMessageBox = async () => ({ response: 2 })
    }, files)
  const state = () => w.evaluate(() => window.studio.call({ type: 'state' }))
  const ready = async (n) => {
    await w.waitForFunction(
      (n) =>
        document.querySelectorAll('.asset').length === n &&
        ![...document.querySelectorAll('.thumb small')].some((e) => e.textContent === 'Proxy'),
      n,
      { timeout: 90000 },
    )
  }
  return { app, w, shot, click, pick, state, ready }
}
export async function waitExport(w, output, timeout = 180000) {
  const start = Date.now()
  for (;;) {
    const j = await w.evaluate(async () =>
      (await window.studio.call({ type: 'state' })).jobs
        .filter((j) => j.name.startsWith('Export'))
        .at(-1),
    )
    if (j?.status === 'failed') throw Error(j.error)

    if (j?.status === 'done' && (await stat(output).catch(() => null))) break
    if (Date.now() - start > timeout) throw Error('Export timeout ' + JSON.stringify(j))
    await w.waitForTimeout(400)
  }
  assert.ok((await stat(output)).size)
}
export function metadata(path) {
  return JSON.parse(execFileSync(probe.path, ['-v', 'error', '-of', 'json', '-show_streams', path]))
    .streams
}
export async function capture(w, frame, name) {
  await w.waitForFunction(
    (n) => document.querySelector('canvas[aria-label="Preview"]').dataset.frame === String(n),
    frame,
  )
  const data = await w.locator('canvas[aria-label="Preview"]').evaluate((el) => el.toDataURL())
  await writeFile(join(dir, name + '.png'), Buffer.from(data.split(',')[1], 'base64'))
}
export function similarity(file, frame, name) {
  const log = execFileSync(ff, [
    '-v',
    'error',
    '-i',
    file,
    '-i',
    join(dir, name + '.png'),
    '-filter_complex',
    '[0:v]select=eq(n\\,' +
      frame +
      '),setpts=PTS-STARTPTS,format=yuv444p[ref];[1:v]format=yuv444p[prev];[ref][prev]ssim=stats_file=-:shortest=1',
    '-frames:v',
    '1',
    '-f',
    'null',
    '-',
  ]).toString()
  const value = Number(log.match(/All:([\d.]+)/)?.[1])
  console.log('SSIM', name, value)
  assert.ok(value >= 0.98)
  return value
}
