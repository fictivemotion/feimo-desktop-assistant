'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DesktopHub,normalize}=require('../lib/desktop-hub');
const library=require('../lib/desktop-library');
const storeId='Microsoft.WindowsCalculator_8wekyb3d8bbwe!App';
const local='C:\\Menu\\Edit.lnk',alt='C:\\Desktop\\Editor.lnk',target='C:\\Apps\\Edit.exe';
const entries=[
  ['start','编辑器',local,target,''],
  ['desktop','Editor',alt,target.toUpperCase(),''],
  ['windows','Edit',target,target,''],
  ['windows','计算器','','',storeId],
  ['desktop','Browser','C:\\Desktop\\Browser.exe','C:\\Desktop\\Browser.exe','']
];
const parsed=rows=>library.parseListing(rows.map(row=>row.join('\t')).join('\n'));
function fixture(rows=entries){
  const shortcuts=new Map(rows.filter(a=>a[2].endsWith('.lnk')).map(a=>[a[2],a[3]]));
  const opened=[];
  const hub=new DesktopHub({
    settings:{get:()=>({libraryLayout:1,order:['home','files','notes']})},
    electron:{app:{getPath:()=>String.raw`C:\Profile`,getFileIcon:async()=>null},
      shell:{readShortcutLink:file=>({target:shortcuts.get(file)}),openPath:async file=>{opened.push(file);return '';}}}
  });
  hub.save=data=>{hub.config=normalize({...hub.config,...data});};
  hub.catalog=library.buildCatalog(hub,parsed(rows));
  hub.indexTime=Date.now();
  return {hub,opened};
}
const drop=(hub,token,slot)=>hub.run({type:'native',cmd:'libraryDrop\t'+token+'\t'+slot},true);

