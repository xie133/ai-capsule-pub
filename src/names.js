'use strict'
// 用户给小机器人起的名字，存成 { claude: '…' }；没起名的不存，界面用默认名。
const fs = require('node:fs')
const MAX = 12

function cleanName(s) {
  const t = String(s ?? '').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim()
  return [...t].slice(0, MAX).join('').trim()
}
function cleanNames(raw, ids) {
  return Object.fromEntries(ids.map((id) => [id, cleanName(raw?.[id])]).filter(([, n]) => n))
}
function loadNames(file, ids) {
  try { return cleanNames(JSON.parse(fs.readFileSync(file, 'utf8')), ids) } catch { return {} }
}
module.exports = { cleanNames, loadNames }
