'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('jump', {
  call: (method, ...args) => ipcRenderer.invoke('api', method, args).then(r => { if (r.error) throw new Error(r.error); return r.value; }),
  on: f => { const h = (_e, type, data) => f(type, data); ipcRenderer.on('ui', h); return () => ipcRenderer.off('ui', h); },
  pathOf: file => webUtils.getPathForFile(file),
});
