'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const steam=require('./desktop-steam');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {createHash,randomBytes}=require('node:crypto');

const run=promisify(execFile);
const keyOf=file=>path.win32.normalize(file).toLocaleLowerCase('en-US');
// The Codex Store app and ChatGPT Classic use different package families,
// even on Windows versions that name both desktop executables ChatGPT.exe.
const codexId='OpenAI.Codex_2p2nqsd0c76g0!App';
const codexPackage=/^[a-z]:\\(?:[^\\]+\\)*WindowsApps\\OpenAI\.Codex_(?:\d+\.){3}\d+_(?:x86|x64|arm64|neutral)__2p2nqsd0c76g0\\app\\(?:Codex|ChatGPT)\.exe$/i;
const codexExe=file=>typeof file==='string'&&codexPackage.test(file.replaceAll('/','\\'));
const appKey=file=>codexExe(file)?'app:'+codexId.toLowerCase():keyOf(file);
function codexShortcut(hub){
  const file=shortcutPath(hub.electron.app.getPath('userData'),codexId,'Codex');
  return {file,managed:true,appId:codexId};
}
const catalogId=file=>createHash('sha256').update(keyOf(file)).digest('hex').slice(0,24);
const isApplication=file=>/^[a-z]:[\\/][^\0-\x1f]+\.(?:exe|lnk)$/i.test(file);
const isStore=id=>id.length<256&&/^[\w.-]+![\w.-]+$/i.test(id);
const pathToken=()=>randomBytes(16).toString('hex');
const exclude=/uninstall|unins\d*\.exe$|卸载|移除程序|readme|安装说明|帮助文档|release notes/i;
const byName=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
const unavailable=()=>Error('应用已发生变化，请刷新应用库后重试。');

function helper(electron){
  return electron.app?.isPackaged?path.join(process.resourcesPath,'desktop','FeimoLibrary.exe')
    :path.join(__dirname,'../.native-build/desktop-library-build/Release/FeimoLibrary.exe');
}
function parseListing(text){
  const rows=[];
  for(const line of text.split(/\r?\n/)){
    const [source,label,file,target,appId,...other]=line.split('\t');
    if(other.length||appId===undefined||!['windows','desktop','start'].includes(source))continue;
    if(!label.trim()||exclude.test(label)||exclude.test(path.win32.basename(target)))continue;
    if(file&&!isApplication(file)||target&&!isApplication(target))continue;
    if(appId?!isStore(appId):!file)continue;
    rows.push({source,label:label.trim().slice(0,100),file,target,appId});
  }
  return rows;
}

