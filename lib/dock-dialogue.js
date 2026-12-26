'use strict';

// The quick bubble shares the configured gateway only. Never send attachments,
// workbench transcripts or clipboard content with a new Dock question.
class DockDialogue{
  constructor(ask,emit){this.ask=ask;this.emit=emit;this.history=[];}
  start(input){
    if(this.current)throw Error('FeiMo助手还在回答。');
    const text=typeof input==='string'?input.trim():'';
    if(!text||text.length>8000)throw Error('请输入 1 至 8000 字。');
    const request={controller:new AbortController(),user:{role:'user',content:text},partial:''};
    this.current=request;
    this.emit({type:'start',text:''});
    void this.stream(request);
  }
  async stream(request){
    const {controller,user}=request;
    try{
      const reply=await this.ask({
        messages:[...this.history,user],signal:controller.signal,maxTokens:2048,
        onDelta:delta=>{
          if(request!==this.current||!delta)return;
          request.partial+=delta;
          this.emit({type:'delta',text:delta});
        }
      });
      if(request!==this.current)return;
      const content=String(reply||request.partial).trim();
      if(!content)throw Error('模型没有返回文字，请重试。');
      this.remember(user,content);
      this.current=null;
      this.emit({type:'end',text:content});
    }catch(error){
      if(request!==this.current)return;
      this.current=null;
      this.emit({type:'error',text:error.code==='NOT_CONFIGURED'?error.message:'回答中断，请检查网络或模型服务后重试。'});
    }
  }
  remember(user,content){
    this.history=[...this.history,user,{role:'assistant',content}].slice(-12);
  }
  stop(silent=false){
    const request=this.current;
    if(!request)return;
    this.current=null;
    request.controller.abort();
    if(request.partial)this.remember(request.user,request.partial);
    if(!silent)this.emit({type:'end',text:request.partial||'已停止'});
  }
  clear(){this.stop(true);this.history=[];}
}
module.exports={DockDialogue};
