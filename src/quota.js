'use strict'
// 额度的纯计算，不碰文件和网络，方便测试。
// 一档额度：{ key, label, usedPct, resetsAt(毫秒，可为 null) }

const clamp = (n) => Math.min(100, Math.max(0, n))

function windowLabel(minutes) {
  if (minutes === 300) return '5 小时'
  if (minutes === 10080) return '每周'
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`
  if (minutes % 60 === 0) return `${minutes / 60} 小时`
  return `${minutes} 分钟`
}

function parseCodex(rateLimits) {
  return ['primary', 'secondary'].flatMap((key) => {
    const w = rateLimits?.[key]
    if (!w || !Number.isFinite(w.used_percent)) return []
    return [{
      key,
      label: windowLabel(w.window_minutes),
      usedPct: clamp(w.used_percent),
      resetsAt: Number.isFinite(w.resets_at) ? w.resets_at * 1000 : null
    }]
  })
}

function parseClaude(body) {
  const out = []
  for (const [key, label] of [['five_hour', '5 小时'], ['seven_day', '每周'], ['seven_day_opus', '每周 · Opus'], ['seven_day_sonnet', '每周 · Sonnet']]) {
    const w = body?.[key]
    if (!w || !Number.isFinite(w.utilization)) continue
    const t = Date.parse(w.resets_at)
    out.push({ key, label, usedPct: clamp(w.utilization), resetsAt: Number.isFinite(t) ? t : null })
  }
  return out
}

// 过了重置时间就按 0 算，数据源还没更新也不会显示旧数字
function view(windows, now) {
  const rows = windows.map((w) => {
    const passed = w.resetsAt !== null && w.resetsAt <= now
    const used = passed ? 0 : w.usedPct
    return { key: w.key, label: w.label, remaining: Math.round(100 - used), resetsAt: passed ? null : w.resetsAt }
  })
  // 胶囊上只放一个数字：最紧的那一档，它先用完就都不能用了
  const remaining = rows.length ? Math.min(...rows.map((r) => r.remaining)) : null
  return { rows, remaining }
}

// 判断额度是否刚重置。每个重置时间只触发一次；启动前就过期的不补庆祝。
class ResetWatcher {
  constructor() { this.pending = new Map() }

  update(windows, now) {
    let fired = false
    for (const w of windows) {
      const prev = this.pending.get(w.key)
      if (prev && prev.usedPct > 0 && prev.resetsAt !== null) {
        const passed = now >= prev.resetsAt
        const early = w.resetsAt !== null && w.resetsAt > prev.resetsAt + 60000 && w.usedPct < prev.usedPct
        if (passed || early) fired = true
      }
      const live = w.resetsAt !== null && w.resetsAt > now
      if (live) this.pending.set(w.key, { usedPct: w.usedPct, resetsAt: w.resetsAt })
      else this.pending.delete(w.key)
    }
    return fired
  }
}

module.exports = { parseCodex, parseClaude, view, windowLabel, ResetWatcher }
