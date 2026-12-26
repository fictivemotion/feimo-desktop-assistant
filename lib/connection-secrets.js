'use strict';
// A saved key belongs to the service selected when it was entered.
function origin(value){
  if(!value)return '';
  try{return new URL(value).origin;}catch{return 'invalid';}
}
function credentialsToClear(section,previous={},next={}){
  const keys=[];
  function changed(field,key){
    if(origin(previous?.[field])!==origin(next?.[field]))keys.push(key);
  }
  if(section==='llm')changed('baseUrl','llmApiKey');
  if(section==='capture')changed('url','captureApiKey');
  if(section==='voice'){
    changed('capsUrl','voiceCapsApiKey');
    changed('llmUrl','voiceLlmApiKey');
    changed('asrUrl','voiceAsrApiKey');
    changed('qwenUrl','voiceAsrApiKey');
    if(next.backend!==previous.backend&&[previous.backend,next.backend].some(x=>['qwen','cloud'].includes(x)))keys.push('voiceAsrApiKey');
  }
  return [...new Set(keys)];
}
module.exports={credentialsToClear};
