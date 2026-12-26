'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('petDialogue',{
  ready:()=>ipcRenderer.send('petDialogue:ready'),
  dismiss:()=>ipcRenderer.send('petDialogue:dismiss'),
  action:id=>ipcRenderer.send('petDialogue:action',id),
  resize:height=>ipcRenderer.send('petDialogue:resize',height),
  onState:callback=>ipcRenderer.on('petDialogue:state',(_event,value)=>callback(value)),
  onAudio:callback=>ipcRenderer.on('petDialogue:audio',(_event,value)=>callback(value)),
});
