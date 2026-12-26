'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {randomUUID}=require('node:crypto');
const {DesktopHub,normalize,tools}=require('../lib/desktop-hub');

function fixture(t) {
  const settings={get(key,fallback){return this[key]??fallback;},set(key,value){
    assert.ok(['desktopDock','desktopOnly'].includes(key));this[key]=value;
    if(key==='desktopDock')this.snapshot=value;
  }};
  const screen=Object.assign(new EventEmitter(),{
    getPrimaryDisplay:()=>({id:1,bounds:{x:0,y:0,width:1600,height:1000}}),
    getAllDisplays(){return [this.getPrimaryDisplay(),{id:2,bounds:{x:-2000,y:100,width:2000,height:1400}}];},
    dipToScreenPoint:point=>point,
  });
  const icons=[];
  const electron={screen,nativeTheme:new EventEmitter(),app:{getFileIcon:async file=>{
    icons.push(file);return {toDataURL:()=> 'data:image/png;base64,YQ=='};
  }},shell:{
    readShortcutLink:()=>({target:'C:\\Apps\\test.exe'}),
    openPath:async file=>{electron.launched=file;return '';},
  }};
  const driver={visible:1,autoHide:0,shows:0,stops:0,next:()=>'',ready:()=>1,
    configure(rows,size,flags,x,y,gap){Object.assign(driver,{rows,size,flags,x,y,gap});return 1;},
    icons:async value=>value===-1?driver.visible:driver.visible=value,
    taskbar:async value=>value===-1?driver.autoHide:driver.autoHide=value,
    show:()=>driver.shows++,stop:()=>driver.stops++};
  const actions=[],notices=[],panels=[];
  const panel={show:(id,point)=>panels.push([id,point]),close(){panel.closed=true;},stop(){}};
  const hub=new DesktopHub({electron,settings,driver,panel,action:id=>actions.push(id),changed:()=>{},notice:line=>notices.push(line)});
  hub.start();
  t.after(()=>hub.stop());
  return {driver,hub,electron,settings,actions,notices,panels,icons,panel};
}
test('Dock sanitizes malformed preferences and keeps the workbench in a full layout',()=>{
  const pins=Array.from({length:12},(_,i)=>({id:'pin:'+randomUUID(),file:'C:\\Apps\\t'+i+'.exe'}));
  const order=[...pins.map(p=>p.id),...Object.keys(tools).reverse(),'missing'];
  const config=normalize({size:103,order,pins:[...pins,pins[0]]});
  assert.equal(config.order.length,25);
  assert.equal(config.order[0],'home');
  assert.equal(config.size,72);
  assert.equal(config.pins.length,12);
  assert.deepEqual(normalize(null),normalize());
  assert.deepEqual(normalize({order:['home','foo','home','apps']}).order,['home']);
  assert.deepEqual(normalize({order:[['home'],{toString:null},null,12,'files']}).order,['home','files']);
  assert.equal(normalize({size:1,gap:-1}).size,24);
  assert.equal(normalize({gap:0}).gap,2);
  assert.equal(normalize({gap:128}).gap,40);
  assert.equal(normalize({size:NaN,gap:Infinity}).gap,12);
});
test('Dock applies monitor, display fallback and lock/capture state without persisting suspension',async t=>{
  const {driver,hub,electron,settings}=fixture(t);
  assert.deepEqual([driver.x,driver.y],[800,500]);
  await hub.run({type:'configure',monitor:2,zoom:false,theme:'light',hide:false,size:34});
  assert.deepEqual([driver.x,driver.y,driver.flags,driver.size],[-1000,800,134,34]);
  hub.suspend(true);
  assert.equal(driver.flags,150);
  hub.suspend(false);
  assert.equal(driver.flags,134);
  assert.equal(settings.snapshot.suspended,undefined);
  electron.screen.getAllDisplays=()=>[electron.screen.getPrimaryDisplay()];
  electron.screen.emit('display-removed');
  assert.equal(driver.x,800);
  await hub.run({type:'reveal'});
  assert.equal(driver.shows,1);
  await hub.run({type:'configure',enabled:false});
  assert.equal(driver.stops,1);
  assert.equal(hub.timer,null);
  await assert.rejects(hub.run({type:'reveal'}));
});
test('Dock game mode blocks native edge commands without clearing a lock or changing saved settings',async t=>{
  const {hub,driver,panel,settings,electron,actions}=fixture(t);
  const before=driver.flags;
  const states=[];
  hub.notifications={suspend:v=>states.push(v),stop(){}};
  hub.setGameMode(true);
  assert.equal(driver.flags,before|16);
  assert.equal(panel.closed,true);
  assert.equal(driver.stops,0);
  hub.suspend(true);hub.suspend(false);hub.setGameMode(true);
  electron.screen.emit('display-metrics-changed');
  await hub.run({type:'reveal'});
  await hub.run({type:'native',cmd:'files'},true);
  assert.equal(driver.flags,before|16);
  assert.equal(driver.shows,0);
  assert.deepEqual(actions,[]);
  hub.suspend(true);
  hub.setGameMode(false);
  assert.equal(driver.flags,before|16);
  hub.suspend(false);
  assert.equal(driver.flags,before);
  assert.deepEqual(states,[true,false]);
  await hub.run({type:'reveal'});
  assert.equal(driver.shows,1);
  assert.equal(settings.snapshot,undefined);
  assert.equal(settings.desktopOnly,undefined);
});
test('Dock only accepts known app IDs from the renderer and does not expose paths',async t=>{
  const {hub,driver,electron}=fixture(t);
  const file='C:\\Menu\\test.lnk';
  await assert.rejects(hub.run({type:'native',cmd:'add:'+file}));
  await assert.rejects(hub.run({type:'pinApp',id:file}));
  await assert.rejects(hub.run({type:'native',cmd:'add:C:\\test.bat'},true));
  await hub.run({type:'configure',order:['music'],pins:[{file}]});
  assert.equal(hub.config.pins.length,0);
  hub.catalog.set('test',{label:'test',file});
  await hub.run({type:'pinApp',id:'test'});
  assert.match(driver.rows,/test\.exe/);
  await assert.rejects(hub.run({type:'pinApp',id:'test'}));
  const dto=await hub.state();
  assert.equal(dto.pins.length,1);
  assert.ok(dto.pins[0].catalogId);
  assert.equal(dto.pins[0].file,undefined);
  const id=dto.pins[0].id;
  await hub.run({type:'open',id});
  assert.equal(electron.launched,file);
  await hub.run({type:'move',id,direction:-1});
  assert.equal(hub.config.order.at(-2),id);
  await hub.run({type:'remove',id});
  assert.equal(hub.config.pins.length,0);
  await assert.rejects(hub.run({type:'open',id}));
});
test('Icon toggle serializes requests, handles unavailable Explorer and never deletes shortcuts',async t=>{
  const {hub,driver,notices,actions}=fixture(t);
  const toggle=()=>hub.run({type:'open',id:'icons'});
  await Promise.all([toggle(),toggle()]);
  assert.equal(driver.visible,1);
  assert.match(notices[0],/隐藏/);
  assert.match(notices[1],/恢复/);
  driver.visible=-1;
  await assert.rejects(toggle());
  assert.equal((await hub.state()).icons,null);
  await hub.run({type:'native',cmd:'notes'},true);
  assert.deepEqual(actions,['notes']);
});
test('Failed settings writes restore the previous native configuration',async t=>{
  const {hub,settings,driver}=fixture(t);
  settings.set=()=>{throw Error('read only');};
  await assert.rejects(hub.run({type:'configure',size:60}),/read only/);
  assert.equal(hub.config.size,46);
  assert.equal(driver.size,46);
});
test('Desktop glass options and direct drag ordering preserve existing user settings',async t=>{
  const {driver,hub,actions,panels}=fixture(t);
  assert.equal(normalize().theme,'clear');
  assert.equal(normalize({theme:'light'}).theme,'light');
  assert.equal(normalize({material:'invalid'}).material,'liquid');
  assert.equal(driver.flags,173);
  await hub.run({type:'configure',material:'frosted',status:false,gap:22});
  assert.equal(driver.flags,109);
  assert.equal(driver.gap,22);
  await hub.run({type:'configure',rain:true});
  assert.equal(driver.flags,109|1024);
  await hub.run({type:'configure',glass:false});
  assert.equal(driver.flags,109|512);
  await hub.run({type:'configure',glass:true});
  assert.equal(driver.flags,109|1024);
  await hub.run({type:'native',cmd:'reorder:0,2'},true);
  assert.deepEqual(hub.config.order.slice(0,3),['library','files','home']);
  await hub.run({type:'native',cmd:'reorder:0,38'},true);
  assert.equal(hub.config.order[2],'home');
  await hub.run({type:'native',cmd:'schedule'},true);
  assert.deepEqual(actions,[]);
  await hub.run({type:'open',id:'quickSettings'});
  await hub.run({type:'open',id:'notifications'});
  await assert.rejects(hub.run({type:'open',id:'keys'}));
  assert.deepEqual(panels,[['schedule',null],['quickSettings',null],['notifications',null]]);
});
test('Dock-only mode temporarily shows the Dock and restores both Explorer preferences',async t=>{
  const {hub,driver,settings}=fixture(t);
  const calls=[];
  hub.overlays=async value=>calls.push(value);
  await hub.run({type:'configure',enabled:false,hide:true});
  await hub.run({type:'desktopOnly',enabled:true});
  assert.deepEqual(settings.desktopOnly,{icons:1,taskbar:0});
  assert.equal(driver.visible,0);
  assert.equal(driver.autoHide,1);
  assert.equal(driver.flags&257,256);
  assert.equal((await hub.state()).enabled,true);
  assert.equal((await hub.state()).hide,false);
  assert.equal(settings.desktopDock.enabled,false);
  await hub.run({type:'native',cmd:'desktopOnly'},true);
  assert.equal(hub.only,null);
  assert.equal(driver.visible,1);
  assert.equal(driver.autoHide,0);
  assert.deepEqual(calls,[true,false]);
  assert.equal((await hub.state()).enabled,false);
});
test('Dock-only exit restores the previously hidden desktop and keeps user taskbar auto-hide',async t=>{
  const {hub,driver}=fixture(t);
  driver.visible=0;driver.autoHide=1;
  await hub.run({type:'desktopOnly',enabled:true});
  await hub.run({type:'open',id:'icons'});
  assert.equal(driver.visible,0);
  assert.equal(driver.autoHide,1);
  assert.equal(hub.only,null);
});
test('Shell is restored on quit and a resumed session retains the original choices',async t=>{
  const {hub,driver,settings}=fixture(t);
  driver.visible=0;driver.autoHide=1;
  settings.desktopOnly={icons:1,taskbar:0};
  await hub.run({type:'desktopOnly',enabled:true},true);
  await hub.releaseShell();
  assert.equal(driver.visible,1);
  assert.equal(driver.autoHide,0);
  assert.deepEqual(settings.desktopOnly,{icons:1,taskbar:0});
});
test('An unavailable overlay rolls back Explorer changes and normal Dock behavior',async t=>{
  const {hub,driver,settings}=fixture(t);
  hub.overlays=async hidden=>{if(hidden)throw Error('failed to hide');};
  await assert.rejects(hub.run({type:'desktopOnly',enabled:true}),/failed to hide/);
  assert.equal(settings.desktopOnly,null);
  assert.equal(hub.only,null);
  assert.equal(driver.flags&257,1);
  assert.equal(driver.visible,1);
  assert.equal(driver.autoHide,0);
});
test('Unknown taskbar state aborts Dock-only mode before touching icons or saving preferences',async t=>{
  const {hub,settings,driver}=fixture(t);
  driver.autoHide=-1;
  const changes=[];
  driver.icons=async value=>{changes.push(value);return 1;};
  await assert.rejects(hub.run({type:'desktopOnly',enabled:true}),/任务栏/);
  assert.deepEqual(changes,[-1]);
  assert.equal(hub.only,null);
  assert.equal(settings.desktopOnly,undefined);
  assert.equal(driver.autoHide,-1);
});

