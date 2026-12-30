'use strict'
// 任务栏用的纯计算。一个任务：{ id, title, state: 'busy'|'waiting'|'idle', doing, at(最后活动，毫秒) }
const RECENT = 24 * 3600e3
const ORDER = { waiting: 0, busy: 1, idle: 2 }

const clip = (s, n = 60) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t }
const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || ''

function pickTasks(all, now, max = 5) {
  const live = all.filter((t) => t.state !== 'idle' || now - t.at < RECENT)
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.at - a.at)
  const count = (state) => live.filter((t) => t.state === state).length
  return { tasks: live.slice(0, max), more: Math.max(0, live.length - max), waiting: count('waiting'), busy: count('busy') }
}

// 不显示命令原文，免得把密钥露在屏幕上
function describeTool(name, input) {
  const i = input || {}, withNote = (s, note) => (note ? `${s}：${clip(note)}` : s)
  switch (name) {
    case 'Bash': case 'PowerShell': return withNote('正在运行命令', i.description)
    case 'Read': return `正在看 ${base(i.file_path) || '文件'}`
    case 'Edit': case 'Write': return `正在改 ${base(i.file_path) || '文件'}`
    case 'NotebookEdit': return `正在改 ${base(i.notebook_path) || '文件'}`
    case 'Grep': case 'Glob': return '正在搜索文件'
    case 'WebSearch': return '正在搜索网页'
    case 'WebFetch': return '正在读网页'
    case 'Agent': case 'Task': return withNote('正在派子任务', i.description)
    case 'Skill': return withNote('正在加载技能', i.skill)
    case 'AskUserQuestion': return '有问题要问你'
    case 'ExitPlanMode': return '方案等你看'
  }
  if (/^mcp__(Claude_Browser|claude-in-chrome)__/.test(name)) return '正在操作浏览器'
  if (/^mcp__computer-use__/.test(name)) return '正在操作电脑'
  if (/^mcp__/.test(name)) return '正在使用外部工具'
  return `正在使用 ${clip(name, 30)}`
}

module.exports = { pickTasks, describeTool, clip, base, RECENT }
