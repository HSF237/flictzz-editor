const { app, BrowserWindow } = require('electron')
app.whenReady().then(() => {
  global.window = new BrowserWindow({ width: 1440, height: 900, webPreferences: { sandbox: true } })
  global.window.loadURL(process.env.REVIEW_URL || 'http://127.0.0.1:4677')
})
