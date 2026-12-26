'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path').win32;
const steam=require('../lib/desktop-steam');
const library=require('../lib/desktop-library');
const {DesktopHub,normalize}=require('../lib/desktop-hub');

const root='C:\\Games\\Steam',exe=root+'\\steam.exe',ico=root+'\\steam\\games\\a.ico';
const listing=(...rows)=>[['steam-client','Steam',exe,'',''],...rows].map(r=>r.join('\t')).join('\n');
const hint=['steam-hint','Wallpaper Engine：壁纸引擎','',ico,'431960'];
const dir='D:\\Lib\\steamapps\\common\\wallpaper_engine';
const installed=['steam-installed','Wallpaper Engine：壁纸引擎',dir,ico,'431960'];
function files(t){
  const names=new Set([exe,ico]);
  const dirs=new Set([dir]);
  const text=new Map();
  text.set(root+'\\steamapps\\libraryfolders.vdf','"path" "D:\\\\Lib"\n"path" "\\\\\\\\server\\\\share"');
  const manifest=(id,name,folder,flags=4)=>text.set('D:\\Lib\\steamapps\\appmanifest_'+id+'.acf',
    ['"appid" "'+id+'"','"name" "'+name+'"','"installdir" "'+folder+'"','"StateFlags" "'+flags+'"'].join('\n'));
  manifest('431960','Wallpaper Engine','wallpaper_engine');
  manifest('228980','Steamworks Common Redistributables','shared');
  manifest('75','Example','other');
  manifest('101','Dedicated Server','other');
  manifest('102','Incomplete','other',2);
  manifest('103','Traversal','..');
  dirs.add('D:\\Lib\\steamapps\\common\\other');
  t.mock.method(fs,'stat',async file=>({isFile:()=>names.has(file),isDirectory:()=>dirs.has(file)}));
  t.mock.method(fs,'lstat',async file=>({isFile:()=>text.has(file),size:100}));
  t.mock.method(fs,'readFile',async file=>text.get(file));
  t.mock.method(fs,'readdir',async folder=>{
    assert.doesNotMatch(folder,/server/);
    return [...text.keys()].filter(file=>path.dirname(file)===folder).map(file=>path.basename(file));
  });
  return {names,dirs,text};
}
test('Steam matches localized links to real installations across library roots and ignores stale links and runtimes',async t=>{
  const {names}=files(t);
  const input=listing(hint,hint,installed,['steam-hint','Stale','',ico,'42']);
  const rows=await steam.discover(input);
  assert.deepEqual(rows.map(r=>r.steamId).sort(),['431960','75']);
  const wall=rows.find(a=>a.steamId==='431960');
  assert.equal(wall.icon,ico);assert.equal(wall.label,hint[1]);
  assert.ok(wall.aliases.includes('Wallpaper Engine'));
  names.delete(exe);assert.deepEqual(await steam.discover(input),[]);
});
test('A registered local install survives missing manifest metadata, but an invalid URL or missing directory never produces a tile',async t=>{
  const {dirs,text}=files(t);text.clear();
  const input=listing(hint,installed,[...hint.slice(0,4),'42 -silent'],['steam-hint','Not installed','',ico,'2']);
  assert.equal((await steam.discover(input)).length,1);
  dirs.clear();assert.deepEqual(await steam.discover(input),[]);
});
test('Steam link construction allows only a numeric app ID, the client and a local icon',()=>{
  const calls=[],shell={writeShortcutLink:(...args)=>calls.push(args)};
  const data={client:exe,icon:ico,steamId:'431960',label:hint[1]};
  for(const bad of [{client:'C:\\bin\\other.exe'},{icon:'\\\\host\\x.ico'},{steamId:'431960 -foo'},{steamId:'4294967296'}]){
    assert.throws(()=>steam.writeLink(shell,{...data,...bad},'x'));
  }
  steam.writeLink(shell,data,'file.lnk');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0],['file.lnk','create',{target:exe,cwd:root,args:'-applaunch 431960',icon:ico,iconIndex:0,description:hint[1]}]);
});
test('Steam, two managed games and their icons keep independent identities when pinned, refreshed and hidden',async t=>{
  files(t);
  const rows=await steam.discover(listing(hint,installed));
  rows.push({source:'start',label:'Steam',file:exe,target:exe,appId:''});
  const links=new Map();
  const hub=new DesktopHub({settings:{get:()=>({order:['home']})},electron:{app:{getPath:()=>'C:\\Profile'},
    shell:{readShortcutLink:file=>links.get(file)}}});
  hub.save=data=>{hub.config=normalize({...hub.config,...data});};
  hub.catalog=library.buildCatalog(hub,rows);
  const apps=library.getApps(hub);
  assert.equal(apps.length,3);
  const wall=apps.find(v=>v.label.includes('壁纸引擎'));
  assert.match(wall.keywords,/bizhiyinqing/);assert.match(wall.keywords,/wallpaperengine/);
  assert.doesNotMatch(JSON.stringify(apps),/\.exe|\.lnk|[A-Z]:\\/i);
  t.mock.method(library,'materialize',async (_hub,entry)=>{if(entry.steamId)links.set(entry.file,{target:exe,args:'-applaunch '+entry.steamId});});
  for(const app of apps)await hub.run({type:'pinApp',id:app.id});
  assert.equal(hub.config.pins.length,3);
  hub.catalog=library.buildCatalog(hub,rows);
  assert.equal(library.getApps(hub).filter(a=>a.pinned).length,3);
  hub.discard(hub.config.pins.find(p=>p.label===wall.label).id,true);
  assert.equal(hub.config.pins.length,2);
  assert.ok(hub.config.pins.some(p=>p.file===exe));
  assert.notEqual(hub.config.hiddenApps[0].file,exe);
});
test('Installed utilities sharing a launcher retain all shortcuts and distinct pinned entries',async()=>{
  for(const exe of ['hyperConnect.exe','wetype_update.exe','cwp.exe','imeconfig.exe']){
    const target='C:\\App\\'+exe;
    const rows=['One','Two'].map(label=>({source:'start',label,file:'C:\\Menu\\'+label+'.lnk',target,appId:''}));
    const hub=new DesktopHub({settings:{get:()=>({order:['home']})},electron:{shell:{readShortcutLink:()=>({target})}}});
    hub.save=data=>{hub.config=normalize({...hub.config,...data});};
    hub.catalog=library.buildCatalog(hub,rows);
    assert.equal(hub.catalog.size,2);
    for(const r of rows)hub.pin(r.file);
    assert.equal(hub.config.pins.length,2);
  }
});
