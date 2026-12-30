'use strict'
// 主进程和界面共用的尺寸，单位是逻辑像素
;(function (root) {
  const G = {
    CAPSULE_W: 76, SLOT_H: 96, CAP_PAD: 12, PAD_X: 24, PAD_Y: 40, GAP: 14, BUBBLE_W: 248,
    TASKS_W: 300, TASKS_GAP: 10, TASK_H: 42, MORE_H: 22, TASKS_PAD: 10, BAR_H: 32, MAX_TASKS: 5,
    windowSize(n) {
      const capsuleH = n * G.SLOT_H + G.CAP_PAD * 2
      return { capsuleH, width: G.PAD_X + G.CAPSULE_W + G.GAP + G.BUBBLE_W + 8, height: G.tasksTop(capsuleH) + G.tasksH(true, G.MAX_TASKS, true) + 8 }
    },
    // 任务栏在胶囊正下方：收起时是和胶囊同宽的小按钮，展开后和胶囊靠同一边对齐；没有任务时留一行提示
    tasksTop(capsuleH) { return G.PAD_Y + capsuleH + G.TASKS_GAP },
    tasksH(open, n, more) { return G.BAR_H + (open ? G.TASKS_PAD + Math.max(1, n) * G.TASK_H + (more ? G.MORE_H : 0) : 0) },
    tasksW(open) { return open ? G.TASKS_W : G.CAPSULE_W },
    tasksLeft(side, open) { return side === 'right' ? G.capsuleLeft(side) + G.CAPSULE_W - G.tasksW(open) : G.capsuleLeft(side) },
    // 坐标以胶囊左上角为原点
    inTasks(x, y, capsuleH, side, open, h) {
      const left = G.tasksLeft(side, open) - G.capsuleLeft(side), top = capsuleH + G.TASKS_GAP
      return x >= left && x <= left + G.tasksW(open) && y >= top && y <= top + h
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
