'use strict';
/** 设置页（齿轮入口，非页签）：模型服务、顶部精灵、热键、Agent 监控、可选连接、隐私。 */
(() => {
  const api = window.api;
  const view = document.getElementById('view-settings');
  let settings = null;

  let building=null,desktopPanel=null,selectGroup=null;
  function build(){if(building)return building;building=render().catch(error=>{view.replaceChildren();UI.toast('设置加载失败：'+error.message,true);}).finally(()=>{building=null;});return building;}
  async function render() {
    desktopPanel?.destroy();desktopPanel=null;
    settings = await api.getSettings();
    const hasKey = await api.hasSecret('llmApiKey');
    const [voices,hasSpeech,hasChat]=await Promise.all([api.voiceOptions(),api.hasSecret('petVoiceApiKey'),api.hasSecret('conversationApiKey')]);
    const clean = await api.textCleanStatus();
    const edition=await api.appEdition?.()||{coding:true};
    const hk = settings.hotkeys || {};
    const capture = settings.capture || {};
    const ag = settings.agents || {};
    const llm = settings.llm || {};
    const cal = settings.calendar || {};
    const feedback={enabled:true,volume:.24,...settings.feedback,pack:'mochi'};
    const system = await api.systemState();

    view.innerHTML = `
      <div class="settings-top" style="align-items:center;justify-content:space-between;margin-bottom:12px">
        <h3><span data-icon="Setting" data-size="20"></span> 设置</h3>
        <button class="btn small" id="st-back">返回（Esc）</button>
      </div>
      <button type="button" id="st-desktop" data-rain-glass="light">
        <picture><source media="(prefers-reduced-motion:reduce)" srcset="../../assets/icons/feimo-orb.png"><img width="42" height="42" alt="" src="../../assets/icons/feimo-orb.webp"></picture>
        <span><strong>FeiMo助手 · 桌面</strong><small>Dock、液态玻璃与通知气泡</small></span>
      </button>

      <div class="settings-section">
        <h4><span data-icon="Volume" data-size="16"></span> 伙伴提示音</h4>
        <div class="card">
          <div class="switch"><span class="lbl">状态提示音<span class="sub">开始前弹泡、完成后金币；语音采集期间安静</span></span><label class="toggle"><input type="checkbox" id="st-feedback-enabled" ${feedback.enabled?'checked':''}/><span class="track"></span><span class="knob"></span></label></div>
          <div class="field"><label>声音风格</label><select id="st-feedback-pack"><option value="mochi">Mochi · 氛围音效</option></select></div>
          <div class="field"><label>提示音音量 <span id="st-feedback-level">${Math.round(feedback.volume*100)}%</span></label><input id="st-feedback-volume" type="range" min="0" max="100" value="${Math.round(feedback.volume*100)}"/></div>
          <button class="btn small" id="st-feedback-preview">试听</button><span class="hint">能量 · 弹泡 · 金币</span>
        </div>
      </div>
      <div class="settings-section">
        <h4><span data-icon="Widget" data-size="16"></span> Windows 启动</h4>
        <div class="card">
          <div class="switch"><span class="lbl">开机自启动<span class="sub">新安装默认开启；可随时关闭，登录 Windows 后自动启动</span></span>
            <label class="toggle"><input type="checkbox" id="st-startup" ${system.openAtLogin ? 'checked' : ''}/><span class="track"></span><span class="knob"></span></label></div>
          <button class="btn" id="st-shortcut">创建桌面快捷方式</button>
        </div>
      </div>

      <div class="settings-section">
        <h4><span data-icon="Cpu" data-size="16"></span> 模型服务（问答）</h4>
        <div class="card">
          <div class="field"><label>接口地址（OpenAI 兼容 /chat/completions）</label>
            <input type="text" id="st-baseurl" placeholder="https://api.openai.com/v1" value="${UI.esc(llm.baseUrl || '')}"/>
          </div>
          <div class="field"><label>模型名</label>
            <input type="text" id="st-model" placeholder="例如 gpt-5-mini / glm-5 / deepseek-chat" value="${UI.esc(llm.model || '')}"/>
          </div>
          <div class="field"><label>API 密钥 <span class="badge ${hasKey ? 'done' : ''}" id="st-key-state">${hasKey ? '本机已保存' : '未设置'}</span></label>
            <input type="password" id="st-key" autocomplete="new-password" placeholder="${hasKey ? '••••••••（输入新密钥才会替换）' : '填写 API 密钥'}"/>
            <div class="hint" id="st-key-hint">${hasKey ? '密钥已加密保存在本机，重启后仍可使用；为安全起见，这里不显示原文。' : '保存后加密存放在本机，重启后继续使用。'}</div>
          </div>
          <div class="field"><label>系统提示词（可选）</label>
            <input type="text" id="st-sys" placeholder="例：你是简洁的桌面助手，回答不超过 200 字" value="${UI.esc(llm.systemPrompt || '')}"/>
          </div>
          <button class="btn primary" id="st-save-llm">保存模型配置</button>
          <button class="btn" id="st-test-llm">测试连接</button>
        </div>
      </div>

      <div class="settings-section">
        <h4><span data-icon="Broom" data-size="16"></span> AI 文字清洗</h4>
        <div class="card">
          <p>DeepSeek V4.1 Flash · 非思考模式。文字快捷清洗、OCR 后清洗与工作台共用此服务。</p>
          <p class="muted">图片仍在本地识别；待清洗的正文发送到 DeepSeek。清洗失败保留原文，不覆盖剪贴板。</p>
          <div class="field"><label>DeepSeek API 密钥 <span class="badge ${clean.configured?'done':''}" id="st-clean-state">${clean.configured?'可用':'未设置'}</span></label>
            <input type="password" id="st-clean-key" autocomplete="new-password" placeholder="填写专用密钥；留空保留当前配置">
            <div class="hint" id="st-clean-hint">${UI.esc(clean.credentialLabel)} · 密钥仅在本机加密保存，不随开源版本分发。</div>
          </div>
          <div class="actionbar"><button class="btn primary" id="st-save-clean">保存清洗密钥</button><button class="btn" id="st-test-clean">测试清洗</button></div>
          <details style="margin-top:12px"><summary>查看规范化清洗提示词</summary><div class="field" style="margin-top:10px"><textarea readonly rows="8" aria-label="文字清洗提示词">${UI.esc(clean.prompt)}</textarea></div></details>
        </div>
      </div>

      <div class="settings-section">
        <h4><span data-icon="Image" data-size="16"></span> 区域截图与识别</h4>
        <div class="card">
          <p>Ctrl + Shift + A 选区截图 · 标注、马赛克、取色、保存和复制</p>
          <div class="field"><label>识别服务</label><select id="st-capture-backend"><option value="rapid" ${!capture.backend||capture.backend==='rapid'?'selected':''}>快速本机 OCR · 文字 / 表格 / 公式</option><option value="xiaomi" ${capture.backend==='xiaomi'?'selected':''}>本机 Xiaomi-OCR-0（备选）</option><option value="qwen" ${capture.backend==='qwen'?'selected':''}>在线 Qwen 视觉模型</option></select></div>
          <div id="st-capture-xiaomi"><div class="field"><label>本机运行方式</label><select id="st-capture-transport"><option value="ollama" ${capture.transport!=='openai'?'selected':''}>Ollama</option><option value="openai" ${capture.transport==='openai'?'selected':''}>SGLang / vLLM（OpenAI 兼容）</option></select></div>
          <div class="field"><label>本机服务地址</label><input id="st-capture-local-url" value="${UI.esc(capture.localUrl||'http://127.0.0.1:11434')}"></div>
          <div class="field"><label>本机模型名称</label><input id="st-capture-local-model" value="${UI.esc(capture.localModel||'longwayxu/xiaomi-ocr-0:bf16')}"></div>
          </div><div class="field"><label>在线服务地址</label><input id="st-capture-url" value="${UI.esc(capture.url||'https://dashscope.aliyuncs.com/compatible-mode/v1')}"></div>
          <div class="field"><label>在线模型名称</label><input id="st-capture-model" value="${UI.esc(capture.model||'qwen3-vl-plus')}"></div>
          <div class="field"><label>在线 Qwen 识别专用密钥</label><input type="password" autocomplete="new-password" id="st-capture-key" placeholder="留空保留已保存的密钥"></div>
          <p class="muted">快速本机模式优先用 Windows 提取文字。复杂图片可选「增强识别」，表格和公式按需加载专用模型。本机模式不上传图片，清洗和翻译仅将识别文字发送到已配置的 DeepSeek。在线模式会向 Qwen 发送选区图片。</p>
          <div class="actionbar"><button class="btn primary" id="st-capture-save">保存识别配置</button><button class="btn" id="st-capture-check">检查本机模型</button><button class="btn" id="st-capture-guide">部署指引</button></div>
          <p class="hint" id="st-capture-status" role="status"></p>
        </div>
      </div>

      <div class="settings-section">
        <h4><span data-icon="Paw" data-size="16"></span> 顶部通知</h4>
        <div class="card">
          <p class="muted">双击顶部通知可调整字号、颜色与透明度。</p>

        </div>
      </div>

      <div class="settings-section">
        <h4><span data-icon="ChatDots" data-size="16"></span> 主动提醒</h4>
        <div class="card">
          <div class="switch"><span class="lbl">悬浮对话<span class="sub">通过顶部气泡提醒，${edition.coding===false?'日程更新时主动说话':'日程和 Coding 更新时主动说话'}</span></span>
            <label class="toggle"><input type="checkbox" id="st-speech" ${settings.ui?.companionSpeech !== false ? 'checked' : ''}/><span class="track"></span><span class="knob"></span></label></div>
        </div>
      </div>

      <div class="settings-section">
        <h4><span data-icon="Keyboard" data-size="16"></span> 全局热键</h4>
        <div class="card">
          <div class="hotkey-row"><span class="lbl">唤起 / 收起工作栏</span><input type="text" id="st-hk1" value="${UI.esc(hk.show || '')}"/></div>
          <div class="hotkey-row"><span class="lbl">文本清洗并复制结果</span><input type="text" id="st-hk2" value="${UI.esc(hk.processClipboard || 'Alt+Shift+O')}"/></div>
          <div class="hotkey-row"><span class="lbl">图片提字并复制结果</span><input type="text" id="st-hk3" value="${UI.esc(hk.ocrClipboard || 'Alt+Shift+T')}"/></div>
          <div class="hotkey-row"><span class="lbl">区域截图</span><input type="text" id="st-hk4" value="${UI.esc(hk.capture||'Ctrl+Shift+A')}"/></div>
          <div class="hint" style="margin-top:6px">格式：Alt+Shift+P / Ctrl+Alt+T 等；保存后立即生效，冲突时注册失败不提示覆盖</div>
          <button class="btn primary" id="st-save-hk" style="margin-top:8px">保存热键</button>
        </div>
      </div>

      <div class="settings-section">
        <h4><span data-icon="CodeSquare" data-size="16"></span> Agent 监控</h4>
        <div class="card">
          <div class="switch"><span class="lbl">Codex（~/.codex/sessions）</span>
            <label class="toggle"><input type="checkbox" class="st-src" data-src="codex" ${ag.sources?.codex === true ? 'checked' : ''}/><span class="track"></span><span class="knob"></span></label></div>
          <div class="switch"><span class="lbl">ZCode（~/.zcode/cli/rollout）</span>
            <label class="toggle"><input type="checkbox" class="st-src" data-src="zcode" ${ag.sources?.zcode === true ? 'checked' : ''}/><span class="track"></span><span class="knob"></span></label></div>
          <div class="switch"><span class="lbl">WorkBuddy（~/.workbuddy）</span>
            <label class="toggle"><input type="checkbox" class="st-src" data-src="workbuddy" ${ag.sources?.workbuddy === true ? 'checked' : ''}/><span class="track"></span><span class="knob"></span></label></div>
          <div class="switch"><span class="lbl">事件通知<span class="sub">完成/等待输入/失败时弹系统通知</span></span>
            <label class="toggle"><input type="checkbox" id="st-mute" ${!ag.muteNotifications ? 'checked' : ''}/><span class="track"></span><span class="knob"></span></label></div>
          <div class="hint">只读观察，不会修改任何 Agent 的配置或写入 hooks；重启应用后生效</div>
        </div>
      </div>


      <div class="settings-section" data-group="connections">
        <h4>在线服务</h4>
        <div class="card">
          <div class="switch"><span class="lbl">在线歌词<span class="sub">将歌曲名和歌手发送给网易云音乐查找歌词。关闭后仍显示本机播放进度。</span></span>
            <label class="toggle"><input type="checkbox" id="online-lyrics" ${settings.network?.lyrics===true?'checked':''}/><span class="track"></span><span class="knob"></span></label>
          </div>
          <div class="field"><label>千问问答 · 百炼 API Key</label><input type="password" autocomplete="new-password" id="qa-key" placeholder="${hasChat?'已保存在本机，留空保持':'仅用于快捷问答的千问模型'}"></div>
          <div class="field"><label>桌宠朗读</label><select id="pet-provider"></select></div>
          <div id="pet-options">
            <div class="field"><label>音色</label><select id="pet-voice"></select></div>
            <div class="field"><label>百炼地域或工作空间地址</label><input type="url" id="pet-endpoint"></div>
            <div class="field"><label>朗读专用 API Key</label><input type="password" autocomplete="new-password" id="pet-key" placeholder="${hasSpeech?'已保存在本机，留空保持':'不会借用语音输入密钥'}"></div>
          </div>
          <div class="btnbar"><button type="button" class="btn primary" id="save-services">保存在线服务</button>
            <button type="button" class="btn" id="clear-services">清除问答和朗读密钥</button></div>
        </div>
      </div>
      <div class="settings-section">
        <h4><span data-icon="ShieldLock" data-size="16"></span> 隐私</h4>
        <div class="card">
          <div class="switch"><span class="lbl">保存问答历史<span class="sub">仅保存在本机；关闭后重启清空</span></span>
            <label class="toggle"><input type="checkbox" id="st-hist" ${settings.privacy?.saveChatHistory !== false ? 'checked' : ''}/><span class="track"></span><span class="knob"></span></label></div>
          <div style="display:flex;gap:8px;margin-top:8px">
            <button class="btn small danger" id="st-clear-chat">清空问答历史</button>
            <button class="btn small danger" id="st-clear-usage">清理 1 年前用量数据</button>
          </div>
          <div class="hint" style="margin-top:8px">
            本地优先：剪贴板仅在点击/热键时读取；OCR 本地运行；密钥存于 Windows 凭据（DPAPI）；
            用量统计不记录 prompt 与回复内容。
          </div>
        </div>
      </div>

      <div class="settings-section">
        <h4><span data-icon="InfoCircle" data-size="16"></span> 关于</h4>
        <div class="card muted">
          FeiMo助手 v${UI.esc(system.version)} · Opal Desk<br/>
            形象：FeiMo助手 · Rive · 原创黑色圆形伙伴<br/>
          参考：Ping Island 状态优先级思路 · Token Monitor 用量信息层级（Apache-2.0 / MIT，未复制代码）
        </div>
      </div>`;

    // ---------- 事件 ----------
    if(edition.coding===false)view.querySelector('#st-mute')?.closest('.settings-section')?.remove();
    const desktopSection=document.createElement('section');desktopSection.className='settings-section';desktopSection.dataset.group='desktop';desktopSection.innerHTML='<h4>桌面卡片</h4><div class="desktop-widget-manager"></div>';view.append(desktopSection);desktopPanel=window.FeimoDesktopSettings?.mount(desktopSection.lastElementChild,{api});
    const categories = [['desktop','桌面卡片'],['general','常规'],['model','模型'],['shortcuts','快捷键'],['connections','连接'],['privacy','隐私']];
    const nav = document.createElement('nav'); nav.className = 'settings-nav'; nav.setAttribute('aria-label', '设置分类');
    const connectionSection=document.createElement('section');connectionSection.className='settings-section';connectionSection.innerHTML='<h4>服务连接</h4><div class="settings-connections-panel"></div>';view.append(connectionSection);await FeimoConnections.mount(connectionSection.lastElementChild);const topTools=connectionSection.querySelector('.connection-settings>.card'),topSection=document.createElement('section');topSection.className='settings-section';topSection.dataset.group='general';topSection.innerHTML='<h4>顶部快捷入口</h4><p class="hint">选择顶部胶囊展开时显示的快捷入口。</p>';topTools.querySelector('h3')?.remove();topSection.append(topTools);topSection.className='settings-subsection';topSection.querySelector('h4').outerHTML='<h5>顶部快捷入口</h5>';view.querySelector('#st-speech').closest('.settings-section').append(topSection);const sections = [...view.querySelectorAll('.settings-section')];
    sections.forEach(section => {
      const title = section.querySelector('h4').textContent;
      section.dataset.group ||= /模型|AI 文字清洗|区域截图与识别/.test(title) ? 'model' : /全局热键/.test(title) ? 'shortcuts' : /Agent|服务连接/.test(title) ? 'connections' : /隐私/.test(title) ? 'privacy' : 'general';
    });
    function showGroup(group) {
      const desktop=view.querySelector('#st-desktop');
      if(desktop)desktop.hidden=group!=='general';
      sections.forEach(section => {
        section.hidden = section.dataset.group !== group;
        if(desktop)for(const panel of section.querySelectorAll(':scope > .card')){
          if(section.hidden)delete panel.dataset.rainGlass;
          else panel.dataset.rainGlass='light';
        }
      });
      nav.querySelectorAll('button').forEach(button => { button.classList.toggle('active', button.dataset.settingsGroup === group); button.setAttribute('aria-pressed', button.dataset.settingsGroup === group); });
      view.scrollTop = 0;
    }
    selectGroup=showGroup;
    for (const [id,label] of categories) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.settingsGroup = id; button.textContent = label;
      button.addEventListener('click', () => showGroup(id)); nav.appendChild(button);
    }
    const order=['顶部精灵与气泡','主动提醒','伙伴提示音','Windows 启动'];sections.sort((a,b)=>{const x=order.indexOf(a.querySelector('h4').textContent.trim()),y=order.indexOf(b.querySelector('h4').textContent.trim());return (x<0?order.length:x)-(y<0?order.length:y);});sections.forEach(section=>view.append(section));view.querySelector('.settings-top').after(nav);showGroup('general');
    view.querySelector('#st-back').addEventListener('click', () => window.switchTab('chat'));
    view.querySelector('#st-desktop')?.addEventListener('click',()=>window.switchTab('desktop'));

    view.querySelector('#st-feedback-pack').value=feedback.pack;
    const saveFeedback=async()=>{const volume=Number(view.querySelector('#st-feedback-volume').value)/100;view.querySelector('#st-feedback-level').textContent=Math.round(volume*100)+'%';await api.setSettings({feedback:{enabled:view.querySelector('#st-feedback-enabled').checked,pack:view.querySelector('#st-feedback-pack').value,volume}});};
    for(const id of ['enabled','pack','volume'])view.querySelector('#st-feedback-'+id).addEventListener('change',saveFeedback);
    view.querySelector('#st-feedback-preview').onclick=async()=>{await saveFeedback();await api.feedbackPreview();};


    for (const [id, key] of [['#st-speech', 'companionSpeech']]) {
      view.querySelector(id).addEventListener('change', async (e) => {
        settings = await api.setSettings({ ui: { ...(settings.ui || {}), [key]: e.target.checked } });
        UI.toast(e.target.checked ? '已开启' : '已关闭');
      });
    }


    // 模型服务
    view.querySelector('#st-startup').addEventListener('change', async e => {
      try { settings = await api.setSettings({ system: { openAtLogin: e.target.checked } }); UI.toast(e.target.checked ? '已开启开机自启动' : '已关闭开机自启动'); }
      catch (error) { e.target.checked = !e.target.checked; UI.toast(error.message, true); }
    });
    view.querySelector('#st-shortcut').addEventListener('click', async () => {
      try { await api.createDesktopShortcut(); UI.toast('已添加到桌面'); }
      catch (error) { UI.toast(error.message, true); }
    });
    view.querySelector('#st-save-llm').addEventListener('click', async () => {
      const key = view.querySelector('#st-key').value.trim();
      try {
        settings = await api.setSettings({
          llm: {
            baseUrl: view.querySelector('#st-baseurl').value.trim(),
            model: view.querySelector('#st-model').value.trim(),
            systemPrompt: view.querySelector('#st-sys').value.trim(),
          },
        });
        if (key) await api.setSecret('llmApiKey', key);
        const persisted = await api.hasSecret('llmApiKey');
        view.querySelector('#st-key').value = '';
        view.querySelector('#st-key').placeholder = persisted ? '••••••••（输入新密钥才会替换）' : '填写 API 密钥';
        view.querySelector('#st-key-state').textContent = persisted ? '本机已保存' : '未设置';
        view.querySelector('#st-key-state').classList.toggle('done', persisted);
        view.querySelector('#st-key-hint').textContent = persisted ? '密钥已加密保存在本机，重启后仍可使用；为安全起见，这里不显示原文。' : '保存后加密存放在本机，重启后继续使用。';
        UI.toast('模型配置已保存');
        window.TABS.chat?.build?.();
      } catch (err) { UI.toast('保存失败：' + err.message, true); }
    });
    view.querySelector('#st-test-llm').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = '测试中…';
      const r = await api.llmTest();
      e.target.disabled = false; e.target.textContent = '测试连接';
      UI.toast(r.message, !r.ok);
    });
    view.querySelector('#st-save-clean').addEventListener('click', async()=>{
      try{
        const key=view.querySelector('#st-clean-key').value.trim();if(key)await api.setSecret('textCleanApiKey',key);
        const status=await api.textCleanStatus();view.querySelector('#st-clean-key').value='';
        view.querySelector('#st-clean-state').textContent=status.configured?'可用':'未设置';view.querySelector('#st-clean-state').classList.toggle('done',status.configured);
        view.querySelector('#st-clean-hint').textContent=status.credentialLabel+' · 密钥仅在本机加密保存，不随开源版本分发。';
        UI.toast(status.configured?'清洗配置已保存':'请填写 DeepSeek 密钥',!status.configured);
      }catch(e){UI.toast('保存失败：'+e.message,true);}
    });
    view.querySelector('#st-test-clean').addEventListener('click', async e=>{
      const button=e.currentTarget;button.disabled=true;button.textContent='清洗中…';
      try{const r=await api.textApply('斐 墨 帮 我整理错\n误换行。');UI.toast('连接成功：'+r.output);}
      catch(error){UI.toast(error.message,true);}finally{button.disabled=false;button.textContent='测试清洗';}
    });

    view.querySelector('#st-capture-save').onclick=async()=>{try{
      settings=await api.setSettings({capture:{backend:view.querySelector('#st-capture-backend').value,transport:view.querySelector('#st-capture-transport').value,localUrl:view.querySelector('#st-capture-local-url').value.trim(),localModel:view.querySelector('#st-capture-local-model').value.trim(),url:view.querySelector('#st-capture-url').value.trim(),model:view.querySelector('#st-capture-model').value.trim()}});
      const key=view.querySelector('#st-capture-key');if(key.value.trim()){await api.setSecret('captureApiKey',key.value.trim());key.value='';}UI.toast('截图配置已保存');
    }catch(e){UI.toast(e.message,true);}};
    view.querySelector('#st-capture-check').onclick=async()=>{const output=view.querySelector('#st-capture-status');output.textContent='正在检查…';try{const r=await api.captureStatus();output.textContent=r.ready?'本机模型已就绪：'+r.model:r.error?r.error:r.connected?'服务已启动，模型尚未下载':r.installed?'运行环境已安装，点击提取时自动启动':'本机服务未启动，请按部署指引准备模型';}catch(e){output.textContent=e.message;}};
    view.querySelector('#st-capture-guide').onclick=()=>api.captureGuide();const captureBackend=view.querySelector('#st-capture-backend'),xiaomiOptions=view.querySelector('#st-capture-xiaomi');const showXiaomi=()=>xiaomiOptions.hidden=captureBackend.value!=='xiaomi';captureBackend.addEventListener('change',showXiaomi);showXiaomi();
    // 热键
    view.querySelector('#st-save-hk').addEventListener('click', async () => {
      settings = await api.setSettings({
        hotkeys: {
          ...hk,
          show: view.querySelector('#st-hk1').value.trim() || 'Alt+Shift+P',
          processClipboard: view.querySelector('#st-hk2').value.trim() || 'Alt+Shift+O',
          ocrClipboard: view.querySelector('#st-hk3').value.trim() || 'Alt+Shift+T',
          capture:view.querySelector('#st-hk4').value.trim()||'Ctrl+Shift+A',
        },
      });
      const registered = await api.hotkeyStatus();
      const failed = Object.entries(registered).filter(([, ok]) => !ok).map(([key]) => key);
      UI.toast(registered.paused ? '已保存，退出游戏模式后生效' : failed.length ? `热键冲突或无效：${failed.join('、')}` : '热键已保存并注册', failed.length > 0);
    });

    const field=id=>view.querySelector('#'+id);
    const provider=field('pet-provider'), voice=field('pet-voice');
    provider.add(new Option('使用系统语音',''));
    for (const preset of voices) provider.add(new Option(preset.name,preset.id));
    function updateVoices(){
      const choice=voices.find(p=>p.id===provider.value);
      field('pet-options').hidden=!choice;
      voice.replaceChildren();
      if(!choice)return;
      for(const v of choice.voices)voice.add(new Option(v.name,v.id));
      field('pet-endpoint').value=choice.baseUrl;
    }
    provider.value=settings.petVoice?.provider||'';
    provider.onchange=updateVoices;
    updateVoices();
    if(provider.value){
      voice.value=settings.petVoice.voice;
      field('pet-endpoint').value=settings.petVoice.baseUrl;
    }
    field('save-services').onclick=async()=>{
      try{
        const key=field('pet-key').value.trim();
        if(provider.value&&!key&&!hasSpeech)throw Error('请填写朗读密钥或选择系统语音');
        await api.setSettings({network:{lyrics:field('online-lyrics').checked},
          petVoice:{provider:provider.value,voice:voice.value,baseUrl:field('pet-endpoint').value.trim()}});
        if(key&&provider.value)await api.setSecret('petVoiceApiKey',key);
        const qa=field('qa-key').value.trim();
        if(qa)await api.setSecret('conversationApiKey',qa);
        await build();selectGroup?.('connections');UI.toast('已保存在线服务');
      }catch(e){UI.toast(e.message,true);}
    };
    field('clear-services').onclick=async()=>{
      try{
        await api.setSecret('petVoiceApiKey','');await api.setSecret('conversationApiKey','');
        await api.setSettings({petVoice:{}});await build();selectGroup?.('connections');UI.toast('已清除千问问答和桌宠朗读密钥');
      }catch(e){UI.toast(e.message,true);}
    };
    // Agent 监控
    for (const cb of view.querySelectorAll('.st-src')) {
      cb.addEventListener('change', async () => {
        const sources = {};
        for (const c of view.querySelectorAll('.st-src')) sources[c.dataset.src] = c.checked;
        settings=await api.setSettings({ agents: { ...(settings.agents || {}), sources } });
        UI.toast('已保存，重启应用后生效');
      });
    }
    view.querySelector('#st-mute')?.addEventListener('change', async (e) => {
      settings=await api.setSettings({ agents: { ...(settings.agents || {}), muteNotifications: !e.target.checked } });
      UI.toast(e.target.checked ? '已开启事件通知' : '已静音事件通知');
    });


    // 隐私
    view.querySelector('#st-hist').addEventListener('change', async (e) => {
      await api.setSettings({ privacy: { saveChatHistory: e.target.checked } });
      UI.toast(e.target.checked ? '已开启历史保存' : '已关闭（重启后清空）');
    });
    view.querySelector('#st-clear-chat').addEventListener('click', async () => {
      await api.chatClear();
      UI.toast('问答历史已清空');
      window.TABS.chat?.build?.();
    });
    view.querySelector('#st-clear-usage').addEventListener('click', async () => {
      const r = await api.usagePrune();
      UI.toast(r.ok ? '已清理 1 年前的用量记录' : '清理失败', !r.ok);
    });
  }


  api.onDesktopWidgetSettings?.(async()=>{await build();selectGroup?.('desktop');});
  window.TABS.settings = { build, onShown: () => { if (!view.innerHTML) build(); } };
})();
