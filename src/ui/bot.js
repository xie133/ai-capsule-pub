'use strict'
// 一个小机器人：SVG 身体 + 每帧算出的姿势。坐标以身体中心为原点。
;(function (root) {
  const NS = 'http://www.w3.org/2000/svg'
  const el = (name, attrs, parent) => {
    const e = document.createElementNS(NS, name)
    for (const k in attrs) e.setAttribute(k, attrs[k])
    if (parent) parent.append(e)
    return e
  }

  const CAST = {
    claude: {
      name: '阿橘', title: 'Claude', body: '#e8835c', shade: '#c96642', eye: '#2b1610', eyeY: 1, eyeGap: 7.5, eyeW: 4.6, eyeH: 9,
      ease: 5, reach: 5, blink: 4200, confetti: ['#f2b591', '#e8835c', '#f4d8a8'], petal: true,
      lines: {
        idle: ['在想一件小事', '不急，慢慢来'], listening: ['嗯，我在听', '你说，我记着'], surprised: ['呀！', '哎，吓我一跳'],
        working: ['让我琢磨琢磨……', '正在一点点理清楚'], waiting: ['有件事要你点头'], happy: ['做好啦，真开心', '嘿嘿，完成了'],
        refilled: ['额度回来了，暖洋洋的'], bored: ['数到第几朵云了……'], sleepy: ['夜深了，你也早点睡'], asleep: ['呼……'],
        worried: ['额度不多了，省着点用'], lost: ['我找不到登录了']
      }
    },
    codex: {
      name: '小方', title: 'Codex', body: '#6ebee2', shade: '#4796bd', eye: '#bdf3ff', eyeY: 0, eyeGap: 7, eyeW: 5, eyeH: 7.5,
      ease: 13, reach: 4, blink: 2900, confetti: ['#bdf3ff', '#6ebee2', '#ffffff'], petal: false,
      lines: {
        idle: ['待命，随时开工', '有活儿吗？'], listening: ['收到，请讲', '说重点，我准备好了'], surprised: ['哇！谁？', '警报！……哦，是你'],
        working: ['开工了，别眨眼', '跑着呢，很快'], waiting: ['等你批准，快快快'], happy: ['搞定！下一个', '完工，收！'],
        refilled: ['满格！再来！'], bored: ['好闲，转个圈'], sleepy: ['电量……偏低……'], asleep: ['待机中'],
        worried: ['额度告急'], lost: ['连不上了']
      }
    }
  }

  // 眼睛：w/h 相对尺寸，tilt 角度，arc 1 = 笑眼，-1 = 闭眼
  const EYES = {
    idle: {}, listening: { w: 1.12, h: 1.12 }, surprised: { w: 1.5, h: 1.3 }, working: { h: 0.72, tilt: 9 }, waiting: { w: 1.1, h: 1.15 },
    happy: { arc: 1 }, refilled: { w: 1.45, h: 1.25 }, bored: { h: 0.5 }, sleepy: { h: 0.32 }, asleep: { arc: -1 },
    worried: { h: 0.85, tilt: -14 }, lost: { h: 0.7, tilt: -10 }
  }
  const MOUTH = { surprised: 'o', happy: 'smile', refilled: 'smile', worried: 'flat', lost: 'flat', listening: 'small' }
  const MOUTHS = { o: 'M-2.6 11a2.6 3 0 1 0 5.2 0a2.6 3 0 1 0 -5.2 0', smile: 'M-4 9.5Q0 14 4 9.5', flat: 'M-3 11.5Q0 9.8 3 11.5', small: 'M-2 10.5Q0 12 2 10.5' }

  class Bot {
    constructor(id, parent) {
      this.id = id
      this.cast = CAST[id]
      this.name = this.cast.name // 用户可以改
      this.mood = 'idle'
      this.moodAt = 0
      this.cur = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, gx: 0, gy: 0, w: 1, h: 1, tilt: 0, arc: 0, ant: 0 }
      this.nextBlink = 2000 + Math.random() * 2000
      this.phase = Math.random() * 6
      const c = this.cast
      this.svg = el('svg', { viewBox: '-36 -36 72 72', class: 'bot', 'aria-hidden': 'true' }, parent)
      el('circle', { r: 32, class: 'track' }, this.svg)
      this.ring = el('circle', { r: 32, class: 'ring', pathLength: 100, transform: 'rotate(-90)' }, this.svg)
      this.root = el('g', {}, this.svg)
      this.antenna = el('g', {}, this.root)
      if (id === 'claude') {
        // 圆滚滚的小芽，下面宽一点
        el('path', { d: 'M0 0C0 -4 1 -6 4 -7.5', stroke: c.shade, class: 'wire' }, this.antenna)
        el('ellipse', { cx: 5, cy: -8, rx: 3.2, ry: 2.2, transform: 'rotate(-28 5 -8)', fill: '#9ccf8a' }, this.antenna)
        el('path', { d: 'M0 -17C10.5 -17 18.5 -9 19.5 2C20.3 12 12 18 0 18C-12 18 -20.3 12 -19.5 2C-18.5 -9 -10.5 -17 0 -17Z', fill: c.body }, this.root)
        el('ellipse', { cx: -12.5, cy: 8, rx: 2.8, ry: 1.7, fill: '#f6a58a' }, this.root)
        el('ellipse', { cx: 12.5, cy: 8, rx: 2.8, ry: 1.7, fill: '#f6a58a' }, this.root)
      } else {
        // 方脑袋、黑面罩、发光的眼睛
        el('path', { d: 'M0 0V-5', stroke: c.shade, class: 'wire' }, this.antenna)
        this.lamp = el('circle', { cy: -7, r: 2.4, fill: '#bdf3ff' }, this.antenna)
        el('rect', { x: -21, y: -5, width: 5, height: 11, rx: 2.5, fill: c.shade }, this.root)
        el('rect', { x: 16, y: -5, width: 5, height: 11, rx: 2.5, fill: c.shade }, this.root)
        el('rect', { x: -18, y: -16.5, width: 36, height: 34, rx: 11, fill: c.body }, this.root)
        el('rect', { x: -14.5, y: -9.5, width: 29, height: 23, rx: 8, fill: '#10222c' }, this.root)
      }
      this.face = el('g', {}, this.root)
      this.eyes = [-1, 1].map((s) => {
        const g = el('g', {}, this.face)
        return { s, g, open: el('rect', { fill: c.eye }, g), arc: el('path', { stroke: c.eye, class: 'arc' }, g), shine: el('circle', { r: 1.1, fill: id === 'claude' ? '#fff' : '#10222c' }, g) }
      })
      this.mouth = el('path', { stroke: c.eye, class: 'mouth' }, this.face)
      this.zzz = el('g', { class: 'zzz' }, this.svg)
      for (const [x, y, s] of [[17, -17, 7], [23, -25, 5]]) el('path', { d: `M${x} ${y}h${s}l${-s} ${s}h${s}` }, this.zzz)
      this.badge = el('circle', { cx: 22, cy: -22, r: 4.5, class: 'badge' }, this.svg)
    }

    line() { const l = this.cast.lines[this.mood]; return l[Math.floor(this.moodAt / 1000) % l.length] }

    setQuota(remaining) {
      const p = remaining === null ? 0 : remaining
      this.ring.style.strokeDasharray = `${p} 100`
      this.ring.style.opacity = p > 0 ? 1 : 0
      this.ring.dataset.level = p < 10 ? 'low' : p < 30 ? 'mid' : 'ok'
    }

    setMood(mood, now) {
      if (mood === this.mood) return false
      this.mood = mood
      this.moodAt = now
      this.svg.dataset.mood = mood
      const m = MOUTH[mood]
      this.mouth.setAttribute('d', m ? MOUTHS[m] : '')
      this.zzz.style.display = mood === 'asleep' ? 'block' : 'none'
      this.badge.style.display = mood === 'waiting' ? 'block' : 'none'
      return true
    }

    // look：鼠标相对机器人中心的方向，-1..1；calm：减少动效
    target(now, look, near, calm) {
      const t = (now - this.moodAt) / 1000, w = now / 1000 + this.phase, slow = this.id === 'claude'
      const p = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, gx: look.x, gy: look.y, w: 1, h: 1, tilt: 0, arc: 0, ant: 0, ...EYES[this.mood] }
      if (calm) return p
      const wave = (hz) => Math.sin(w * hz * Math.PI * 2)
      const breath = wave(0.28) * 0.012
      p.sy += breath; p.sx -= breath
      p.ant = wave(slow ? 0.2 : 0.35) * 5
      switch (this.mood) {
        case 'listening': // 侧过身子凑近听
          p.rot = look.x * 6 + (slow ? -7 : 5); p.ant = slow ? 14 : 0; p.sx *= 1.05; p.sy *= 1.05; break
        case 'surprised': {
          const k = Math.exp(-t * 5); p.y = -7 * k; p.sy = 1 + 0.16 * k; p.sx = 1 - 0.1 * k; p.x = Math.sin(t * 55) * 1.6 * k; p.ant = -20 * k; break
        }
        case 'working':
          if (!near) { // 鼠标不在附近就专心干活
            if (slow) { p.gx = wave(0.18) * 0.6; p.gy = -0.7 } else { p.gx = wave(0.75) * 0.9; p.gy = 0.45 }
          }
          if (slow) { p.rot = wave(0.18) * 5; p.ant = wave(0.6) * 12 } else { p.y = Math.abs(wave(1.6)) * -1.6; p.ant = wave(3) * 4 }
          break
        case 'waiting': p.y = -Math.abs(wave(slow ? 0.5 : 1)) * 4; p.ant = wave(1) * 14; break
        case 'happy':
          if (slow) { p.rot = Math.sin(t * 7) * 11; p.y = -Math.abs(Math.sin(t * 7)) * 3 } // 左右摇摆
          else if (t < 0.7) { p.spin = 360 * (1 - (1 - t / 0.7) ** 3); p.y = -Math.sin(Math.PI * t / 0.7) * 9 } // 原地翻一圈
          else p.y = -Math.abs(Math.sin(t * 9)) * 4
          break
        case 'refilled': p.sx *= 1 + 0.07 * Math.abs(Math.sin(t * 5)); p.sy *= 1 + 0.07 * Math.abs(Math.sin(t * 5)); p.y = -Math.abs(Math.sin(t * 5)) * 5; p.gy = -0.3; p.ant = Math.sin(t * 10) * 18; break
        case 'bored':
          if (slow) { p.gx = wave(0.09); p.gy = -0.8; p.rot = -6 } else { const c = w % 9; if (c < 1.2) p.spin = 360 * (c / 1.2); p.gx = 0.8; p.gy = 0.5 }
          break
        case 'sleepy': p.gx *= 0.4; p.gy = 0.5; p.y = 2 + wave(0.12) * 2; p.rot = wave(0.1) * 5; p.ant = 24; break
        case 'asleep': p.gx = p.gy = 0; p.y = 3; p.sy = 0.95 + wave(0.16) * 0.025; p.sx = 1.03; p.rot = slow ? -8 : 0; p.ant = 34; break
        case 'worried': p.x = wave(1.3) * 0.8; p.ant = 18; break
        case 'lost': p.gx = wave(0.25); p.ant = 26; break
      }
      return p
    }

    frame(now, dt, look, near, calm) {
      const tgt = this.target(now, look, near, calm), c = this.cur
      const fast = this.mood === 'surprised' || this.mood === 'happy' || this.mood === 'refilled'
      const k = 1 - Math.exp(-dt / 1000 * (fast ? 26 : this.cast.ease)), kBody = 1 - Math.exp(-dt / 1000 * (fast ? 40 : 9))
      for (const key of Object.keys(c)) c[key] += (tgt[key] - c[key]) * (key === 'gx' || key === 'gy' ? k : kBody)

      let lid = 1
      if (now > this.nextBlink) {
        const b = (now - this.nextBlink) / 150
        if (b >= 1) this.nextBlink = now + this.cast.blink * (0.6 + Math.random() * 0.9)
        else if (!fast) lid = Math.abs(b - 0.5) * 2
      }
      const f = (n) => n.toFixed(2)
      this.root.setAttribute('transform', `translate(${f(c.x)} ${f(c.y)}) rotate(${f(c.rot + (tgt.spin || 0))}) scale(${f(c.sx)} ${f(c.sy)})`)
      this.antenna.setAttribute('transform', `translate(0 -16) rotate(${f(c.ant)})`)
      const a = this.cast, reachY = a.reach * 0.7
      this.face.setAttribute('transform', `translate(${f(c.gx * a.reach)} ${f(c.gy * reachY)})`)
      const w = a.eyeW * c.w, h = Math.max(1.4, a.eyeH * c.h * lid), arc = Math.min(1, Math.abs(c.arc) * 1.2)
      for (const e of this.eyes) {
        e.g.setAttribute('transform', `translate(${f(e.s * a.eyeGap)} ${f(a.eyeY - 1)}) rotate(${f(e.s * c.tilt)})`)
        e.open.setAttribute('x', f(-w / 2)); e.open.setAttribute('y', f(-h / 2))
        e.open.setAttribute('width', f(w)); e.open.setAttribute('height', f(h)); e.open.setAttribute('rx', f(Math.min(w, h) / 2))
        e.open.setAttribute('opacity', f(1 - arc)); e.arc.setAttribute('opacity', f(arc))
        e.arc.setAttribute('d', `M-3.6 ${f(c.arc * 1.6)}Q0 ${f(-c.arc * 4)} 3.6 ${f(c.arc * 1.6)}`)
        e.shine.setAttribute('cx', f(w * 0.2)); e.shine.setAttribute('cy', f(-h * 0.24))
        e.shine.setAttribute('opacity', this.mood === 'refilled' || this.mood === 'surprised' || this.mood === 'listening' ? 1 : 0)
      }
    }
  }
  Object.assign(root, { Bot, CAST })
})(window)
