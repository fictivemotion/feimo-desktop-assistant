'use strict';
(() => {
  const view=document.querySelector('#view-desktop-pets');
  let state,render,busy=false,reading=false,generation=0;
  const toast=error=>UI.toast(error.message||String(error),true);
  function update(value){
    if(!value)return;
    state=value;
    render ||= window.FeiMoKeyboardSettings(view,command,value.managed===true);
    render(state,busy);
  }
  async function refresh(){
    if(busy||reading)return;
    reading=true;
    const revision=generation;
    try {
      const next=await api.desktopPetsState();
      if(revision===generation&&!busy)update(next);
    } finally {reading=false;}
  }
  async function command(value){
    if(busy||!state)return;
    generation++;
    busy=true;
    update(state);
    try { update(await api.desktopPetsCommand(value)); }
    catch(error){toast(error);}
    finally {busy=false;update(state);}
  }
  window.TABS ||= {};
  window.TABS['desktop-pets']={onShown:()=>refresh().catch(toast)};
  api.onDesktopPetsChanged?.(value=>{if(render&&!busy){generation++;update(value);}});
  setInterval(()=>{if(view.classList.contains('active')&&!document.hidden)void refresh().catch(()=>{});},5000);
})();
