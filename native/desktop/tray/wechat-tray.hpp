#pragma once

// A shortcut is never a safe way to wake an existing WeChat instance. When
// the app destroys its window on close, try only a uniquely identified, live
// tray button. A caption or a historic record alone cannot establish that
// a WeChat client currently owns a notification icon.
const Entry* buttonIn(const Zone& primary,const Zone& hidden,const RECT& box){
    const POINT center{(box.left+box.right)/2,(box.top+box.bottom)/2};
    if(IsRectEmpty(&box)||PtInRect(&primary.chevron,center))return nullptr;
    const Entry* result=nullptr;
    for(const auto zone:{&primary,&hidden})for(const auto& item:zone->items){
        const auto& r=item.image;
        if(IsRectEmpty(&r)||!PtInRect(&box,{(r.left+r.right)/2,(r.top+r.bottom)/2}))continue;
        if(result)return nullptr;
        result=&item;
    }
    return result;
}
bool findWeChatTray(TrayBinding& selected){
    HKEY root=nullptr;
    if(RegOpenKeyExW(HKEY_CURRENT_USER,L"Control Panel\\NotifyIconSettings",0,KEY_READ,&root)!=ERROR_SUCCESS)return false;
    const auto cache=candidates(root);
    RegCloseKey(root);
    const auto index=owners();
    for(const auto& row:cache){
        // Require a live (HWND, uID) binding to a WeChat process. A GUID in
        // an old Shell record alone cannot establish the current app owner.
        if(row.guidOnly)continue;
        const auto file=leaf(row.executable);
        if(file!=L"weixin.exe"&&file!=L"wechat.exe")continue;
        const auto group=index.find(file);
        if(group==index.end())continue;
        for(const auto& item:group->second){
            // owners() supplies an exact snapshot executable name for
            // elevated clients that deny image-path queries. Still require
            // Shell to confirm this particular HWND + UID below. A known
            // conflicting path must never fall back to a basename match.
            if(!item.path.empty()&&!sameProgram(item.path,row.executable))continue;
            TrayBinding target;
            target.pid=item.pid;
            target.id.cbSize=sizeof(target.id);target.id.hWnd=item.window;target.id.uID=row.id;
            RECT r={};
            if(!target.locate(r))continue;
            if(selected.pid&&(target.id.hWnd!=selected.id.hWnd||target.id.uID!=selected.id.uID))return false;
            selected=target;
        }
    }
    return selected.pid!=0;
}
// Explorer maps every collapsed notification icon to the same chevron rect.
// Its XAML buttons still expose Invoke. Never operate the chevron or guess by
// the display order. Only use this branch for a live, process-bound icon.
bool weChatCaption(const string& caption){
    // Explorer prefixes some empty-tooltip icons with a space.
    const auto firstLetter=caption.find_first_not_of(' ');
    if(firstLetter==string::npos)return false;
    const auto value=caption.substr(firstLetter,caption.find_last_not_of(' ')-firstLetter+1);
    for(const char* name:{"微信","Weixin","WeChat"}){
        const auto size=strlen(name);
        if(_strnicmp(value.c_str(),name,size))continue;
        auto p=value.c_str()+size;
        while(*p==' ')++p;
        if(!*p)return true;
        // Some clients append the unread count. Do not accept other
        // products sharing the prefix (e.g. WeChat Work or 微信输入法).
        if(*p++!='(')continue;
        const auto first=p;
        while(*p>='0'&&*p<='9')++p;
        if(p==first)continue;
        if(*p=='+')++p;
        if(*p==')'&&!p[1])return true;
    }
    return false;
}
const Entry* collapsedButton(const Zone& primary,const Zone& hidden,const string& expected){
    const Entry* candidate=nullptr;
    for(const auto* zone:{&primary,&hidden})for(const auto& entry:zone->items){
        if(expected.empty()?!weChatCaption(entry.label):entry.label!=expected)continue;
        if(candidate||zone!=&hidden||entry.key.empty()||entry.key[0]!='H')return nullptr;
        candidate=&entry;
    }
    return candidate;
}
Element resolveBoundIcon(Inspect& scan,const Zone& bar,const TrayBinding& target,const string& expected={}){
    if(!bar.host||bar.host!=scan.bar||owner(bar.host)!=scan.shell)return {};
    RECT box={},stable={};
    string key,caption;
    HWND host=nullptr;
    if(!target.locate(box))return {};
    for(int i=0;i<7;++i){
        if(i)Sleep(28);
        const auto primary=scan.collect(scan.bar,false);
        const auto hidden=scan.collect(scan.overflow(),true);
        if(!primary.host||!target.locate(box))return {};
        const bool collapsed=PtInRect(&primary.chevron,{(box.left+box.right)/2,(box.top+box.bottom)/2})!=FALSE;
        if(collapsed&&(!hidden.host||hidden.items.empty())){
            // At Shell startup the UIA tree may still be materializing.
            if(!key.empty())return {};
            continue;
        }
        if(collapsed&&IsWindowVisible(hidden.host))return {};
        const auto button=collapsed?collapsedButton(primary,hidden,expected):buttonIn(primary,hidden,box);
        if(!button||!scan.valid(*button)||(!collapsed&&!IsWindowVisible(button->host)&&
           !(button->host==scan.bar&&GetPropW(scan.bar,taskbar::mark))))return {};
        if(!expected.empty()&&button->label!=expected)return {};
        if(key.empty()){
            if(collapsed&&expected.empty()){
                // A second, independent Shell mapping may corroborate the
                // live association. Reject conflicting ownership; never use
                // inferred order by itself to select a notification button.
                ImageMap unused;
                TrayBindings bindings;
                fillIcons(primary,hidden,unused,&bindings);
                const auto match=bindings.find(button->key);
                if(match!=bindings.end()&&(match->second.pid!=target.pid||
                    match->second.id.hWnd!=target.id.hWnd||match->second.id.uID!=target.id.uID))return {};
            }
            key=button->key;caption=button->label;host=button->host;stable=box;continue;
        }
        if(key!=button->key||host!=button->host||caption!=button->label)return {};
        if(!EqualRect(&box,&stable)){stable=box;continue;}
        // A re-created tray, changed caption or moved icon invalidates the
        // snapshot. No fallback opens the user's tray or re-launches WeChat.
        RECT finalBox={};
        if(!target.locate(finalBox)||!EqualRect(&box,&finalBox)||!scan.valid(*button))return {};
        if(collapsed&&(scan.overflow()!=host||IsWindowVisible(host)||utf8(nameOf(button->button))!=caption))return {};
        return button->button;
    }
    return {};
}
bool activateBoundIcon(Inspect& scan,const Zone& bar,const TrayBinding& target,const string& expected={}){
    const auto button=resolveBoundIcon(scan,bar,target,expected);
    return button&&invoke(button,false);
}
bool openWeChatTray(Inspect& scan,const Zone& primary){
    TrayBinding target;
    if(!findWeChatTray(target))return false;
    RECT r{};
    if(!scan.overflow()&&target.locate(r)&&PtInRect(&primary.chevron,{(r.left+r.right)/2,(r.top+r.bottom)/2})){
        if(!createButtons(scan,primary))return false;
    }
    return activateBoundIcon(scan,primary,target);
}
