'use strict'
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, powerMonitor } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { view, ResetWatcher } = require('./quota')
const { Activity } = require('./activity')
const { ClaudeProvider } = require('./providers/claude')
const { CodexProvider } = require('./providers/codex')
const G = require('./ui/geometry')

const SHOTS = process.argv.includes('--shots')
if (SHOTS || process.argv.includes('--test')) app.setPath('userData', path.join(app.getPath('temp'), 'ai-capsule-test'))
else if (!app.requestSingleInstanceLock()) app.exit(0)

const claude = new ClaudeProvider()
const bots = [
  { id: 'claude', provider: claude, activity: new Activity(), resets: new ResetWatcher() },
  { id: 'codex', provider: new CodexProvider(), activity: new Activity(), resets: new ResetWatcher() }
]
const size = G.windowSize(bots.length)
let win, tray, drag = null, pos = null, lastCursor = '', inside = false

// ---- 位置 ----
const settingsFile = () => path.join(app.getPath('userData'), 'position.json')
function loadPosition() {
  try {
    const p = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))
    if (Number.isFinite(p.x) && Number.isFinite(p.y)) return p
  } catch {}
  const a = screen.getPrimaryDisplay().workArea
  return { x: a.x + a.width - G.CAPSULE_W - 16, y: a.y + Math.round((a.height - size.capsuleH) / 2) }
}
function settle() {
  // 胶囊留在屏幕内；靠哪边，气泡就往另一边开
  const a = screen.getDisplayNearestPoint({ x: Math.round(pos.x), y: Math.round(pos.y) }).workArea
  pos.x = Math.round(Math.min(a.x + a.width - G.CAPSULE_W - 8, Math.max(a.x + 8, pos.x)))
  pos.y = Math.round(Math.min(a.y + a.height - size.capsuleH - 8, Math.max(a.y + 8, pos.y)))
  pos.side = pos.x + G.CAPSULE_W / 2 > a.x + a.width / 2 ? 'right' : 'left'
  win.webContents.send('side', pos.side)
  place()
}
function place() {
  win.setBounds({
    x: Math.round(pos.x - G.capsuleLeft(pos.side)), y: Math.round(pos.y - G.PAD_Y), width: size.width, height: size.height
  })
}

// ---- 鼠标：窗口平时让鼠标穿过，只有指着胶囊时才接收点击 ----
function trackCursor() {
  if (!win.isVisible()) return
  const c = screen.getCursorScreenPoint()
  if (drag) {
    if (Math.hypot(c.x - drag.from.x, c.y - drag.from.y) > 4) drag.moved = true
    if (drag.moved) { pos.x = c.x - drag.dx; pos.y = c.y - drag.dy; place() }
  }
  const key = `${c.x},${c.y},${pos.x},${pos.y}`
  if (key === lastCursor) return
  lastCursor = key
  const x = c.x - pos.x, y = c.y - pos.y
  const now = Boolean(drag) || G.inCapsule(x, y, size.capsuleH)
  if (now !== inside) { inside = now; win.setIgnoreMouseEvents(!inside) }
  win.webContents.send('cursor', { x, y, inside })
}

// ---- 数据 ----
function pushState() {
  const now = Date.now()
  const state = bots.map((b) => {
    const s = b.provider.poll(now)
    const done = b.activity.update(s.activity, now)
    if (done && b.id === 'claude') claude.refresh('task')
    return {
      id: b.id, activity: s.activity, problem: s.problem, updatedAt: s.updatedAt,
      done, reset: b.resets.update(s.windows, now), ...view(s.windows, now)
    }
  })
  win.webContents.send('state', { bots: state, idleSec: powerMonitor.getSystemIdleTime() })
  claude.refresh('timer')
}

// ---- 菜单 ----
function menu() {
  return Menu.buildFromTemplate([
    { label: win.isVisible() ? '隐藏胶囊' : '显示胶囊', click: () => toggle() },
    { label: '立即刷新额度', click: () => claude.refresh('user').then(pushState) },
    { label: '开机时启动', type: 'checkbox', checked: app.getLoginItemSettings(loginArgs()).openAtLogin,
      click: (i) => { app.setLoginItemSettings({ ...loginArgs(), openAtLogin: i.checked }); syncTray() } },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() }
  ])
}
const loginArgs = () => (app.isPackaged ? {} : { path: process.execPath, args: [`"${app.getAppPath()}"`] })
function toggle() { if (win.isVisible()) win.hide(); else { win.showInactive(); keepOnTop() } syncTray() }
const syncTray = () => tray.setContextMenu(menu())

function trayIcon() {
  // 直接画一个小胶囊：橘、蓝两个圆点
  const n = 32, buf = Buffer.alloc(n * n * 4)
  const dot = (cx, cy, r, [cr, cg, cb]) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)))
      if (!a) continue
      const i = (y * n + x) * 4
      ;[cb, cg, cr].forEach((v, k) => { buf[i + k] = Math.round(v * a + buf[i + k] * (1 - a)) })
      buf[i + 3] = Math.round(255 * a + buf[i + 3] * (1 - a))
    }
  }
  for (let y = 9; y <= 23; y++) dot(16, y, 9, [24, 24, 26])
  dot(16, 9, 5, [232, 131, 92]); dot(16, 22, 5, [110, 190, 226])
  return nativeImage.createFromBitmap(buf, { width: n, height: n })
}

// 实测 Windows 11 + Electron 45：只有 screen-saver 级别真的会置顶，创建选项和 floating 都无效
function keepOnTop() { if (!win.isAlwaysOnTop()) win.setAlwaysOnTop(true, 'screen-saver') }

function createWindow() {
  win = new BrowserWindow({
    width: size.width, height: size.height, show: false, frame: false, transparent: true, resizable: false,
    maximizable: false, minimizable: false, skipTaskbar: true, focusable: false, hasShadow: false, alwaysOnTop: true, title: 'AI 胶囊',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  })
  win.setIgnoreMouseEvents(true)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  if (SHOTS) return require('../test/shots').run()
  createWindow()
  pos = loadPosition()
  await win.loadFile(path.join(__dirname, 'ui', 'index.html'))
  settle()
  win.showInactive()
  keepOnTop()
  tray = new Tray(trayIcon())
  tray.setToolTip('AI 胶囊')
  tray.on('click', () => toggle())
  syncTray()

  ipcMain.on('press', () => {
    const c = screen.getCursorScreenPoint()
    drag = { from: c, dx: c.x - pos.x, dy: c.y - pos.y, moved: false }
  })
  ipcMain.on('release', () => {
    if (!drag) return
    const { moved, dy } = drag
    drag = null
    if (moved) { settle(); fs.writeFile(settingsFile(), JSON.stringify(pos), () => {}) }
    else win.webContents.send('poke', G.slotAt(dy, bots.length))
  })
  ipcMain.on('menu', () => { drag = null; menu().popup({ window: win }) })
  screen.on('display-metrics-changed', settle)
  screen.on('display-removed', settle)

  setInterval(trackCursor, 33)
  setInterval(pushState, 1000)
  setInterval(keepOnTop, 5000)
  pushState()
})
app.on('window-all-closed', () => app.quit())
