'use strict'
// node test/close.js：窗口关闭后，定时器和屏幕事件不能再碰已销毁的窗口，程序要能正常退出
const { spawn } = require('node:child_process'), path = require('node:path')
const root = path.join(__dirname, '..'), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const app = spawn(require('electron'), ['--inspect=9446', root, '--test'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } })
  let log = ''; app.stderr.on('data', (d) => { log += d }); app.stdout.on('data', (d) => { log += d })
  try {
    await sleep(3000)
    const [t] = await (await fetch('http://127.0.0.1:9446/json')).json(), ws = new WebSocket(t.webSocketDebuggerUrl)
    await new Promise((r) => { ws.onopen = r })
    // 先拦住退出 1.5 秒，让所有定时器都有机会在窗口销毁后触发
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(()=>{const e=process.mainModule.require('electron');
      process.on('uncaughtException',(x)=>console.log('UNCAUGHT '+x.stack));
      let hold=true;e.app.on('before-quit',(q)=>{if(hold)q.preventDefault()});
      setTimeout(()=>{hold=false;e.app.quit()},1500);
      e.BrowserWindow.getAllWindows()[0].destroy();e.screen.emit('display-metrics-changed')})()` } }))
    await sleep(300); ws.close() // 调试连接不断开，程序不会退出
    await sleep(2700)
    const errors = [...new Set(log.split('\n').filter((l) => /UNCAUGHT/.test(l)))]
    console.log('报错:', errors.join('\n') || '无', '| 已退出:', app.exitCode !== null)
    if (errors.length || app.exitCode === null) { process.exitCode = 1; console.log(log.split('\n').filter((l) => /^\s+at .*main\.js/.test(l)).slice(0, 6).join('\n')) }
  } finally { app.kill() }
})().catch((e) => { console.error(e); process.exitCode = 1 })
