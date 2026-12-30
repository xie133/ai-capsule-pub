'use strict'
// Codex：只读 ~/.codex 里的会话日志和标题索引，不联网、不碰 auth.json。
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { parseCodex } = require('../quota')
const { Tail } = require('../tail')
const { clip, base, RECENT } = require('../tasks')

const STALE_TURN = 15 * 60e3 // 日志这么久没动静，就当任务已中断
const WANTED = /"(task_started|task_complete|turn_aborted|token_count|user_message|item_completed|custom_tool_call|custom_tool_call_output|function_call|function_call_output|web_search_call)"/

// 命令内容在运行时是加密的，只能说在做哪一类事
const running = (p) => (p.type === 'web_search_call' ? '正在搜索网页'
  : /^(exec|exec_command|shell|shell_command)$/.test(p.name) ? '正在运行命令'
    : p.name === 'apply_patch' ? '正在改文件' : p.name === 'view_image' ? '正在看图片' : '正在使用工具')

function finished(item) {
  if (item.type === 'CommandExecution') {
    const c = item.parsed_cmd?.[0]
    return c?.type === 'read' && c.name ? `刚看了 ${clip(base(c.name), 30)}` : '刚运行了命令'
  }
  if (item.type === 'FileChange') return `刚改了 ${clip(base(Object.keys(item.changes || {})[0] || '文件'), 30)}`
  if (item.type === 'McpToolCall') return '刚用了外部工具'
  return null
}

class CodexProvider {
  constructor(root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions')) {
    this.root = root
    this.files = new Map()
    this.titles = new Map()
    this.imports = new Map()
    this.limits = null
    this.limitsAt = 0
    this.lastScan = 0
  }

  list() {
    let names
    try { names = fs.readdirSync(this.root, { recursive: true }) } catch { return [] }
    return names.filter((n) => n.endsWith('.jsonl')).flatMap((n) => {
      const file = path.join(this.root, n)
      try { const s = fs.statSync(file); return [{ file, mtime: s.mtimeMs, size: s.size }] } catch { return [] }
    }).sort((a, b) => b.mtime - a.mtime)
  }

  readTitles() {
    let text
    try { text = fs.readFileSync(path.join(this.root, '..', 'session_index.jsonl'), 'utf8') } catch { return }
    for (const l of text.split('\n')) {
      try { const o = JSON.parse(l); if (o.id && o.thread_name) this.titles.set(o.id, o.thread_name) } catch {}
    }
  }

  // 从 Claude 导入的旧会话副本：导入后没在 Codex 里继续用过，就不算 Codex 的任务
  readImports() {
    try {
      const { records } = JSON.parse(fs.readFileSync(path.join(this.root, '..', 'external_agent_session_imports.json'), 'utf8'))
      for (const x of records) this.imports.set(x.imported_thread_id, x.imported_at * 1000)
    } catch {}
  }
  isCopy(t) { return this.imports.has(t.id) && t.at <= this.imports.get(t.id) + 60e3 }

  takeLine(line, turn) {
    // 先做字符串筛选，绝大多数行不用解析
    if (!WANTED.test(line)) return
    let d
    try { d = JSON.parse(line) } catch { return }
    const p = d.payload || {}, at = Date.parse(d.timestamp) || 0
    if (d.type !== 'event_msg' && d.type !== 'response_item') return
    turn.at = Math.max(turn.at, at)
    switch (p.type) {
      case 'task_started': turn.open = true; turn.doing = '正在思考'; turn.last = null; break
      case 'task_complete': case 'turn_aborted': turn.open = false; break
      case 'user_message': turn.prompt ||= p.message; break
      case 'custom_tool_call': case 'function_call': case 'web_search_call':
        turn.open ??= true // 开头没读到，但看得出任务正在进行
        turn.doing = running(p); break
      case 'custom_tool_call_output': case 'function_call_output': turn.doing = '正在思考'; break
      case 'item_completed':
        if (p.item?.type === 'UserMessage') turn.prompt ||= p.item.content?.find((c) => c.text)?.text
        turn.last = finished(p.item || {}) || turn.last; break
      case 'token_count': {
        if (!p.rate_limits) break
        const id = p.rate_limits.limit_id
        if ((id && id !== 'codex') || at < this.limitsAt) break
        const windows = parseCodex(p.rate_limits)
        if (windows.length) { this.limits = windows; this.limitsAt = at }
      }
    }
  }

  isSubagent(file) {
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(4096)
      return /"source":\{"subagent"/.test(buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0)))
    } finally { fs.closeSync(fd) }
  }

  track(entry) {
    let t = this.files.get(entry.file)
    if (!t) {
      const id = /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/.exec(entry.file)?.[1] || entry.file
      t = { id, sub: this.isSubagent(entry.file), tail: new Tail(entry.file, entry.size), open: null, doing: '正在思考', last: null, prompt: null, at: 0, mtime: 0 }
      this.files.set(entry.file, t)
    }
    t.mtime = entry.mtime
    t.tail.read(entry.size, (l) => this.takeLine(l, t))
  }

  poll(now = Date.now()) {
    if (now - this.lastScan > 15000) {
      this.lastScan = now
      this.readTitles()
      this.readImports()
      const all = this.list()
      for (const e of all) if (now - e.mtime < RECENT) this.tryTrack(e)
      // 最近没用过 Codex：往回找最后一次额度记录
      if (!this.limits) for (const e of all.slice(0, 40)) { this.tryTrack(e); if (this.limits) break }
      for (const [f, t] of this.files) if (now - t.mtime > RECENT) this.files.delete(f)
    } else {
      for (const file of this.files.keys()) {
        try {
          const s = fs.statSync(file)
          this.track({ file, mtime: s.mtimeMs, size: s.size })
        } catch { this.files.delete(file) }
      }
    }
    const busy = (t) => t.open && now - t.mtime < STALE_TURN
    const files = [...this.files.values()]
    return {
      activity: files.some(busy) ? 'busy' : 'idle',
      tasks: files.filter((t) => !t.sub && t.at && !this.isCopy(t)).map((t) => ({
        id: t.id, title: clip(this.titles.get(t.id) || t.prompt || '未命名任务'), state: busy(t) ? 'busy' : 'idle',
        doing: busy(t) ? [t.doing, t.last].filter(Boolean).join(' · ') : null, at: t.at
      })),
      windows: this.limits || [],
      updatedAt: this.limitsAt || null,
      problem: this.limits ? null : 'no-data'
    }
  }

  tryTrack(entry) { try { this.track(entry) } catch { this.files.delete(entry.file) } }
}
module.exports = { CodexProvider }
