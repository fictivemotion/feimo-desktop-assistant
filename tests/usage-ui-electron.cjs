'use strict';
// Run using Electron with optional FEIMO_PANEL_ASAR and FEIMO_USAGE_PREVIEW.
// Only the real workbench shell and Agent tab scripts run. All IPC data is synthetic.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {pathToFileURL} = require('node:url');
const {setTimeout: wait} = require('node:timers/promises');
const assert = require('node:assert/strict');
const {app,BrowserWindow} = require('electron');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'feimo-use-ui-'));
app.setPath('userData',temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const base=path.join(process.env.FEIMO_PANEL_ASAR || path.join(__dirname,'..'),'renderer/workbar');
function mock() {
  const day = i => {
    const date = new Date();
    date.setDate(date.getDate()+i);
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  };
  const daily = Array.from({length:67}, (_,i)=>({
    key:day(i-66),input:112300000+(i%4+1)*80000000,output:1567000,cacheRead:111000000,cost:164.32,requests:2380,unknownCostRequests:0,
  }));
  const today=daily.at(-1);
  const data={
    today, yesterday:daily.at(-2),totalFacts:15000,perDay:daily.slice(-30),heatmapDays:daily,
    perTool:[{...today,key:'codex',today,yesterday:daily.at(-2)}], perModel:[{...today,key:'codex / 示例模型', rates:{in:8,cached:0.4,out:40}}],
    lastTimestamp:new Date().toISOString(),
  };
  const snapshot={sessions:[],updatedAt:new Date().toISOString(),limits:{codex:{
    observedAt:Date.now(),source:'api',
    primary:{usedPercent:36,windowMinutes:300,resetsAt:Date.now()/1000+7000},
    secondary:{usedPercent:78,windowMinutes:10080,resetsAt:Date.now()/1000+80000},
  }}};
  window.fixture=data;
  window.readCount=0;
  const timeout=window.setTimeout.bind(window);
  window.setTimeout=(fn,ms,...rest)=>{
    if (fn.name === 'onShown') window.midnight={fn,ms};
    return timeout(fn,ms,...rest);
  };
  window.api=new Proxy({
    appEdition:async()=>({coding:true}),calendarView:async()=>({}),usageAggregate:async()=>{window.readCount++;return data;},
    agentsSnapshot:async()=>snapshot,limitsStatus:async()=>({}),islandState:async()=>({bridge:{requests:[]}}),
    onUsageUpdated:fn=>window.emitUsage=fn,limitsRefresh:async()=>({status:{},snapshot:{limits:{}}}),
  },{get:(target,id)=>target[id]||(()=>{})});
}
async function run() {
  await app.whenReady();
  const win=new BrowserWindow({show:false,width:1160,height:820,webPreferences:{backgroundThrottling:false}});
  const wc=win.webContents;
  const evaluate=js=>wc.executeJavaScript(js);
  const source=fs.readFileSync(path.join(base,'workbar.html'),'utf8');
  const tags=source.replace(/<script src="([^"]+)"><\/script>/g, (tag,src) =>
    ['lib/ui.js','tabs/agents.js','tabs/usage.js','../shared/reicon-filled.js','navigation.js','workbar.js'].includes(src) ? tag : ''
  ).replace('<head>', '<head><base href="'+pathToFileURL(base+path.sep).href+'">')
    .replace('<body>','<body><script src="'+pathToFileURL(path.join(temp,'mock.js')).href+'"></script>')
    .replace('</body>','<script src="'+pathToFileURL(path.join(temp,'init.js')).href+'"></script></body>');
  fs.writeFileSync(path.join(temp,'mock.js'),'('+mock.toString()+')()');
  fs.writeFileSync(path.join(temp,'init.js'),"window.switchTab('agents');");
  fs.writeFileSync(path.join(temp,'index.html'),tags);
  const errors=[];
  wc.on('console-message',event=>{ if(event.level==='error') errors.push(event.message); });
  await wc.loadFile(path.join(temp,'index.html'));
  await wait(350);
  const shot=async (name)=>{
    if(!process.env.FEIMO_USAGE_PREVIEW)return;
    for(let i=0;i<5;i++){wc.invalidate();await wc.capturePage();await wait(80);}
    fs.writeFileSync(path.join(process.env.FEIMO_USAGE_PREVIEW,name+'.png'),(await wc.capturePage()).toPNG());
  };
  const query=selector=>'document.querySelector('+JSON.stringify(selector)+')';
  const txt=selector=>evaluate(query(selector)+'.textContent');
  const click=selector=>evaluate(query(selector)+'.click()');
  const fit=async()=>assert.deepEqual(await evaluate('[...document.querySelectorAll("#view-usage,#view-agents,#u-chart,.usage-hero,.usage-hero .stat,.model-row,.usage-section-head,.usage-window,.usage-bar")].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.id||x.className)'),[]);
  await evaluate("document.documentElement.dataset.theme='light'");
  await shot('usage-light');
  assert.deepEqual(errors,[]);
  assert.equal(await evaluate('document.querySelector("#view-agents").firstElementChild.id'),'view-usage');
  assert.ok((await txt('#u-limits')).includes('剩余 64%'));
  assert.equal(await txt('#u-today-total'),'3.54 亿');
  assert.equal(await txt('#u-yesterday-exact'),'273,867,000');
  assert.ok((await txt('#u-models')).includes('缓存 $0.4'));
  assert.match(await txt('#u-tools'), /昨日 2.74 亿/);
  assert.ok(await evaluate('Math.abs(window.midnight.ms - (new Date().setHours(24,0,0,0) - Date.now())) < 30000'));
  const reads=await evaluate('window.readCount');
  await evaluate('window.midnight.fn()');
  assert.equal(await evaluate('window.readCount'),reads+1);
  await evaluate("Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.emitUsage({totalFacts:0});window.midnight.fn()");
  assert.equal(await evaluate('window.readCount'),reads+1);
  assert.equal(await txt('#u-today-total'),'3.54 亿');
  await evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))");
  assert.equal(await evaluate('window.readCount'),reads+2);
  await fit();
  await click('.usage-bar:nth-child(6)');
  assert.match(await txt('#u-chart-detail'),/合计 273,867,000 .*其中缓存 111,000,000/);
  await click('.usage-range button:last-child');
  assert.equal(await evaluate('document.querySelectorAll(".usage-day:not(:disabled)").length'),365);
  await evaluate('window.emitUsage({...fixture,today:{...fixture.today,unknownCostRequests:1}})');
  assert.match(await txt('#u-cost-note'),/部分估算/);
  assert.match(await txt('#u-chart-detail'),/273,867,000/);
  await evaluate('window.emitUsage({...fixture,today:{...fixture.today,unknownCostRequests:2380}})');
  assert.equal(await txt('#u-today-cost'),'未定价');
  await click('#u-sessions');
  assert.equal(await evaluate('document.activeElement.className'),'agent-section-title');
  assert.ok(await evaluate('document.querySelector("#view-agents").scrollTop>0'));
  await evaluate("window.switchTab('usage');document.documentElement.dataset.theme='dark'");
  win.setContentSize(390,810);
  await wait(260);
  await shot('usage-narrow-dark');
  await fit();
  await evaluate('document.querySelector("#u-models").scrollIntoView()');
  await wait(130);
  await shot('usage-models');
  await click('#u-refresh-limits');
  assert.match(await txt('#u-limits'),/暂无额度记录/);
  await evaluate('window.emitUsage({totalFacts:0,perDay:[]})');
  assert.equal(await txt('#u-today-total'),'—');
  assert.deepEqual(errors,[]);
  console.log('PASS · Agent usage UI · desktop, narrow, keyboard, selection, empty, pricing');
}
run().then(()=>app.exit(0),error=>{console.error(error);app.exit(1);});
