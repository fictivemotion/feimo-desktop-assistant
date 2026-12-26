'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs');
const path=require('node:path');
const {WebSocketServer}=require('ws');
const {JSDOM}=require('jsdom');
const {QwenAsr}=require('../lib/voice/qwen');
const {DEFAULTS,validateConfig}=require('../lib/voice/config');

const model='qwen-audio-3.1-asr-flash-message';
const config={...DEFAULTS,backend:'qwen',qwenModel:model};
const event=(task_id,event,sentence)=>({header:{event,task_id},payload:sentence?{output:{sentence}}:{}});

test('Qwen Message uses duplex inference, streams interim text and drains final sentences after finish-task',{timeout:5000},async t=>{
  const server=new WebSocketServer({host:'127.0.0.1',port:0});
  await once(server,'listening');
  const qwenUrl='ws://127.0.0.1:'+server.address().port+'/api-ws/v1/inference';
  const texts=[],errors=[];
  const client=new QwenAsr({...config,qwenUrl,language:'zh',hotwords:'示例 | 实例'},'mock-key',text=>texts.push(text),err=>errors.push(err));
  t.after(async()=>{client.close();await new Promise(resolve=>server.close(resolve));});
  const connected=once(server,'connection');
  const starting=client.start();
  const [socket,request]=await connected;
  assert.equal(request.url,'/api-ws/v1/inference');
  assert.equal(request.headers.authorization,'Bearer mock-key');
  assert.equal(request.headers['openai-beta'],undefined);
  const [first,binary]=await once(socket,'message');
  assert.equal(binary,false);
  const {header,payload}=JSON.parse(first);
  const task=header.task_id;
  assert.match(task,/^[0-9a-f-]{36}$/);
  assert.deepEqual(header,{action:'run-task',streaming:'duplex',task_id:task});
  assert.deepEqual(payload,{
    task_group:'audio',task:'asr',function:'recognition',model,input:{},
    parameters:{format:'pcm',sample_rate:16000,vocabulary:{示例:3},language_hints:['zh'],
      vad_model:'near_meeting_16k',intermediate_result_enabled:true,disfluency_removal_enabled:false}
  });
  assert.throws(()=>client.accept(new Float32Array(2)),/尚未就绪/);
  const send=(type,sentence)=>socket.send(JSON.stringify(event(task,type,sentence)));
  send('task-started');
  await starting;
  const pcm=once(socket,'message');
  client.accept(Float32Array.of(-1,0,1));
  const [bytes,isAudio]=await pcm;
  assert.equal(isAudio,true);
  assert.deepEqual([...bytes],[1,128,0,0,255,127]);
  const result=sentence=>send('result-generated',sentence);
  result({sentence_id:1,sentence_begin:true,sentence_end:false,text:''});
  result({sentence_id:1,sentence_end:false,text:'这是示'});
  result({sentence_id:0,heartbeat:true,text:'跳过'});
  result({sentence_id:1,sentence_end:true,text:'这是示例。'});
  result({sentence_id:1,sentence_end:false,text:'过时的中间结果'});
  const finishCommand=once(socket,'message');
  const completion=client.finish();
  const [last,binaryFinish]=await finishCommand;
  assert.equal(binaryFinish,false);
  assert.deepEqual(JSON.parse(last),{header:{action:'finish-task',streaming:'duplex',task_id:task},payload:{input:{}}});
  result({sentence_id:2,sentence_end:false,text:'再确'});
  result({sentence_id:2,sentence_end:true,text:'再确认。'});
  send('task-finished');
  assert.equal(await completion,'这是示例。再确认。');
  assert.deepEqual(texts,['这是示','这是示例。','这是示例。再确','这是示例。再确认。']);
  assert.deepEqual(errors,[]);
});

test('Message ignores unrelated tasks and reports provider duration rejections without a local cutoff',async()=>{
  const errors=[];
  const client=new QwenAsr({...config,hotwords:''},'fixture',()=>{},error=>errors.push(error));
  assert.equal(client.runTask().payload.parameters.language_hints,undefined);
  assert.equal(client.runTask().payload.parameters.vocabulary,undefined);
  for(const name of ['task-started','result-generated','task-finished','task-failed']){
    client.message(event('unrelated',name,{sentence_id:1,text:'无关任务'}));
  }
  assert.equal(!!client.started,false);
  assert.equal(client.text(),'');
  assert.equal(client.closed,false);
  assert.equal(client.finished,false);
  client.message(event(client.task,'task-started'));
  client.message({header:{task_id:client.task,event:'task-failed',error_code:'InvalidParameter',error_message:'audio duration exceeded'}});
  await assert.rejects(client.final.promise,/语音过长.*连续听写/);
  assert.equal(errors.length,1);
  client.close();
});

test('Qwen Streaming stays the default and Message handles a reused Realtime endpoint without editing settings',()=>{
  const realtimeUrl='wss://example.invalid/api-ws/v1/realtime?model=old&scope=demo';
  const input=validateConfig({...config,qwenUrl:realtimeUrl});
  const message=new QwenAsr(input);
  assert.equal(message.endpoint(),'wss://example.invalid/api-ws/v1/inference?scope=demo');
  assert.equal(input.qwenUrl,realtimeUrl);
  const streaming=new QwenAsr(validateConfig({backend:'qwen'}));
  assert.equal(streaming.runTask().payload.model,'qwen-audio-3.1-asr-flash-streaming');
  assert.equal(streaming.runTask().payload.parameters.intermediate_result_enabled,undefined);
  assert.equal(streaming.runTask().payload.parameters.disfluency_removal_enabled,undefined);
});

test('Voice settings offer Message directly and retain prior user-defined models',async t=>{
  const dom=new JSDOM('<div id="view-voice"></div>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const {window}=dom;
  let saved={...config,qwenModel:'custom-deployment'};
  const noop=()=>{};
  window.TABS={};
  window.UI={toast:noop};
  window.api={
    onVoiceChanged:noop,onVoiceConfigChanged:noop,voiceState:async()=>({}),
    hasSecret:async()=>false,voiceConfig:async()=>saved,voiceSave:async c=>(saved={...c})
  };
  window.eval(fs.readFileSync(path.join(__dirname,'../renderer/workbar/tabs/voice.js'),'utf8'));
  await window.TABS.voice.onShown();
  const get=id=>window.document.getElementById(id);
  const select=get('v-qwen-models');
  assert.equal(select.value,'');
  assert.equal(get('v-qwen-custom').hidden,false);
  assert.equal(get('v-qwenModel').value,'custom-deployment');
  await get('v-save').onclick();
  assert.equal(saved.qwenModel,'custom-deployment');
  for(const id of [model,DEFAULTS.qwenModel,'qwen-audio-3.0-asr-flash-streaming','qwen3-asr-flash-realtime-2026-02-10']){
    select.value=id;
    select.dispatchEvent(new window.Event('change'));
    assert.equal(get('v-qwen-custom').hidden,true);
    if(id===model)assert.match(get('v-qwen-hint').textContent,/短句/);
    await get('v-save').onclick();
    assert.equal(saved.qwenModel,id);
    assert.equal(select.value,id);
  }
});
