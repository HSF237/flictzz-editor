import { execFileSync } from 'node:child_process'
for (const [suite, folder] of [
  ['ui', 'desktop'],
  ['interactions', 'interactions'],
  ['timing', 'timing'],
  ['mcp', 'mcp'],
  ['motion', 'motion'],
  ['looks', 'looks'],
  ['tracking', 'tracking'],
  ['reference', 'reference'],
  ['finish', 'finish'],
  ['stack', 'stack'],
]) {
  execFileSync(process.execPath, ['--import', 'tsx', 'test/' + suite + '.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, RUN: folder },
  })
}
