'use strict';
const api=window.petDialogue;
const bubble=document.getElementById('bubble');
const status=document.getElementById('status');
const line=document.getElementById('line');
const prompt=document.getElementById('prompt');
const quick=document.getElementById('quick');
for(const [id,icon,label] of [
  ['talk','Microphone','对话'],['focus','Timer','专注'],['notes','NoteText','速记'],
  ['clipboard','ClipboardText','剪贴板'],['capture','Image','截图'],['home','Widget','工作台'],
]){
  const button=document.createElement('button');
  button.dataset.action=id;
  button.append(ReiconFilled.create(icon,18),document.createTextNode(label));
  button.onclick=()=>api.action(id);
  quick.append(button);
}
document.addEventListener('keydown',event=>{if(event.key==='Escape')api.dismiss();});
let audio, url;
function stop() {
  audio?.pause();
  audio=null;
  if(url)URL.revokeObjectURL(url);
  url=null;
  window.speechSynthesis?.cancel();
}
document.getElementById('close').onclick=()=>api.dismiss();
window.ReiconFilled?.hydrate?.();
api.onState(state=>{
  if(!state||state.phase==='starting'||state.phase==='game')stop();
  if(!state){bubble.hidden=true;return;}
  bubble.hidden=false;
  if(state.phase==='game'){
    bubble.dataset.game=state.enabled?'on':'off';
    status.replaceChildren(ReiconFilled.create(state.enabled?'CheckCircle':'InfoCircle',16),document.createTextNode(state.text));
    line.textContent=prompt.textContent='';
    quick.hidden=prompt.hidden=true;
    return;
  }
  delete bubble.dataset.game;
  quick.hidden=state.phase!=='tools';
  if(!quick.hidden){
    const button=quick.querySelector('[data-action="focus"]');
    button.lastChild.nodeValue=state.focus==='running'?'暂停':state.focus==='paused'?'继续':'专注';
    button.title=state.focus?'切换专注计时状态':'开始 25 分钟专注';
  }
  status.textContent={
    tools:'FeiMo助手 · 快捷操作',
    starting:'正在准备麦克风…',
    listening:state.handsFree?'正在听你说 · 再按 Alt 发送':'正在听你说 · 松开 Alt 发送',
    thinking:'FeiMo助手在想…',answer:'FeiMo助手',error:'桌宠对话',
  }[state.phase];
  prompt.textContent=state.prompt||'';
  prompt.hidden=!state.prompt;
  const follow=line.scrollHeight-line.scrollTop-line.clientHeight<20;
  line.textContent=state.text||'';
  if(follow)line.scrollTop=line.scrollHeight;
});
api.onAudio(({bytes,text})=>{
  stop();
  if(bytes){
    url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
    audio=new Audio(url);
    void audio.play().catch(()=>{if(text){const utterance=new SpeechSynthesisUtterance(text);utterance.lang='zh-CN';speechSynthesis.speak(utterance);}});
    return;
  }
  if(!text)return;
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.lang='zh-CN';
  speechSynthesis.speak(utterance);
});
new ResizeObserver(()=>{
  if(!bubble.hidden&&!bubble.dataset.game)api.resize(Math.ceil(bubble.getBoundingClientRect().height)+4);
}).observe(bubble);
window.addEventListener('pagehide',stop);
api.ready();
