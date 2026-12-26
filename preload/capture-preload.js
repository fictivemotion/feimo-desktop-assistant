'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('capture',{
 onGlass:cb=>ipcRenderer.on('feimo:glass',(_e,value)=>cb(value)),
 onCleared:cb=>ipcRenderer.on('capture:cleared',()=>cb()),
 onProgress:cb=>ipcRenderer.on('capture:progress',(_e,message)=>cb(message)),onSession:cb=>ipcRenderer.on('capture:session',(_e,data)=>cb(data)),region:bounds=>ipcRenderer.invoke('capture:region',bounds),
 copyTable:data=>ipcRenderer.invoke('capture:copyTable',data),exportTable:data=>ipcRenderer.invoke('capture:exportTable',data),init:()=>ipcRenderer.invoke('capture:init'),cancel:()=>ipcRenderer.invoke('capture:cancel'),commit:image=>ipcRenderer.invoke('capture:commit',image),save:image=>ipcRenderer.invoke('capture:save',image),select:()=>ipcRenderer.invoke('capture:select'),extract:data=>ipcRenderer.invoke('capture:extract',data),copyText:text=>ipcRenderer.invoke('capture:copyText',text),clips:()=>ipcRenderer.invoke('capture:clips'),copyClip:id=>ipcRenderer.invoke('capture:copyClip',id),focus:()=>ipcRenderer.invoke('capture:focus')
});
