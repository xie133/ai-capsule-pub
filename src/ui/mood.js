'use strict'
// 决定现在是什么心情。越靠前越优先。
;(function (root) {
  const NIGHT = (h) => h >= 23 || h < 6
  function chooseMood(c) {
    if (c.now < c.pokeUntil) return 'surprised'
    if (c.now < c.resetUntil) return 'refilled'
    if (c.now < c.doneUntil) return 'happy'
    if (c.hovered) return 'listening'
    if (c.activity === 'waiting') return 'waiting'
    if (c.activity === 'busy') return 'working'
    if (c.problem === 'login') return 'lost'
    if (NIGHT(c.hour)) return c.idleSec > 120 ? 'asleep' : 'sleepy'
    if (c.idleSec > 1200) return 'asleep'
    if (c.idleSec > 240) return 'bored'
    if (c.remaining !== null && c.remaining < 10) return 'worried'
    return 'idle'
  }
  if (typeof module !== 'undefined') module.exports = { chooseMood }
  else root.chooseMood = chooseMood
})(this)
