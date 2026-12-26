'use strict';

const path=require('node:path').win32;
const fs=require('node:fs/promises');
const local=file=>/^[a-z]:[\\/][^:\x00-\x1f]*$/i.test(file)&&!file.split(/[\\/]/).includes('..');
const validId=id=>/^[1-9]\d{0,9}$/.test(id)&&Number(id)<=0xffffffff;
const isClient=file=>local(file)&&path.basename(file).toLowerCase()==='steam.exe';
const iconPath=file=>local(file)&&/\.(?:ico|exe)$/i.test(file);
const title=value=>value?.replace(/[\x00-\x1f]/g,' ').trim().slice(0,100);
const components=/\b(?:common redistributables|dedicated server|steamworks sdk|steam linux runtime|proton (?:experimental|\d))\b/i;
const exists=async(file,directory=false)=>{
  if(!file||!local(file))return false;
  try{const stat=await fs.stat(file);return directory?stat.isDirectory():stat.isFile();}catch{return false;}
};
async function metadata(file){
  try{
    const s=await fs.lstat(file);
    if(s.isFile()&&s.size<2*1024*1024)return await fs.readFile(file,'utf8');
  }catch{}
  return '';
}
// Read only the handful of scalar fields needed from Valve's VDF/ACF files.
function values(text,key){
  return [...text.matchAll(new RegExp('^\\s*"'+key+'"\\s+"([^"\\r\\n]+)"','gim'))].map(m=>m[1].replaceAll('\\\\','\\'));
}
function hints(text){
  let client='';
  const details=new Map();
  for(const line of text.split(/\r?\n/)){
    if(!line.startsWith('steam-'))continue;
    const [kind,name,file,icon,id,...rest]=line.split('\t');
    if(rest.length||id===undefined)continue;
    if(kind==='steam-client'&&isClient(file)){client=path.normalize(file);continue;}
    if(!validId(id)||id==='228980'||!title(name))continue;
    const current=details.get(id)||{};
    if(kind==='steam-installed'&&local(file)){
      current.dir=file;current.name=title(name);
      if(iconPath(icon))current.icon=icon;
    }else if(kind==='steam-hint'){
      current.alias=title(name);
      if(!current.icon&&iconPath(icon))current.icon=icon;
    }else continue;
    details.set(id,current);
  }
  return {client,details};
}
async function findIcon(app,client){
  if(await exists(app.icon))return app.icon;
  // No icon from the launcher. Prefer an application-specific image or a
  // matching executable, without recursively enumerating an installation.
  const entries=await fs.readdir(app.dir,{withFileTypes:true}).catch(()=>[]);
  const short=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const names=[app.name,app.manifest,path.basename(app.dir)].filter(Boolean).map(short);
  const files=entries.filter(item=>item.isFile()&&!/unins|installer|redist|setup|crash|service|helper/i.test(item.name));
  const icons=files.filter(item=>/\.ico$/i.test(item.name)),exe=files.filter(item=>/\.exe$/i.test(item.name));
  const match=arr=>arr.find(item=>names.includes(short(path.parse(item.name).name)));
  const best=match(icons)||(icons.length===1&&icons[0])||match(exe)||(exe.length===1&&exe[0]);
  return best?path.join(app.dir,best.name):client;
}
async function discover(text){
  const {client,details}=hints(text);
  if(!await exists(client))return [];
  const main=path.dirname(client),libraries=new Map([[main.toLowerCase(),main]]);
  for(const folder of values(await metadata(path.join(main,'steamapps','libraryfolders.vdf')),'path')){
    if(local(folder)&&libraries.size<64)libraries.set(path.normalize(folder).toLowerCase(),folder);
  }
  // Local .url records supply localized names and icons only. A shortcut
  // left behind by an uninstall is never by itself evidence of installation.
  for(const folder of libraries.values()){
    const root=path.join(folder,'steamapps');
    const files=await fs.readdir(root).catch(()=>[]);
    const manifests=files.filter(file=>/^appmanifest_[1-9]\d{0,9}\.acf$/i.test(file));
    let next=0;
    await Promise.all(Array.from({length:Math.min(6,manifests.length)},async()=>{
      while(next<manifests.length){
        const file=manifests[next++],id=file.slice(12,-4);
        if(!validId(id)||id==='228980')continue;
        const raw=await metadata(path.join(root,file));
        const get=key=>values(raw,key)[0];
        const name=title(get('name')),install=get('installdir');
        if(get('appid')!==id||!name||!install||/[\\/:*?"<>|\x00-\x1f]/.test(install)||/^\.+$/.test(install))continue;
        const entry=details.get(id)||{};
        if(!(Number(get('StateFlags'))&4)){entry.incomplete=true;continue;}
        const dir=path.join(root,'common',install);
        if(!await exists(dir,true))continue;
        entry.manifest=name;entry.dir=dir;
        details.set(id,entry);
      }
    }));
  }
  const rows=[],pairs=[...details];
  let next=0;
  await Promise.all(Array.from({length:Math.min(6,pairs.length)},async()=>{
    while(next<pairs.length){
      const [steamId,item]=pairs[next++];
      const label=item.name||item.alias||item.manifest;
      if(!label||(!item.manifest&&item.incomplete)||components.test(label)||components.test(item.manifest))continue;
      if(!item.manifest&&!await exists(item.dir,true))continue;
      const icon=await findIcon(item,client);
      rows.push({source:'steam',label,steamId,client,icon,appId:'',file:'',target:'',
        aliases:[item.manifest,item.alias,'Steam',steamId].filter(Boolean)});
    }
  }));
  return rows;
}
function writeLink(shell,app,temp){
  const {client,steamId,icon}=app;
  if(!validId(steamId)||!isClient(client)||!iconPath(icon))throw Error('Steam 应用信息无效。');
  const ok=shell.writeShortcutLink(temp,'create',{target:client,cwd:path.dirname(client),
    args:'-applaunch '+steamId,icon,iconIndex:0,description:app.label});
  if(!ok)throw Error('无法创建应用快捷方式。');
}
module.exports={discover,hints,writeLink};
