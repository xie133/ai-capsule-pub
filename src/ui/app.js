'use strict'
;(() => {
  const PROBLEMS = {
    login: '登录已过期。在终端运行 claude auth login', offline: '暂时连不上，稍后会重试', limited: '查询太频繁，稍后会重试',
    changed: '额度接口变了，需要更新胶囊', loading: '正在读取额度', 'no-data': '还没有额度记录，用一次 Codex 就有了'
  }
  const DOING = { busy: '正在干活', waiting: '在等你确认' }
  const calmQuery = matchMedia('(prefers-reduced-motion: reduce)')
  const $ = (id) => document.getElementById(id)
  const node = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e }

  function clock(ms, now) {
    const d = new Date(ms), t = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
    const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5)
    return days === 0 ? `今天 ${t}` : days === 1 ? `明天 ${t}` : `${d.getMonth() + 1}月${d.getDate()}日 ${t}`
  }

  function fillBubble(box, bot, s, now) {
    const head = node('div', 'head')
    head.append(node('strong', '', bot.name), node('span', '', `${bot.cast.title}${DOING[s.activity] ? ' · ' + DOING[s.activity] : ''}`))
    const parts = [head, node('p', 'say', bot.line())]
    for (const r of s.rows) {
      const row = node('div', 'quota'), top = node('div', 'pair'), bar = node('div', 'bar'), fill = node('i', '')
      fill.style.width = `${r.remaining}%`
      fill.dataset.level = r.remaining < 10 ? 'low' : r.remaining < 30 ? 'mid' : 'ok'
      top.append(node('span', '', r.label), node('b', '', `剩余 ${r.remaining}%`))
      bar.append(fill)
      row.append(top, bar, node('small', '', r.resetsAt ? `${clock(r.resetsAt, now)} 重置` : '已重置，下次使用后开始计时'))
      parts.push(row)
    }
    if (s.problem) parts.push(node('p', 'note', PROBLEMS[s.problem] || '额度暂时不可用'))
    else if (s.updatedAt && now - s.updatedAt > 30 * 60e3) parts.push(node('p', 'note old', `数据来自 ${clock(s.updatedAt, now)}`))
    box.replaceChildren(...parts)
  }

  const OWNERS = { claude: 'Claude', codex: 'Codex' }
  function ago(ms) {
    const m = Math.floor(ms / 60e3)
    return m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : `${Math.floor(m / 60)} 小时前`
  }
  function taskLine(t, now) {
    if (t.state === 'idle') return `空闲 · ${ago(now - t.at)}`
    return t.state === 'waiting' ? ['等你确认', t.doing].filter(Boolean).join(' · ') : t.doing
  }
  function fillTasks(box, { tasks, more, open, waiting, busy }, now) {
    const bar = node('div', 'tasks-bar'), counts = [['waiting', waiting], ['busy', busy]].filter(([, n]) => n)
    if (open || !counts.length) bar.append(node('span', '', '任务'))
    for (const [state, n] of counts) {
      const c = node('span', 'count'); c.dataset.state = state
      c.append(node('i', 'dot'), node('b', '', open ? `${n} 个${state === 'busy' ? '运行中' : '等你确认'}` : String(n)))
      bar.append(c)
    }
    bar.append(node('i', 'chevron'))
    box.classList.toggle('open', open)
    if (!open) return box.replaceChildren(bar)
    const rows = tasks.map((t) => {
      const row = node('div', 'task'), head = node('div', 'task-head'), owner = node('b', 'owner', OWNERS[t.owner] || t.owner)
      row.dataset.state = t.state; owner.dataset.owner = t.owner
      head.append(node('i', 'dot'), owner, node('span', 'title', t.title))
      row.append(head, node('div', 'doing', taskLine(t, now)))
      return row
    })
    if (!rows.length) rows.push(node('div', 'task none', '最近 24 小时没有任务'))
    if (more) rows.push(node('div', 'more', `还有 ${more} 个`))
    box.replaceChildren(bar, ...rows)
  }

  function confetti(slot, bot) {
    if (calmQuery.matches) return
    for (let i = 0; i < 14; i++) {
      const p = node('i', bot.cast.petal ? 'bit petal' : 'bit')
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4, d = 26 + Math.random() * 20
      p.style.background = bot.cast.confetti[i % 3]
      p.style.setProperty('--x', `${Math.cos(a) * d}px`)
      p.style.setProperty('--y', `${Math.sin(a) * d - 8}px`)
      p.style.setProperty('--r', `${Math.random() * 540 - 270}deg`)
      p.style.animationDelay = `${Math.random() * 120}ms`
      p.addEventListener('animationend', () => p.remove())
      slot.append(p)
    }
  }

  function makeSlot(id, parent) {
    const slot = node('div', 'slot'), bot = new Bot(id, slot), num = node('div', 'num', '–')
    slot.append(num); parent.append(slot)
    return { slot, bot, num, data: { activity: 'idle', problem: 'loading', rows: [], remaining: null }, pokeUntil: 0, doneUntil: 0, resetUntil: 0 }
  }
  Object.assign(window, { makeSlot, fillBubble, fillTasks, confetti })
  if (!window.capsule) return // 截图页只用上面的零件

  const capsule = $('capsule'), bubble = $('bubble'), tasks = $('tasks')
  const items = ['claude', 'codex'].map((id) => makeSlot(id, capsule))
  let cursor = { x: 0, y: 0, inside: false }, idleSec = 0, shown = -1, last = 0, open = false
  const size = G.windowSize(items.length)
  capsule.style.height = `${size.capsuleH}px`; capsule.style.top = `${G.PAD_Y}px`
  tasks.style.top = `${G.tasksTop(size.capsuleH)}px`

  const paint = () => {
    if (shown < 0) return
    fillBubble(bubble, items[shown].bot, items[shown].data, Date.now())
    const slotY = G.PAD_Y + G.CAP_PAD + G.SLOT_H * shown + 38, h = bubble.offsetHeight
    const top = Math.max(4, Math.min(G.tasksTop(size.capsuleH) - h - 4, slotY - h / 2))
    bubble.style.top = `${top}px`
    bubble.style.setProperty('--tip', `${slotY - top}px`)
  }
  for (const el of [capsule, tasks]) {
    el.addEventListener('pointerdown', (e) => { if (e.button === 0) { el.setPointerCapture(e.pointerId); window.capsule.press() } })
    el.addEventListener('pointerup', (e) => { if (e.button === 0) window.capsule.release() })
    el.addEventListener('pointercancel', () => window.capsule.release())
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); window.capsule.menu() })
  }
  const layoutTasks = () => {
    tasks.style.left = `${G.tasksLeft(document.body.dataset.side, open)}px`
    tasks.style.width = `${G.tasksW(open)}px`
  }

  window.capsule.onSide((side) => { document.body.dataset.side = side; capsule.style.left = `${G.capsuleLeft(side)}px`; layoutTasks() })
  window.capsule.onCursor((c) => { cursor = c })
  window.capsule.onPoke((i) => { items[i].pokeUntil = Date.now() + 1100 })
  window.capsule.onState((s) => {
    idleSec = s.idleSec
    const now = Date.now()
    s.bots.forEach((d, i) => {
      const it = items[i]
      it.data = d
      it.bot.name = d.name || it.bot.cast.name
      it.num.textContent = d.remaining === null ? '–' : `${d.remaining}%`
      it.bot.setQuota(d.remaining)
      if (d.done) { it.doneUntil = now + 4500; confetti(it.slot, it.bot) }
      if (d.reset) { it.resetUntil = now + 6000; confetti(it.slot, it.bot); setTimeout(() => confetti(it.slot, it.bot), 900) }
    })
    open = s.open
    layoutTasks()
    fillTasks(tasks, s, now)
    paint()
  })

  function tick(ts) {
    requestAnimationFrame(tick)
    if (ts - last < 32) return // 约 30 帧，够顺也省电
    const dt = Math.min(100, ts - last); last = ts
    const now = Date.now(), hour = new Date(now).getHours()
    const hover = cursor.inside ? G.slotAt(cursor.y, items.length) : -1
    let changed = hover !== shown
    items.forEach((it, i) => {
      const dx = cursor.x - G.CAPSULE_W / 2, dy = cursor.y - (G.CAP_PAD + G.SLOT_H * i + 38), dist = Math.hypot(dx, dy) || 1
      const pull = Math.min(1, dist / 90)
      const mood = chooseMood({ ...it.data, ...it, now, hour, idleSec, hovered: hover === i })
      if (it.bot.setMood(mood, now) && i === hover) changed = true
      it.bot.frame(now, dt, { x: dx / dist * pull, y: dy / dist * pull }, dist < 260, calmQuery.matches)
    })
    if (changed) {
      if (hover >= 0) { shown = hover; paint() } else shown = -1
      bubble.classList.toggle('on', hover >= 0)
    }
  }
  requestAnimationFrame(tick)
})()
