'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { parseCodex, parseClaude, view, ResetWatcher } = require('../src/quota')
const { Activity } = require('../src/activity')
const { CodexProvider } = require('../src/providers/codex')
const { ClaudeProvider } = require('../src/providers/claude')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'))
const limits = (used, reset = 2e9) => ({ limit_id: 'codex', primary: { used_percent: used, window_minutes: 300, resets_at: reset }, secondary: { used_percent: 2, window_minutes: 10080, resets_at: reset } })

test('胶囊数字取最紧的一档', () => {
  const v = view(parseCodex(limits(63)), 1e12)
  assert.equal(v.remaining, 37)
  assert.deepEqual(v.rows.map((r) => r.label), ['5 小时', '每周'])
})
test('过了重置时间按满额显示', () => {
  assert.equal(view([{ key: 'a', label: '', usedPct: 80, resetsAt: 1000 }], 1001).remaining, 100)
})
test('没有数据时不编数字', () => assert.equal(view([], 0).remaining, null))
test('Claude 返回里缺档或为 null 不报错', () => {
  const w = parseClaude({ five_hour: { utilization: 12.4, resets_at: '2026-12-30T10:00:00Z' }, seven_day: null })
  assert.equal(w.length, 1); assert.equal(view(w, 0).remaining, 88)
})
test('重置只庆祝一次，启动前过期的不庆祝', () => {
  const r = new ResetWatcher(), w = [{ key: 'a', usedPct: 50, resetsAt: 1000 }]
  assert.equal(r.update(w, 500), false)
  assert.equal(r.update(w, 1000), true)
  assert.equal(r.update(w, 1100), false)
  assert.equal(new ResetWatcher().update(w, 2000), false)
})
test('没用过的额度重置不庆祝；滚动窗口后移不误报', () => {
  const r = new ResetWatcher()
  r.update([{ key: 'a', usedPct: 0, resetsAt: 1000 }], 0)
  assert.equal(r.update([{ key: 'a', usedPct: 0, resetsAt: 9e5 }], 1000), false)
  r.update([{ key: 'b', usedPct: 10, resetsAt: 1000 }], 0)
  assert.equal(r.update([{ key: 'b', usedPct: 12, resetsAt: 9e5 }], 500), false)
})
test('完成任务触发一次，太短的不算', () => {
  const a = new Activity()
  a.update('busy', 0); a.update('waiting', 2000)
  assert.equal(a.update('idle', 5000), true)
  assert.equal(a.update('idle', 6000), false)
  a.update('busy', 7000); assert.equal(a.update('idle', 8000), false)
})
test('Codex：增量读取、半行、任务状态、最新额度', () => {
  const root = tmp(), dir = path.join(root, '2026', '12', '30'); fs.mkdirSync(dir, { recursive: true })
  const f = path.join(dir, 'a.jsonl'), now = Date.now()
  const line = (type, extra = {}, at = now) => JSON.stringify({ timestamp: new Date(at).toISOString(), type: 'event_msg', payload: { type, ...extra } })
  fs.writeFileSync(f, line('task_started') + '\n')
  const p = new CodexProvider(root)
  assert.equal(p.poll(now).activity, 'busy'); assert.equal(p.poll(now).problem, 'no-data')
  const next = line('token_count', { rate_limits: limits(40), note: '汉字' }) + '\n' + line('task_complete')
  const bytes = Buffer.from(next + '\n'), cut = bytes.indexOf(Buffer.from('汉')) + 1
  fs.appendFileSync(f, bytes.subarray(0, cut)); assert.equal(p.poll(now).activity, 'busy')
  fs.appendFileSync(f, bytes.subarray(cut)); const s = p.poll(now)
  assert.equal(s.activity, 'idle'); assert.equal(s.windows[0].usedPct, 40)
  fs.appendFileSync(f, line('token_count', { rate_limits: limits(5) }, now - 1e6) + '\n' + line('token_count', { rate_limits: { ...limits(99), limit_id: 'other' } }) + '\n')
  assert.equal(p.poll(now).windows[0].usedPct, 40)
})
function claudeHome(expiresAt) {
  const h = tmp(); fs.mkdirSync(path.join(h, 'sessions'))
  fs.writeFileSync(path.join(h, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'test-token', expiresAt } })); return h
}
const reply = (status, body = {}, headers = {}) => ({ status, ok: status === 200, headers: new Headers(headers), json: async () => body })
test('Claude：已退出的会话不算，等待优先于忙碌', () => {
  const h = claudeHome(0), put = (pid, status) => fs.writeFileSync(path.join(h, 'sessions', `${pid}.json`), JSON.stringify({ pid, status }))
  const p = new ClaudeProvider(h, { alive: (pid) => pid !== 9 })
  put(9, 'busy'); assert.equal(p.activity(), 'idle')
  put(1, 'busy'); assert.equal(p.activity(), 'busy')
  put(2, 'waiting'); assert.equal(p.activity(), 'waiting')
})
test('Claude：登录过期时不发请求，提示登录', async () => {
  let calls = 0, renews = 0
  const p = new ClaudeProvider(claudeHome(1), { fetch: async () => { calls++ }, renew: async () => { renews++ } })
  await p.refresh('timer'); assert.equal(p.problem, 'login'); assert.equal(calls, 0); assert.equal(renews, 1)
  await p.refresh('timer', Date.now() + 61e3); assert.equal(renews, 1)
})
test('Claude：正常取数；限流后手动刷新也不硬闯，并保留旧数据', async () => {
  let res = reply(200, { five_hour: { utilization: 30, resets_at: '2030-01-01T00:00:00Z' } }), calls = 0
  const p = new ClaudeProvider(claudeHome(9e15), { fetch: async () => { calls++; return res } }), t = Date.now()
  await p.refresh('timer', t); assert.equal(p.problem, null); assert.equal(p.windows[0].usedPct, 30)
  res = reply(429, {}, { 'retry-after': '1200' })
  await p.refresh('user', t + 20e3); assert.equal(p.windows[0].usedPct, 30)
  await p.refresh('user', t + 600e3); assert.equal(calls, 2)
})
