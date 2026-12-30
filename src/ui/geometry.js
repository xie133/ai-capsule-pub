'use strict'
// 主进程和界面共用的尺寸，单位是逻辑像素
;(function (root) {
  const G = {
    CAPSULE_W: 76, SLOT_H: 96, CAP_PAD: 12, PAD_X: 24, PAD_Y: 40, GAP: 14, BUBBLE_W: 248,
    windowSize(n) {
      const capsuleH = n * G.SLOT_H + G.CAP_PAD * 2
      return { capsuleH, width: G.PAD_X + G.CAPSULE_W + G.GAP + G.BUBBLE_W + 8, height: capsuleH + G.PAD_Y * 2 }
    },
    capsuleLeft(side) { return side === 'right' ? 8 + G.BUBBLE_W + G.GAP : G.PAD_X },
    slotAt(y, n) { return Math.min(n - 1, Math.max(0, Math.floor((y - G.CAP_PAD) / G.SLOT_H))) },
    // 圆角矩形命中，四角的透明处不挡鼠标
    inCapsule(x, y, h) {
      const r = G.CAPSULE_W / 2
      if (x < 0 || x > G.CAPSULE_W || y < 0 || y > h) return false
      const cy = Math.min(h - r, Math.max(r, y))
      return Math.hypot(x - r, y - cy) <= r
    }
  }
  if (typeof module !== 'undefined') module.exports = G
  else root.G = G
})(this)
