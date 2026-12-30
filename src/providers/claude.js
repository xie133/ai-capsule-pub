'use strict'
// Claude：状态读 ~/.claude/sessions/<pid>.json；任务标题和当前操作读 ~/.claude/projects 里的会话记录；额度用本机登录向 Anthropic 查询。
// token 只在请求时读进内存，只发给 api.anthropic.com，不写文件、不进日志、不传给界面。
// 过期时不自己刷新，交给官方 claude 命令处理，免得把命令行登录挤掉。
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFile } = require('node:child_process')
const { parseClaude } = require('../quota')
const { Tail } = require('../tail')
const { describeTool, clip, base, RECENT } = require('../tasks')

const EVERY = 5 * 60e3
const AFTER_TASK = 60e3
const RENEW_EVERY = 30 * 60e3

function alive(pid) {
  try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' }
}

class ClaudeProvider {
  constructor(home = path.join(os.homedir(), '.claude'), deps = {}) {
    this.home = home
    this.fetch = deps.fetch || ((...a) => fetch(...a))
    this.renew = deps.renew || renewWithCli
    this.alive = deps.alive || alive
    this.windows = []
    this.updatedAt = null
    this.problem = 'loading'
    this.nextAt = 0
    this.lastFetch = 0
    this.lastRenew = -Infinity
    this.running = false
    this.logs = new Map()
    this.lastScan = 0
  }

  // 还开着的会话
  live() {
    let names
    try { names = fs.readdirSync(path.join(this.home, 'sessions')) } catch { return [] }
    return names.filter((n) => /^\d+\.json$/.test(n)).flatMap((n) => {
      try {
        const s = JSON.parse(fs.readFileSync(path.join(this.home, 'sessions', n), 'utf8'))
        return s.status && this.alive(s.pid) ? [s] : []
      } catch { return [] }
    })
  }

  activity(live = this.live()) {
    return ['waiting', 'busy'].find((x) => live.some((s) => s.status === x)) || 'idle'
  }

  takeLine(line, log) {
    if (!/"type":"(user|assistant|ai-title|custom-title)"/.test(line)) return
    let d
    try { d = JSON.parse(line) } catch { return }
    if (d.type === 'custom-title') log.custom = d.customTitle
    else if (d.type === 'ai-title') log.title = d.aiTitle
    if ((d.type !== 'user' && d.type !== 'assistant') || d.isSidechain) return
    log.at = Math.max(log.at, Date.parse(d.timestamp) || 0)
    log.cwd = d.cwd || log.cwd
    const blocks = Array.isArray(d.message?.content) ? d.message.content : []
    if (d.type === 'assistant') {
      for (const b of blocks) if (b.type === 'tool_use') log.tools.set(b.id, describeTool(b.name, b.input))
    } else {
      const results = blocks.filter((b) => b.type === 'tool_result')
      if (results.length) for (const b of results) log.tools.delete(b.tool_use_id)
      else log.tools.clear() // 新的一轮，之前没结束的操作都作废
    }
  }

  readLogs(now) {
    if (now - this.lastScan > 15000) {
      this.lastScan = now
      const root = path.join(this.home, 'projects')
      let dirs = []
      try { dirs = fs.readdirSync(root) } catch {}
      for (const dir of dirs) {
        let names
        try { names = fs.readdirSync(path.join(root, dir)) } catch { continue }
        for (const n of names) {
          const file = path.join(root, dir, n)
          if (!n.endsWith('.jsonl') || this.logs.has(file)) continue
          try {
            const s = fs.statSync(file)
            if (now - s.mtimeMs < RECENT) this.logs.set(file, { id: n.slice(0, -6), tail: new Tail(file, s.size), tools: new Map(), at: 0, title: null, custom: null, cwd: null })
          } catch {}
        }
      }
    }
    for (const [file, log] of this.logs) {
      try {
        const s = fs.statSync(file)
        if (now - s.mtimeMs > RECENT) this.logs.delete(file)
        else log.tail.read(s.size, (l) => this.takeLine(l, log))
      } catch { this.logs.delete(file) }
    }
  }

  tasks(live, now) {
    this.readLogs(now)
    const logs = new Map([...this.logs.values()].filter((l) => l.at).map((l) => [l.id, l]))
    const open = new Map(live.filter((s) => s.sessionId).map((s) => [s.sessionId, s]))
    return [...new Set([...open.keys(), ...logs.keys()])].map((id) => {
      const s = open.get(id), log = logs.get(id)
      const state = s?.status === 'busy' || s?.status === 'waiting' ? s.status : 'idle'
      const tool = log && [...log.tools.values()].pop()
      return {
        id, state, at: Math.max(log?.at || 0, log ? 0 : s.statusUpdatedAt || 0),
        title: clip(log?.custom || log?.title || s?.name || base(log?.cwd || s?.cwd || '') || '未命名任务'),
        doing: state === 'busy' ? tool || '正在思考' : state === 'waiting' ? tool || null : null
      }
    })
  }

  poll(now = Date.now()) {
    const live = this.live()
    return { activity: this.activity(live), tasks: this.tasks(live, now), windows: this.windows, updatedAt: this.updatedAt, problem: this.problem }
  }

  credentials() {
    try {
      const o = JSON.parse(fs.readFileSync(path.join(this.home, '.credentials.json'), 'utf8')).claudeAiOauth
      return o?.accessToken ? o : null
    } catch { return null }
  }

  // reason: 'timer' | 'task' | 'user'
  async refresh(reason = 'timer', now = Date.now()) {
    if (this.running) return
    // 被限流后的等待时间，任何原因都要遵守
    if (this.blockedUntil > now) return
    if (reason === 'timer' && now < this.nextAt) return
    if (reason !== 'timer' && now - this.lastFetch < (reason === 'task' ? AFTER_TASK : 10e3)) return
    this.running = true
    this.lastFetch = now
    this.nextAt = now + EVERY
    try {
      let cred = this.credentials()
      if (cred && cred.expiresAt <= now + 30e3 && (reason === 'user' || now - this.lastRenew > RENEW_EVERY)) {
        this.lastRenew = now
        await this.renew()
        cred = this.credentials()
      }
      if (!cred || cred.expiresAt <= now) {
        this.problem = 'login'
        this.nextAt = now + 60e3 // 重新登录后一分钟内能自己恢复
        return
      }
      const res = await this.fetch('https://api.anthropic.com/api/oauth/usage', {
        headers: { authorization: `Bearer ${cred.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' },
        redirect: 'error',
        signal: AbortSignal.timeout(15000)
      })
      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after')) * 1000
        this.blockedUntil = now + Math.max(wait || 0, 10 * 60e3)
        this.nextAt = this.blockedUntil
        if (!this.windows.length) this.problem = 'limited'
        return
      }
      if (res.status === 401 || res.status === 403) { this.problem = 'login'; return }
      if (!res.ok) { this.problem = 'offline'; return }
      const windows = parseClaude(await res.json())
      if (!windows.length) { this.problem = 'changed'; return }
      this.windows = windows
      this.updatedAt = Date.now()
      this.problem = null
    } catch {
      this.problem = 'offline'
      this.nextAt = now + 60e3
    } finally { this.running = false }
  }
}

function renewWithCli() {
  const exe = path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude')
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|CLAUDE)/i.test(k)))
  return new Promise((done) => {
    // /usage 由客户端本地处理，不调用模型，不消耗额度
    execFile(exe, ['-p', '/usage', '--setting-sources', 'project', '--no-session-persistence'],
      { env, cwd: os.tmpdir(), windowsHide: true, timeout: 45000 }, () => done())
  })
}

module.exports = { ClaudeProvider }
