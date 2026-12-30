'use strict'
const { contextBridge, ipcRenderer } = require('electron')
const on = (name) => (fn) => ipcRenderer.on(name, (_e, data) => fn(data))
contextBridge.exposeInMainWorld('capsule', {
  onCursor: on('cursor'), onState: on('state'), onSide: on('side'), onPoke: on('poke'),
  press: () => ipcRenderer.send('press'),
  release: () => ipcRenderer.send('release'),
  menu: () => ipcRenderer.send('menu')
})
