'use strict'
// node test/live.js：启动真正的胶囊，用模拟信号走一遍交互，存图并报告占用，然后退出
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path')
const root = path.join(__dirname, '..'), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const app = spawn(require('electron'), ['--inspect=9444', root, '--test'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } })
  let log = ''; app.stderr.on('data', (d) => { log += d }); app.stdout.on('data', (d) => { log += d })
  try {
    await sleep(3500)
    if (app.exitCode !== null) throw new Error('胶囊没有启动（可能已经开着一个）\n' + log)
    const [t] = await (await fetch('http://127.0.0.1:9444/json')).json()
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r })
    let id = 0; const wait = new Map()
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) wait.get(d.id)(d.result) }
    const run = async (code) => {
      const r = await new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async()=>{const e=process.mainModule.require('electron');const w=e.BrowserWindow.getAllWindows()[0];${code}})()`, awaitPromise: true, returnByValue: true } })) })
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value
    }
    const page = (js) => run(`return w.webContents.executeJavaScript(${JSON.stringify(js)})`)
    const moods = () => page(`[...document.querySelectorAll('.bot')].map(b=>b.dataset.mood||'idle').join(' / ')+' | 气泡:'+(document.querySelector('#bubble').classList.contains('on')?document.querySelector('.head strong').textContent:'关')+' | 数字:'+[...document.querySelectorAll('.num')].map(n=>n.textContent).join(' ')`)
    const cursor = (x, y, inside) => run(`w.webContents.send('cursor',{x:${x},y:${y},inside:${inside}})`)
    const dir = path.join(root, 'shots'); fs.mkdirSync(dir, { recursive: true })
    const shot = async (n) => fs.writeFileSync(path.join(dir, n), Buffer.from(await run(`return (await w.webContents.capturePage()).toPNG().toString('base64')`), 'base64'))
    console.log('窗口', JSON.stringify(await run('return {bounds:w.getBounds(),置顶:w.isAlwaysOnTop(),visible:w.isVisible()}')))
    await run('e.screen.getCursorScreenPoint=()=>({x:5,y:5})'); await sleep(200) // 不受真实鼠标影响
    console.log('启动后  ', await moods())
    await cursor(38, 50, true); await sleep(500); console.log('指着阿橘', await moods()); await shot('live-hover-claude.png')
    await cursor(38, 150, true); await sleep(500); console.log('指着小方', await moods()); await shot('live-hover-codex.png')
    await run(`w.webContents.send('poke',1)`); await sleep(200); console.log('点小方  ', await moods())
    await cursor(-900, 0, false); await sleep(1300); console.log('移开    ', await moods())
    // 真实链路：假坐标 -> 主进程命中判断 -> 界面按下/松开 -> 惊讶或拖动
    const b0 = await run('return w.getBounds()'), size = require('../src/ui/geometry').windowSize(2)
    const at = (x, y) => run(`e.screen.getCursorScreenPoint=()=>({x:${Math.round(x)},y:${Math.round(y)}})`)
    const G = require('../src/ui/geometry'), side = await page('document.body.dataset.side'), L = G.capsuleLeft(side)
    const mouse = (type) => run(`w.webContents.sendInputEvent({type:'${type}',x:${L + 38},y:${G.PAD_Y + 50},button:'left',clickCount:1})`)
    await at(b0.x + L + 38, b0.y + G.PAD_Y + 50); await sleep(300); console.log('真实悬浮', await moods())
    await mouse('mouseDown'); await sleep(80); await mouse('mouseUp'); await sleep(200); console.log('真实点击', await moods())
    // 点任务栏：展开，再点收起
    const bar = async () => { const b = await run('return w.getBounds()'), s = await page('document.body.dataset.side'), x = G.capsuleLeft(s) + 38, y = G.tasksTop(size.capsuleH) + 16
      await at(b.x + x, b.y + y); await sleep(150)
      for (const type of ['mouseDown', 'mouseUp']) { await run(`w.webContents.sendInputEvent({type:'${type}',x:${x},y:${y},button:'left',clickCount:1})`); await sleep(80) }
      await sleep(200); return page(`(()=>{const t=document.querySelector('#tasks');return (t.className||'收起')+' '+t.offsetWidth+'x'+t.offsetHeight+' '+t.querySelectorAll('.task').length+' 条 | 气泡:'+document.querySelector('#bubble').classList.contains('on')})()`) }
    await shot('live-tasks-closed.png'); console.log('点任务栏', await bar()); await shot('live-tasks-open.png'); console.log('再点一次', await bar())
    { const b = await run('return w.getBounds()'); await at(b.x + L + 38, b.y + G.PAD_Y + 50); await sleep(200) }
    await mouse('mouseDown'); await sleep(80); await at(300, 400); await sleep(150); await mouse('mouseUp'); await sleep(300)
    console.log('拖到左边', JSON.stringify(await run('return w.getBounds()')), '靠', await page('document.body.dataset.side'), '|', await moods())
    await shot('live-left.png'); await at(1500, 20); await sleep(200)
    const st = (o) => run(`w.webContents.send('state',{open:true,waiting:1,busy:1,more:2,tasks:[{owner:'claude',title:'整理评测报告',state:'waiting',doing:'正在运行命令：删除旧文件',at:Date.now()},{owner:'codex',title:'一个名字特别特别特别特别特别特别长的任务',state:'busy',doing:'正在运行命令 · 刚改了 a.py',at:Date.now()},{owner:'claude',title:'空闲任务',state:'idle',doing:null,at:Date.now()-2100000}],idleSec:${o.idle || 0},bots:['claude','codex'].map(id=>({id,activity:'idle',problem:null,updatedAt:Date.now(),done:${!!o.done},reset:${!!o.reset},rows:[],remaining:${o.r ?? 50}}))})`)
    await st({ done: true }); await sleep(420); console.log('完成任务', await moods()); await shot('live-done.png')
    await sleep(4500); await st({ reset: true, r: 100 }); await sleep(420); console.log('额度重置', await moods()); await shot('live-reset.png')
    await sleep(5000)
    await run('e.app.getAppMetrics()'); await sleep(6000)
    console.log('占用', JSON.stringify(await run(`return e.app.getAppMetrics().map(m=>({type:m.type,cpu:+m.cpu.percentCPUUsage.toFixed(2),mb:Math.round((m.memory.privateBytes||m.memory.workingSetSize)/1024)}))`)))
    ws.close()
  } finally { app.kill() }
  console.log('错误输出:', log.split('\n').filter((l) => /error|exception/i.test(l) && !/Debugger/.test(l)).join('\n') || '无')
})().catch((e) => { console.error(e); process.exitCode = 1 })
