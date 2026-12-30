'use strict'
// 增量读取不断追加的 jsonl：第一次只读末尾一段，之后只读新增部分，按完整行回调。
const fs = require('node:fs')
const CHUNK = 512 * 1024

class Tail {
  constructor(file, size) { this.file = file; this.offset = Math.max(0, size - CHUNK); this.rest = Buffer.alloc(0) }

  // 文件变短说明被重写，返回 true，从头再读
  read(size, onLine) {
    const reset = size < this.offset
    if (reset) { this.offset = 0; this.rest = Buffer.alloc(0) }
    if (this.offset >= size) return reset
    const fd = fs.openSync(this.file, 'r')
    try {
      while (this.offset < size) {
        const chunk = Buffer.alloc(Math.min(CHUNK, size - this.offset))
        const n = fs.readSync(fd, chunk, 0, chunk.length, this.offset)
        if (!n) break
        this.offset += n
        const buf = Buffer.concat([this.rest, chunk.subarray(0, n)])
        const end = buf.lastIndexOf(10) // 只处理完整的行，也不会切断汉字
        this.rest = buf.subarray(end + 1)
        if (end >= 0) for (const line of buf.toString('utf8', 0, end).split('\n')) onLine(line)
      }
    } finally { fs.closeSync(fd) }
    return reset
  }
}
module.exports = { Tail }
