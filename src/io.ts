import { inspectExport } from './quality'
import { comparePicture, study } from './study'
import { matte, track } from './vision'
import { envelope } from './sound'
import { optical } from './flow'
import { balance, analyze, sheet, checkOutput } from './analysis'
import { parentPort, workerData } from 'node:worker_threads'
import { join } from 'node:path'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { inspect, ready, proxies, encode, thumb, capabilities, mix, Pictures } from './media'
import { atomic, json } from './storage'
import type { Job, Task, Picture, Asset } from './shared'
import { uid } from './model'
const port = parentPort!,
  root: string = workerData.root
const jobs = new Map<string, { job: Job; task: Task }>()
const folder = join(root, 'jobs')
const err = (e: unknown) => (e instanceof Error ? e.message : String(e))
const requests = new Map<string, { ok: (b: Uint8Array) => void; fail: (e: Error) => void }>()
function render(pic: Picture): Promise<Uint8Array> {
  const id = uid()
  return new Promise((ok, fail) => {
    requests.set(id, { ok, fail })
    port.postMessage({ id, pic })
  })
}
let active = '',
  abort: AbortController
function send(job: Job) {
  port.postMessage({ job })
}
async function pump() {
  if (active) return
  const item = Array.from(jobs.values()).find((i) => i.job.status === 'queued')
  if (!item) return
  const { job, task } = item
  active = job.id
  abort = new AbortController()
  job.status = 'running'
  send(job)
  const start = Date.now()
  const progress = async (v: number) => {
    job.progress = v
    job.eta = v ? Math.ceil(((Date.now() - start) * (1 - v)) / v / 1000) : undefined
    send(job)
  }
  try {
    if (task.kind === 'proxy') await proxies(root, task.asset, progress, abort.signal)
    else if (task.kind === 'analysis' && ['study', 'camera', 'search'].includes(task.action))
      await study(root, job.id, task, progress, abort.signal)
    else if (task.kind === 'analysis' && task.action === 'matte')
      await matte(root, task.asset, task.model!, progress, abort.signal)
    else if (task.kind === 'analysis' && task.action === 'track')
      await track(root, job.id, task, progress, abort.signal)
    else if (task.kind === 'analysis' && task.action === 'flow')
      await optical(root, task.asset, progress, abort.signal)
    else if (task.kind === 'analysis') await analyze(root, job.id, task, progress, abort.signal)
    else await encode(root, job.id, task.snap, task.dest, task.overwrite, render, progress, abort.signal)
    await rm(join(folder, job.id + '.json'), { force: true })
    if (task.kind === 'export') {
      try {
        job.report = await inspectExport(task.dest, task.snap, abort.signal)
      } catch (e) {
        job.scanError = abort.signal.aborted
          ? 'Check stopped. The export was saved.'
          : 'Export saved. The check failed. ' + err(e)
      }
    }
    job.status = 'done'
    job.progress = 1
  } catch (e) {
    job.status = abort.signal.aborted ? 'canceled' : 'failed'
    job.error = err(e)
    if (job.status === 'canceled') await rm(join(folder, job.id + '.json'), { force: true })
  } finally {
    send(job)
    active = ''
    void pump()
  }
}
async function queue(task: Task, id: string = uid()) {
  if (task.kind === 'proxy') id = task.asset.key
  const existing = jobs.get(id)
  if (existing && ['running', 'queued'].includes(existing.job.status)) return id
  const job: Job = {
    id,
    name:
      task.kind === 'analysis'
        ? task.action + ' · ' + task.asset.info.name
        : task.kind === 'proxy'
          ? 'Proxy · ' + task.asset.info.name
          : 'Export · ' + task.snap.p.name,
    progress: 0,
    status: 'queued',
  }
  await atomic(join(folder, id + '.json'), task)
  jobs.set(id, { task, job })
  send(job)
  void pump()
  return id
}
async function status(a: Asset) {
  if (await ready(root, a))
    return {
      ready: true,
      thumb: await thumb(root, a),
      audio: a.info.audio ? await envelope(root, a) : undefined,
    }
  if (!jobs.has(a.key)) await queue({ kind: 'proxy', asset: a })
  return { ready: false }
}
async function resume() {
  await mkdir(folder, { recursive: true })
  for (const file of (await readdir(folder)).filter((f) => f.endsWith('.json'))) {
    try {
      await queue(await json(join(folder, file)), file.slice(0, -5))
    } catch (e) {
      port.postMessage({ warning: err(e) })
    }
  }
}
port.on('message', async ({ id, fn, args, bytes, error }) => {
  if (fn === 'result') {
    const req = requests.get(id)
    requests.delete(id)
    if (error) req?.fail(Error(error))
    else req?.ok(bytes)
    return
  }
  try {
    let result
    switch (fn) {
      case 'resume':
        await resume()
        break
      case 'caps':
        result = await capabilities()
        break
      case 'inspect':
        result = await inspect(args[0], args[1], args[2], args[3])
        break
      case 'status':
        result = await status(args[0])
        break
      case 'queue':
        result = await queue(args[0])
        break
      case 'cancel': {
        const item = jobs.get(args[0])
        if (item) {
          if (active === args[0]) abort.abort()
          else {
            item.job.status = 'canceled'
            await rm(join(folder, args[0] + '.json'), { force: true })
            send(item.job)
          }
        }
        break
      }
      case 'retry': {
        const item = jobs.get(args[0])
        if (item) result = await queue(item.task, args[0])
        break
      }
      case 'balance':
        result = await balance(root, args[0], args[1], args[2], args[3])
        break
      case 'envelope':
        result = await envelope(root, args[0])
        break
      case 'sheet':
        result = await sheet(root, args[0], args[1], async (pic) =>
          render(await comparePicture(root, pic, args[2])),
        )
        break
      case 'check':
        result = await checkOutput(args[0], args[1])
        break
      case 'mix':
        result = await mix(root, args[0], args[1], args[2])
        break
      case 'picture': {
        const source = new Pictures()
        try {
          result = await comparePicture(root, await source.get(root, args[0], args[1], args[2]), args[3])
        } finally {
          source.close()
        }
        break
      }
      default:
        throw Error('Unknown operation')
    }
    port.postMessage({ id, result })
  } catch (e) {
    port.postMessage({ id, error: err(e) })
  }
})
