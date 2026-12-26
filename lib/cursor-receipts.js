'use strict';

// Copy and delete are acknowledged by their main-process handlers only.
// The isolated workbench preload can report two post-edit input types.
function cursorReceipts(ipc,getCursor,allowed){
  function begin(event,kind,at){
    const current=()=>{
      try{
        return allowed(event) && !!event.senderFrame && event.senderFrame===event.sender.mainFrame &&
          event.sender.isFocused();
      }catch{return false;} // A sender can disappear while the clipboard is busy.
    };
    if(!current())return;
    const finish=getCursor()?.beginReceipt(kind,at);
    if(finish)return ()=>current() && finish();
  }
  ipc.on('cursorCat:edited',(event,kind,at,...extra)=>{
    if(extra.length || (kind!=='paste' && kind!=='undo') || !Number.isSafeInteger(at))return;
    begin(event,kind,at)?.();
  });
  return begin;
}
module.exports={cursorReceipts};
