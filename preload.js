'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  onSnapshot: (fn) => ipcRenderer.on('snapshot', (_e, data) => fn(data)),
  onSkin: (fn) => ipcRenderer.on('skin', (_e, svg) => fn(svg)),
  onSettings: (fn) => ipcRenderer.on('settings', (_e, data) => fn(data)),
  change: (key, value) => ipcRenderer.send('change', key, value),
  send: (name) => ['menu', 'toggle', 'drag-start', 'drag-end', 'minimize', 'close', 'settings', 'update', 'homepage'].includes(name) && ipcRenderer.send(name),
});
