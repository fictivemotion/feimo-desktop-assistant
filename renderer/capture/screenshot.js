'use strict';
(()=>{
 const $=id=>document.getElementById(id),mask=$('mask'),canvas=$('edit'),ctx=canvas.getContext('2d'),mctx=mask.getContext('2d');
 let region=null,origin=null,tool='rect',commands=[],draft=null,base=null,busy=false,textPoint=null,noticeTimer,scaleFactor=devicePixelRatio,generation=0,resizing=null,resultKind='',tableResult=null,tableEdits=[],tableIndex=0,formulaFormat='markdown';
 const bar=window.CaptureToolbar;
 let quickText=false;
 bar.mount(id=>{tool=id;updateTools();bar.closeMenu();});
 function updateTools(){
  $('palette').setAttribute('aria-pressed',String(tool==='pick'));
  for(const b of document.querySelectorAll('[data-tool]'))b.setAttribute('aria-pressed',String(b.dataset.tool===tool));
  canvas.style.cursor=tool==='text'?'text':tool==='pick'?'copy':'crosshair';
 }
 capture.onProgress(message=>{if(!busy||!base||canvas.hidden)return;clearTimeout(noticeTimer);$('status').textContent=message;$('status').hidden=false;});
 function notice(t){clearTimeout(noticeTimer);$('status').textContent=t;$('status').hidden=false;noticeTimer=setTimeout(()=>$('status').hidden=true,5000);}
 function rect(a,b){return{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)};}
 const pointer=e=>({x:Math.max(0,Math.min(innerWidth,e.clientX)),y:Math.max(0,Math.min(innerHeight,e.clientY))});
 const point=e=>{const r=canvas.getBoundingClientRect();return{x:Math.max(0,Math.min(canvas.width-1,(e.clientX-r.x)*canvas.width/r.width)),y:Math.max(0,Math.min(canvas.height-1,(e.clientY-r.y)*canvas.height/r.height))};};
 function handles(){const box=$('selection');box.hidden=!region||canvas.hidden;if(!region)return;Object.assign(box.style,{left:region.x+'px',top:region.y+'px',width:region.w+'px',height:region.h+'px'});}
 function shade(){const dpr=devicePixelRatio;mask.width=Math.round(innerWidth*dpr);mask.height=Math.round(innerHeight*dpr);mask.style.width=innerWidth+'px';mask.style.height=innerHeight+'px';mctx.setTransform(dpr,0,0,dpr,0,0);mctx.fillStyle='#101a2c70';mctx.fillRect(0,0,innerWidth,innerHeight);if(region){mctx.clearRect(region.x,region.y,region.w,region.h);mctx.strokeStyle='#8baada';mctx.lineWidth=1;mctx.strokeRect(region.x+.5,region.y+.5,region.w-1,region.h-1);$('size').hidden=false;$('size').textContent=Math.round(region.w*scaleFactor)+' × '+Math.round(region.h*scaleFactor);$('size').style.left=Math.max(8,region.x)+'px';$('size').style.top=Math.max(8,region.y-31)+'px';}handles();}
 async function choose(){if(!region||region.w<6||region.h<6){region=null;shade();return;}const chosen={...region},job=++generation;busy=true;try{const image=await capture.region(chosen);if(job!==generation)return;const bitmap=new Image();await new Promise((resolve,reject)=>{bitmap.onload=resolve;bitmap.onerror=reject;bitmap.src=image;});if(job!==generation)return;base=document.createElement('canvas');base.width=bitmap.naturalWidth;base.height=bitmap.naturalHeight;base.getContext('2d').drawImage(bitmap,0,0);canvas.width=base.width;canvas.height=base.height;Object.assign(canvas.style,{left:chosen.x+'px',top:chosen.y+'px',width:chosen.w+'px',height:chosen.h+'px'});canvas.hidden=false;commands=[];paint();$('toolbar').hidden=false;$('hint').hidden=true;shade();bar.layout(chosen);}catch(e){notice(e.message||'截图失败，请重新选择');}finally{if(job===generation)busy=false;}}
 function draw(c){ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=c.color;ctx.fillStyle=c.color;ctx.lineWidth=c.weight;const a=c.points[0],b=c.points.at(-1),r=rect(a,b);
  if(c.kind==='mosaic'){const x=Math.floor(r.x),y=Math.floor(r.y),w=Math.min(canvas.width-x,Math.ceil(r.w)),h=Math.min(canvas.height-y,Math.ceil(r.h));if(w>0&&h>0){const tiny=document.createElement('canvas');tiny.width=Math.max(1,Math.ceil(w/14));tiny.height=Math.max(1,Math.ceil(h/14));tiny.getContext('2d').drawImage(canvas,x,y,w,h,0,0,tiny.width,tiny.height);ctx.imageSmoothingEnabled=false;ctx.drawImage(tiny,0,0,tiny.width,tiny.height,x,y,w,h);}}
  else if(c.kind==='text'){ctx.font=c.font+'px "HarmonyOS Sans SC","Microsoft YaHei",sans-serif';ctx.textBaseline='top';String(c.text).split('\n').forEach((line,i)=>ctx.fillText(line,a.x,a.y+i*c.font*1.4));}
  else if(c.kind==='translation'){for(const r of c.regions){const x=r.x*canvas.width/1000,y=r.y*canvas.height/1000,w=Math.min(canvas.width-x,r.w*canvas.width/1000),h=Math.min(canvas.height-y,r.h*canvas.height/1000);const font=Math.max(12,Math.min(36,h*.65));ctx.fillStyle='#fffffff5';ctx.fillRect(x,y,w,h);ctx.fillStyle='#26323d';ctx.font=font+'px "HarmonyOS Sans SC","Microsoft YaHei",sans-serif';ctx.textBaseline='top';let line='',row=0;for(const ch of r.text){if(ctx.measureText(line+ch).width>w-6&&line){ctx.fillText(line,x+3,y+row*font*1.2,w-6);line='';row++;}line+=ch;}ctx.fillText(line,x+3,y+row*font*1.2,w-6);}}
  else{ctx.beginPath();if(c.kind==='rect')ctx.rect(r.x,r.y,r.w,r.h);else if(c.kind==='ellipse')ctx.ellipse(r.x+r.w/2,r.y+r.h/2,Math.max(.1,r.w/2),Math.max(.1,r.h/2),0,0,Math.PI*2);else{ctx.moveTo(a.x,a.y);for(const p of c.points.slice(1))ctx.lineTo(p.x,p.y);}ctx.stroke();if(c.kind==='arrow'){const angle=Math.atan2(b.y-a.y,b.x-a.x),length=Math.max(12,c.weight*4);ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(b.x-length*Math.cos(angle-.45),b.y-length*Math.sin(angle-.45));ctx.lineTo(b.x-length*Math.cos(angle+.45),b.y-length*Math.sin(angle+.45));ctx.closePath();ctx.fill();}}
  ctx.restore();
 }
 function paint(){if(!base)return;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(base,0,0);for(const c of commands)draw(c);if(draft)draw(draft);$('undo').disabled=!commands.length;}
 mask.onpointerdown=e=>{if(e.button!==0||busy)return;canvas.hidden=true;$('toolbar').hidden=true;$('selection').hidden=true;$('result').hidden=true;bar.closeMenu();origin=pointer(e);region=rect(origin,origin);mask.setPointerCapture(e.pointerId);};mask.onpointermove=e=>{if(origin){region=rect(origin,pointer(e));shade();}};mask.onpointerup=e=>{if(!origin)return;region=rect(origin,pointer(e));origin=null;shade();choose();};mask.onpointercancel=()=>{origin=null;};
 canvas.onpointerdown=e=>{if(e.button!==0||busy)return;bar.closeMenu();const p=point(e);if(tool==='pick'){const pixel=ctx.getImageData(Math.floor(p.x),Math.floor(p.y),1,1).data,hex='#'+[...pixel].slice(0,3).map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase();notifyAfter(capture.copyText(hex),'已复制 '+hex);return;}if(tool==='text'){e.preventDefault();finishText();textPoint=p;const input=$('annotation');input.value='';input.hidden=false;input.style.left=Math.max(8,Math.min(innerWidth-input.offsetWidth-8,e.clientX))+'px';input.style.top=Math.max(8,Math.min(innerHeight-input.offsetHeight-8,e.clientY))+'px';input.style.color=$('color').value;input.focus();return;}draft={kind:tool,color:$('color').value,weight:+$('weight').value*canvas.width/region.w,points:[p,p]};canvas.setPointerCapture(e.pointerId);};
 canvas.onpointermove=e=>{if(!draft)return;const p=point(e);if(tool==='pen')draft.points.push(p);else draft.points[1]=p;paint();};canvas.onpointerup=()=>{if(draft){commands.push(draft);draft=null;paint();}};canvas.onpointercancel=()=>{draft=null;paint();};
 function finishText(){if(!textPoint)return;const t=$('annotation').value.trim();if(t)commands.push({kind:'text',color:$('color').value,font:(+$('weight').value+15)*canvas.width/region.w,points:[textPoint],text:t});textPoint=null;$('annotation').hidden=true;paint();}$('annotation').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();finishText();}if(e.key==='Escape'){textPoint=null;$('annotation').hidden=true;e.stopPropagation();}};$('annotation').onblur=finishText;
 function output(){finishText();return canvas.toDataURL('image/png');}
 function extractionSource(){
  finishText();
  // Keep the original crop lossless. Drawn, translated or pending edits always use the composite.
  if(base&&region&&!canvas.hidden&&!commands.length&&!draft&&!textPoint&&!resizing&&!origin&&$('annotation').hidden)return {original:true};
  return {image:output()};
 }
 function lockToolbar(locked){
  for(const b of document.querySelectorAll('#toolbar button'))b.disabled=locked;
  $('cancel').disabled=false;$('undo').disabled=locked||!commands.length;
 }
 async function task(fn){
  if(busy)return;
  const job=generation;
  const current=()=>job===generation;
  busy=true;lockToolbar(true);notice('正在处理…');
  try{await fn(current);}
  catch(e){if(current())notice(e.message||'处理失败，请重试');}
  finally{if(current()){busy=false;lockToolbar(false);}}
 }
 function notifyAfter(promise,message){
  const job=generation;
  void promise.then(()=>{if(generation===job)notice(message);}).catch(e=>{if(generation===job)notice(e.message);});
 }
 function showResult(title,text,kind='text'){resultKind=kind;tableResult=null;$('result-options').hidden=kind!=='formula';$('formula-formats').hidden=kind!=='formula';$('table-index').hidden=true;$('result-export').hidden=true;$('result-copy').textContent='复制结果';$('result-title').textContent=title;$('result-text').value=text;$('result-text').hidden=false;$('swatches').hidden=true;$('result-copy').hidden=false;$('result-note').textContent='可编辑后复制';$('result').hidden=false;bar.layout();}
 $('recognize').onclick=()=>bar.menu('recognize',[
  ['提取文字',()=>extract('text','文字'),'recognize'],
  ...(quickText?[['增强识别',()=>extract('accurate','文字'),'accurate']]:[]),
  ['提取并清洗',()=>extract('clean','清洗结果'),'clean'],
  ['提取表格 · 保留行列',()=>extract('table','表格'),'table'],
  ['提取公式 · LaTeX',()=>extract('formula','公式'),'formula']
 ]);
 function extract(kind,title){void task(async current=>{const result=await capture.extract({...extractionSource(),kind});if(!current())return;if(kind==='table'){showResult(title,result.tables[0],kind);tableResult=result;tableEdits=[...result.tables];tableIndex=0;$('result-options').hidden=false;$('table-index').replaceChildren(...result.tables.map((_,i)=>{const o=document.createElement('option');o.value=i;o.textContent='表格 '+(i+1);return o;}));$('table-index').hidden=result.tables.length<2;$('result-export').hidden=false;$('result-copy').textContent='复制到 Excel';$('result-note').textContent='已复制，直接粘贴到 Excel · 可编辑行列';}else if(kind==='formula'){formulaFormat='markdown';showResult(title,CaptureResultFormat.formula(result,formulaFormat),kind);paintFormula();}else showResult(title,result,kind);notice('提取完成，结果已加入剪贴板');});}
 $('translate').onclick=()=>bar.menu('translate',['简体中文','English','日本語','한국어'].map(language=>[language,()=>task(async current=>{const r=await capture.extract({...extractionSource(),kind:'translate',language});if(!current())return;if(!r.regions.length)throw Error('没有可翻译的文字');commands.push({kind:'translation',regions:r.regions,points:[{x:0,y:0}]});paint();notice('翻译已覆盖到图片，可撤销、保存或复制');})]));
 $('palette').onclick=()=>{resultKind='palette';tableResult=null;$('result-options').hidden=true;$('result-export').hidden=true;tool='pick';updateTools();const {data}=ctx.getImageData(0,0,canvas.width,canvas.height),counts=new Map(),step=Math.max(4,Math.floor(data.length/10000/4)*4);for(let i=0;i<data.length;i+=step){const rgb=[data[i],data[i+1],data[i+2]].map(v=>Math.min(255,Math.round(v/24)*24));const hex='#'+rgb.map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase();counts.set(hex,(counts.get(hex)||0)+1);}const colors=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,8).map(x=>x[0]);$('result-title').textContent='图片色值';$('result-text').hidden=true;$('swatches').hidden=false;$('swatches').replaceChildren();for(const hex of colors){const b=document.createElement('button');b.textContent=hex;b.style.background='linear-gradient('+hex+' 0 22px,white 22px)';b.onclick=()=>notifyAfter(capture.copyText(hex),'已复制 '+hex);$('swatches').append(b);}$('result-copy').hidden=true;$('result-note').textContent='点击色卡复制 · 点击图片提取精确像素色';$('result').hidden=false;bar.layout();};
 $('undo').onclick=()=>{commands.pop();paint();};$('result-close').onclick=()=>$('result').hidden=true;$('result-copy').onclick=()=>{const request=resultKind==='table'?capture.copyTable(tableRequest()):capture.copyText($('result-text').value);notifyAfter(request,resultKind==='table'?'已复制，直接粘贴到 Excel':'已复制提取结果');};$('result-export').onclick=()=>task(async current=>{if(await capture.exportTable(tableRequest())&&current())notice('表格已导出为 Excel');});
 function tableRequest(){tableEdits[tableIndex]=$('result-text').value;return{source:tableResult.source,index:tableIndex,edits:tableEdits.map((text,index)=>({text,index}))};}
 $('table-index').onchange=()=>{tableEdits[tableIndex]=$('result-text').value;tableIndex=Number($('table-index').value);$('result-text').value=tableEdits[tableIndex];};
 function paintFormula(){document.querySelectorAll('[data-format]').forEach(b=>{b.classList.toggle('active',b.dataset.format===formulaFormat);b.setAttribute('aria-pressed',String(b.dataset.format===formulaFormat));});$('result-note').textContent=formulaFormat==='latex'?'纯 LaTeX · 不含 Markdown 分隔符':'Markdown 公式块 · 使用 $ 分隔';}
 document.querySelectorAll('[data-format]').forEach(b=>b.onclick=()=>{formulaFormat=b.dataset.format;$('result-text').value=CaptureResultFormat.formula($('result-text').value,formulaFormat);paintFormula();});
 $('cancel').onclick=()=>capture.cancel();$('done').onclick=()=>task(async current=>{const r=await capture.commit(output());if(current()&&r.status==='large')notice('截图已复制，图片过大未加入历史');});$('save').onclick=()=>task(async current=>{if(await capture.save(output())&&current())notice('已保存到本地');});
 function clearSession(){
  generation++;busy=false;bar.closeMenu();clearTimeout(noticeTimer);
  region=origin=resizing=draft=textPoint=null;
  commands=[];tableEdits=[];tableIndex=0;tableResult=null;resultKind='';
  // Hidden per-display windows are reused. Drop backing surfaces and all
  // previous selection data immediately, including an uncommitted annotation.
  for(const surface of [base,canvas,mask])if(surface){surface.width=0;surface.height=0;}
  base=null;
  for(const id of ['edit','toolbar','hint','result','menu','size','selection','annotation','status'])$(id).hidden=true;
  for(const id of ['annotation','result-text'])$(id).value='';
  for(const id of ['status','size','result-title','result-note','swatches','table-index','choices'])$(id).replaceChildren();
  lockToolbar(false);
 }
 function reset(data={}){
  clearSession();
  scaleFactor=data.scaleFactor||devicePixelRatio;
  $('hint').hidden=false;shade();
 }
 $('reselect').onclick=()=>reset({scaleFactor});
 document.addEventListener('contextmenu',e=>{e.preventDefault();if(!busy)reset({scaleFactor});});
 for(const dir of ['n','s','e','w','nw','ne','sw','se']){const h=document.createElement('div');h.className='resize-handle '+dir;h.dataset.direction=dir;$('selection').append(h);h.onpointerdown=e=>{if(e.button!==0||busy)return;e.preventDefault();resizing={dir,point:pointer(e),region:{...region}};h.setPointerCapture(e.pointerId);bar.closeMenu();$('toolbar').hidden=true;$('result').hidden=true;};h.onpointermove=e=>{if(!resizing)return;const p=pointer(e);region=CaptureGeometry.resize(resizing.region,resizing.dir,p.x-resizing.point.x,p.y-resizing.point.y,innerWidth,innerHeight);Object.assign(canvas.style,{left:region.x+'px',top:region.y+'px',width:region.w+'px',height:region.h+'px'});shade();};h.onpointerup=()=>{if(!resizing)return;resizing=null;void choose();};h.onpointercancel=()=>{if(!resizing)return;region=resizing.region;resizing=null;Object.assign(canvas.style,{left:region.x+'px',top:region.y+'px',width:region.w+'px',height:region.h+'px'});$('toolbar').hidden=false;shade();bar.layout(region);};}
 document.onkeydown=e=>{if(e.key==='Escape'){void capture.cancel();return;}if(e.target.matches('textarea,input,select')||e.isComposing||busy)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();commands.pop();paint();}if(e.key==='Enter'&&base&&!canvas.hidden&&!e.target.closest('button')&&$('menu').hidden)$('done').click();};
 function session(data){quickText=data?.quickText===true;reset(data);}
 updateTools();
 capture.onSession(session);
 capture.onCleared?.(clearSession);
 const initial=generation;
 capture.init().then(data=>{if(initial===generation)session(data);}).catch(e=>{if(initial===generation)notice(e.message);});
})();
