'use strict'
;(async () => {
  const names = await window.capsule.getNames(), inputs = {}
  for (const id of Object.keys(CAST)) {
    const label = document.createElement('label'), title = document.createElement('span'), input = document.createElement('input')
    title.textContent = CAST[id].title
    title.style.color = CAST[id].body
    input.value = names[id] || ''; input.placeholder = CAST[id].name; input.maxLength = 24; input.spellcheck = false
    label.append(title, input)
    document.getElementById('fields').append(label)
    inputs[id] = input
  }
  Object.values(inputs)[0].select()
  Object.values(inputs)[0].focus()
  document.getElementById('form').addEventListener('submit', (e) => {
    e.preventDefault()
    window.capsule.saveNames(Object.fromEntries(Object.entries(inputs).map(([id, i]) => [id, i.value])))
  })
  document.getElementById('cancel').addEventListener('click', () => window.close())
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.isComposing) window.close() })
})()
