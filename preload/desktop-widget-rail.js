'use strict';
const {contextBridge,ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('widgetRail', {
  onGlass: callback => { ipcRenderer.on('feimo:glass', (_event,value)=>callback(value)); },
  onTabs: callback => ipcRenderer.on('widgets:rail', (_event,tabs) => callback(tabs)),
  action: (id,value) => ipcRenderer.invoke('widgets:railAction',id,value),
});
