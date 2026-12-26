'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const {CursorCat}=require('../lib/cursor-cat');
const {cursorReceipts}=require('../lib/cursor-receipts');
const source=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');

async function fixture(t){
  let time=10000;
  t.mock.method(Date,'now',()=>time);
  const calls=[],image={show(){this.win??={};},hide(){this.win=null;},receipt(kind){calls.push(kind);return true;}};
  const settings={get:()=>({enabled:true,skin:'sheep',dot:false}),set(){}};
  const cat=new CursorCat({dir:'.',settings,image});
  cat.start(false);await cat.pending;t.after(()=>cat.stop());
  const sender={mainFrame:{},isFocused:()=>true},event={sender,senderFrame:sender.mainFrame};
  const ipc=new EventEmitter();
  const begin=cursorReceipts(ipc,()=>cat,e=>e.sender===sender);
  return {cat,calls,image,event,ipc,begin,advance:(ms=1)=>time+=ms};
}

test('receipts are single-use and cannot outlive input, a pause, a settings change or the window',async t=>{
  const {cat,calls,image,event,begin,advance}=await fixture(t);
  const first=begin(event,'copy'),second=begin(event,'delete');
  assert.equal(first(),false);assert.equal(second(),true);assert.equal(second(),false);
  const stale=begin(event,'copy');advance(251);assert.equal(stale(),false);
  const moved=begin(event,'copy');image.lastMove=12;assert.equal(moved(),false);
  const defocused=begin(event,'copy');event.sender.isFocused=()=>false;
  assert.equal(defocused(),false);event.sender.isFocused=()=>true;
  const changed=begin(event,'copy');
  await cat.command({action:'set',patch:{zoom:125}});assert.equal(changed(),false);
  const locked=begin(event,'copy');cat.suspend('lock',true);
  assert.equal(begin(event,'delete'),undefined);
  cat.suspend('lock',false);await cat.pending;assert.equal(locked(),false);
  image.avoid={manual:true};assert.equal(begin(event,'copy'),undefined);
  image.avoid=null;image.folded=true;assert.equal(begin(event,'delete'),undefined);
  image.folded=false;const lost=begin(event,'copy');image.win={};assert.equal(lost(),false);
  image.receipt=()=>{throw Error('overlay gone');};
  assert.equal(begin(event,'copy')(),false);
  assert.deepEqual(calls,['delete']);
});

test('only committed, trusted paste/undo from the focused host main frame are forwarded, without content',async t=>{
  const {ipc,event,calls,advance}=await fixture(t);
  const emit=(e,...args)=>ipc.emit('cursorCat:edited',e,...args);
  let input;
  const document={addEventListener(name,fn){assert.equal(name,'input');input=fn;}};
  const electron={contextBridge:{exposeInMainWorld(){}},ipcRenderer:{send(channel,...args){
    assert.equal(channel,'cursorCat:edited');assert.equal(args.length,2);emit(event,...args);
  }}};
  vm.runInNewContext(source('preload/workbar-preload.js'),{document,Date,require:()=>electron});
  const edit={isTrusted:true,inputType:'insertFromPaste',target:{isContentEditable:true}};
  Object.defineProperty(edit,'data',{get(){assert.fail('input data must never be read');}});
  input({...edit,isTrusted:false});input({...edit,defaultPrevented:true});
  input({...edit,inputType:'deleteContentBackward'});
  input({...edit,target:{matches:()=>false}});
  const now=advance(300);
  emit(event,'copy',now);emit(event,'delete',now);emit(event,'paste',now,'extra');
  emit(event,'undo',now+1);emit(event,'undo',now-251);emit({...event,senderFrame:{}},'undo',now);
  emit({...event,sender:{...event.sender}},'paste',now);
  event.sender.isFocused=()=>false;emit(event,'undo',now);event.sender.isFocused=()=>true;
  assert.deepEqual(calls,[]);
  input(edit);emit(event,'paste',now);advance();edit.inputType='historyUndo';input(edit);
  emit(event,'paste',now);
  assert.deepEqual(calls,['paste','undo']);
});

test('actual handlers acknowledge only completed writes and removals, preserving return values',async t=>{
  const {event,begin,calls}=await fixture(t);
  const handlers={},box={data:{notes:[{id:'one'}],clips:[]},
    deleteNote(id){this.data.notes=this.data.notes.filter(n=>n.id!==id);},
    editClip(){return this.data;}};
  const main=source('main.js');
  const context={ipc:{handle:(name,fn)=>handlers[name]=fn},cursorReceipt:begin,requireToolbox:()=>box,
    toolboxChanged(){},clipboard:{writeText:async()=>{throw Error('write failed');}}};
  const block=(start,end)=>main.slice(main.indexOf(start),main.indexOf(end,main.indexOf(start)));
  vm.runInNewContext(block('function editToolboxRows(', "ipc.handle('toolbox:exportNotes'")+
    block("ipc.handle('clipboard:writeText'", "ipc.handle('ocr:recognize'"),context);
  await assert.rejects(handlers['clipboard:writeText'](event,'sample'),/write failed/);
  await assert.rejects(handlers['toolbox:copyClip'](event,'missing'));
  box.data.clips.push({id:'clip',kind:'text',value:'sample'});
  context.writeTextVerified=async()=>{throw Error('verify failed');};
  await assert.rejects(handlers['toolbox:copyClip'](event,'clip'),/verify failed/);
  assert.equal(handlers['toolbox:deleteNote'](event,'missing'),true);
  assert.equal(handlers['toolbox:clipEdit'](event,{id:'x',action:'pin'}),box.data);
  assert.deepEqual(calls,[]);
  context.clipboard.writeText=async()=>{};
  assert.equal(await handlers['clipboard:writeText'](event,'sample'),true);
  context.writeTextVerified=async()=>{};
  assert.equal(await handlers['toolbox:copyClip'](event,'clip'),true);
  assert.equal(handlers['toolbox:deleteNote'](event,'one'),true);
  assert.equal(handlers['toolbox:deleteNote'](event,'one'),true);
  assert.deepEqual(calls,['copy','copy','delete']);
});
