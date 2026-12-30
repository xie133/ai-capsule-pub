'use strict'
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { describeTool, pickTasks } = require('../src/tasks')
const { ClaudeProvider } = require('../src/providers/claude')
const { CodexProvider } = require('../src/providers/codex')
const G = require('../src/ui/geometry')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'))
const now = Date.now(), H = 3600e3, iso = (t) => new Date(t).toISOString()

test('排序：等你确认、运行中、空闲；超过上限只报数量；太旧的空闲不列', () => {
  const t = (id, state, at) => ({ id, state, at })
  const r = pickTasks([t('a', 'idle', now - H), t('b', 'busy', now - 9), t('c', 'waiting', now - 99), t('d', 'idle', now), t('e', 'idle', now - 25 * H)], now, 3)
  assert.deepEqual(r.tasks.map((x) => x.id), ['c', 'b', 'd']); assert.equal(r.more, 1); assert.deepEqual([r.waiting, r.busy], [1, 1])
  assert.equal(pickTasks([t('x', 'busy', now - 30 * H)], now).tasks.length, 1)
})
test('操作说明只用文件名和说明文字，不露命令内容', () => {
  assert.equal(describeTool('Edit', { file_path: 'D:\\a\\main.js' }), '正在改 main.js')
  assert.equal(describeTool('Bash', { command: 'curl -H secret', description: '检查接口' }), '正在运行命令：检查接口')
  assert.equal(describeTool('Bash', { command: 'curl -H secret' }), '正在运行命令')
  assert.equal(describeTool('mcp__00000000-0000-4000-8000-000000000001__read', {}), '正在使用外部工具')
  assert.equal(describeTool('mcp__Claude_Browser__computer', {}), '正在操作浏览器')
})

function claude() {
  const home = tmp(), dir = path.join(home, 'projects', 'D--x')
  fs.mkdirSync(path.join(home, 'sessions')); fs.mkdirSync(dir, { recursive: true })
  const p = new ClaudeProvider(home, { alive: () => true })
  return {
    p,
    session: (pid, o) => fs.writeFileSync(path.join(home, 'sessions', `${pid}.json`), JSON.stringify({ pid, ...o })),
    log: (id, ...lines) => fs.appendFileSync(path.join(dir, `${id}.jsonl`), lines.map((l) => JSON.stringify(l) + '\n').join(''))
  }
}
const use = (id, name, input, extra) => ({ type: 'assistant', timestamp: iso(now), message: { content: [{ type: 'tool_use', id, name, input }] }, ...extra })
const result = (id) => ({ type: 'user', timestamp: iso(now), message: { content: [{ type: 'tool_result', tool_use_id: id }] } })

test('Claude：列出运行中的任务和当前操作，工具结束后回到思考', () => {
  const c = claude()
  c.session(1, { sessionId: 's1', status: 'busy', name: '自动名' })
  c.log('s1', { type: 'ai-title', aiTitle: '改胶囊' }, use('t1', 'Read', { file_path: '/a/b.js' }), use('t2', 'Bash', { command: 'x' }, { isSidechain: true }))
  const one = () => c.p.poll(now).tasks[0]
  assert.equal(one().title, '改胶囊'); assert.equal(one().state, 'busy'); assert.equal(one().doing, '正在看 b.js')
  c.log('s1', result('t1')); assert.equal(one().doing, '正在思考')
  c.log('s1', { type: 'custom-title', customTitle: '我起的名' }, { type: 'ai-title', aiTitle: '又改名' }); assert.equal(one().title, '我起的名')
})
test('Claude：进程已退出但近期有活动的算空闲；还没写日志的新会话也列出', () => {
  const c = claude()
  c.log('old', { type: 'ai-title', aiTitle: '旧任务' }, { type: 'assistant', timestamp: iso(now - H), message: { content: [{ type: 'text', text: 'ok' }] } })
  c.session(2, { sessionId: 'new', status: 'waiting', name: '新任务', statusUpdatedAt: now })
  const byTitle = Object.fromEntries(c.p.poll(now).tasks.map((t) => [t.title, t]))
  assert.equal(byTitle['旧任务'].state, 'idle'); assert.equal(byTitle['旧任务'].at, Date.parse(iso(now - H)))
  assert.equal(byTitle['新任务'].state, 'waiting')
})

