'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{EventEmitter}=require('node:events');
const {WidgetStore,DesktopWidgets,normalize,fitBounds,snapBounds,placeBounds,occurrenceKey}=require('../lib/desktop-widgets');
function directory(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'feimo-widgets-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('one card per kind reuses hidden identities and migrates duplicate layouts without losing chosen appearance',t=>{const file=path.join(directory(t),'widgets.json'),base=normalize({kind:'notes',opacity:.25,radius:40}),hidden={...base,id:'hidden',visible:false},chosen={...base,id:'chosen',visible:true,collapsed:false,bounds:{...base.bounds,y:300}},other={...normalize({kind:'files'}),id:'files'};fs.writeFileSync(file,JSON.stringify({widgets:[hidden,other,chosen],sharedRadius:40}));const s=new WidgetStore(file);assert.deepEqual(s.view().widgets.map(w=>w.id),['files','chosen']);assert.equal(s.find('chosen').opacity,.25);s.update('chosen',{visible:false});assert.equal(s.create('notes').id,'chosen');assert.equal(s.find('chosen').visible,true);assert.equal(s.view().widgets.length,2);assert.equal(JSON.parse(fs.readFileSync(file)).widgets.length,2);});
test('widget settings are bounded, immutable in identity and type, and survive restart',t=>{const file=path.join(directory(t),'widgets.json'),store=new WidgetStore(file),item=store.create('calendar');const next=store.update(item.id,{id:'different',kind:'notes',opacity:9,fontSize:1,radius:80,theme:'light-text',bounds:{x:NaN,y:20,width:100,height:9999},arbitrary:'ignored'});assert.equal(next.id,item.id);assert.equal(next.kind,'calendar');assert.equal(next.opacity,1);assert.equal(next.theme,'light-text');assert.equal(next.fontSize,12);assert.equal(next.radius,48);assert.equal(next.bounds.width,320);assert.equal(next.bounds.height,1600);assert.equal(next.arbitrary,undefined);assert.deepEqual(new WidgetStore(file).view(),store.view());assert.throws(()=>store.create('__proto__'));const note=store.create('notes');for(let n=1;n<16;n++)assert.equal(store.create('notes').id,note.id);store.create('todo');store.create('files');assert.equal(store.view().widgets.length,4);});
test('failed persistence rolls back widget changes and completion marks',t=>{const store=new WidgetStore(path.join(directory(t),'widgets.json')),item=store.create('todo'),before=store.view();store.store.save=()=>{throw Error('Disk full');};assert.throws(()=>store.update(item.id,{title:'not saved'}));assert.deepEqual(store.view(),before);assert.throws(()=>store.done({source:'local',externalId:'a',startsAtUtc:'2026-10-18T00:00:00Z'},true));assert.deepEqual(store.store.get('completed'),{});});
test('to-do completion follows calendar instances and is shared after restart without removing events',t=>{const file=path.join(directory(t),'widgets.json'),store=new WidgetStore(file),item={source:'external',externalId:'task',recurrenceInstanceId:'2026-10-18T00:00:00Z',startsAtUtc:'2026-10-18T00:00:00Z'};store.done(item,true);const reloaded=new WidgetStore(file);assert.equal(reloaded.isDone(item),true);assert.equal(reloaded.isDone({...item,recurrenceInstanceId:'2026-10-19T00:00:00Z'}),false);assert.equal(reloaded.isDone({...item,startsAtUtc:'2026-10-18T01:00:00Z'}),false);reloaded.done(item,false);assert.equal(reloaded.isDone(item),false);});
test('removed widgets do not remove other cards or their shared completion data',t=>{const store=new WidgetStore(path.join(directory(t),'widgets.json')),a=store.create('todo'),b=store.create('notes'),event={source:'local',externalId:'a',startsAtUtc:'x'};store.done(event,true);store.remove(a.id);assert.equal(store.view().widgets[0].id,b.id);assert.equal(store.isDone(event),true);});
test('display bounds preserve negative monitor coordinates, and recover windows when a display is removed',()=>{const screens=[{workArea:{x:0,y:0,width:1920,height:1040}},{workArea:{x:-1280,y:0,width:1280,height:984}}],bounds={x:-1200,y:40,width:500,height:500};assert.deepEqual(fitBounds(bounds,screens),bounds);assert.deepEqual(fitBounds(bounds,screens.slice(0,1)),{...bounds,x:0});const small=fitBounds({x:20,y:10,width:1500,height:1200},[{workArea:{x:0,y:0,width:600,height:400}}]);assert.deepEqual(small,{x:0,y:0,width:600,height:400});});
test('snapping uses nearby screen edges or adjacent cards without jumping to distant positions',()=>{const area={x:0,y:0,width:1200,height:900};assert.equal(snapBounds({x:15,y:100,width:320,height:300},area).x,12);assert.equal(snapBounds({x:455,y:100,width:320,height:300},area,[{x:100,y:100,width:340,height:300}]).x,452);assert.equal(snapBounds({x:600,y:100,width:320,height:300},area).x,600);});
function hostFixture(t,{shaped=false}={}){const handlers=new Map(),screen=new EventEmitter(),manager={id:'manager'};screen.getAllDisplays=()=>[{workArea:{x:0,y:0,width:1400,height:1000}}];screen.getDisplayMatching=()=>screen.getAllDisplays()[0];
 class Window extends EventEmitter{constructor(opts){super();this.opts=opts;this.bounds={x:opts.x,y:opts.y,width:opts.width,height:opts.height};this.webContents=new EventEmitter();this.messages=[];Object.assign(this.webContents,{send:(...args)=>this.messages.push(args),setWindowOpenHandler:()=>{},session:{setPermissionRequestHandler:()=>{}}});}setMenu(){}setMinimumSize(){}setResizable(v){this.resizable=v;}setMovable(v){this.movable=v;}setBounds(v){this.bounds=v;}getBounds(){return {...this.bounds};}setAlwaysOnTop(v){this.top=v;}setBackgroundMaterial(v){this.material=v;}hide(){this.visible=false;}showInactive(){this.visible=true;}isVisible(){return !!this.visible;}isDestroyed(){return !!this.destroyed;}destroy(){this.destroyed=true;this.emit('closed');}async loadFile(){}}
 if(shaped)Window.prototype.setShape=function(shape){this.shape=shape;};
 const calendarItem={source:'local',externalId:'a',title:'fictional',startsAtUtc:new Date().toISOString()},host=new DesktopWidgets({electron:{BrowserWindow:Window,screen,ipcMain:{handle:(key,value)=>handlers.set(key,value),on:(key,value)=>handlers.set(key,value)}},dir:directory(t),managerAllowed:sender=>sender===manager,actions:{calendarView:async()=>({items:[calendarItem]}),notes:()=>[{title:'fictional note'}]}});host.start();t.after(()=>host.stop());return {host,handlers,manager,calendarItem};}
test('IPC isolates card identity, manager authority and each content API',async t=>{const {host,handlers,manager}=hostFixture(t),handle=(channel,sender,value)=>handlers.get(channel)({sender},value);assert.throws(()=>handle('widgets:create',{},'notes'),/不能管理/);const a=handle('widgets:create',manager,'notes'),b=handle('widgets:create',manager,'todo'),sender=host.windows.get(a.id).webContents;assert.throws(()=>handle('widgets:update',sender,{id:b.id,patch:{visible:false}}),/当前卡片/);assert.equal((await handle('widgets:call',sender,{method:'notes'}))[0].title,'fictional note');await assert.rejects(handle('widgets:call',sender,{method:'calendarAdd',value:{}}),/不支持/);assert.equal(host.windows.get(a.id).opts.transparent,!host.nativeMaterials);assert.equal(host.windows.get(a.id).opts.webPreferences.sandbox,true);assert.equal(host.windows.get(a.id).opts.webPreferences.nodeIntegration,false);});
test('to-do actions resolve an existing occurrence instead of trusting arbitrary renderer keys',async t=>{const {host,handlers,manager,calendarItem}=hostFixture(t),item=handlers.get('widgets:create')({sender:manager},'todo'),sender=host.windows.get(item.id).webContents,call=value=>handlers.get('widgets:call')({sender},value);await assert.rejects(call({method:'todoDone',value:{key:'forged',done:true}}),/日程已改变/);await call({method:'todoDone',value:{key:occurrenceKey(calendarItem),done:true}});const data=await call({method:'calendarView'});assert.equal(data.items[0].completed,true);});
test('window movement persists across collapse and close; hiding does not delete configuration',t=>{const {host,handlers,manager}=hostFixture(t),item=handlers.get('widgets:create')({sender:manager},'notes'),window=host.windows.get(item.id);window.setBounds({x:200,y:150,width:440,height:620});host.remember(item.id);host.flush(item.id);assert.equal(host.store.find(item.id).bounds.height,620);handlers.get('widgets:update')({sender:manager},{id:item.id,patch:{collapsed:true,locked:true}});assert.equal(window.getBounds().height,52);assert.equal(window.resizable,false);assert.equal(window.movable,false);window.emit('close',{preventDefault(){}});assert.equal(host.store.find(item.id).visible,false);assert.equal(host.store.find(item.id).bounds.height,620);assert.equal(host.windows.size,0);});
test('pointer dragging docks from any header position, including overshooting either screen edge',t=>{const {host}=hostFixture(t),item=host.create('files'),w=host.windows.get(item.id),start=w.getBounds();host.dragCard(item.id,{phase:'start'});host.dragCard(item.id,{phase:'move',dx:-start.x-100,dy:60});assert.equal(host.store.find(item.id).dockSide,'');host.dragCard(item.id,{phase:'end',dx:-start.x-100,dy:60});assert.equal(host.store.find(item.id).dockSide,'left');assert.equal(host.store.find(item.id).collapsed,true);host.update(item.id,{undock:true,collapsed:false});const next=w.getBounds();host.dragCard(item.id,{phase:'start'});host.dragCard(item.id,{phase:'end',dx:2000-next.x,dy:0});assert.equal(host.store.find(item.id).dockSide,'right');assert.equal(w.getBounds().width,48);});
test('native file drag-out accepts only the file card sender and forwards that trusted sender',async t=>{const {host,handlers}=hostFixture(t),file=host.create('files'),note=host.create('notes'),calls=[];host.actions.fileDrag=(sender,ids)=>calls.push({sender,ids});const send=handlers.get('widgets:fileDrag');send({sender:{}},['fake']);send({sender:host.windows.get(note.id).webContents},['fake']);assert.equal(calls.length,0);const sender=host.windows.get(file.id).webContents;send({sender},['registered']);assert.equal(calls[0].sender,sender);assert.deepEqual(calls[0].ids,['registered']);await assert.rejects(handlers.get('widgets:call')({sender:host.windows.get(note.id).webContents},{method:'fileManage',value:{op:'delete'}}),/不支持/);});
test('notifications send only relevant content and never broadcast clipboard history to note cards',t=>{const {host,handlers,manager}=hostFixture(t);const note=handlers.get('widgets:create')({sender:manager},'notes'),files=handlers.get('widgets:create')({sender:manager},'files'),n=host.windows.get(note.id),f=host.windows.get(files.id);n.messages=[];f.messages=[];host.broadcast('toolbox:changed',{clips:['private clipboard']});assert.deepEqual(n.messages,[['toolbox:changed',undefined]]);assert.deepEqual(f.messages,[]);host.broadcast('calendar:plannerProgress',{request:'fictional'});assert.equal(n.messages.length,1);assert.deepEqual(f.messages,[]);});

test('new cards find free desktop space and use a compact size when the next full card would overlap',()=>{const area={x:0,y:0,width:1440,height:900},others=[];for(const [width,height]of [[520,560],[370,510],[420,510],[370,480]]){const next=placeBounds({x:80,y:120,width,height},area,others);assert.ok(next.x>=0&&next.y>=0&&next.x+next.width<=1440&&next.y+next.height<=900);assert.equal(others.some(r=>next.x<r.x+r.width&&next.x+next.width>r.x&&next.y<r.y+r.height&&next.y+next.height>r.y),false);others.push(next);}});


test('material choices preserve independent tint/opacity and use Windows build detection',()=>{const m=require('../lib/widget-materials');assert.equal(m.MATERIALS.length,6);assert.equal(m.supported('win32','10.0.26200'),true);assert.equal(m.supported('win32','10.0.19045'),false);assert.equal(m.supported('linux','6.9.0'),false);assert.equal(m.native('mica',.5,true),'mica');assert.equal(m.native('mica-alt',.5,true),'tabbed');assert.equal(m.native('acrylic-base',.5,true),'acrylic');assert.equal(m.native('mica',0,true),'none');assert.equal(m.native('mica',.5,false),'none');for(const [kind]of m.MATERIALS){for(const alpha of [0,.5,1]){const a=m.appearance(kind,alpha,.65,true);assert.ok(a.tint>=0&&a.tint<=1);assert.ok(a.grain>=0&&a.grain<=1);if(alpha===0)assert.equal(a.tint,0);}}assert.ok(m.appearance('acrylic-base',.6,.5).tint>m.appearance('acrylic',.6,.5).tint);assert.ok(m.appearance('mica-alt',.6,.5).tint>m.appearance('mica',.6,.5).tint);assert.equal(m.appearance('mica',.6,.5,false).fallback,true);});
test('selected clipped brushes apply per window and zero opacity detaches the backdrop',async t=>{const {host,handlers,manager}=hostFixture(t);host.nativeMaterials=true;const calls=[];host.native={apply:async(_w,_dark,_radius,material)=>{calls.push(material);return true;},stop(){}};const a=handlers.get('widgets:create')({sender:manager},'notes'),w=host.windows.get(a.id);w.getNativeWindowHandle=()=>Buffer.alloc(8);handlers.get('widgets:update')({sender:manager},{id:a.id,patch:{material:'mica-alt',opacity:.6,materialIntensity:.3}});await Promise.resolve();assert.equal(w._material,'tabbed');assert.equal(host.store.find(a.id).materialIntensity,.3);handlers.get('widgets:update')({sender:manager},{id:a.id,patch:{opacity:0}});await Promise.resolve();assert.equal(w._material,'none');assert.equal(host.store.find(a.id).material,'mica-alt');assert.deepEqual(calls,['tabbed','none']);});
test('unsupported composition reports a fallback without failing the card or changing saved preference',async t=>{const {host,handlers,manager}=hostFixture(t);host.nativeMaterials=true;host.native={apply:async()=>false,stop(){}};const a=handlers.get('widgets:create')({sender:manager},'notes'),w=host.windows.get(a.id);w.getNativeWindowHandle=()=>Buffer.alloc(8);handlers.get('widgets:update')({sender:manager},{id:a.id,patch:{material:'acrylic'}});await Promise.resolve();const view=handlers.get('widgets:state')({sender:w.webContents});assert.equal(view.nativeMaterials,false);assert.equal(view.effectiveMaterial,'none');assert.equal(view.material,'acrylic');});

test('group snapping joins on drop, follows movement once, and adapts all member widths',t=>{const {host,handlers,manager}=hostFixture(t),a=host.create('notes'),b=host.create('files'),wa=host.windows.get(a.id),wb=host.windows.get(b.id);const first={x:100,y:80,width:360,height:350};handlers.get('widgets:update')({sender:manager},{id:a.id,patch:{bounds:first}});wb.setBounds({x:470,y:80,width:400,height:350});wb.emit('moved');const av=host.store.find(a.id),bv=host.store.find(b.id);assert.ok(av.groupId);assert.equal(av.groupId,bv.groupId);assert.equal(bv.groupAxis,'row');assert.equal(av.bounds.width,bv.bounds.width);const startA={...av.bounds},startB={...bv.bounds};wa.setBounds({...wa.getBounds(),x:startA.x+50,y:startA.y+30});wa.emit('moved');host.flush(a.id);assert.equal(host.store.find(a.id).bounds.x,startA.x+50);assert.equal(host.store.find(b.id).bounds.x,startB.x+50);assert.equal(host.store.find(b.id).bounds.y,startB.y+30);handlers.get('widgets:update')({sender:manager},{id:b.id,patch:{bounds:{...host.store.find(b.id).bounds,width:410,height:370}}});assert.equal(host.store.find(a.id).bounds.width,410);assert.equal(host.store.find(b.id).bounds.width,410);host.detach(b.id);assert.equal(host.store.find(a.id).groupId,'');assert.equal(host.store.find(b.id).groupId,'');});
test('capsules retain expanded dimensions and restore readable windows, with independent or aligned widths',t=>{const {host,handlers,manager}=hostFixture(t),a=host.create('notes'),w=host.windows.get(a.id),update=patch=>handlers.get('widgets:update')({sender:manager},{id:a.id,patch});update({bounds:{x:100,y:80,width:500,height:600},collapseBehavior:'smart',collapsed:true,capsuleWidth:250});assert.equal(w.getBounds().width,250);w.setBounds({...w.getBounds(),x:200});host.remember(a.id);host.flush(a.id);assert.equal(host.store.find(a.id).bounds.width,500);assert.equal(host.store.find(a.id).bounds.height,600);update({collapsed:false});assert.equal(w.getBounds().width,500);assert.equal(w.getBounds().height,600);update({capsuleWidthMode:'aligned',collapsed:true});assert.equal(w.getBounds().width,500);assert.equal(w.getBounds().height,52);});
test('layout recovers legacy corners and groups safely, persists smart settings and rejects forged group membership',t=>{const file=path.join(directory(t),'widgets.json');fs.writeFileSync(file,JSON.stringify({widgets:[{id:'legacy',kind:'notes',radius:20}]}));const store=new WidgetStore(file);assert.equal(store.find('legacy').radius,32);assert.equal(normalize({kind:'files'}).radius,32);const {host,handlers,manager}=hostFixture(t),a=host.create('notes');handlers.get('widgets:update')({sender:host.windows.get(a.id).webContents},{id:a.id,patch:{groupId:'forged',collapseBehavior:'smart',collapseDelay:10000,calendarView:'week'}});assert.equal(host.store.find(a.id).groupId,'');assert.equal(host.store.find(a.id).collapseBehavior,'smart');assert.equal(new WidgetStore(host.store.store.file).find(a.id).collapseBehavior,'smart');});
test('automatic arrangement creates aligned groups, respects locked cards and persists across process reload',t=>{const {host}=hostFixture(t);for(const kind of ['calendar','todo','files','notes'])host.create(kind);const result=host.arrange(),rows=result.widgets;assert.equal(new Set(rows.map(w=>w.bounds.width)).size,1);for(let i=0;i<rows.length;i++)for(let j=0;j<i;j++){const a=rows[i].bounds,b=rows[j].bounds;assert.equal(a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y,false);}assert.ok(rows.every(w=>w.groupId));host.store.update(rows[0].id,{locked:true});assert.throws(()=>host.arrange(),/锁定/);});
test('group layout fits negative monitors, bounds repeated joins, and refuses impossible combinations',()=>{const {groupLayout}=require('../lib/widget-layout'),area={x:-1400,y:0,width:1400,height:900},items=['a','b','c'].map(id=>({...normalize({kind:'notes'}),id}));const group=groupLayout(items,'row',area,{x:-2000,y:100},500);assert.equal(group.length,3);assert.ok(group.every(w=>w.bounds.x>=-1400&&w.bounds.x+w.bounds.width<=0));assert.equal(new Set(group.map(w=>w.bounds.width)).size,1);assert.equal(groupLayout([...items,...items],'column',area,{x:-1400,y:0},400),null);const columns=groupLayout(items.slice(0,2),'column',area,{x:-1300,y:50},400);assert.ok(columns.every(w=>w.bounds.height>=260));assert.ok(columns[1].bounds.y+columns[1].bounds.height<=900);});
test('own-card patches cannot change capability kind and geometry failures roll back without crashing',t=>{const {host,handlers,manager}=hostFixture(t),a=host.create('notes'),sender=host.windows.get(a.id).webContents;handlers.get('widgets:update')({sender},{id:a.id,patch:{kind:'calendar'}});assert.equal(host.store.find(a.id).kind,'notes');const w=host.windows.get(a.id),before={...a.bounds};host.store.store.save=()=>{throw Error('Disk full');};w.setBounds({...before,x:200});host.remember(a.id);assert.doesNotThrow(()=>host.flush(a.id));assert.deepEqual(w.getBounds(),before);assert.ok(w.messages.some(([channel])=>channel==='widgets:layoutError'));assert.throws(()=>handlers.get('widgets:arrange')({sender}),/不能管理/);});

test('side docking collapses to icon-only half capsule geometry, expands inward and restores neighbouring capsule anchors',t=>{const {host,handlers,manager}=hostFixture(t),a=host.create('notes'),b=host.create('files');host.update(a.id,{bounds:{x:30,y:100,width:400,height:500}});host.update(b.id,{bounds:{x:30,y:160,width:400,height:500}});assert.equal(host.tryDock(a.id,{x:0,y:100,width:400,height:500}),true);assert.equal(host.tryDock(b.id,{x:0,y:160,width:400,height:500}),true);const first={...host.windows.get(a.id).getBounds()},second={...host.windows.get(b.id).getBounds()},saved=structuredClone(host.store.find(b.id).bounds);assert.equal(first.width,48);assert.equal(first.height,52);assert.equal(second.y,first.y+60);handlers.get('widgets:update')({sender:manager},{id:a.id,patch:{collapsed:false}});const open=host.windows.get(a.id).getBounds(),away=host.windows.get(b.id).getBounds();assert.equal(require('../lib/widget-layout').overlaps(open,away),false);assert.deepEqual(host.store.find(b.id).bounds,saved);host.update(a.id,{collapsed:true});assert.deepEqual(host.windows.get(a.id).getBounds(),first);assert.deepEqual(host.windows.get(b.id).getBounds(),second);host.tryDock(a.id,{x:1000,y:100,width:400,height:500});assert.equal(host.store.find(a.id).dockSide,'right');assert.equal(host.windows.get(a.id).getBounds().x,1352);host.update(a.id,{collapsed:false});assert.equal(host.windows.get(a.id).getBounds().x,1000);});
test('temporary avoidance never persists shifted coordinates and delayed native move events do not dock cards',t=>{const {host}=hostFixture(t),a=host.create('notes'),b=host.create('files');host.update(a.id,{bounds:{x:300,y:100,width:400,height:500},collapsed:true});host.update(b.id,{bounds:{x:300,y:160,width:400,height:500},collapsed:true});const original={...host.store.find(b.id).bounds};host.update(a.id,{collapsed:false});const wb=host.windows.get(b.id);assert.notEqual(wb.getBounds().y,original.y);wb.emit('moved');host.remember(b.id);host.flush(b.id);assert.deepEqual(host.store.find(b.id).bounds,original);host.update(a.id,{collapsed:true});assert.equal(wb.getBounds().y,160);assert.equal(host.store.find(b.id).dockSide,'');});
test('right docking can be disabled or detached by dragging inward, and dock identity cannot be forged',t=>{const {host,handlers,manager}=hostFixture(t),a=host.create('notes'),w=host.windows.get(a.id);host.update(a.id,{dockEnabled:false});assert.equal(host.tryDock(a.id,{x:0,y:100,width:370,height:480}),false);host.update(a.id,{dockEnabled:true});host.tryDock(a.id,{x:1030,y:100,width:370,height:480});w.setBounds({...w.getBounds(),x:600,y:200});w.emit('moved');assert.equal(host.store.find(a.id).dockSide,'');assert.equal(w.getBounds().x,600);handlers.get('widgets:update')({sender:w.webContents},{id:a.id,patch:{dockSide:'left'}});assert.equal(host.store.find(a.id).dockSide,'');});
test('avoidance preserves locked windows, supports negative displays and restores all capsules after expansion',()=>{const {avoid,overlaps}=require('../lib/widget-layout'),area={x:-1400,y:0,width:1400,height:900},rows=[{id:'a',kind:'notes',bounds:{x:-1400,y:100,width:420,height:500},dockSide:'left',collapsed:true},{id:'b',kind:'notes',bounds:{x:-1400,y:160,width:400,height:500},dockSide:'left',collapsed:true},{id:'c',kind:'notes',bounds:{x:-800,y:0,width:320,height:300},locked:true}].map(v=>({...normalize(v,{id:v.id}),visible:true}));const before=avoid(rows,[{workArea:area}]);rows[0].collapsed=false;const opened=avoid(rows,[{workArea:area}],'a');assert.deepEqual(opened.get('c').bounds,rows[2].bounds);assert.equal(overlaps(opened.get('a').bounds,opened.get('b').bounds),false);for(const value of opened.values())assert.ok(value.bounds.x>=area.x&&value.bounds.x+value.bounds.width<=0);rows[0].collapsed=true;assert.deepEqual(avoid(rows,[{workArea:area}]),before);});
test('acrylic recovery ignores stale failures and retains the user preference after a transient helper error',async t=>{const {host}=hostFixture(t),a=host.create('notes'),w=host.windows.get(a.id);host.nativeMaterials=true;w.getNativeWindowHandle=()=>Buffer.alloc(8);const pending=[];host.native={apply:()=>new Promise(resolve=>pending.push(resolve)),stop(){}};host.update(a.id,{material:'acrylic'});pending.shift()(false);await Promise.resolve();assert.equal(host.presentation(host.store.find(a.id)).nativeMaterials,false);assert.equal(host.store.find(a.id).material,'acrylic');host.refreshMaterials(a.id);pending.shift()(true);await Promise.resolve();assert.equal(host.presentation(host.store.find(a.id)).nativeMaterials,true);assert.equal(w._material,'acrylic');host.refreshMaterials(a.id);const late=pending.shift();host.update(a.id,{material:'transparent'});pending.shift()(true);await Promise.resolve();late(false);await Promise.resolve();assert.equal(w._material,'none');assert.equal(host.presentation(host.store.find(a.id)).nativeMaterials,true);});
test('DPI-rounded native bounds are treated as layout echoes rather than a manual edge drag',t=>{const {host}=hostFixture(t),a=host.create('notes'),w=host.windows.get(a.id),original=w.setBounds;w.setBounds=function(bounds){original.call(this,{...bounds,x:bounds.x+1});};host.update(a.id,{bounds:{x:0,y:100,width:400,height:500},collapsed:false});assert.equal(w.getBounds().x,1);w.emit('moved');assert.equal(host.store.find(a.id).dockSide,'');assert.equal(host.store.find(a.id).collapsed,false);});
test('four aligned capsules keep their vertical order and column through every expansion combination',()=>{
 const {avoid,overlaps}=require('../lib/widget-layout'),area={x:0,y:0,width:1440,height:960};
 for(const side of ['', 'left','right']){
  const rows=['todo','calendar','notes','files'].map((kind,i)=>normalize({kind,collapsed:true,dockSide:side,bounds:{x:side==='right'?940:80,y:30+i*60,width:500,height:560}},{id:kind})),saved=structuredClone(rows),closed=avoid(rows,[{workArea:area}]);
  for(let mask=1;mask<16;mask++){rows.forEach((w,i)=>w.collapsed=!(mask&(1<<i)));const active=rows.filter(w=>!w.collapsed).at(-1).id,result=avoid(rows,[{workArea:area}],active),rects=rows.map(w=>result.get(w.id).bounds);
   for(let i=0;i<rects.length;i++){const r=rects[i];assert.ok(r.y>=0&&r.y+r.height<=960);assert.equal(side==='right'?r.x+r.width:r.x,side==='right'?1440:side==='left'?0:80);assert.equal(result.get(rows[i].id).occluded,false);if(i){assert.ok(rects[i-1].y<r.y);assert.equal(overlaps(rects[i-1],r),false);}}
  }
  rows.forEach(w=>w.collapsed=true);assert.deepEqual(rows,saved);assert.deepEqual(avoid(rows,[{workArea:area}]),closed);
 }
});
test('equal saved anchors use stable original order instead of activation priority',()=>{const {avoid}=require('../lib/widget-layout'),area={x:0,y:0,width:1400,height:900},rows=['todo','calendar','notes','files'].map(kind=>normalize({kind,collapsed:true,dockSide:'right',bounds:{x:1000,y:29,width:400,height:560}},{id:kind}));rows[1].collapsed=false;const result=avoid(rows,[area],'calendar');assert.ok(result.get('todo').bounds.y<result.get('calendar').bounds.y);assert.ok(result.get('calendar').bounds.y<result.get('notes').bounds.y);assert.ok(result.get('notes').bounds.y<result.get('files').bounds.y);});
test('temporary compressed heights never replace saved preferred dimensions when moving or receiving native echoes',t=>{const {host}=hostFixture(t),rows=['todo','calendar','notes','files'].map((kind,i)=>{const w=host.create(kind);host.update(w.id,{bounds:{x:200,y:20+i*60,width:420,height:600},collapsed:true});return w;});for(const w of rows)host.update(w.id,{collapsed:false});for(const item of rows){const win=host.windows.get(item.id);assert.ok(win.getBounds().height<600);host.remember(item.id);host.flush(item.id);assert.equal(host.store.find(item.id).bounds.height,600);}host.update(rows[0].id,{collapsed:true});assert.equal(host.store.find(rows[0].id).bounds.height,600);});
test('resizing a full expanded column group retains preferred heights and compact capsule slots',t=>{const {host}=hostFixture(t),rows=['todo','calendar','notes','files'].map((kind,i)=>({...host.create(kind),groupId:'column-test',groupAxis:'column',collapsed:false,bounds:{x:200,y:20+i*60,width:420,height:600}}));host.store.batch(rows);host.reconcile();host.update(rows[1].id,{bounds:{...rows[1].bounds,width:460}});for(const row of rows){assert.equal(host.store.find(row.id).bounds.height,600);assert.equal(host.store.find(row.id).bounds.width,460);host.update(row.id,{collapsed:true});}const bounds=rows.map(w=>host.windows.get(w.id).getBounds());for(let i=1;i<bounds.length;i++)assert.equal(bounds[i].y,bounds[i-1].y+60);});
test('native transparency is never disabled when clearing material, zero opacity, or docking',async t=>{const {host}=hostFixture(t),a=host.create('notes'),w=host.windows.get(a.id),calls=[],native=[];host.nativeMaterials=true;w.getNativeWindowHandle=()=>Buffer.alloc(8);w.setBackgroundMaterial=v=>{calls.push(v);if(v==='none')throw Error('Opaque compositor regression');};host.native={apply:async(_w,_dark,radius,material)=>{native.push({radius,material});return true;},stop(){}};host.update(a.id,{material:'acrylic',radius:48});await Promise.resolve();host.update(a.id,{material:'transparent'});await Promise.resolve();host.update(a.id,{material:'acrylic',opacity:0});await Promise.resolve();host.tryDock(a.id,{x:0,y:100,width:400,height:500});await Promise.resolve();assert.deepEqual(calls,[]);assert.ok(native.some(v=>v.radius===48&&v.material==='acrylic'));assert.ok(native.some(v=>v.material==='none'));assert.ok(!calls.includes('none'));assert.equal(host.presentation(host.store.find(a.id)).effectiveMaterial,'none');});
test('dock drag previews reorder and fill slots without writing; end saves the order and cancel restores it',t=>{const {host}=hostFixture(t),rows=['todo','calendar','notes','files'].map((kind,i)=>({...host.create(kind),dockSide:'right',collapsed:true,bounds:{x:1000,y:100+i*60,width:400,height:500}}));host.store.batch(rows);host.changed();const before=host.store.view();host.dragDock(rows[1].id,{phase:'start'});host.dragDock(rows[1].id,{phase:'move',dx:0,dy:125});assert.deepEqual(host.store.view(),before);assert.equal(host.windows.get(rows[2].id).getBounds().y,160);assert.equal(host.windows.get(rows[3].id).getBounds().y,220);assert.equal(host.windows.get(rows[1].id).getBounds().y,285);host.dragDock(rows[1].id,{phase:'end',dx:0,dy:125});const order=host.store.view().widgets.sort((a,b)=>a.bounds.y-b.bounds.y);assert.deepEqual(order.map(w=>w.kind),['todo','notes','files','calendar']);assert.deepEqual(order.map(w=>w.bounds.y),[100,160,220,280]);assert.ok(order.every(w=>w.dockSide==='right'&&w.bounds.height===500));const committed=host.store.view();host.dragDock(rows[1].id,{phase:'start'});host.dragDock(rows[1].id,{phase:'move',dx:0,dy:-180});host.dragDock(rows[1].id,{phase:'cancel'});assert.deepEqual(host.store.view(),committed);assert.equal(host.windows.get(rows[1].id).getBounds().y,280);assert.deepEqual(new WidgetStore(host.store.store.file).view(),committed);});
test('dock drag only undocks inward, rejects other windows and cannot overwrite a concurrent edit',t=>{const {host,handlers}=hostFixture(t),a=host.create('notes');host.tryDock(a.id,{x:0,y:100,width:370,height:480});const w=host.windows.get(a.id);assert.throws(()=>handlers.get('widgets:dockDrag')({sender:{}},{phase:'start'}),/不能操作/);host.dragDock(a.id,{phase:'start'});host.dragDock(a.id,{phase:'end',dx:-50,dy:0});assert.equal(host.store.find(a.id).dockSide,'left');host.dragDock(a.id,{phase:'start'});host.dragDock(a.id,{phase:'move',dx:50,dy:5});host.dragDock(a.id,{phase:'end',dx:50,dy:5});assert.equal(host.store.find(a.id).dockSide,'');assert.equal(host.store.find(a.id).collapsed,true);assert.equal(w.getBounds().width,260);host.tryDock(a.id,{x:0,y:100,width:370,height:480});host.dragDock(a.id,{phase:'start'});host.store.update(a.id,{title:'concurrent change'});host.changed();assert.equal(host.dragDock(a.id,{phase:'end',dx:0,dy:60}),false);assert.equal(host.store.find(a.id).title,'concurrent change');});
test('dock order respects locks, hidden cards, monitor boundaries and expanded preferred sizes',()=>{const {reorderDock}=require('../lib/widget-layout'),displays=[{x:-1400,y:0,width:1400,height:900},{x:0,y:0,width:1400,height:900}],rows=['todo','calendar','notes','files'].map((kind,i)=>normalize({kind,dockSide:'left',collapsed:i!==2,locked:i===0,bounds:{x:-1400,y:60+i*60,width:400,height:600}},{id:kind}));rows.push(normalize({kind:'notes',dockSide:'left',collapsed:true,bounds:{x:0,y:120,width:400,height:500}},{id:'other-monitor'}));rows.push(normalize({kind:'notes',visible:false,dockSide:'left',collapsed:true,bounds:{x:-1400,y:120,width:400,height:500}},{id:'hidden'}));const result=reorderDock(rows,'files',-1000,displays);assert.equal(result.find(w=>w.id==='todo').bounds.y,60);assert.equal(result.find(w=>w.id==='files').bounds.y,120);assert.equal(result.find(w=>w.id==='notes').bounds.height,600);assert.equal(result.find(w=>w.id==='other-monitor').bounds.y,120);assert.equal(result.find(w=>w.id==='hidden').bounds.y,120);});

test('a cold dock groups five cards under one shaped window, with no data API or hidden hit area',t=>{
 const {host,handlers}=hostFixture(t,{shaped:true});
 const cards=Object.keys(require('../lib/desktop-widgets').TYPES).map((kind,i)=>({
  ...host.store.create(kind),collapsed:true,dockSide:'right',
  bounds:{x:930,y:80+i*60,width:470,height:480},
 }));
 host.store.batch(cards);
 host.reconcile();
 assert.equal(host.windows.size,0);
 assert.equal(host.rails.windows.size,1);
 const rail=[...host.rails.windows.values()][0];
 rail.webContents.emit('did-finish-load');
 assert.equal(rail.isVisible(),true);
 assert.equal(rail.opts.webPreferences.sandbox,true);
 assert.equal(rail.opts.webPreferences.nodeIntegration,false);
 assert.deepEqual(rail.shape,cards.map((card,i)=>({x:0,y:80+i*60,width:48,height:52})));
 const sender=rail.webContents;
 assert.throws(()=>handlers.get('widgets:state')({sender}),/不能操作/);
 assert.throws(()=>handlers.get('widgets:railAction')({sender},'wrong','open'),/不能操作/);
 assert.throws(()=>handlers.get('widgets:railAction')({sender:{}},cards[0].id,'open'),/不能操作/);
 const id=cards[2].id;
 handlers.get('widgets:railAction')({sender},id,'open');
 assert.equal(host.windows.size,1);
 assert.equal(rail.tabs.length,4);
 const expanded=host.windows.get(id);
 expanded.webContents.emit('did-finish-load');
 assert.equal(expanded.isVisible(),true);
 host.update(id,{collapsed:true});
 assert.equal(expanded.isVisible(),false);
 assert.equal(rail.tabs.length,5);
 assert.deepEqual(expanded.messages.at(-1),['widgets:parked',true]);
 host.update(id,{collapsed:false});
 handlers.get('widgets:idle')({sender:expanded.webContents});
 assert.equal(expanded.isDestroyed(),false,'late release cannot destroy a newly opened card');
 host.update(id,{collapsed:true});
 handlers.get('widgets:idle')({sender:expanded.webContents});
 assert.equal(expanded.isDestroyed(),true);
 assert.equal(host.windows.size,0);
 host.showAll(false);
 assert.equal(host.rails.windows.size,0);
 host.showAll(true);
 assert.equal(host.rails.windows.size,1);
 assert.equal(host.windows.size,0);
});
test('rail drag follows anchored screen geometry and partitions different window levels',t=>{
 const {host,handlers}=hostFixture(t,{shaped:true});
 const rows=['notes','files','todo'].map((kind,i)=>({
  ...host.store.create(kind),alwaysOnTop:i===2,dockSide:'left',collapsed:true,
  bounds:{x:0,y:100+i*60,width:360,height:500},
 }));
 host.store.batch(rows);
 host.reconcile();
 assert.equal(host.rails.windows.size,2);
 const [rail,pinned]=host.rails.windows.values();
 assert.equal(pinned.top,true);
 const send=value=>handlers.get('widgets:railAction')({sender:rail.webContents},rows[0].id,value);
 assert.throws(()=>handlers.get('widgets:railAction')({sender:rail.webContents},rows[2].id,'open'),/不能操作/);
 send({phase:'start'});
 send({phase:'move',dx:0,dy:65});
 assert.equal(host.rails.bounds(rows[0].id).y,165);
 assert.equal(host.rails.bounds(rows[1].id).y,100);
 send({phase:'end',dx:0,dy:65});
 assert.equal(host.store.find(rows[0].id).bounds.y,160);
 send({phase:'start'});
 send({phase:'end',dx:55,dy:0});
 assert.equal(host.store.find(rows[0].id).dockSide,'');
 assert.equal(host.windows.get(rows[0].id).getBounds().width,260);
});

test('docked appearance migrates by field, follows either edge and survives the last tab leaving',t=>{
 const file=path.join(directory(t),'widgets.json');
 const rows=['notes','calendar','todo','files'].map((kind,i)=>normalize({
  kind,title:'sample '+i,dockSide:['left','right','left',''][i],collapsed:i!==0,
  material:['transparent','mica','mica','solid'][i],theme:i===1||i===3?'light':'dark',
  materialIntensity:[.55,.35,.55,.95][i],opacity:[.8,.8,.5,.9][i],fontSize:13+i,
  bounds:{x:i*25,y:60+i*100,width:360+i*15,height:420+i*10},radius:30,
 }));
 fs.writeFileSync(file,JSON.stringify({widgets:rows,layoutV2:true,uniqueKindsV1:true,sharedRadius:30}));
 const store=new WidgetStore(file);
 const style={material:'mica',materialIntensity:.55,theme:'dark',opacity:.8};
 for(const row of rows.slice(0,3))assert.deepEqual(store.find(row.id),{...row,...style});
 assert.deepEqual(store.find(rows[3].id),rows[3]);
 assert.deepEqual(JSON.parse(fs.readFileSync(file)).dockAppearance,style);
 store.update(rows[0].id,{theme:'auto',radius:36});
 store.update(rows[1].id,{opacity:0,materialIntensity:0});
 store.update(rows[2].id,{theme:'bad',material:'invalid',opacity:NaN});
 for(const row of rows.slice(0,3)){
  assert.deepEqual(store.find(row.id),{...row,...style,theme:'auto',opacity:0,materialIntensity:0,radius:36});
  store.update(row.id,{dockSide:''});
 }
 assert.deepEqual(store.find(rows[3].id),{...rows[3],radius:36});
 const reloaded=new WidgetStore(file);
 const joined=reloaded.update(rows[3].id,{dockSide:'right'});
 assert.equal(joined.theme,'auto');
 assert.equal(joined.material,'mica');
 assert.equal(joined.opacity,0);
 assert.equal(joined.materialIntensity,0);
});
test('edits from another expanded card and the manager update all rails without disturbing other preferences',t=>{
 const {host,handlers,manager}=hostFixture(t,{shaped:true});
 const rows=['calendar','notes','files','chat'].map((kind,i)=>({
  ...host.store.create(kind),dockSide:i===3?'':i===1?'left':'right',collapsed:i===2,alwaysOnTop:i===2,
  bounds:{x:i===1?0:960,y:80+i*110,width:360,height:320},
 }));
 host.store.batch(rows);
 host.reconcile();
 const windows=rows.slice(0,2).map(w=>host.windows.get(w.id));
 for(const w of windows)w.webContents.emit('did-finish-load');
 const rail=[...host.rails.windows.values()][0];
 rail.webContents.emit('did-finish-load');
 const update=handlers.get('widgets:update');
 update({sender:windows[0].webContents},{id:rows[0].id,patch:{theme:'dark',fontSize:20}});
 update({sender:windows[1].webContents},{id:rows[1].id,patch:{material:'acrylic',opacity:.35}});
 update({sender:manager},{id:rows[2].id,patch:{materialIntensity:.85,radius:42}});
 for(const tab of [...windows.map(w=>w.messages.filter(([key])=>key==='widgets:changed').at(-1)[1]),rail.tabs[0]]){
  assert.equal(tab.theme,'dark');assert.equal(tab.material,'acrylic');
  assert.equal(tab.materialIntensity,.85);assert.equal(tab.opacity,.35);assert.equal(tab.radius,42);
 }
 assert.deepEqual(host.store.find(rows[3].id),{...rows[3],radius:42});
 assert.equal(host.store.find(rows[1].id).fontSize,14);
 assert.equal(host.store.find(rows[0].id).fontSize,20);
 assert.equal(host.tryDock(rows[3].id,{x:0,y:440,width:360,height:320}),true);
 assert.equal(host.store.find(rows[3].id).material,'acrylic');
 const before=host.store.view(),old=host.store.store.save;
 host.store.store.save=()=>{throw Error('readonly');};
 assert.throws(()=>host.update(rows[0].id,{theme:'light'}),/readonly/);
 host.store.store.save=old;
 assert.deepEqual(host.store.view(),before);
 host.update(rows[1].id,{locked:true});
 assert.equal(host.store.find(rows[0].id).theme,'dark');
});
test('temporary desktop hiding wins over delayed backdrop callbacks and keeps expanded documents in memory',async t=>{
 const {host,handlers}=hostFixture(t,{shaped:true}),a=host.create('notes'),b=host.create('calendar');
 const note=host.windows.get(a.id);
 note.webContents.emit('did-finish-load');
 host.tryDock(b.id,{x:0,y:380,width:420,height:350});
 assert.equal(host.rails.windows.size,1);
 host.nativeMaterials=true;
 note.getNativeWindowHandle=()=>Buffer.alloc(8);
 let resolve;
 host.native={apply:()=>new Promise(ok=>{resolve=ok;}),stop(){}};
 host.update(a.id,{material:'mica'});
 const before=fs.readFileSync(host.store.store.file,'utf8');
 host.setDesktopHidden(true);
 assert.equal(host.rails.windows.size,0);
 assert.equal(note.isVisible(),false);
 resolve(true);
 await Promise.resolve();
 handlers.get('widgets:idle')({sender:note.webContents});
 assert.equal(note.isDestroyed(),false);
 assert.equal(note.isVisible(),false);
 host.setDesktopHidden(false);
 assert.equal(host.windows.get(a.id),note);
 assert.equal(note.isVisible(),true);
 assert.equal(host.rails.windows.size,1);
 assert.equal(fs.readFileSync(host.store.store.file,'utf8'),before);
 host.showAll(false);
 host.setDesktopHidden(true);
 host.setDesktopHidden(false);
 assert.equal(note.isVisible(),false);
 assert.equal(host.rails.windows.size,0);
 assert.equal(host.store.view().hidden,true);
});
