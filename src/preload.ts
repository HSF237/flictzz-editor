import { contextBridge, ipcRenderer as ipc } from 'electron'
import type { Bridge } from './shared'
const api: Bridge = {
  call: (req) => ipc.invoke('call', req),
  listen: (fn) => {
    ipc.on('state', (_, s) => fn(s))
  },
  mix: (...args) => ipc.invoke('mix', ...args),
  view: (...args) => ipc.invoke('picture', ...args),
  render: (fn) => {
    ipc.on('paint', async (_, id, pic) => {
      try {
        ipc.send('painted', id, await fn(pic))
      } catch (e) {
        ipc.send('painted', id, null, String(e))
      }
    })
    ipc.send('renderer-ready')
  },
}
contextBridge.exposeInMainWorld('studio', api)