const file=name=>'C:\\Apps\\'+name+'.exe';
test('Dock restores Weixin from direct pins, folders, shortcuts and app search without launching',async t=>{
  const {driver,hub,electron}=fixture(t);
  const link='C:\\Menu\\聊天.lnk';
  electron.shell.readShortcutLink=()=>({target:file('WEIXIN')});
  let restorations=0;
  driver.restoreWeChat=async()=>{restorations++;return 1;};
  hub.pin(link);
  const id=hub.config.pins[0].id;
  await hub.run({type:'native',cmd:id},true);
  hub.pin(file('Notes'));
  await hub.run({type:'folder',ids:hub.config.pins.map(p=>p.id),label:'常用'});
  assert.ok(hub.config.folders[0].items.includes(id));
  await hub.run({type:'open',id});
  hub.catalog.set('catalog-fixture',{file:file('WeChat')});
  await hub.run({type:'launchApp',id:'catalog-fixture'});
  assert.equal(restorations,3);
  assert.equal(electron.launched,undefined);
  await hub.launch(file('WeChatAppEx'));
  assert.equal(electron.launched,file('WeChatAppEx'));
  assert.equal(restorations,3);
});
test('A background client can use only a verified tray action, never a second process',async t=>{
  const {driver,hub,electron,notices,panel}=fixture(t);
  let ready=false;
  driver.restoreWeChat=async()=>ready?1:2;
  let attempts=0;
  panel.tray={openWeChat:async()=>ready=++attempts===1};
  await hub.launch(file('Weixin'));
  assert.deepEqual(notices,[]);
  ready=false;
  await hub.launch(file('WeChat'));
  assert.match(notices.at(-1),/系统托盘/);
  panel.tray.openWeChat=async()=>{throw Error('tray not available');};
  await hub.launch(file('WeChat'));
  assert.equal(notices.length,2);
  driver.restoreWeChat=async()=>3;
  await hub.launch(file('WeChat'));
  assert.equal(notices.length,2,'foreground restrictions must not emit a success toast');
  let first=true;
  driver.restoreWeChat=async()=>first?(first=false,2):3;
  panel.tray.openWeChat=async()=>true;
  await hub.launch(file('Weixin'));
  assert.equal(notices.length,2);
  for(const restore of [undefined,async()=>-1,async()=>{throw Error('unavailable');}]){
    driver.restoreWeChat=restore;
    await assert.rejects(hub.launch(file('Weixin')),/无法确认/);
  }
  assert.equal(electron.launched,undefined);
});
test('Slow WeChat restore coalesces running-strip and pin clicks without toggling the tray twice',async t=>{
  const {driver,hub,electron,notices,panel}=fixture(t);
  let polls=0,opens=0;
  driver.restoreWeChat=async()=>++polls<5?2:1;
  panel.tray={openWeChat:async()=>{opens++;return true;}};
  const running=()=>hub.run({type:'native',cmd:'restore-wechat'},true);
  await Promise.all([running(),hub.launch(file('Weixin')),running()]);
  assert.equal(opens,1);
  assert.equal(polls,5);
  assert.deepEqual(notices,[]);
  assert.equal(electron.launched,undefined);
  await hub.launch(file('Weixin'));
  assert.equal(polls,6);
  assert.equal(opens,1);
});
test('An acknowledged tray event needs a usable main window, and never launches on a disappearing process',async t=>{
  const {driver,hub,electron,notices,panel}=fixture(t);
  const calls=[];
  driver.restoreWeChat=async()=>{calls.push('check');return calls.length===1?2:0;};
  panel.tray={openWeChat:async()=>{calls.push('tray');return true;}};
  await hub.launch(file('Weixin'));
  assert.deepEqual(calls,['check','tray','check']);
  assert.match(notices.at(-1),/系统托盘/);
  await hub.run({type:'native',cmd:'restore-wechat'},true);
  assert.equal(electron.launched,undefined);
});
test('Only confirmed absence starts the original shortcut once, even during quick repeated clicks',async t=>{
  const {driver,hub,electron}=fixture(t);
  const link='C:\\Menu\\微信.lnk',calls=[];
  electron.shell.readShortcutLink=()=>({target:file('Weixin')});
  electron.shell.openPath=async input=>{calls.push(input);return '';};
  driver.restoreWeChat=async()=>0;
  await Promise.all([hub.launch(link),hub.launch(link)]);
  await hub.launch(link);
  assert.deepEqual(calls,[link]);
  driver.restoreWeChat=async()=>1;
  await hub.launch(link);
  assert.deepEqual(calls,[link]);
  electron.shell.readShortcutLink=()=>({target:file('OtherProgram')});
  await hub.launch(link);
  assert.deepEqual(calls,[link,link]);
});
const native=(hub,cmd)=>hub.run({type:'native',cmd},true);
const drop=(hub,...parts)=>native(hub,['drop',...parts].join('\t'));