test('Library folds shortcut aliases, exposes pinyin, and discloses neither paths nor shell ids',async()=>{
  const {hub,opened}=fixture();
  const apps=await hub.apps();
  assert.equal(apps.length,3);
  assert.equal(new Set(apps.map(a=>a.token)).size,3);
  for(const row of apps){
    assert.match(row.token,/^[a-f0-9]{32}$/);
    assert.equal(row.pinned,false);
    assert.doesNotMatch(JSON.stringify(row),/C:|AppsFolder|8weky|appId/);
  }
  const edit=apps.find(a=>a.label==='编辑器');
  assert.match(edit.keywords,/editor/);
  const calc=apps.find(a=>a.kind==='store');
  assert.match(calc.keywords,/jisuanqi/);assert.match(calc.keywords,/jsq/);
  await hub.run({type:'launchApp',id:edit.id});assert.deepEqual(opened,[local]);
  assert.ok(hub.catalog.get(calc.id).file.startsWith('C:\\Profile\\desktop-library\\'));
  await assert.rejects(hub.run({type:'launchApp',id:target}));
});
test('Shell listing rejects document links, invalid package ids, uninstallers and injected columns',()=>{
  const entries=parsed([
    ['desktop','Document','C:\\Desktop\\Report.lnk','C:\\temp\\personal.pdf',''],
    ['windows','Broken','','',storeId+'\\x'],
    ['start','Bad','C:\\x.lnk','C:\\Apps\\evil.bat',''],
    ['windows','App','','',storeId,'other'],
    ['start','Uninstall','C:\\src\\a.exe','C:\\src\\a.exe',''],
    ['website','Injected','C:\\a.exe','C:\\a.exe',''],
    ['windows','计算器','','',storeId],
  ]);
  assert.equal(entries.length,1);
  const file=library.shortcutPath('C:\\Profile',storeId,'..\\sub/test? ');
  assert.match(file,/^C:\\Profile\\desktop-library\\[a-f0-9]{24}\\[^\\/:?*]+\.lnk$/);
});
test('Catalog keeps the id of a pre-existing desktop pin even when the preferred shortcut is different',async()=>{
  const {hub}=fixture();
  hub.pin(alt);
  hub.catalog=library.buildCatalog(hub,parsed(entries));
  hub.electron.screen={getAllDisplays:()=>[]};
  const [pin]=(await hub.state()).pins;
  const app=(await hub.apps()).find(a=>a.label==='编辑器');
  assert.equal(app.id,pin.catalogId);assert.equal(app.pinned,true);
  await drop(hub,app.token,0);
  assert.equal(hub.config.pins.length,1);
  assert.equal(hub.config.order[0],pin.id);
});
test('Versioned WindowsApps pins use the matching package and retain their identity on drop',async t=>{
  const base='C:\\Program Files\\WindowsApps\\Contoso.Writer_2.1.0.5_x64__abcdefghijklm\\app\\Writer.exe';
  const packaged='Contoso.Writer_abcdefghijklm!App';
  const data=[['windows','Writer','','',packaged],['windows','Classic Writer','','','Contoso.Classic_abcdefghijklm!App']];
  const {hub,opened}=fixture(data);
  hub.pin(base);
  const pin=hub.config.pins[0];
  hub.catalog=library.buildCatalog(hub,parsed(data));
  const apps=await hub.apps(),app=apps.find(a=>a.label==='Writer');
  assert.equal(app.pinned,true);assert.equal(apps.filter(a=>a.pinned).length,1);
  assert.equal(hub.catalog.get(app.id).file,base);
  await drop(hub,app.token,0);
  assert.equal(hub.config.order[0],pin.id);assert.equal(hub.config.pins.length,1);
  const link=library.shortcutPath('C:\\Profile',packaged,'Writer');
  t.mock.method(library,'materialize',async(_hub,item)=>assert.ok(item.managed&&item.file===link));
  await hub.run({type:'launchApp',id:app.id});assert.deepEqual(opened,[link]);
});
test('Codex survives a Store path and display-name change without stealing the ChatGPT Classic pin',async t=>{
  const codex='OpenAI.Codex_2p2nqsd0c76g0!App',classic='OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0!ChatGPT';
  const old='C:\\Program Files\\WindowsApps\\OpenAI.Codex_25.0.1.2_x64__2p2nqsd0c76g0\\app\\Codex.exe';
  const current='D:\\WindowsApps\\OpenAI.Codex_26.1.3.4_x64__2p2nqsd0c76g0\\app\\ChatGPT.exe';
  const real='C:\\Apps\\ChatGPT.exe';
  const data=[['windows','ChatGPT','','',codex],['desktop','Codex','C:\\Desktop\\Codex.lnk','',codex],
    ['windows','ChatGPT Classic','','',classic]];
  const {hub,opened}=fixture(data);
  hub.pin(old);hub.pin(real);
  const [pin,other]=hub.config.pins;
  hub.catalog=library.buildCatalog(hub,parsed(data));
  const apps=await hub.apps(),app=apps.find(a=>a.label==='Codex');
  assert.equal(apps.length,2);
  assert.equal(app.pinned,true);
  assert.equal(apps.find(a=>a.label==='ChatGPT Classic').pinned,false);
  assert.equal(hub.catalog.get(app.id).file,old);
  assert.equal(hub.catalog.get(app.id).shell,'shell:AppsFolder\\'+codex);
  assert.throws(()=>hub.pin(current),/已固定/);
  const link=library.shortcutPath('C:\\Profile',codex,'Codex');
  const redirected=[];
  t.mock.method(library,'materialize',async(_hub,item)=>{redirected.push(item.appId);assert.equal(item.file,link);});
  await hub.run({type:'open',id:pin.id});
  await hub.run({type:'launchApp',id:app.id});
  await hub.run({type:'open',id:other.id});
  assert.deepEqual(opened,[link,link,real]);assert.deepEqual(redirected,[codex,codex]);
  await hub.run({type:'native',cmd:'hide\t'+current},true);
  assert.deepEqual(hub.config.pins.map(p=>p.file),[real]);
  assert.equal(hub.config.hiddenApps[0].label,'Codex');
  await hub.run({type:'native',cmd:'add:'+old},true);
  assert.equal(hub.config.hiddenApps.length,0);
  assert.equal(hub.config.pins.at(-1).label,'Codex');
  assert.equal(library.codexExe(current.replace('2p2nqsd0c76g0','zzzzzzzzzzzzz')),false);
  assert.equal(library.codexExe(current.replace('app\\ChatGPT.exe','app\\resources\\codex.exe')),false);
});
test('The package and its desktop PIDL link share one tile but a separate same-name app stays separate',async()=>{
  const path='C:\\Program Files\\WindowsApps\\Contoso.Editor_1.0.1.2_x64__abcdefghijklm\\app\\Editor.exe';
  const data=[['start','Editor',local,path,''],['desktop','Editor',alt,path,''],
    ['windows','Editor','','','Contoso.Editor_abcdefghijklm!Main'],
    ['windows','Editor','D:\\Portable\\Editor.exe','D:\\Portable\\Editor.exe','']];
  const {hub}=fixture(data);
  hub.pin(alt);hub.catalog=library.buildCatalog(hub,parsed(data));
  const apps=await hub.apps();assert.equal(apps.length,2);
  assert.equal(apps.filter(a=>a.pinned).length,1);
  const app=apps.find(a=>a.pinned);assert.equal(app.kind,'store');
  assert.equal(hub.catalog.get(app.id).file,alt);
});
test('A real native token inserts, reorders and extracts a pin at a pre-drag boundary',async()=>{
  const {hub}=fixture();
  const apps=await hub.apps(),a=apps.find(v=>v.label==='Browser'),b=apps.find(v=>v.label==='编辑器');
  await drop(hub,a.token,1);
  const first=hub.config.pins[0].id;
  assert.deepEqual(hub.config.order,['home',first,'files','notes']);
  await drop(hub,a.token,3);
  assert.deepEqual(hub.config.order,['home','files',first,'notes']);
  await drop(hub,b.token,4);
  const second=hub.config.pins[1].id;
  await hub.run({type:'folder',ids:[first,second]});
  await drop(hub,b.token,0);
  assert.deepEqual(hub.config.order,[second,'home','files',first,'notes']);
  assert.equal(hub.config.folders.length,0);
  assert.equal(hub.config.pins.length,2);
});
test('Stale, malformed and renderer-forged drag data never pins or launches anything',async()=>{
  const {hub,opened}=fixture();
  const [{token}]=await hub.apps();
  await assert.rejects(hub.run({type:'native',cmd:'libraryDrop\t'+token+'\t0'}));
  for(const index of ['-1','4','1.5','0\tx',' 1'])await assert.rejects(drop(hub,token,index));
  await assert.rejects(drop(hub,target,0));
  hub.catalog=library.buildCatalog(hub,parsed(entries));
  await assert.rejects(drop(hub,token,0));
  assert.equal(hub.config.pins.length,0);assert.deepEqual(opened,[]);
});
test('Launchers hosting distinct shortcuts retain their own names and commands',async()=>{
  const shared='C:\\Windows\\System32\\cmd.exe';
  const {hub}=fixture(['One','Two'].map(name=>['start',name,'C:\\Menu\\'+name+'.lnk',shared,'']));
  const apps=await hub.apps();assert.equal(apps.length,2);
  for(const app of apps)await hub.run({type:'pinApp',id:app.id});
  assert.equal(hub.config.pins.length,2);
});
test('Fallback shortcut scan skips a missing target without discarding ACL-protected WindowsApps',async t=>{
  const fs=require('node:fs/promises');
  const desktop='C:\\Sandbox\\Desktop';
  const entries=['valid','missing','protected'].map(key=>({
    name:key+'.lnk',isSymbolicLink:()=>false,isDirectory:()=>false,isFile:()=>true
  }));
  t.mock.method(fs,'readdir',async dir=>dir===desktop?entries:[]);
  t.mock.method(fs,'stat',async file=>{
    if(file.endsWith('valid.exe'))return {isFile:()=>true};
    throw Object.assign(new Error('fixture'),{code:file.endsWith('missing.exe')?'ENOENT':'EACCES'});
  });
  const electron={app:{get isPackaged(){throw Error('helper unavailable')},getPath:()=>desktop},
    shell:{readShortcutLink:file=>({target:'C:\\Program Files\\WindowsApps\\'+require('node:path').win32.parse(file).name+'.exe'})}};
  const rows=await library.enumerate(electron);
  assert.deepEqual(rows.map(row=>row.label),['valid','protected']);
});
test('Store icons use their virtual Shell name and a single cached request, refresh invalidates old drag ids',async t=>{
  const {hub}=fixture();
  const requests=[];
  hub.driver={icon:async file=>{requests.push(file);return 'data:image/png;base64,AAAA';}};
  const calc=(await hub.apps()).find(a=>a.kind==='store');
  await Promise.all([hub.icon(calc.id),hub.icon(calc.id)]);
  assert.deepEqual(requests,['shell:AppsFolder\\'+storeId]);
  let calls=0;
  t.mock.method(library,'enumerate',async()=>{calls++;return parsed(entries);});
  const [next]=await Promise.all([hub.apps(true),hub.apps(true)]);
  assert.equal(calls,1);
  assert.notEqual(next.find(a=>a.id===calc.id).token,calc.token);
  await hub.icon(calc.id);assert.equal(requests.length,2);
});
