'use strict'
// 把“几个会话在忙”变成 开始 / 完成 事件。短于 minMs 的不算任务，避免导入旧会话时乱庆祝。
class Activity {
  constructor(minMs = 3000) { this.minMs = minMs; this.state = 'idle'; this.since = null }

  // next: 'idle' | 'busy' | 'waiting'；返回 true 表示刚完成一个任务
  update(next, now) {
    const was = this.state
    this.state = next
    if (next !== 'idle') {
      if (was === 'idle') this.since = now
      return false
    }
    if (was === 'idle') return false
    const lasted = now - this.since
    this.since = null
    return lasted >= this.minMs
  }
}
module.exports = { Activity }
