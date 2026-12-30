'use strict'
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { cleanNames, loadNames } = require('../src/names')
const ids = ['claude', 'codex']
test('名字：去空白和控制字符，限 12 个字，空的和不认识的不存', () => {
  assert.deepEqual(cleanNames({ claude: '  小 \n 橘 ', codex: '   ', other: 'x' }, ids), { claude: '小 橘' })
  assert.equal([...cleanNames({ claude: '🍊'.repeat(20) }, ids).claude].length, 12)
  assert.deepEqual(cleanNames(null, ids), {})
})
test('名字文件不存在或损坏时用默认名', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cap-')), 'names.json')
  assert.deepEqual(loadNames(f, ids), {})
  fs.writeFileSync(f, '{坏的'); assert.deepEqual(loadNames(f, ids), {})
  fs.writeFileSync(f, '{"codex":"阿方"}'); assert.deepEqual(loadNames(f, ids), { codex: '阿方' })
})
