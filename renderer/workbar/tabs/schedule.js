'use strict';
(()=>{
 const api=window.api,view=document.getElementById('view-schedule'),calendar=document.createElement('section');calendar.className='card';view.replaceChildren(calendar);
 const ui=FeimoCalendarUI.mount(calendar,{api,onViewChange:route=>{const editing=route!=='calendar';view.classList.toggle('editing',editing);const action=document.getElementById('page-action');if(action)action.textContent=editing?'返回日程':'新建日程';}});
 window.TABS.schedule={toggleEditor:()=>ui.isEditing()?ui.back():ui.openAdd(),onShown:()=>{void ui.refresh();}};
})();
