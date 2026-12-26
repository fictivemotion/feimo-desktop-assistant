'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {DesktopTray}=require('../lib/desktop-tray');

function fixture(t,responses){
  const calls=[],images=[],helpers=[];
  const tray=new DesktopTray({
    electron:{nativeImage:{createFromBuffer(data){
      images.push({width:data.readUInt32BE(16),height:data.readUInt32BE(20)});
      return {isEmpty:()=>false,resize:({width})=>({toDataURL:()=>'resized-'+width})};
    },createFromBitmap(data,options){
      images.push({bytes:data.length,...options});
      return {toDataURL:()=> 'data:image/png;base64,ZmFrZQ=='};
    }}},
    launch(executable,args,options){
      assert.match(executable,/FeimoTray\.exe$/);
      assert.deepEqual(args,[]);
      assert.deepEqual(options,{stdio:['pipe','pipe','ignore'],windowsHide:true,shell:false});
      const child=Object.assign(new EventEmitter(),{
        stdin:new PassThrough(),stdout:new PassThrough(),kill(){child.killed=true;},
      });
      helpers.push(child);
      child.stdin.on('data',chunk=>calls.push(String(chunk)));
      child.stdin.on('finish',()=>{
        const reply=responses.shift();
        if(reply===null)return;
        const bytes=Buffer.from(reply);
        const at=bytes.findIndex(ch=>ch>=0x80)+1;
        child.stdout.write(bytes.subarray(0,at));
        child.stdout.write(bytes.subarray(at));
        child.emit('close',0);
      });
      return child;
    }
  });
  t.after(()=>tray.stop());
  return {tray,calls,images,helpers};
}
const list='item\tV100-2-3\t音乐播放器\t8,8,'+'112233ff'.repeat(64)+'\n'+
  'item\tH100-2-4\t测试应用\t\nready\tok\n';
