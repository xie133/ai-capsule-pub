'use strict'
// node test/rename.js：从菜单打开改名窗口，改名、恢复默认，检查气泡里的名字；再确认改名窗口开着时关掉胶囊能正常退出
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path')
const root = path.join(__dirname, '..'), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const app = spawn(require('electron'), ['--inspect=9448', root, '--test'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }, stdio: 'ignore' })
  try {
    await sleep(3000)
    const [t] = await (await fetch('http://127.0.0.1:9448/json')).json(), ws = new WebSocket(t.webSocketDebuggerUrl)
    await new Promise((r) => { ws.onopen = r })
    let id = 0; const wait = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) wait.get(d.id)(d.result) }
    const run = async (code) => {
      const r = await new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async()=>{const e=process.mainModule.require('electron');const all=e.BrowserWindow.getAllWindows(),cap=all.find(w=>w.getTitle()==='AI 胶囊'),ren=all.find(w=>w!==cap);${code}})()`, awaitPromise: true, returnByValue: true } })) })
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value
    }
    const js = (w, code) => run(`return ${w}.webContents.executeJavaScript(${JSON.stringify(code)})`)
    await run('e.screen.getCursorScreenPoint=()=>({x:5,y:5})')
    const open = async () => {
      await run(`const p=e.Menu.prototype.popup;let m;e.Menu.prototype.popup=function(){m=this};e.ipcMain.emit('menu');e.Menu.prototype.popup=p;m.items.find(i=>i.label==='改名字…').click()`)
      await sleep(900)
    }
    const bubble = async (y) => { await run(`cap.webContents.send('cursor',{x:38,y:${y},inside:true})`); await sleep(300); return js('cap', "document.querySelector('.head strong').textContent") }
    const save = async (a, b) => { await js('ren', `(()=>{const i=document.querySelectorAll('input');i[0].value=${JSON.stringify(a)};i[1].value=${JSON.stringify(b)};document.querySelector('[type=submit]').click()})()`); await sleep(500) }
    const check = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✔' : '✖', what, JSON.stringify(got)); if (!ok) process.exitCode = 1 }

    await open()
    fs.mkdirSync(path.join(root, 'shots'), { recursive: true })
    fs.writeFileSync(path.join(root, 'shots', 'rename.png'), Buffer.from(await run(`return (await ren.webContents.capturePage()).toPNG().toString('base64')`), 'base64'))
    await save(' 橘子大王 ', '<b>方</b>')
    check('保存后窗口关闭', await run('return all.length'), 1)
    check('气泡换成新名字，标签原样显示', [await bubble(50), await bubble(150)], ['橘子大王', '<b>方</b>'])
    await open()
    check('再打开能看到已起的名字', await js('ren', "[...document.querySelectorAll('input')].map(i=>i.value)"), ['橘子大王', '<b>方</b>'])
    await save('', '')
    check('留空恢复原名', [await bubble(50), await bubble(150)], ['阿橘', '小方'])
    await open(); await run('setTimeout(()=>cap.destroy(),100)'); ws.close(); await sleep(1500)
    check('改名窗口开着时关掉胶囊，程序退出', app.exitCode !== null, true)
  } finally { app.kill() }
})().catch((e) => { console.error(e); process.exitCode = 1 })
