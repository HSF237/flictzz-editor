import { dirname, join, relative, resolve, sep, isAbsolute } from 'node:path'
import { open, readFile, readdir, mkdir, rename, rm, stat } from 'node:fs/promises'
import { type Project, validate, uid } from './model'
export const source = (file: string, p: string) => resolve(dirname(file), p)
export function relativePath(file: string, path: string) {
  const s = relative(dirname(file), path)
  if (isAbsolute(s) || !s) throw Error('Choose media on the same drive as the project.')
  return s.split(sep).join('/')
}
export function rebase(p: Project, from: string, to: string) {
  return validate({
    ...p,
    media: p.media.map((m) => ({ ...m, path: relativePath(to, source(from, m.path)) })),
  })
}
export async function atomic(file: string, value: unknown) {
  await mkdir(dirname(file), { recursive: true })
  const temp = file + '.' + uid() + '.tmp'
  const f = await open(temp, 'wx')
  try {
    await f.writeFile(JSON.stringify(value, null, 2) + '\n')
    await f.sync()
  } finally {
    await f.close()
  }
  await rename(temp, file)
}
export const json = async (file: string) => JSON.parse(await readFile(file, 'utf8'))
export async function exists(file: string) {
  return stat(file).then(
    (s) => s.isFile(),
    () => false,
  )
}
export async function autosave(root: string, file: string, p: Project) {
  const dir = join(root, 'versions')
  await atomic(join(dir, Date.now() + '-' + uid() + '.json'), { file, p })
  const list = (await readdir(dir)).filter((x) => x.endsWith('.json')).sort()
  for (const v of list.slice(0, -20)) await rm(join(dir, v))
}
export async function versions(root: string) {
  return (await readdir(join(root, 'versions')).catch(() => [] as string[]))
    .filter((x) => x.endsWith('.json'))
    .sort()
    .reverse()
}