test('Codex：标题、当前操作、刚做完的一步；子任务不单列', () => {
  const home = tmp(), root = path.join(home, 'sessions'); fs.mkdirSync(root)
  const id = '00000000-0000-4000-8000-000000000002', f = path.join(root, `rollout-2026-01-01T00-00-00-${id}.jsonl`)
  const line = (type, payload) => JSON.stringify({ timestamp: iso(now), type, payload }) + '\n'
  fs.writeFileSync(path.join(home, 'session_index.jsonl'), JSON.stringify({ id, thread_name: '旧名' }) + '\n' + JSON.stringify({ id, thread_name: '新名' }) + '\n')
  fs.writeFileSync(f, line('session_meta', { source: 'vscode' }) + line('event_msg', { type: 'task_started' }))
  fs.writeFileSync(path.join(root, 'sub.jsonl'), line('session_meta', { source: { subagent: { other: 'guardian' } } }) + line('event_msg', { type: 'task_started' }))
  const p = new CodexProvider(root), one = () => p.poll(now).tasks[0]
  assert.equal(p.poll(now).tasks.length, 1)
  assert.deepEqual([one().title, one().state, one().doing], ['新名', 'busy', '正在思考'])
  fs.appendFileSync(f, line('response_item', { type: 'custom_tool_call', name: 'exec' })); assert.equal(one().doing, '正在运行命令')
  fs.appendFileSync(f, line('event_msg', { type: 'item_completed', item: { type: 'FileChange', changes: { 'd:\\a\\b.py': {} } } }) + line('response_item', { type: 'custom_tool_call_output' }))
  assert.equal(one().doing, '正在思考 · 刚改了 b.py')
  fs.appendFileSync(f, line('event_msg', { type: 'task_complete' })); assert.equal(one().state, 'idle')
})

test('Codex：从 Claude 导入的副本不列，继续用过才列', () => {
  const home = tmp(), root = path.join(home, 'sessions'); fs.mkdirSync(root)
  const id = '00000000-0000-4000-8000-000000000003', f = path.join(root, `rollout-${id}.jsonl`)
  const line = (type, at) => JSON.stringify({ timestamp: iso(at), type: 'event_msg', payload: { type } }) + '\n'
  fs.writeFileSync(path.join(home, 'external_agent_session_imports.json'), JSON.stringify({ records: [{ imported_thread_id: id, imported_at: Math.floor((now - H) / 1000) }] }))
  fs.writeFileSync(f, line('task_started', now - H) + line('task_complete', now - H))
  const p = new CodexProvider(root)
  assert.equal(p.poll(now).tasks.length, 0)
  fs.appendFileSync(f, line('task_started', now)); assert.equal(p.poll(now).tasks.length, 1)
})

test('任务栏放得进窗口，左右都不越界', () => {
  const s = G.windowSize(2)
  assert.ok(G.tasksTop(s.capsuleH) + G.tasksH(true, G.MAX_TASKS, true) <= s.height)
  for (const side of ['left', 'right']) for (const open of [true, false]) assert.ok(G.tasksLeft(side, open) >= 0 && G.tasksLeft(side, open) + G.tasksW(open) <= s.width)
})
test('只有任务栏所在的地方接收鼠标', () => {
  const { capsuleH } = G.windowSize(2), y = capsuleH + G.TASKS_GAP + 10, h = G.tasksH(false)
  assert.equal(G.inTasks(38, y, capsuleH, 'right', false, h), true)
  assert.equal(G.inTasks(38, capsuleH + 5, capsuleH, 'right', false, h), false) // 胶囊和任务栏之间的空隙
  assert.equal(G.inTasks(-100, y, capsuleH, 'right', false, h), false); assert.equal(G.inTasks(-100, y, capsuleH, 'right', true, 200), true)
  assert.equal(G.inTasks(200, y, capsuleH, 'left', true, 200), true); assert.equal(G.inTasks(200, y, capsuleH, 'right', true, 200), false)
})
