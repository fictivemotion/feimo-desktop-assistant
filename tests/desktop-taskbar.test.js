'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {TaskbarGuard}=require('../lib/desktop-taskbar');

function create(){
  const calls=[];
  const guard=new TaskbarGuard(path.resolve('desktop/FeimoDesktop.dll'),(file,args,options)=>{
    assert.equal(file,path.resolve('desktop/FeimoTray.exe'));
    assert.deepEqual(args,[]);
    assert.equal(options.shell,false);
    assert.equal(options.windowsHide,true);
    // Without this a Windows parent crash kills the restorer prematurely.
    assert.equal(options.detached,true);
    const child=new EventEmitter();
    child.stdin=new PassThrough();
    child.stdout=new PassThrough();
    calls.push(child);
    return child;
  });
  return {guard,calls};
}

test('Taskbar lease persists through repeats and waits for release before changing displays',()=>{
  const {guard,calls}=create();
  guard.update(400,300);
  guard.update(400,300);
  assert.equal(calls.length,1);
  assert.equal(calls[0].stdin.read().toString(),'edge\t'+process.pid+'\t400\t300\n');
  guard.update(-600,320);
  guard.update(-740,320);
  assert.equal(calls.length,1);
  assert.ok(calls[0].stdin.writableEnded);
  calls[0].emit('close',0);
  assert.equal(calls.length,2);
  assert.equal(calls[1].stdin.read().toString(),'edge\t'+process.pid+'\t-740\t320\n');
  guard.stop();
  assert.ok(calls[1].stdin.writableEnded);
  calls[1].emit('close',0);
  assert.equal(calls.length,2);
  assert.ok(!guard.timer);
});

test('Closing the Dock cancels any queued restart or monitor handover',()=>{
  const {guard,calls}=create();
  guard.update(0,0);
  guard.update(1,1);
  guard.stop();
  calls[0].emit('close',0);
  assert.equal(calls.length,1);
  guard.update(1,1);
  calls[1].emit('error',new Error('missing helper'));
  calls[1].emit('close',1);
  assert.equal(guard.failures,1);
  guard.stop();
  assert.equal(guard.failures,0);
  assert.equal(calls.length,2);
});

test('Repeated launch errors cannot create an unbounded helper restart loop',()=>{
  let failed=0;
  const guard=new TaskbarGuard(path.resolve('desktop/FeimoDesktop.dll'),()=>{failed++;throw Error();});
  guard.update(100,200);
  for(let i=0;i<3;++i){
    clearTimeout(guard.timer);
    guard.start();
  }
  assert.equal(guard.failures,3);
  assert.equal(failed,4);
  guard.stop();
});
