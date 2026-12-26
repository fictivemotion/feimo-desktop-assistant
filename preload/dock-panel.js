'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const listen=channel=>fn=>{
  if(typeof fn==='function')ipcRenderer.on(channel,(_,data)=>fn(data));
};
contextBridge.exposeInMainWorld('api',{
  onChat:listen('dock:chat'),onPanel:listen('dock:panel'),onGlass:listen('feimo:glass'),
  command:command=>ipcRenderer.invoke('dock:command',command),
  libraryIcon:async id=>(await ipcRenderer.invoke('dock:command',{type:'libraryIcon',id}))?.icon||'',
});
