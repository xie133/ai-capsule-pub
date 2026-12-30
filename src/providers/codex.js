'use strict'
// Codex：只读 ~/.codex/sessions 里的会话日志，不联网、不碰 auth.json。
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { parseCodex } = require('../quota')

const TAIL = 512 * 1024
const RECENT = 24 * 3600e3
const STALE_TURN = 15 * 60e3 // 日志这么久没动静，就当任务已中断

class CodexProvider {
  constructor(root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions')) {
    this.root = root
    this.files = new Map()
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

  readRange(file, from, to) {
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(to - from)
      const n = fs.readSync(fd, buf, 0, buf.length, from)
      return buf.subarray(0, n)
    } finally { fs.closeSync(fd) }
  }

  takeLine(line, turn) {
    // 先做字符串筛选，绝大多数行不用解析
    if (!/"(task_started|task_complete|turn_aborted|token_count)"/.test(line)) return
    let d
    try { d = JSON.parse(line) } catch { return }
    if (d.type !== 'event_msg') return
    const p = d.payload || {}
    if (p.type === 'task_started') turn.open = true
    else if (p.type === 'task_complete' || p.type === 'turn_aborted') turn.open = false
    else if (p.type === 'token_count' && p.rate_limits) {
      const id = p.rate_limits.limit_id
      const at = Date.parse(d.timestamp) || 0
      if ((id && id !== 'codex') || at < this.limitsAt) return
      const windows = parseCodex(p.rate_limits)
      if (windows.length) { this.limits = windows; this.limitsAt = at }
    }
  }

  track(entry) {
    let t = this.files.get(entry.file)
    if (!t) {
      t = { offset: Math.max(0, entry.size - TAIL), rest: Buffer.alloc(0), open: false, mtime: 0 }
      this.files.set(entry.file, t)
    }
    if (entry.size < t.offset) { t.offset = 0; t.rest = Buffer.alloc(0); t.open = false }
    t.mtime = entry.mtime
    while (t.offset < entry.size) {
      const chunk = this.readRange(entry.file, t.offset, Math.min(entry.size, t.offset + TAIL))
      if (!chunk.length) break
      t.offset += chunk.length
      const buf = Buffer.concat([t.rest, chunk])
      const end = buf.lastIndexOf(10) // 只处理完整的行，也不会切断汉字
      t.rest = buf.subarray(end + 1)
      if (end >= 0) for (const line of buf.toString('utf8', 0, end).split('\n')) this.takeLine(line, t)
    }
  }

  poll(now = Date.now()) {
    if (now - this.lastScan > 15000) {
      this.lastScan = now
      const all = this.list()
      for (const e of all) if (now - e.mtime < RECENT) this.track(e)
      // 最近没用过 Codex：往回找最后一次额度记录
      if (!this.limits) for (const e of all.slice(0, 40)) { this.track(e); if (this.limits) break }
      for (const [f, t] of this.files) if (now - t.mtime > RECENT) this.files.delete(f)
    } else {
      for (const file of this.files.keys()) {
        try {
          const s = fs.statSync(file)
          this.track({ file, mtime: s.mtimeMs, size: s.size })
        } catch { this.files.delete(file) }
      }
    }
    const busy = [...this.files.values()].some((t) => t.open && now - t.mtime < STALE_TURN)
    return {
      activity: busy ? 'busy' : 'idle',
      windows: this.limits || [],
      updatedAt: this.limitsAt || null,
      problem: this.limits ? null : 'no-data'
    }
  }
}
module.exports = { CodexProvider }
