'use strict';
window.createDockChat=({api,el,icon,button,command,history})=>{
  const avatar=el('picture','chat-avatar');
  const still=el('source');
  still.media='(prefers-reduced-motion: reduce)';
  still.srcset='../../assets/icons/feimo-orb.png';
  const orb=el('img');
  orb.src='../../assets/icons/feimo-orb.webp';
  orb.alt='';orb.draggable=false;
  avatar.append(still,orb);

  const log=el('section','chat-log');
  log.setAttribute('aria-label','快捷对话记录');
  log.setAttribute('role','log');
  const form=el('form','chat-input');
  const input=el('textarea');
  input.rows=1;
  input.maxLength=8000;
  input.autocomplete='off';
  input.placeholder='问问 FeiMo助手…';
  input.setAttribute('aria-label','发消息给 FeiMo助手');
  input.title='Enter 发送 · Shift + Enter 换行';
  const submit=el('button','chat-send');
  submit.type='submit';
  submit.setAttribute('aria-label','发送');
  submit.title='发送 · Enter';
  submit.append(icon('Send',16));
  const stop=button('停止回答',cancel,'chat-stop',false);
  stop.title='停止回答';
  stop.append(icon('Stop',14));
  stop.hidden=true;
  const remaining=el('span','chat-limit');
  const inputActions=el('div','chat-actions');
  inputActions.append(remaining,submit,stop);
  form.append(input,inputActions);
  const status=document.getElementById('count');
  status.setAttribute('role','status');
  let pending,markdown,lastContinue;
  function inputState(){
    submit.disabled=!!pending||!input.value.trim();
    remaining.textContent=input.value.length>=7500?String(8000-input.value.length):'';
    input.placeholder=log.childElementCount?'继续提问…':'问问 FeiMo助手…';
  }
  function atEnd(){
    return log.scrollHeight-log.clientHeight-log.scrollTop<24;
  }
  function scrollToEnd(){log.scrollTop=log.scrollHeight;}
  function focus(){
    input.focus({preventScroll:true});
    scrollToEnd();
  }

  // Other Dock panels never load the markdown dependencies. During generation
  // only append text nodes, then sanitize and format the final answer once.
  function loadMarkdown(){
    if(!markdown){
      const load=src=>new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=src;script.onload=resolve;script.onerror=reject;document.head.append(script);
      });
      markdown=Promise.all([
        load('../../node_modules/marked/lib/marked.umd.js'),
        load('../../node_modules/dompurify/dist/purify.min.js'),
        load('../shared/markdown.js'),
      ]).then(()=>window.SafeMarkdown).catch(()=>null);
    }
    return markdown;
  }
  async function format(body,text){
    const parser=await loadMarkdown();
    if(!parser||!body.isConnected)return;
    try{
      const rich=parser.render(text);
      // Links in generated text cannot navigate this isolated utility window.
      for(const link of rich.querySelectorAll('a'))link.replaceWith(link.textContent||link.getAttribute('href')||'');
      for(const node of rich.querySelectorAll('[class]'))node.removeAttribute('class');
      const follow=atEnd();
      body.replaceChildren(rich);
      if(follow)scrollToEnd();
    }catch{/* Retain the original text if the optional renderer cannot parse it. */}
  }
  function message(role,text){
    const row=el('article','chat-message '+role);
    row.setAttribute('aria-label',role==='user'?'我':'FeiMo助手');
    const body=el('div','chat-body',text);
    row.append(body);
    log.append(row);
    return {row,body};
  }
  function addTools(row,text,again){
    const tools=el('div','chat-tools');
    if(text){
      const copy=button('复制回答',async()=>{
        if(!await command({type:'copyChat',text}))return;
        copy.replaceChildren(icon('CheckCircle',13),'已复制');
        clearTimeout(copy.reset);
        copy.reset=setTimeout(()=>copy.replaceChildren(icon('Copy',13),'复制'),1600);
      },'',false);
      copy.append(icon('Copy',13),'复制');
      tools.append(copy);
    }
    lastContinue?.remove();
    lastContinue=button(again?'重新提问':'继续回答',()=>void ask(again||'继续'),'',false);
    lastContinue.append(icon(again?'ArrowUpRight':'ArrowRight',13),again?'重试':'继续');
    tools.append(lastContinue);
    row.append(tools);
  }
  function complete(answer,text,error){
    if(pending!==answer)return;
    clearTimeout(answer.tick);
    const follow=atEnd();
    pending=null;
    const finalText=error?answer.text:(text||answer.text);
    answer.body.textContent=finalText;
    answer.body.classList.remove('waiting');
    if(finalText)void format(answer.body,finalText);
    if(error)answer.row.append(el('p','chat-error',text||'暂时无法回答，请重试。'));
    if(!finalText&&!error)answer.body.textContent='已停止';
    addTools(answer.row,finalText,error?answer.prompt:null);
    status.textContent='';
    log.setAttribute('aria-busy','false');
    stop.hidden=true;submit.hidden=false;
    inputState();
    if(follow)scrollToEnd();
  }
  async function ask(text){
    const prompt=text.trim();
    if(!prompt||pending)return;
    lastContinue?.remove();
    message('user',prompt);
    const answer=pending={...message('assistant','正在思考'),prompt,text:'',tick:0,stream:null};
    answer.body.classList.add('waiting');
    log.setAttribute('aria-busy','true');
    stop.disabled=false;stop.hidden=false;submit.hidden=true;
    inputState();focus();
    void loadMarkdown();
    const ok=await command({type:'ask',text:prompt});
    if(!ok&&pending===answer){
      const notice=document.getElementById('status');
      complete(answer,notice.textContent,true);
      notice.textContent='';
    }
  }
  async function cancel(){
    if(!pending||stop.disabled)return;
    const answer=pending;
    stop.disabled=true;status.textContent='正在停止…';
    if(!await command({type:'stopChat'})&&pending===answer){
      stop.disabled=false;status.textContent='';
    }
    input.focus({preventScroll:true});
  }
  function flush(answer){
    answer.tick=0;
    if(pending!==answer)return;
    const follow=atEnd();
    if(!answer.stream){
      answer.stream=document.createTextNode('');
      answer.body.classList.remove('waiting');
      answer.body.replaceChildren(answer.stream);
    }
    answer.stream.appendData(answer.text.slice(answer.stream.length));
    if(follow)scrollToEnd();
  }
  api.onChat?.(event=>{
    const answer=pending;
    if(!answer||!event)return;
    const text=typeof event.text==='string'?event.text:'';
    if(event.type==='delta'&&text){
      answer.text+=text;
      if(!answer.tick)answer.tick=setTimeout(()=>flush(answer),32);
    }else if(event.type==='end'||event.type==='error'){
      complete(answer,text,event.type==='error');
    }
  });
  form.onsubmit=event=>{
    event.preventDefault();
    if(pending||!input.value.trim())return;
    const text=input.value;
    input.value='';
    void ask(text);
  };
  input.oninput=inputState;
  input.onkeydown=event=>{
    if(event.key!=='Enter'||event.isComposing||event.keyCode===229||event.shiftKey)return;
    event.preventDefault();
    if(!event.repeat&&!pending)form.requestSubmit();
  };
  for(const item of Array.isArray(history)?history:[]){
    if(!['user','assistant'].includes(item?.role)||typeof item.content!=='string'||!item.content)continue;
    const {row,body}=message(item.role,item.content);
    if(item.role==='assistant'){
      void format(body,item.content);
      addTools(row,item.content);
    }else lastContinue?.remove();
  }
  inputState();
  function music(playing){
    const suffix=playing?'-music':'';
    if(avatar.dataset.mode===suffix)return;
    avatar.dataset.mode=suffix;
    still.srcset='../../assets/icons/feimo-orb'+suffix+'.png';
    orb.src='../../assets/icons/feimo-orb'+suffix+'.webp';
  }
  return {avatar,form,log,focus,music};
};
