'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {DesktopNotifications,notificationItem,notificationSnapshot}=require('../lib/desktop-notifications');

const qq={id:14,at:61000,app:'QQ',source:'Tencent.QQNT',lines:['示例好友','合成的通知正文']};
const wechat={id:5,at:70000,app:'微信',source:'Weixin',lines:['测试群','示例成员：周五再看']};
function fixture(t,initial={}){
  const emitted=[],toasts=[],processes=[],writes=[];
  let saved=initial;
  const bridge=new DesktopNotifications({
    settings:{
      get:key=>{assert.equal(key,'notificationListener');return saved;},
      set(key,value){assert.equal(key,'notificationListener');saved=value;writes.push(value);},
    },
    onNew:data=>toasts.push(data),changed:state=>emitted.push(state),
    launch(file,args,opts){
      assert.match(file,/FeimoNotifications\.exe$/);
      assert.deepEqual(args,[]);
      assert.equal(opts.shell,false);
      assert.equal(opts.windowsHide,true);
      assert.deepEqual(opts.stdio,['pipe','pipe','ignore']);
      const child=Object.assign(new EventEmitter(),{
        stdin:new PassThrough(),stdout:new PassThrough(),commands:'',killed:false,
        kill(){this.killed=true;},
        send(packet){
          const encoded=Buffer.from(JSON.stringify(packet)+'\n');
          const split=encoded.findIndex(x=>x>127)+1;
          this.stdout.write(encoded.subarray(0,split));
          this.stdout.write(encoded.subarray(split));
        },
        snapshot(items){this.send({status:'allowed',items});},
      });
      child.stdin.on('data',chunk=>child.commands+=String(chunk));
      processes.push(child);
      return child;
    }
  });
  t.after(()=>bridge.stop());
  return {bridge,processes,emitted,toasts,writes};
}
test('Windows notifications default to off and no helper runs without explicit opt-in',t=>{
  for(const initial of [null,{},true,{enabled:true},{enabled:1,consent:1}]){
    const {bridge,processes}=fixture(t,initial);
    bridge.start();bridge.suspend(true);bridge.suspend(false);
    assert.deepEqual(bridge.state(),{enabled:false,status:'off',items:[]});
    assert.equal(processes.length,0);
  }
});
test('Explicit authorization shows only current messages and stores no message data',async t=>{
  const {bridge,processes,toasts,writes}=fixture(t);
  bridge.start();
  const granted=bridge.enable();
  assert.equal(bridge.state().status,'requesting');
  assert.equal(processes.length,1);
  const [proc]=processes;
  assert.equal(proc.commands,'A');
  assert.deepEqual(writes,[]);
  proc.snapshot([qq]);
  const state=await granted;
  assert.deepEqual(state.items[0],{id:'windows:14',at:61000,app:'QQ',kind:'qq',title:'示例好友',body:'合成的通知正文'});
  assert.equal(state.enabled,true);
  assert.deepEqual(toasts,[]);
  state.items[0].title='修改副本';
  assert.equal(bridge.state().items[0].title,qq.lines[0]);
  proc.snapshot([qq,wechat]);
  assert.equal(toasts.length,1);
  assert.equal(toasts[0].kind,'wechat');
  assert.equal(toasts[0].title,'测试群');
  assert.equal(toasts[0].body,'示例成员：周五再看');
  proc.snapshot([wechat,qq]);
  proc.snapshot([wechat]);
  assert.equal(toasts.length,1);
  assert.equal((await bridge.enable()).items.length,1);
  assert.equal(processes.length,1);
  proc.snapshot([]);
  assert.equal(bridge.state().items.length,0);
  assert.deepEqual(writes,[{enabled:true,consent:1}]);
  bridge.disable();
  assert.equal(proc.killed,true);
  assert.deepEqual(writes.at(-1),{enabled:false});
  assert.equal(bridge.state().enabled,false);
});
test('Locking clears data, unlocking only rechecks access and revocation stops the helper',t=>{
  const {bridge,processes,toasts,writes}=fixture(t,{enabled:true,consent:1});
  bridge.start();bridge.start();
  const [first]=processes;
  assert.equal(first.commands,'S');
  first.snapshot([qq]);
  bridge.suspend(true);
  assert.ok(first.killed);
  assert.deepEqual(bridge.state().items,[]);
  bridge.suspend(false);
  assert.equal(processes.length,2);
  const second=processes[1];
  assert.equal(second.commands,'S');
  first.emit('close');
  second.snapshot([wechat]);
  assert.equal(bridge.state().status,'allowed');
  assert.deepEqual(toasts,[]);
  second.send({status:'denied'});
  assert.ok(second.killed);
  assert.deepEqual(bridge.state(),{enabled:false,status:'denied',items:[]});
  assert.deepEqual(writes,[{enabled:false}]);
  bridge.suspend(true);bridge.suspend(false);
  assert.equal(processes.length,2);
});
test('Declined, dismissed, unsupported and failed requests never silently grant access',async t=>{
  for(const status of ['denied','unspecified','unavailable','identity']){
    const {bridge,processes,writes}=fixture(t);
    const request=bridge.enable();
    processes[0].send({status});
    assert.deepEqual(await request,{enabled:false,status,items:[]});
    assert.equal(processes[0].killed,true);
    assert.deepEqual(writes,[]);
  }
  const {bridge,processes}=fixture(t);
  const request=bridge.enable();
  processes[0].stdout.write('not json\n');
  assert.equal((await request).status,'unavailable');
  assert.ok(processes[0].killed);
});
test('A pending request is cancelled on disable and stale child events cannot restore the feed',async t=>{
  const {bridge,processes,toasts}=fixture(t);
  const pending=bridge.enable();
  bridge.disable();
  assert.equal((await pending).status,'off');
  const again=bridge.enable();
  processes[0].stdout.emit('data',JSON.stringify({status:'allowed',items:[wechat]})+'\n');
  processes[0].emit('close');
  processes[1].snapshot([]);
  assert.equal((await again).status,'allowed');
  assert.deepEqual(bridge.state().items,[]);
  assert.deepEqual(toasts,[]);
  bridge.stop();
  assert.ok(processes[1].killed);
  assert.equal((await bridge.enable()).status,'off');
});
test('Toast parsing does not invent a sender, mirror Feimo, or relabel other applications from message text',()=>{
  const hidden=notificationItem({...qq,lines:['你收到了一条消息']});
  assert.equal(hidden.title,'QQ');
  assert.equal(hidden.body,'你收到了一条消息');
  const other=notificationItem({...qq,source:'',app:'示例邮件',lines:['微信','带有\n换行的\u202e标题']});
  assert.equal(other.kind,'other');
  assert.equal(other.body,'带有 换行的 标题');
  for(const app of ['斐墨','斐墨助手开源版','FeiMo助手','FeiMo助手开源版','FeiMo助手（开源版）'])
    assert.equal(notificationItem({...qq,app}),null,app);
  assert.equal(notificationItem({...qq,id:null}),null);
  assert.equal(notificationItem({...qq,lines:['']}),null);
  assert.deepEqual(notificationSnapshot([qq,wechat,qq]).map(item=>item.id),['windows:5','windows:14']);
});
