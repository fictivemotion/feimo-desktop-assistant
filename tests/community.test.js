'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {credentialsToClear}=require('../lib/connection-secrets');
const {normalize}=require('../lib/desktop-hub');
const {validatePetVoice,presets}=require('../lib/voice/qwen-speech');
test('a clean profile starts with tools only, without pinned paths, positions or group membership',()=>{
 const d=normalize({});
 assert.deepEqual([d.pins,d.folders,d.hiddenApps],[[],[],[]]);
 assert.equal(d.monitor,null);
 assert.deepEqual(d.order,['home','library','files','notes','capture','focus','talk','icons']);
 assert.equal(require('../lib/voice/config').validateConfig({backend:'local'}).polish,false);
});
test('saved keys cannot travel across model origins or speech providers',()=>{
 assert.deepEqual(credentialsToClear('llm',{baseUrl:'https://a.example/v1'},{baseUrl:'https://b.example'}),['llmApiKey']);
 assert.deepEqual(credentialsToClear('llm',{baseUrl:'https://a.example/v1'},{baseUrl:'https://a.example/v2'}),[]);
 assert.deepEqual(credentialsToClear('voice',{backend:'cloud'},{backend:'qwen'}),['voiceAsrApiKey']);
 assert.deepEqual(credentialsToClear('capture',{url:'https://a.example'},{url:'https://b.example'}),['captureApiKey']);
});
test('speech settings accept system voices and validated vendor endpoints only',()=>{
 assert.deepEqual(validatePetVoice({}),{});
 for(const p of presets){
  const config={provider:p.id,voice:p.voice,baseUrl:p.baseUrl};
  assert.deepEqual(validatePetVoice(config),config);
  assert.throws(()=>validatePetVoice({...config,baseUrl:'https://example.org'}));
 }
});
