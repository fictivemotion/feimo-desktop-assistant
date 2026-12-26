'use strict';
(()=>{
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 function mount(root,{call,onChanged,filePath,onInteraction=()=>{}}){let disposed=false,current=null,thread=null,models=[],files=[],sending=false,uploading=false,historyOpen=false,historySource='local',cursor=null,reading=0,paintTimer=null;
  const page=el('section',undefined,'qa-page'),top=el('div',undefined,'qa-top'),history=el('aside',undefined,'qa-history'),options=el('div',undefined,'qa-options'),messages=el('div',undefined,'qa-messages'),attachments=el('div',undefined,'qa-attachments'),form=el('form',undefined,'qa-compose'),input=el('textarea'),tools=el('div',undefined,'qa-compose-tools'),status=el('p',undefined,'qa-status');
  page.setAttribute('aria-label','问答');messages.setAttribute('role','log');messages.setAttribute('aria-label','对话消息');history.hidden=true;status.setAttribute('role','status');input.placeholder='和 FeiMo助手聊聊…';input.title='拖入文件，或按 Ctrl+V 粘贴图片和文件';input.setAttribute('aria-label','问答消息');input.maxLength=40000;input.rows=3;
  const run=async fn=>{try{status.textContent='';return await fn();}catch(e){status.textContent=e.message||String(e);}finally{onInteraction();}};
  const button=(text,fn,cls='dw-button')=>{const b=el('button',text,cls);b.type='button';b.onclick=()=>run(fn);return b;};
  const model=el('select'),effort=el('select'),thinking=el('input'),thinkingLabel=el('label',undefined,'qa-thinking');model.setAttribute('aria-label','问答模型');effort.setAttribute('aria-label','思考强度');thinking.type='checkbox';thinkingLabel.append(thinking,el('span','思考模式'));model.append(new Option('正在检测模型…',''));options.append(model,thinkingLabel,effort);
  function mode(){const selected=models.find(m=>m.id===model.value),isCodex=model.value.startsWith('codex:');thinkingLabel.hidden=isCodex;effort.hidden=!isCodex;const previous=effort.value;effort.replaceChildren();for(const value of selected?.efforts||[])effort.append(new Option(({none:'关闭思考',low:'低',medium:'中',high:'高',xhigh:'更高',max:'最高',ultra:'极高'})[value]||value,value));effort.value=selected?.efforts?.includes(previous)?previous:selected?.defaultEffort||'medium';}
  model.onchange=()=>{mode();if(thread)thread.model=model.value;};
  const historyButton=button('历史',async()=>{historyOpen=!historyOpen;history.hidden=!historyOpen;if(historyOpen)await loadHistory();}),newButton=button('新对话',()=>{if(sending){status.textContent='请先停止当前回复';return;}current=null;thread=null;messages.replaceChildren(empty());input.value='';files=[];paintFiles();history.hidden=true;historyOpen=false;input.focus();}),refresh=button('刷新模型',()=>loadModels(true));top.append(historyButton,newButton,refresh);
  const source=el('div',undefined,'qa-history-source'),historyList=el('div',undefined,'qa-history-list'),historyTitle=el('strong','历史对话');source.append(historyTitle,button('本机问答',async()=>{historySource='local';cursor=null;await loadHistory();}),button('导入 Codex',async()=>{historySource='codex';cursor=null;await loadHistory();}));history.append(source,historyList);
  function empty(){const box=el('div',undefined,'qa-empty');box.append(el('strong','有什么想问 FeiMo助手的？'),el('p','支持图片、PDF、Word 和文本附件。'));return box;}
  function paintFiles(){attachments.replaceChildren();for(const f of files){const chip=el('div',undefined,'qa-attachment');if(f.thumbnail){const img=el('img');img.src=f.thumbnail;img.alt=f.name;chip.append(img);}const label=el('span',f.name);label.title=f.description;const remove=button('×',()=>{files=files.filter(v=>v.id!==f.id);paintFiles();});remove.setAttribute('aria-label','移除附件 '+f.name);chip.append(label,remove);attachments.append(chip);}attachments.hidden=!files.length;}
  async function addFiles(incoming){if(uploading||sending)return;if(files.length+incoming.length>6)throw Error('每条消息最多 6 个附件');uploading=true;input.disabled=true;submit.disabled=true;status.textContent='正在读取附件…';try{const rows=[];for(const file of incoming){if(file.size>20*1024*1024)throw Error('单个附件最大 20 MB');const native=filePath(file);if(native)rows.push({path:native});else{const data=new Uint8Array(await file.arrayBuffer());let text='';for(let i=0;i<data.length;i+=32768)text+=String.fromCharCode(...data.subarray(i,i+32768));rows.push({name:file.name||'粘贴图片.png',data:btoa(text)});}}const added=await call('qaAttach',rows);if(disposed)return;files.push(...added);paintFiles();status.textContent='附件已添加，发送后参与对话';}finally{uploading=false;input.disabled=false;submit.disabled=false;}}
  const picker=el('input');picker.type='file';picker.multiple=true;picker.hidden=true;picker.accept='.txt,.md,.csv,.json,.pdf,.docx,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tiff,.js,.ts,.py,.html,.xml,.yaml,.yml,.log,.c,.cpp,.css,.tex';picker.onchange=()=>{void run(()=>addFiles([...picker.files]));picker.value='';};const add=button('添加附件',()=>picker.click()),submit=el('button','发送','dw-button dw-primary'),stop=button('停止',()=>call('qaStop',current));submit.type='submit';stop.hidden=true;tools.append(add,el('span','Enter 发送 · Shift+Enter 换行','qa-keyhint'),stop,submit);form.append(attachments,input,tools,picker);page.append(top,history,options,messages,form,status);root.replaceChildren(page);messages.append(empty());
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};
  page.addEventListener('paste',e=>{const incoming=[...(e.clipboardData?.files||[])];if(!incoming.length)return;e.preventDefault();void run(()=>addFiles(incoming));});
  let dragDepth=0;page.addEventListener('dragenter',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();dragDepth++;page.classList.add('qa-drop');}});page.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';}});page.addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;page.classList.remove('qa-drop');}});page.addEventListener('drop',e=>{e.preventDefault();dragDepth=0;page.classList.remove('qa-drop');const incoming=[...(e.dataTransfer?.files||[])];if(incoming.length)void run(()=>addFiles(incoming));});
  function messageRow(message){
   const row=el('article',undefined,'qa-message');
   row.dataset.role=message.role;
   row.dataset.id=message.id;
   row.append(el('small',message.role==='user'?'你':'FeiMo助手'));
   const body=el('div',undefined,'qa-message-body');
   if(message.content){
    if(message.role==='assistant')body.append(SafeMarkdown.render(message.content));
    else body.textContent=message.content;
   }else if(message.status==='streaming')body.textContent=message.thinking?'正在思考…':'正在连接…';
   row.append(body);
   for(const attachment of message.attachments||[]){
    const ref=el('div',attachment.name,'qa-message-file');
    if(attachment.image){
     const image=el('img');
     image.src=attachment.image;
     image.alt=attachment.name;
     ref.prepend(image);
    }
    row.append(ref);
   }
   if(message.error)row.append(el('p',message.error,'qa-error'));
   if(message.role==='assistant'&&message.content){
    const copy=button('复制',async()=>{
     await navigator.clipboard.writeText(message.content);
     status.textContent='已复制回复';
    });
    copy.classList.add('qa-copy');
    row.append(copy);
   }
   return row;
  }
  function render(streaming=false){
   const bottom=messages.scrollHeight-messages.scrollTop-messages.clientHeight<70;
   const rows=thread?.messages||[],last=rows.at(-1);
   // Keep older formulas, images, scroll position and selections intact during a stream.
   if(streaming&&last&&messages.lastElementChild?.dataset.id===last.id){
    messages.lastElementChild.replaceWith(messageRow(last));
   }else{
    messages.replaceChildren(...(rows.length?rows.map(messageRow):[empty()]));
   }
   if(bottom)messages.scrollTop=messages.scrollHeight;
  }
  function busyReply(value){sending=value;submit.disabled=value;stop.hidden=!value;model.disabled=thinking.disabled=effort.disabled=value;input.disabled=value;}
  async function open(id){if(sending&&id!==current)throw Error('请先停止当前回复');const token=++reading,result=await call('qaRead',id);if(disposed||token!==reading)return;current=id;thread=result;busyReply(result.messages.at(-1)?.status==='streaming');model.value=result.model;if(!model.value)model.value=models.find(m=>m.available)?.id||'';thinking.checked=result.thinking===true;mode();if(result.effort&&[...effort.options].some(o=>o.value===result.effort))effort.value=result.effort;render();messages.scrollTop=messages.scrollHeight;history.hidden=true;historyOpen=false;}
  async function loadModels(refresh=false){status.textContent='正在检测模型…';try{const result=await call('qaModels',{refresh});if(disposed)return;const previous=model.value;models=result.models;model.replaceChildren();for(const m of models){const option=new Option(m.label+(m.id.startsWith('codex:')?' · Codex':'')+(m.available?'':' · 未配置'),m.id);option.disabled=!m.available;model.append(option);}model.value=models.some(m=>m.id===previous&&m.available)?previous:models.find(m=>m.available)?.id||'';mode();status.textContent=result.codexError||'';}catch(e){status.textContent=e.message;}}
  async function loadHistory(append=false){const data=await call(historySource==='codex'?'qaImportHistory':'qaList',historySource==='codex'?{cursor:append?cursor:null}:undefined);if(disposed)return;if(!append)historyList.replaceChildren();historyTitle.textContent=historySource==='codex'?'Codex · 选择后导入文字副本':'本机问答';historyList.querySelector('.qa-history-more')?.remove();for(const r of data.items){const row=el('div',undefined,'qa-history-row'),choose=button(r.title,async()=>{if(historySource==='codex'){const imported=await call('qaImportHistory',{id:r.id});historySource='local';await open(imported.id);status.textContent='已导入文字副本，可在问答卡片继续对话';}else await open(r.id);});choose.title=r.title;row.append(choose);if(historySource==='local'){const del=button('删除',async()=>{if(!confirm('删除这段问答历史和附件？'))return;await call('qaDelete',r.id);if(current===r.id){current=null;thread=null;render();}await loadHistory();});row.append(del);}historyList.append(row);}cursor=data.nextCursor;if(cursor)historyList.append(button('加载更多',()=>loadHistory(true),'dw-button qa-history-more'));if(!data.items.length&&!append)historyList.append(el('p','暂无历史对话','qa-empty'));}
  form.onsubmit=e=>{e.preventDefault();if(sending||uploading)return;void run(async()=>{const text=input.value.trim();if(!text&&!files.length)return;if(!model.value)throw Error('请选择已配置的模型');sending=true;submit.disabled=true;stop.hidden=false;model.disabled=thinking.disabled=effort.disabled=true;input.disabled=true;const sentFiles=files;try{const promise=call('qaSend',{id:current,text,model:model.value,thinking:thinking.checked,effort:effort.value,attachments:sentFiles.map(f=>f.id)});status.textContent='正在连接…';const result=await promise;if(disposed)return;current=result.id;thread=result;input.value='';files=[];paintFiles();render();status.textContent=result.messages.at(-1)?.error||'';}finally{sending=false;submit.disabled=false;stop.hidden=true;model.disabled=thinking.disabled=effort.disabled=false;input.disabled=false;input.focus();}});};
  const unsubscribe=onChanged?.(event=>{if(disposed)return;if(!current&&sending)current=event.id;if(event.id!==current)return;if(event.reply&&thread){const last=thread.messages.at(-1);if(last?.id===event.reply.id){Object.assign(last,event.reply);busyReply(event.reply.status==='streaming');if(!paintTimer)paintTimer=setTimeout(()=>{paintTimer=null;if(!disposed)render(true);},110);return;}}void run(async()=>{const data=await call('qaRead',event.id);if(disposed||current!==event.id)return;thread=data;busyReply(data.messages.at(-1)?.status==='streaming');render();});});
  page.addEventListener('click',e=>{if(e.target.closest('.md a')){e.preventDefault();status.textContent='链接保留在回复中，可复制后打开';}});input.oninput=onInteraction;void run(async()=>{await loadModels();const history=await call('qaList');if(!disposed&&history.items[0])await open(history.items[0].id);});
  return {isBusy:()=>sending||uploading||historyOpen||input.value.trim().length>0||files.length>0,destroy(){disposed=true;clearTimeout(paintTimer);unsubscribe?.();}};
 }
 window.FeimoChat={mount};
})();
