'use strict'
const test = require('node:test'), assert = require('node:assert/strict')
const { chooseMood } = require('../src/ui/mood'), G = require('../src/ui/geometry')
const base = { now: 100, hour: 14, idleSec: 0, hovered: false, activity: 'idle', problem: null, remaining: 80, pokeUntil: 0, doneUntil: 0, resetUntil: 0 }
const m = (o) => chooseMood({ ...base, ...o })
test('心情优先级', () => {
  assert.equal(m({}), 'idle')
  assert.equal(m({ hovered: true, activity: 'busy' }), 'listening')
  assert.equal(m({ hovered: true, pokeUntil: 200 }), 'surprised')
  assert.equal(m({ doneUntil: 200, resetUntil: 200 }), 'refilled')
  assert.equal(m({ activity: 'busy', hour: 2, idleSec: 999 }), 'working')
  assert.equal(m({ activity: 'waiting' }), 'waiting')
  assert.equal(m({ hour: 23 }), 'sleepy'); assert.equal(m({ hour: 5, idleSec: 200 }), 'asleep'); assert.equal(m({ hour: 6 }), 'idle')
  assert.equal(m({ idleSec: 300 }), 'bored'); assert.equal(m({ remaining: 5 }), 'worried'); assert.equal(m({ remaining: null }), 'idle')
})
test('圆角外不挡鼠标，分得清指着谁', () => {
  const { capsuleH } = G.windowSize(2)
  assert.equal(G.inCapsule(2, 2, capsuleH), false); assert.equal(G.inCapsule(38, 2, capsuleH), true); assert.equal(G.inCapsule(77, 90, capsuleH), false)
  assert.equal(G.slotAt(50, 2), 0); assert.equal(G.slotAt(150, 2), 1); assert.equal(G.slotAt(999, 2), 1)
})
