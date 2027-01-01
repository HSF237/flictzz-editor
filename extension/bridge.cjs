const { join } = require('node:path')
const { homedir } = require('node:os')
const { readFile } = require('node:fs/promises')
const { randomUUID } = require('node:crypto')
const { createInterface } = require('node:readline')
const { request } = require('node:http')
const client = ['Codex','Antigravity'].includes(process.argv[2]) ? process.argv[2] : 'Claude'
const session = randomUUID()
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
const file = join(homedir(), '.flictzz', client + '.json')
async function send(msg) {
  const { port, token } = JSON.parse(await readFile(file, 'utf8'))
  if (!Number.isInteger(port) || !/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid local settings')
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/mcp',
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + token,
          'x-flz-session': session,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
      },
      (res) => {
        let data = ''
        res.setEncoding('utf8')
        res.on('data', (s) => (data += s))
        res.on('end', () =>
          res.statusCode < 300 ? resolve(data) : reject(Error('HTTP ' + res.statusCode)),
        )
      },
    )
    req.on('error', reject)
    req.end(JSON.stringify(msg))
  })
}
;(async () => {
  for await (const line of input) {
    let msg
    try {
      msg = JSON.parse(line)
      const response = await send(msg)
      if (response) process.stdout.write(JSON.stringify(JSON.parse(response)) + '\n')
    } catch {
      if (msg?.id !== undefined)
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            error: {
              code: -32000,
              message: 'Open Flictzz Editor and test this connection in Connect an AI.',
            },
          }) + '\n',
        )
    }
  }
})()
