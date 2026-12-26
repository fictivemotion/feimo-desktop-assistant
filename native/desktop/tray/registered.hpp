#pragma once

// An Explorer that has not created its XAML overflow yet still answers
// Shell_NotifyIconGetRect. Listing never needs to activate the chevron.
bool stillPresent(const RegisteredIcon& row,const Zone& primary){
    RECT r{};
    const auto& link=row.binding;
    if(link.id.hWnd&&(!link.pid||owner(link.id.hWnd)!=link.pid))return false;
    if(Shell_NotifyIconGetRect(&link.id,&r)!=S_OK||IsRectEmpty(&r))return false;
    const POINT center{(r.left+r.right)/2,(r.top+r.bottom)/2};
    return PtInRect(&primary.chevron,center)!=FALSE;
}

// Windows creates the automation buttons only on first use. Request them
// solely for a user-invoked, revalidated registration. Pair the two toggle
// requests, never synthesize mouse/keyboard input or click a screen position.
bool createButtons(Inspect& scan,const Zone& primary){
    if(scan.overflow()||!primary.overflowButton||owner(primary.host)!=scan.shell||
       !allowedToggle(nameOf(primary.overflowButton)))return false;
    ComPtr<IUIAutomationInvokePattern> pattern;
    if(FAILED(primary.overflowButton->GetCurrentPatternAs(UIA_InvokePatternId,IID_PPV_ARGS(&pattern)))||!pattern)return false;
    if(scan.overflow()||pattern->Invoke()!=S_OK)return false;
    const auto closed=pattern->Invoke();
    for(int i=0;i<46;i++){
        auto w=scan.overflow();
        if(w&&!IsWindowVisible(w)){
            auto buttons=scan.collect(w,true);
            if(!buttons.items.empty()&&!IsWindowVisible(w))return true;
        }
        Sleep(10);
    }
    if(FAILED(closed)&&IsWindowVisible(scan.overflow()))pattern->Invoke();
    return false;
}

bool resolveRegistration(Inspect& scan,Zone& primary,Zone& hidden,string& key){
    if(key.empty()||key[0]!='R')return false;
    Registered live;
    ImageMap icons;
    Zone collapsed;
    fillIcons(primary,collapsed,icons,nullptr,&live);
    const auto entry=std::find_if(live.begin(),live.end(),[&](const auto& row){return row.key==key;});
    if(entry==live.end()||!stillPresent(*entry,primary))return false;
    if(!hidden.host){
        if(!createButtons(scan,primary))return false;
        primary=scan.collect(scan.bar,false);
        hidden=scan.collect(scan.overflow(),true);
    }
    if(!hidden.host||IsWindowVisible(hidden.host)||!stillPresent(*entry,primary))return false;
    TrayBindings links;
    fillIcons(primary,hidden,icons,&links);
    string exact;
    for(const auto& row:hidden.items){
        auto found=links.find(row.key);
        if(found==links.end())continue;
        const auto& bound=found->second;
        const auto& wanted=entry->binding;
        if(bound.pid!=wanted.pid||bound.id.hWnd!=wanted.id.hWnd||bound.id.uID!=wanted.id.uID||
           !IsEqualGUID(bound.id.guidItem,wanted.id.guidItem))continue;
        if(!exact.empty()||!scan.valid(row))return false;
        exact=row.key;
    }
    if(exact.empty())return false;
    key=exact;
    return true;
}
