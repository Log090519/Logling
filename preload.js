'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  onSnapshot: (fn) => ipcRenderer.on('snapshot', (_e, data) => fn(data)),
  onSkin: (fn) => ipcRenderer.on('skin', (_e, svg) => fn(svg)),
  onUpdate: (fn) => ipcRenderer.on('update', (_e, info) => fn(info)),
  send: (name) => ['menu', 'toggle', 'drag-start', 'drag-end', 'minimize', 'close', 'info', 'update', 'homepage'].includes(name) && ipcRenderer.send(name),
});
