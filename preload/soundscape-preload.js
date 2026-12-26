'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('soundscapePlayer',{
  feedbackDone:id=>ipcRenderer.send('feedback:done',id),
  onFeedback:cb=>ipcRenderer.on('feedback:command',(_e,value)=>cb(value)),
  ready:()=>ipcRenderer.send('feedback:ready')
});
