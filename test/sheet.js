'use strict'
const NAMES = { idle: '平常', listening: '倾听', surprised: '惊讶', working: '干活', waiting: '等你确认', happy: '完成', refilled: '额度重置', bored: '无聊', sleepy: '犯困', asleep: '睡着', worried: '额度告急', lost: '要登录' }
for (const id of ['claude', 'codex']) for (const m of Object.keys(NAMES)) {
  const cell = document.createElement('div'); cell.className = 'cell'; document.getElementById('sheet').append(cell)
  const s = makeSlot(id, cell); s.num.textContent = NAMES[m]
  s.bot.setQuota(m === 'worried' ? 6 : m === 'refilled' ? 100 : m === 'lost' ? null : 62)
  let t = 1e6; s.bot.setMood(m, t); s.bot.nextBlink = 1e12
  const settle = { surprised: 3, happy: id === 'codex' ? 28 : 13, refilled: 9 }[m] || 60
  for (let i = 0; i < settle; i++) s.bot.frame(t += 33, 33, { x: 0.6, y: 0.3 }, false, false)
}
const now = new Date(2026, 11, 30, 11, 0).getTime(), H = 3600e3
const rows = (a, b) => [{ label: '5 小时', remaining: a, resetsAt: now + 2.5 * H }, { label: '每周', remaining: b, resetsAt: now + 80 * H }]
for (const [id, mood, s] of [
  ['claude', 'listening', { activity: 'busy', rows: rows(63, 81), problem: null, updatedAt: now }],
  ['codex', 'listening', { activity: 'idle', rows: [{ label: '5 小时', remaining: 100, resetsAt: null }, { label: '每周', remaining: 22, resetsAt: now + 60 * H }], problem: null, updatedAt: now - 20 * H }],
  ['claude', 'lost', { activity: 'idle', rows: [], problem: 'login' }], ['codex', 'worried', { activity: 'waiting', rows: rows(4, 40), problem: null, updatedAt: now }]
]) {
  const c = document.createElement('div'); c.className = 'card'; document.getElementById('cards').append(c)
  const b = new Bot(id, document.createElement('div')); b.setMood(mood, 1000); fillBubble(c, b, s, now)
}
