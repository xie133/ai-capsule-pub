'use strict'
// npm run shots：把所有表情渲染成一张图，存到 shots/moods.png
const { BrowserWindow, app } = require('electron')
const fs = require('node:fs'), path = require('node:path')
exports.run = async () => {
  const w = new BrowserWindow({ width: 1186, height: 540, show: false, useContentSize: true, webPreferences: { offscreen: true, sandbox: true } })
  w.webContents.on('console-message', (e) => console.log('[page]', e.message))
  await w.loadFile(path.join(__dirname, 'sheet.html'))
  w.webContents.setZoomFactor(1)
  await new Promise((r) => setTimeout(r, 1200))
  const dir = path.join(__dirname, '..', 'shots'); fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'moods.png'), (await w.webContents.capturePage()).toPNG())
  console.log('saved'); app.exit(0)
}