// A missing/busy Shell provider must not hide the user's normal Win32 apps.
async function scanShortcuts(electron){
  const roots=[];
  for(const base of [process.env.APPDATA,process.env.ProgramData].filter(Boolean))
    roots.push([path.join(base,'Microsoft/Windows/Start Menu/Programs'),6]);
  try{roots.push([electron.app.getPath('desktop'),0]);}catch{}
  if(process.env.PUBLIC)roots.push([path.join(process.env.PUBLIC,'Desktop'),0]);
  const rows=[];
  async function scan(dir,depth,source){
    for(const entry of await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])){
      const file=path.join(dir,entry.name);
      if(entry.isSymbolicLink())continue;
      if(entry.isDirectory()&&depth>0){await scan(file,depth-1,source);continue;}
      if(!entry.isFile()||!isApplication(file)||exclude.test(entry.name))continue;
      let target=file;
      if(/\.lnk$/i.test(file)){
        try{target=electron.shell.readShortcutLink(file).target;}catch{continue;}
        if(!isApplication(target))continue;
        try{if(!(await fs.stat(target)).isFile())continue;}
        catch(error){if(['ENOENT','ENOTDIR','EINVAL'].includes(error.code))continue;}
      }
      rows.push({source,file,target,appId:'',label:path.parse(file).name});
    }
  }
  for(const [dir,depth] of roots)await scan(dir,depth,depth?'start':'desktop');
  return rows;
}
async function enumerate(electron){
  try{
    const {stdout}=await run(helper(electron),['--list'],{windowsHide:true,timeout:12000,maxBuffer:8*1024*1024,encoding:'utf16le'});
    const result=parseListing(stdout);
    // A broken game library should not hide the Windows catalog.
    const installed=await steam.discover(stdout).catch(()=>[]);
    if(installed.length&&!result.length)result.push(...await scanShortcuts(electron));
    if(result.length||installed.length)return result.concat(installed);
  }catch{}
  return scanShortcuts(electron);
}
function searchKey(words){
  const terms=new Set();
  for(const value of words){
    if(!value)continue;
    const text=value.normalize('NFKC').toLowerCase();
    terms.add(text);terms.add(text.replace(/[^\p{L}\p{N}]/gu,''));
    if(!/\p{Script=Han}/u.test(text))continue;
    const syllables=require('pinyin-pro').pinyin(text,{toneType:'none',type:'array',nonZh:'consecutive'}).filter(v=>v.trim());
    terms.add(syllables.join(''));terms.add(syllables.map(s=>s[0]).join(''));
  }
  return [...terms].join(' ');
}
function shortcutPath(profile,appId,label){
  let name=label.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,72).replace(/[ .]+$/,'')||'应用';
  if(/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name))name='_'+name;
  return path.win32.join(profile,'desktop-library',catalogId(appId),name+'.lnk');
}
// Different apps can share a command host or browser proxy. Keep their
// shortcut labels distinct without reading or sending user arguments.
const sharedHost=/^(?:cmd|powershell|pwsh|wt|wsl|rundll32|mmc|explorer|pythonw?[\d.]*|javaw?|chrome_proxy|msedge_proxy|conhost|wscript|cscript|hyperconnect|wetype_update|imeconfig|cwp)\.exe$/i;
function identity(target,label){
  const file=appKey(target);
  return sharedHost.test(path.win32.basename(file))?file+'\0'+String(label||'').toLowerCase():file;
}
function pinLookup(hub){
  const pins=new Map();
  for(const pin of hub.config.pins){
    pins.set(keyOf(pin.file),pin);
    const target=hub.target(pin.file);
    if(target)pins.set(identity(target,pin.label),pin);
  }
  return pins;
}
// AppsFolder can expose one installation via both a package ID and a
// versioned WindowsApps path. Match a package family AND an unambiguous
// display name. Never merge distinct launchers just because labels match.
function packageLookup(rows){
  const byName=new Map();
  const nameKey=(family,label)=>(family+'!'+label.trim()).toLowerCase();
  for(const {appId,label} of rows){
    if(!appId)continue;
    const key=nameKey(appId.split('!')[0],label);
    if(!byName.has(key))byName.set(key,appId);
    else if(byName.get(key)?.toLowerCase()!==appId.toLowerCase())byName.set(key,null);
  }
  return (file,label)=>{
    if(codexExe(file))return codexId;
    const pack=/\\WindowsApps\\([\w.-]+)_(?:\d+\.){3}\d+_(?:x86|x64|arm|arm64|neutral)_[^\\_]*_([a-z0-9]{13})\\/i.exec(file);
    if(!pack)return '';
    const family=pack[1]+'_'+pack[2];
    return byName.get(nameKey(family,label))||'';
  };
}
function buildCatalog(hub,rows){
  const pins=pinLookup(hub),groups=new Map(),catalog=new Map();
  const registered=packageLookup(rows),packagePins=new Map();
  for(const pin of hub.config.pins){
    const id=registered(hub.target(pin.file),pin.label);
    if(id)packagePins.set(id.toLowerCase(),pin);
  }
  const profile=hub.electron.app?.getPath?.('userData');
  for(const record of rows){
    const packageId=record.appId||registered(record.target,record.label);
    const row=packageId.toLowerCase()===codexId.toLowerCase()?{...record,appId:codexId,label:'Codex'}:
      packageId&&!record.appId?{...record,appId:packageId}:record;
    if(!row.file&&!profile)continue;
    const key=row.steamId?'steam:'+row.steamId:row.appId?'app:'+row.appId.toLowerCase():identity(row.target||row.file,row.label);
    let group=groups.get(key);
    if(!group){group={names:new Set(),entry:row};groups.set(key,group);}
    group.names.add(row.label);
    group.names.add(record.label);
    for(const alias of row.aliases||[])group.names.add(alias);
    if(row.target)group.names.add(path.win32.parse(row.target).name);
    if(row.appId)group.names.add(row.appId.split('_',1)[0].split('.').pop());
    // Prefer the real shortcut, which preserves arguments, launch directory,
    // custom icon and the system's registered startup behaviour.
    if((!group.entry.file&&row.file)||(group.entry.source==='windows'&&row.source!=='windows'))group.entry=row;
    const pin=(row.file&&pins.get(keyOf(row.file)))||(row.target&&pins.get(identity(row.target,row.label)));
    if(pin)group.pin=pin;
  }
  for(const {entry,names,pin} of groups.values()){
    const {appId,source,label,steamId}=entry;
    const virtual=steamId?'steam:'+steamId:appId;
    const generated=virtual&&profile?shortcutPath(profile,virtual,label):'';
    const old=pin||packagePins.get(appId.toLowerCase())||(generated&&hub.config.pins.find(p=>keyOf(path.win32.dirname(p.file))===keyOf(path.win32.dirname(generated))));
    // A versioned exe pin retains its identity and position. Launch by the
    // registered Shell ID so a package update cannot strand the library tile.
    const packagedExe=generated&&/\.exe$/i.test(old?.file||entry.file);
    const file=old?.file||(packagedExe?generated:entry.file)||generated;
    if(!isApplication(file))continue;
    const id=catalogId(file);
    const shell=appId?'shell:AppsFolder\\'+appId:'';
    const managed=!!(generated&&keyOf(path.win32.dirname(file))===keyOf(path.win32.dirname(generated)));
    catalog.set(id,{id,file,label,source,appId,shell,managed,launchFile:packagedExe?generated:'',
      kind:steamId?'steam':appId?'store':'win32',steamId,client:entry.client,icon:entry.icon,
      target:entry.target||file,keywords:searchKey(names),token:pathToken()});
  }
  return catalog;
}
function getApps(hub){
  const pins=pinLookup(hub);
  return [...hub.catalog.values()].map(({id,file,label,keywords,source,kind,target,token})=>({
    id,label,keywords,source,kind,token,pinned:pins.has(keyOf(file))||pins.has(identity(target||file,label))
  })).sort((a,b)=>byName.compare(a.label,b.label));
}

