'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {DesktopStage}=require('../lib/desktop-stage');

function fixture(electron){
  const grants=[],children=[];
  const stage=new DesktopStage({
    electron,executable:'mock.exe',grant:pid=>grants.push(pid),
    launch(file,args,opts){
      const child=Object.assign(new EventEmitter(),{
        pid:700+children.length,file,args,opts,
        stdin:Object.assign(new EventEmitter(),{end(){child.ended=true;}}),
        kill(){child.killed=true;child.emit('close',null);},
      });
      children.push(child);return child;
    },
  });
  return {stage,grants,children};
}
test('negative physical coordinates arrive intact, lifecycle waits for dismissal and no window metadata is collected',async()=>{
  const {stage,grants,children}=fixture();
  let complete=false;
  const done=stage.show({x:-1221.3,y:466.7}).then(()=>complete=true);
  await Promise.resolve();
  assert.equal(complete,false);
  assert.deepEqual(grants,[700]);
  assert.deepEqual(children[0].args,['-1221','467']);
  assert.equal(children[0].opts.windowsHide,true);
  assert.deepEqual(children[0].opts.stdio,['pipe','ignore','ignore']);
  children[0].emit('close',0);
  await done;
  assert.equal(complete,true);
  assert.equal(stage.current,null);
});
test('a second click closes the same instance through its stdin and cannot duplicate the floating stage',async()=>{
  const {stage,children}=fixture();
  const done=stage.show({x:0,y:0});
  assert.equal(stage.show(),done);
  assert.equal(stage.close(),done);
  assert.equal(children.length,1);
  assert.ok(children[0].ended);
  assert.ok(!children[0].killed);
  children[0].emit('close',0);
  await done;
  stage.stop();
  await stage.show();
  assert.equal(children.length,1);
});
test('invalid arguments cannot inject helper options, stop kills pending process and suppresses reopens',async()=>{
  const {stage,children}=fixture();
  const done=stage.show({x:'--other',y:Infinity});
  assert.deepEqual(children[0].args,[]);
  stage.stop();await done;
  assert.ok(children[0].killed);
  await stage.show();assert.equal(children.length,1);
});
test('stage exclusions stay in the active profile, including on retries and fallback launches',async()=>{
  const path=require('node:path');
  const profile=path.resolve('profile 个人版');
  const {stage,children}=fixture({app:{getPath(name){assert.equal(name,'userData');return profile;}}});
  const pref=['--preferences',path.join(profile,'stage-exclusions.txt')];
  const done=stage.show({x:-150,y:563,preferences:'outside'});
  assert.deepEqual(children[0].args,['-150','563',...pref]);
  children[0].emit('close',0xc0000005);
  assert.deepEqual(children[1].args,['-150','563','--flat',...pref]);
  children[1].emit('close',0);await done;
  const fallback=stage.show();
  assert.deepEqual(children[2].args,['--flat',...pref]);
  children[2].emit('close',0);await fallback;
});
test('a native crash retries once in flat mode for this session',async()=>{
  const {stage,children}=fixture();
  const done=stage.show({x:567,y:-99});
  children[0].emit('close',0xc0000005);
  assert.deepEqual(children[1].args,['567','-99','--flat']);
  children[1].emit('close',0xc0000005);
  await assert.rejects(done,/暂不可用/);
  assert.equal(children.length,2);
  const next=stage.show();
  assert.deepEqual(children[2].args,['--flat']);
  children[2].emit('close',0);
  await next;
});
test('launch failures do not leak local paths, retain an instance or retry absent helpers',async()=>{
  const {stage,children}=fixture();
  const done=stage.show();
  children[0].emit('error',Error('private path'));
  children[0].emit('close',-1);
  await assert.rejects(done,/^Error: 台前调度暂不可用，请重试。$/);
  assert.equal(stage.current,null);
  assert.equal(children.length,1);
  const missing=new DesktopStage({launch(){throw Error('private path');}});
  await assert.rejects(missing.show(),/启动失败/);
});