test('Dock migrates a mixed legacy order and repairs duplicate folder membership without dropping valid pins',()=>{
  const pins=['A','B','C','D'].map(name=>({id:'pin:'+randomUUID(),file:file(name)}));
  const [a,b,c,d]=pins.map(p=>p.id);
  const first='folder:'+randomUUID(),second='folder:'+randomUUID();
  const config=normalize({
    order:['home','apps',first,second,a,b,d,d],
    pins:[...pins,{id:'pin:'+randomUUID(),file:'c:/apps/B.EXE'}],
    folders:[
      {id:first,label:' \t工具\n ',items:[a,a,b,'invalid',d]},
      {id:second,items:[b,c,'home']},
    ],
    hiddenApps:[{file:file('D')},{file:'c:/APPS/d.exe'},{file:'C:\\Apps\\bad.cmd'}],
  });
  assert.deepEqual(config.order,['home',first,c]);
  assert.deepEqual(config.folders,[{id:first,label:'工具',items:[a,b]}]);
  assert.deepEqual(config.pins.map(item=>item.id),[a,b,c]);
  assert.equal(config.hiddenApps.length,1);
  assert.deepEqual(normalize(config),config);
});
test('Dropping links resolves targets case-insensitively, rejects unsafe paths and produces one pin per application',async t=>{
  const {hub,driver,electron}=fixture(t);
  const link='C:\\Menu\\Editor.lnk';
  await drop(hub,'',link,'c:/Apps/TEST.exe','C:\\Apps\\sub\\..\\test.exe','C:\\Apps\\ignore.log');
  assert.equal(hub.config.pins.length,1);
  assert.equal(hub.config.folders.length,0);
  assert.equal(hub.config.pins[0].file,link);
  assert.ok(driver.rows.includes('\tEditor\t'+link+'\t'+file('test')));
  await assert.rejects(native(hub,'add:'+file('test')),/已固定/);
  await assert.rejects(drop(hub,'','\\\\server\\app.exe','..\\outside.exe','C:\\Temp\\script.bat','https://test.invalid/f.exe'));
  await assert.rejects(drop(hub,'',...Array.from({length:65},(_,i)=>file('Bulk'+i))),/64/);
  assert.equal(hub.config.pins.length,1);
  assert.equal(electron.launched,undefined);
  await hub.run({type:'open',id:hub.config.pins[0].id});
  assert.equal(electron.launched,link);
});
test('Native drops support grouped previews, member extraction, renaming, merging and dissolving',async t=>{
  const {hub,driver,panels,electron}=fixture(t);
  const original=hub.config.order;
  await drop(hub,'',file('A'),file('B'));
  const [a,b]=hub.config.pins.map(p=>p.id);
  const group=hub.config.folders[0].id;
  assert.deepEqual(hub.config.order,[...original,group]);
  assert.deepEqual(hub.config.folders[0].items,[a,b]);
  assert.ok(driver.rows.includes(group+'\t应用组合\n+'+a+'\tA\t'));
  assert.ok(driver.rows.includes('\n+'+b+'\tB\t'));
  await hub.run({type:'renameFolder',id:group,label:'  工作\t空间\n  '});
  assert.equal(hub.config.folders[0].label,'工作 空间');
  await drop(hub,group,file('C'),file('B'));
  const c=hub.config.pins[2].id;
  assert.equal(hub.config.folders[0].label,'工作 空间');
  assert.deepEqual(hub.config.folders[0].items,[a,b,c]);
  await hub.run({type:'open',id:b});
  assert.equal(electron.launched,file('B'));
  await hub.run({type:'open',id:group,point:{x:99,y:33}});
  assert.deepEqual(panels,[[group,null]]);
  await hub.run({type:'extract',id:b});
  assert.deepEqual(hub.config.order,[...original,group,b]);
  assert.deepEqual(hub.config.folders[0].items,[a,c]);
  await drop(hub,b,file('D'));
  const d=hub.config.pins[3].id;
  assert.equal(hub.config.folders.length,2);
  await drop(hub,group,hub.config.folders[1].id);
  assert.deepEqual(hub.config.folders,[{id:group,label:'工作 空间',items:[a,c,b,d]}]);
  await native(hub,'ungroup\t'+group);
  assert.deepEqual(hub.config.order,[...original,a,c,b,d]);
  assert.deepEqual(hub.config.folders,[]);
});
test('Creating folders from selected IDs keeps their destination, with automatic collapse of the last member',async t=>{
  const {hub}=fixture(t);
  for(const value of ['A','B','C'])await drop(hub,file(value));
  const [a,b,c]=hub.config.pins.map(p=>p.id);
  await assert.rejects(hub.run({type:'folder',ids:[a,a,'files','unknown']}));
  await hub.run({type:'folder',ids:[a,c],label:'常用'});
  const group=hub.config.folders[0];
  assert.deepEqual(hub.config.order.slice(-2),[group.id,b]);
  assert.deepEqual(group.items,[a,c]);
  const grouped=structuredClone(hub.config);
  await assert.rejects(hub.run({type:'ungroup',id:c}));
  await assert.rejects(hub.run({type:'extract',id:group.id}));
  assert.deepEqual(hub.config,grouped);
  await hub.run({type:'remove',id:a});
  assert.deepEqual(hub.config.order.slice(-2),[c,b]);
  assert.deepEqual(hub.config.folders,[]);
  assert.deepEqual(hub.config.pins.map(p=>p.id),[b,c]);
  assert.deepEqual(hub.config.hiddenApps,[]);
});
test('A full Dock rejects overflow atomically but can still accept files on an existing slot',async t=>{
  const {hub}=fixture(t);
  while(hub.config.order.length<25)await drop(hub,file('A'+hub.config.pins.length));
  const previous=structuredClone(hub.config);
  await assert.rejects(drop(hub,file('Extra')),/已满/);
  assert.deepEqual(hub.config,previous);
  await drop(hub,previous.pins[0].id,file('Extra'));
  assert.equal(hub.config.order.length,25);
  assert.equal(hub.config.pins.length,previous.pins.length+1);
  const folder=hub.config.folders[0].id;
  const grouped=structuredClone(hub.config);
  await assert.rejects(hub.run({type:'ungroup',id:folder}),/空位不足/);
  assert.deepEqual(hub.config,grouped);
  await hub.run({type:'remove',id:'notes'});
  await hub.run({type:'ungroup',id:folder});
  assert.equal(hub.config.order.length,25);
  assert.equal(hub.config.folders.length,0);
});
test('Folder and library icons use Windows artwork and cache only allowlisted local apps',async t=>{
  const {hub,driver,icons}=fixture(t);
  const link='C:\\Menu\\Editor.lnk';
  await drop(hub,'',link,file('B'));
  const [editor,second]=hub.config.pins;
  const read=[];
  driver.icon=async source=>{read.push(source);return 'data:image/png;base64,Fg==';};
  const [icon,copy]=await Promise.all([hub.icon(editor.id),hub.icon(editor.id)]);
  assert.equal(icon,copy);assert.equal(icon,'data:image/png;base64,Fg==');
  assert.equal(await hub.icon(file('test')),'');
  assert.deepEqual(read,[link]);
  driver.icon=async()=>{throw Error('missing');};
  hub.appIcons.clear();
  await hub.icon(editor.id);await hub.icon(second.id);
  assert.deepEqual(icons,[file('test'),file('B')]);
});
test('Sorting members, renaming from the shelf and promoting a running member preserve the group',async t=>{
  const {hub,driver,actions,settings,panel}=fixture(t);
  await drop(hub,'',file('A'),file('B'),file('C'),file('D'));
  const group=hub.config.folders[0];
  const [a,b,c,d]=group.items;
  await drop(hub,file('Extra'));
  const order=hub.config.order.slice();
  await hub.run({type:'sortFolder',id:a,to:c});
  assert.deepEqual(hub.config.folders[0].items,[b,c,a,d]);
  assert.deepEqual(normalize(settings.snapshot).folders[0].items,[b,c,a,d]);
  assert.ok(driver.rows.indexOf('+'+b)<driver.rows.indexOf('+'+a));
  await hub.run({type:'sortFolder',id:d,to:b});
  assert.deepEqual(hub.config.folders[0].items,[d,b,c,a]);
  await assert.rejects(hub.run({type:'sortFolder',id:d,to:hub.config.pins.at(-1).id}));
  assert.deepEqual(hub.config.order,order);
  let request;
  panel.show=(...args)=>{request=args;};
  await native(hub,'rename\t'+group.id+'\t-27\t900');
  assert.deepEqual(request,[group.id,{x:-27,y:900},null,true]);
  await hub.run({type:'renameFolder',id:group.id,label:'  开发  '});
  assert.equal(hub.config.folders[0].label,'开发');
  await native(hub,'extract\t'+a);
  assert.deepEqual(hub.config.folders[0].items,[d,b,c]);
  assert.ok(hub.config.order.includes(a));
  await native(hub,'files');assert.deepEqual(actions,['explorer']);
});
test('Hiding a shortcut hides its executable without closing the app, and repinning restores visibility',async t=>{
  const {hub,driver,electron}=fixture(t);
  const link='C:\\Menu\\Editor.lnk';
  await drop(hub,'',link,file('B'));
  const [a,b]=hub.config.pins.map(p=>p.id);
  await hub.run({type:'hide',id:a});
  assert.equal(hub.config.folders.length,0);
  assert.equal(hub.config.order.at(-1),b);
  assert.equal(hub.config.hiddenApps.length,1);
  assert.ok(driver.rows.includes('!hidden\t'+file('test')));
  assert.ok(!driver.rows.includes(link));
  const state=await hub.state();
  assert.equal(state.hiddenApps[0].file,undefined);
  assert.equal(state.hiddenApps[0].label,'Editor');
  assert.equal(electron.launched,undefined);
  await hub.run({type:'unhide',id:state.hiddenApps[0].id});
  assert.equal(hub.config.hiddenApps.length,0);
  assert.equal(hub.config.pins.length,1);
  await native(hub,'hide\t'+file('test'));
  await native(hub,'hide\t'+file('test'));
  assert.equal(hub.config.hiddenApps.length,1);
  await hub.run({type:'unhide',id:hub.config.hiddenApps[0].id});
  assert.equal(hub.config.hiddenApps.length,0);
  await native(hub,'hide\t'+file('test'));
  await drop(hub,link);
  assert.equal(hub.config.hiddenApps.length,0);
  const restored=hub.config.pins.find(p=>p.file===link);
  assert.ok(restored);
  await hub.run({type:'remove',id:restored.id});
  assert.equal(hub.config.pins.length,1);
  assert.equal(hub.config.hiddenApps.length,0);
});
test('Renderer commands cannot forge native drops, hidden paths, activation handles or popup coordinates',async t=>{
  const {hub,driver,panels}=fixture(t);
  const before=structuredClone(hub.config);
  for(const cmd of ['drop\t\t'+file('A'),'hide\t'+file('A'),'reorder:0,1','disable','desktopOnly','panel\trunning\t16\t33']){
    await assert.rejects(hub.run({type:'native',cmd}));
  }
  for(const type of ['pinRunning','hide','open','activate','launchApp']){
    await assert.rejects(hub.run({type,id:file('A'),handle:111,pid:1}));
  }
  for(const id of [['home'],{toString:null},null,42])await assert.rejects(hub.run({type:'open',id}),/不可用/);
  await hub.run({type:'configure',folders:[{}],pins:[{}],order:['home'],hiddenApps:[{file:file('A')}]});
  assert.deepEqual(hub.config,before);
  assert.equal(driver.activated,undefined);
  await hub.run({type:'open',id:'running',point:{x:44,y:33}});
  await native(hub,'panel\trunning\t-120\t860');
  assert.deepEqual(panels,[['running',null],['running',{x:-120,y:860}]]);
});
test('Notification access is explicit, remains available in Dock-only mode and never appears in workbench preferences',async t=>{
  const {hub,panels,settings,panel}=fixture(t);
  await assert.rejects(hub.run({type:'configure',notifications:true}),/不可用/);
  let status='off';
  const calls=[];
  hub.notifications={
    state:()=>({enabled:status==='allowed',status,items:[{body:'虚构私密消息'}]}),
    enable:async()=>{calls.push('enable');status='allowed';},
    disable:()=>{calls.push('disable');status='off';},
    suspend:flag=>calls.push(['suspend',flag]),
    stop:()=>calls.push('stop'),
  };
  await hub.run({type:'desktopOnly',enabled:true});
  await native(hub,'panel\tnotifications\t35\t80');
  assert.deepEqual(panels,[['notifications',{x:35,y:80}]]);
  assert.deepEqual(calls,[]);
  await hub.run({type:'configure',notifications:true});
  const state=await hub.state();
  assert.equal(state.only,true);
  assert.equal(state.notifications,true);
  assert.equal(state.notificationState.status,'granted');
  assert.equal(JSON.stringify(state).includes('虚构私密消息'),false);
  hub.suspend(true);hub.suspend(true);hub.suspend(false);
  assert.equal(panel.closed,true);
  assert.deepEqual(calls,['enable',['suspend',true],['suspend',false]]);
  for(const [raw,view] of [['denied','denied'],['identity','unavailable'],['requesting','pending'],['off','off']]){
    status=raw;
    assert.equal(hub.notificationState().status,view);
  }
  await hub.run({type:'configure',notifications:false,gap:9});
  assert.equal(settings.desktopDock.gap,9);
  assert.equal(settings.desktopDock.notifications,undefined);
  assert.equal(calls.at(-1),'disable');
  assert.equal(hub.notificationState().status,'off');
});