test('Tray lists real-time visible and overflow rows without exposing native IDs to the renderer',async t=>{
  const {tray,calls,images}=fixture(t,[list,'ok\n','ok\n']);
  assert.deepEqual(calls,[]);
  const {items,message}=await tray.list();
  assert.equal(message,'');
  assert.equal(items.length,2);
  assert.deepEqual(items.map(row=>[row.label,row.hidden]),[['音乐播放器',false],['测试应用',true]]);
  assert.deepEqual(images,[{bytes:256,width:8,height:8}]);
  assert.match(items[0].icon,/^data:image\/png/);
  assert.equal(items[1].icon,'');
  assert.ok(items.every(row=>row.id.startsWith('tray:')));
  assert.doesNotMatch(JSON.stringify(items),/V100|H100/);
  await tray.invoke(items[1].id,'context');
  await tray.invoke(items[0].id,'open');
  assert.deepEqual(calls,['list\n','context\tH100-2-4\n','open\tV100-2-3\n']);
});
test('Only current opaque IDs and supported actions are dispatched; stale replies never fall back to a guessed click',async t=>{
  const {tray,calls}=fixture(t,[list,list,'error\tstale\n']);
  const first=await tray.list();
  await assert.rejects(tray.invoke('H100-2-4','context'));
  await assert.rejects(tray.invoke(first.items[0].id,'context\nopen'));
  const next=await tray.list();
  await assert.rejects(tray.invoke(first.items[0].id,'open'));
  await assert.rejects(tray.invoke(next.items[0].id,'context'),/变化/);
  assert.deepEqual(calls,['list\n','list\n','context\tV100-2-3\n']);
});
test('Tray hides invalid pixels, unknown rows and duplicate shell tokens, reporting a missing overflow surface',async t=>{
  const {tray,images}=fixture(t,[
    'item\tH100-5-7\t\t999,999,ff\nitem\tH100-5-7\t重复\t\nitem\tinvalid\t未核实\t\nready\tpartial\n',
    'item\tV100-9\t未完成\t\n','error\tunavailable\n',
  ]);
  const result=await tray.list();
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].label,'托盘图标 1');
  assert.match(result.message,/隐藏区域/);
  assert.deepEqual(images,[]);
  const malformed=await tray.list();
  assert.deepEqual(malformed.items,[]);
  await assert.rejects(tray.invoke(result.items[0].id,'open'));
  const unavailable=await tray.list();
  assert.equal(unavailable.items.length,0);
  assert.match(unavailable.message,/通知区域/);
});
test('Closing the tray service cancels a pending helper and revokes all handles',async t=>{
  const {tray,helpers}=fixture(t,[list,null]);
  const {items}=await tray.list();
  const pending=tray.invoke(items[0].id,'context');
  await new Promise(resolve=>setImmediate(resolve));
  tray.stop();
  await assert.rejects(pending,/关闭/);
  assert.equal(helpers[1].killed,true);
  await assert.rejects(tray.list(),/关闭/);
});
test('Validated PNG fallback is capped before decoding and large icons are reduced once',async t=>{
  const valid='89504e470d0a1a0a0000000d494844520000010000000100';
  const invalid='89504e470d0a1a0a0000000d494844520010000000000100';
  const {tray,images}=fixture(t,['item\tV8-10\t示例一\tpng,'+valid+'\nitem\tV8-11\t示例二\tpng,'+invalid+'\nready\tok\n']);
  const {items}=await tray.list();
  assert.deepEqual(images,[{width:256,height:256}]);
  assert.equal(items[0].icon,'resized-48');
  assert.equal(items[1].icon,'');
});
test('Collapsed overflow keeps a verified icon only for the same live button and caption',async t=>{
  const row=(key,name,icon='')=>'item\t'+key+'\t'+name+'\t'+icon+'\nready\tok\n';
  const live='H103-91';
  const pixels='8,8,'+'112233ff'.repeat(64);
  const {tray,calls,images}=fixture(t,[
    row(live,'演示',pixels),row(live,'演示'),row(live,'另一项'),
    row(live,'演示',pixels),row('H103-72','演示'),
    row(live,'演示',pixels),'ready\tok\n',row(live,'演示'),
    row(live,'演示',pixels),'error\tunavailable\n',row(live,'演示'),
  ]);
  const entry=async()=> (await tray.list()).items[0];
  const first=await entry(),second=await entry();
  assert.match(first.icon,/^data:image\/png/);
  assert.equal(second.icon,first.icon);
  assert.notEqual(first.id,second.id);
  assert.equal(images.length,1);
  assert.equal((await entry()).icon,'');
  await entry();
  assert.equal((await entry()).icon,'');
  await entry();
  assert.equal(await entry(),undefined);
  assert.equal((await entry()).icon,'');
  await entry();
  assert.equal(await entry(),undefined);
  assert.equal((await entry()).icon,'');
  assert.deepEqual(calls,Array(11).fill('list\n'));
});
test('Live Shell registrations have opaque IDs before first use, deduplicate and expire with the list',async t=>{
  const key='R92133744281073904-515-443820-77';
  const {tray,calls}=fixture(t,[
    'item\t'+key+'\t测试图标\t\nitem\t'+key+'\tduplicate\t\nitem\tR1-2\tbad\t\nready\tok\n',
    'ok\n','ready\tok\n',
  ]);
  const {items}=await tray.list();
  assert.equal(items.length,1);
  assert.equal(items[0].hidden,true);
  assert.equal(items[0].label,'测试图标');
  assert.ok(!JSON.stringify(items).includes(key));
  await tray.invoke(items[0].id,'context',{left:500,right:750,y:423});
  assert.equal(calls[1],'context\t'+key+'\t500\t750\t423\n');
  await tray.list();
  await assert.rejects(tray.invoke(items[0].id,'open'));
  assert.equal(calls.length,3);
});
test('Tray discovery cannot invoke an overflow toggle or synthesize system input',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const source=fs.readFileSync(path.join(__dirname,'../native/desktop/tray/tray.cpp'),'utf8');
  assert.doesNotMatch(source,/\b(?:Flyout|SetForegroundWindow|SendInput|SetCursorPos|ShowWindow|Sleep)\b/);
  assert.equal(source.match(/\binvoke\(/g)?.length,2);
  assert.match(source,/invoke\(chosen->button,context\)/);
});
test('Context placement is tied to the clicked row, including negative multi-display coordinates',async t=>{
  const {contextAnchor}=require('../lib/desktop-tray');
  const screen={dipToScreenPoint:({x,y})=>({x:Math.round(x*1.5),y:Math.round(y*1.5)})};
  const bounds={x:-860,y:-120,width:296,height:540};
  const anchor=contextAnchor(screen,bounds,44);
  assert.deepEqual(anchor,{left:-1278,right:-858,y:-114});
  assert.equal(contextAnchor(screen,bounds,90000).y,629);
  const {tray,calls}=fixture(t,[list,'shown\nok\n','ok\n']);
  const {items}=await tray.list();
  await tray.invoke(items[1].id,'context',anchor);
  await tray.invoke(items[1].id,'open',anchor);
  await assert.rejects(tray.invoke(items[1].id,'context',{...anchor,y:'0\nopen'}));
  assert.deepEqual(calls,['list\n','context\tH100-2-4\t-1278\t-858\t-114\n','open\tH100-2-4\n']);
});
test('WeChat fallback requests a private verified lookup and leaves tray panel IDs intact',async t=>{
  const {tray,calls}=fixture(t,[list,'error\tunavailable\n','ok\n','ok\n']);
  const {items}=await tray.list();
  await assert.rejects(tray.openWeChat(),/通知区域/);
  assert.equal(await tray.openWeChat(),true);
  await tray.invoke(items[1].id,'open');
  assert.deepEqual(calls,['list\n','wechat\n','wechat\n','open\tH100-2-4\n']);
});