// Persist virtual AppsFolder items only on an explicit launch/pin. No shortcuts
// are written on the actual desktop. Windows follows the native PIDL just like
// an ordinary Shell shortcut. Invoking the executable never involves a shell.
async function materialize(hub,app){
  if(!app.managed)return;
  const dir=path.win32.dirname(app.file);
  const temp=path.win32.join(dir,pathToken()+'.lnk');
  try{
    await fs.mkdir(dir,{recursive:true});
    if((await fs.lstat(dir)).isSymbolicLink())throw unavailable();
    if(app.steamId)steam.writeLink(hub.electron.shell,app,temp);
    else await run(helper(hub.electron),['--link',app.appId,temp],{windowsHide:true,timeout:5000});
    await fs.rename(temp,app.file);
  }catch{
    await fs.unlink(temp).catch(()=>{});
    throw unavailable();
  }
}
// Drag payloads are untrusted even when delivered by the native OLE target.
// Tokens exist only in the current in-memory catalog and never encode a path.
function lookupDrop(hub,args){
  if(args.length!==2||!/^[a-f0-9]{32}$/.test(args[0])||!/^(0|[1-9]\d?)$/.test(args[1]))throw unavailable();
  const slot=Number(args[1]);
  const app=[...hub.catalog.values()].find(item=>item.token===args[0]);
  if(slot>hub.config.order.length||!app)throw unavailable();
  return {app,slot};
}
module.exports={enumerate,buildCatalog,getApps,materialize,lookupDrop,parseListing,shortcutPath,identity,appKey,codexExe,codexShortcut};
