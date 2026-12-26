'use strict';
/** 用量页：今日/7日/30日、工具堆叠、输入/输出/缓存细分、限额、来源可信度、CSV 导出。
 *  信息层级参照 Token Monitor：首页精简，可下钻分组。数字必须能溯源。
 */
(() => {
  const api = window.api;
  const view = document.getElementById('view-usage');
  const active = () => !document.hidden && document.getElementById('view-agents').classList.contains('active');
  view.innerHTML = `
    <section class="card" id="u-limits-card">
      <div class="usage-section-head"><h2>Codex 账户额度</h2>
        <button class="btn small" id="u-refresh-limits">刷新额度</button>
        <button class="btn small" id="u-sessions">查看会话</button>
      </div>
      <div id="u-limits">正在读取额度…</div>
      <div class="muted" id="u-limits-fresh" role="status"></div>
    </section>

    <div class="usage-hero">
      <div class="stat"><div class="l">今日 Token</div><strong class="v" id="u-today-total">—</strong><small id="u-today-exact"></small></div>
      <div class="stat"><div class="l">昨日 Token</div><strong class="v" id="u-yesterday-total">—</strong><small id="u-yesterday-exact"></small></div>
      <div class="stat"><div class="l">今日费用估算</div><strong class="v" id="u-today-cost">—</strong><small id="u-cost-note"></small></div>
    </div>

    <div class="card">
      <div class="usage-section-head"><h3>近 7 日趋势</h3>
        <div class="legend"><span class="it"><span class="sw in"></span>输入（含缓存）</span><span class="it"><span class="sw out"></span>输出</span></div>
      </div>
      <div class="usage-bars" id="u-chart"></div>
      <div class="usage-detail" id="u-chart-detail" aria-live="polite"></div>
    </div>

    <div class="card usage-heatmap-card">
      <div class="usage-section-head"><h3>活跃热力图</h3><div class="usage-range" role="group" aria-label="热力图时间范围"><button class="active" data-days="90">3 个月</button><button data-days="180">6 个月</button><button data-days="365">1 年</button></div></div>
      <div class="usage-detail" id="u-heatmap-detail" aria-live="polite"></div>
      <div class="usage-heatmap-scroll"><div class="usage-months" id="u-months"></div><div class="usage-heatmap" id="u-heatmap" role="grid" aria-label="每日 Token 使用热力图"></div></div>
      <div class="usage-heatmap-legend"><span>少</span><i data-level="0"></i><i data-level="1"></i><i data-level="2"></i><i data-level="3"></i><i data-level="4"></i><span>多</span></div>
    </div>

    <div class="card">
      <h3>按工具</h3>
      <div id="u-tools"></div>
    </div>

    <div class="card">
      <h3>按模型（30 日）</h3>
      <div id="u-models"></div>
      <p class="muted">单价为每百万 Token 的美元价格。按 API 标准价估算，未定价的请求仅统计用量。费用与账户额度分别计算，以实际账单为准。</p>
    </div>

    <div class="actionbar">
      <button class="btn" id="u-export">导出 CSV</button>
      <span class="muted" id="u-fresh"></span>
    </div>`;

  const TOOL_COLORS = { codex: '#9bb7ae', zcode: '#8d9eb5', workbuddy: '#baacb7' };
  const TOOL_NAMES = { codex: 'Codex', zcode: 'ZCode', workbuddy: 'WorkBuddy' };
  let heatmapDays = [];
  let rangeDays = 90;
  let limitSnapshot=null,limitStatus={};
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const exact = (n) => (n || 0).toLocaleString('zh-CN');
  const tokens = (n) => n >= 1e8 ? (n / 1e8).toFixed(2) + ' 亿' : n >= 1e4 ? (n / 1e4).toFixed(2) + ' 万' : exact(n);
  const total = d => d.input + d.output;
  const emptyDay = key => ({ key, input: 0, output: 0, cacheRead: 0, requests: 0, cost: 0 });
  const unpriced = d => d.requests > 0 && d.unknownCostRequests === d.requests;
  const fee = d => unpriced(d) ? '未定价' : (d.unknownCostRequests ? '部分 ' : '') + UI.fmtCost(d.cost);
  const describeDay = d => [
    d.key, '合计 ' + exact(total(d)), '输入 ' + exact(d.input), '其中缓存 ' + exact(d.cacheRead),
    '输出 ' + exact(d.output), exact(d.requests) + ' 次请求', '估算 ' + fee(d)
  ].join(' · ');

  // Preserve the chosen date and keyboard focus while new usage arrives.
  const selection = { chart: null, heatmap: null };
  function bindDay(el, day, group, grid) {
    el.title = describeDay(day);
    el.dataset.date = day.key;
    el.setAttribute('aria-label', el.title);
    const details = view.querySelector('#u-' + group + '-detail');
    const show = () => { details.textContent = el.title; };
    const choose = () => {
      grid.querySelector('.selected')?.classList.remove('selected');
      selection[group] = day.key;
      el.classList.add('selected');
      show();
    };
    el.addEventListener('mouseenter', show);
    el.addEventListener('focus', show);
    el.addEventListener('click', choose);
    if (selection[group] === day.key) choose();
  }
  function defaultDay(grid, group) {
    const current = grid.querySelector('.selected') || grid.lastElementChild;
    if (current) view.querySelector('#u-' + group + '-detail').textContent = current.title;
    grid.onmouseleave = grid.onfocusout = () => {
      const selected = grid.querySelector('.selected') || grid.lastElementChild;
      if (selected) view.querySelector('#u-' + group + '-detail').textContent = selected.title;
    };
  }

  function renderHeatmap() {
    const byDate = new Map(heatmapDays.map((d) => [d.key, d]));
    const grid = view.querySelector('#u-heatmap');
    const months = view.querySelector('#u-months');
    const end = new Date(); end.setHours(0, 0, 0, 0);
    const start = new Date(end); start.setDate(start.getDate() - rangeDays + 1);
    const first = new Date(start); first.setDate(first.getDate() - first.getDay());
    const counts = heatmapDays.map((d) => d.input + d.output).filter(Boolean).sort((a, b) => a - b);
    const high = counts[Math.floor(counts.length * .8)] || 1;
    const levelOf = n => !n ? 0 : Math.min(4, Math.max(1, Math.ceil(n / high * 3)));
    // Keep the existing controls when a live update only changes the counts.
    const period = dayKey(end) + '/' + rangeDays;
    if (grid.dataset.period === period) {
      for (const cell of grid.children) {
        if (cell.disabled) continue;
        const day = byDate.get(cell.dataset.date) || emptyDay(cell.dataset.date);
        const level = String(levelOf(total(day)));
        if (cell.dataset.level !== level) cell.dataset.level = level;
        const label = describeDay(day);
        if (cell.title !== label) {
          cell.title = label;
          cell.setAttribute('aria-label', label);
        }
      }
      defaultDay(grid, 'heatmap');
      return;
    }
    grid.dataset.period = period;
    grid.replaceChildren();
    months.replaceChildren();
    let col = 0;
    let lastMonth = null;
    for (let day = new Date(first); day <= end; day.setDate(day.getDate() + 1)) {
      const key = dayKey(day);
      const d = byDate.get(key) || emptyDay(key);
      const level = levelOf(total(d));
      const cell = document.createElement('button');
      cell.type = 'button'; cell.className = 'usage-day'; cell.dataset.level = String(level);
      cell.setAttribute('role', 'gridcell');
      if (day < start) { cell.classList.add('outside'); cell.disabled = true; }
      else bindDay(cell, d, 'heatmap', grid);
      grid.appendChild(cell);
      if (day.getDay() === 0) {
        const labelDate = day < start ? start : day;
        const month = labelDate.getMonth();
        if ((day.getDate() <= 7 || col === 0) && month !== lastMonth && (col !== 1 || month === start.getMonth())) {
          const m = document.createElement('span'); m.textContent = `${month + 1}月`;
          m.style.left = `calc(var(--step) * ${col})`; months.appendChild(m);
          lastMonth = month;
        }
        col++;
      }
    }
    defaultDay(grid, 'heatmap');
    grid.style.setProperty('--weeks', String(col));
    months.style.setProperty('--weeks', String(col));
    grid.parentElement.scrollLeft = grid.parentElement.scrollWidth;
  }

  view.querySelectorAll('.usage-range button').forEach((btn) => btn.addEventListener('click', () => {
    rangeDays = Number(btn.dataset.days);
    view.querySelectorAll('.usage-range button').forEach((b) => b.classList.toggle('active', b === btn));
    renderHeatmap();
  }));

  function render(u) {
    if (!u) return;
    heatmapDays = u.heatmapDays || u.perDay || [];
    renderHeatmap();
    const byDate = new Map((u.perDay || []).map((d) => [d.key, d]));
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(today); dt.setDate(dt.getDate() - 6 + i);
      const key = dayKey(dt);
      return byDate.get(key) || emptyDay(key);
    });
    for (const [name,day] of [['today', u.today || days[6]], ['yesterday', u.yesterday || days[5]]]) {
      const value = view.querySelector('#u-' + name + '-total');
      value.textContent = u.totalFacts ? tokens(total(day)) : '—';
      value.title = describeDay({...day, key: name === 'today' ? days[6].key : days[5].key});
      view.querySelector('#u-' + name + '-exact').textContent = u.totalFacts ? exact(total(day)) : '暂无记录';
    }
    const d = u.today || days[6];
    view.querySelector('#u-today-cost').textContent = !u.totalFacts ? '—' : unpriced(d) ? '未定价' : UI.fmtCost(d.cost);
    view.querySelector('#u-cost-note').textContent = d.unknownCostRequests
      ? (unpriced(d) ? '' : '部分估算 · ') + exact(d.unknownCostRequests) + ' 次未定价'
      : 'API 标准价 · 美元';
    for (const id of ['u-chart', 'u-models', 'u-tools', 'u-heatmap']) view.querySelector('#'+id).closest('.card').hidden = !u.totalFacts;
    if (!u.totalFacts) {
      view.querySelector('#u-fresh').textContent = '暂无用量记录，启动 Agent 会话后自动采集。';
      return;
    }

    const chart = view.querySelector('#u-chart');
    const max = Math.max(...days.map(total), 1);
    const focused = chart.contains(document.activeElement) && document.activeElement.dataset.date;
    chart.replaceChildren();
    for (const day of days) {
      const bar = document.createElement('button');
      bar.type = 'button'; bar.className = 'usage-bar';
      bar.innerHTML = `<span class="usage-bar-value">${tokens(total(day))}</span>
        <span class="usage-bar-stack"><i class="out" style="height:${day.output/max*100}%"></i><i class="in" style="height:${day.input/max*100}%"></i></span>
        <span class="usage-bar-date">${day.key.slice(5).replace('-', '/')}</span>`;
      bindDay(bar, day, 'chart', chart);
      chart.appendChild(bar);
    }
    defaultDay(chart, 'chart');
    if (focused) chart.querySelector('[data-date="' + focused + '"]')?.focus({preventScroll:true});

    // 按工具
    const toolsEl = view.querySelector('#u-tools');
    toolsEl.innerHTML = '';
    const maxTool = Math.max(...u.perTool.map((t) => t.input + t.output), 1);
    for (const t of u.perTool) {
      const row = document.createElement('div');
      row.className = 'usage-row tool-row';
      const pct = ((t.input + t.output) / maxTool) * 100;
      const metric = (label, data) => data
        ? `<span class="val" title="${exact(total(data))}">${label} <b>${tokens(total(data))}</b></span>` : '';
      row.innerHTML = `
        <strong class="nm">${UI.esc(TOOL_NAMES[t.key] || t.key)}</strong>
        <div class="tool-track">
          <div style="width:${pct}%;height:100%;background:${TOOL_COLORS[t.key] || '#AAB3C4'}"></div>
        </div>
        <strong class="model-cost" title="30 日估算费用">${fee(t)}</strong>
        <div class="tool-days">
          ${metric('今日', t.today)}${metric('昨日', t.yesterday)}${metric('30 日', t)}
          <span class="val">30 日输入 ${tokens(t.input)} · 输出 ${tokens(t.output)}</span>
        </div>`;
      toolsEl.appendChild(row);
    }
    if (!u.perTool.length) toolsEl.innerHTML = '<div class="muted">暂无数据</div>';

    // 按模型
    const modelsEl = view.querySelector('#u-models');
    modelsEl.innerHTML = '';
    for (const m of u.perModel) {
      const row = document.createElement('div');
      row.className = 'usage-row model-row';
      const p = m.rates;
      const rates = p ? `输入 $${p.in} · 缓存 $${p.cached ?? p.in} · 输出 $${p.out}` : '暂无参考价';
      row.innerHTML = `
        <strong class="nm" title="${UI.esc(m.key)}">${UI.esc(m.key.replace(/\/ unknown$/, '/ 模型未记录'))}</strong>
        <strong class="model-cost">${fee(m)}</strong>
        <span class="val">输入 ${tokens(m.input)} · 其中缓存 ${tokens(m.cacheRead)} · 输出 ${tokens(m.output)}</span>
        <span class="val">单价　${UI.esc(rates)}</span>`;
      modelsEl.appendChild(row);
    }

    view.querySelector('#u-fresh').textContent =
      `本机日志 · ${exact(u.totalFacts)} 条记录 · ${u.lastTimestamp ? UI.ago(u.lastTimestamp) + '更新' : '暂无记录'}`;
  }

  function renderLimits(snap) {
    limitSnapshot=snap;

    const el = view.querySelector('#u-limits');
    const limits = snap?.limits || {};
    const entries = Object.entries(limits);

    el.innerHTML = '';
    for (const [provider, l] of entries) {
      for (const [k, scope] of [['primary', '短期窗口'], ['secondary', '长期窗口']]) {
        const x = l[k];
        if (!x || typeof x.usedPercent!=='number') continue;
        const expired=x.resetsAt && x.resetsAt*1000<=Date.now();
        const label=x.windowMinutes>=1440?`${Math.round(x.windowMinutes/1440)} 天窗口`:x.windowMinutes?`${x.windowMinutes/60} 小时窗口`:scope;
        const resets = x.resetsAt ? new Date(x.resetsAt * 1000).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
        const row = document.createElement('div');
        row.className = 'usage-window';
        const used = Math.max(0, Math.min(100, x.usedPercent));
        const remaining = +(100 - used).toFixed(2);
        const title = (provider === 'codex' ? '' : (TOOL_NAMES[provider] || provider) + ' · ') + label;
        row.innerHTML = `
          <div><strong>${UI.esc(title)}</strong><strong>${expired?'等待刷新':`剩余 ${remaining}%`}</strong></div>
          <div class="limit-bar"><div style="width:${expired ? 0 : remaining}%"></div></div>
          <div class="muted"><span>${expired ? '已到重置时间' : `已用 ${used}%`}</span><span>${resets === '—' ? '重置时间未知' : resets + ' 重置'}</span></div>`;
        el.appendChild(row);
      }
    }
    if (!el.childElementCount) el.textContent = '暂无额度记录，点击刷新查询当前 Codex 账户。';
    renderLimitStatus();
  }

  function renderLimitStatus(status=limitStatus) {
    limitStatus=status||{};
    const button=view.querySelector('#u-refresh-limits');button.disabled=!!limitStatus.refreshing;button.textContent=limitStatus.refreshing?'查询中…':'刷新额度';
    const observed=limitSnapshot?.limits?.codex;
    const line=observed?`${observed.source==='api'?'账户查询':'会话日志'} · ${new Date(observed.observedAt).toLocaleTimeString('zh-CN')} 更新 · 每分钟刷新`:'仅查询额度，不发起模型请求';
    view.querySelector('#u-limits-fresh').textContent=line+(limitStatus.error?` · ${limitStatus.error}`:'');
  }
  view.querySelector('#u-refresh-limits').addEventListener('click',async()=>{
    renderLimitStatus({...limitStatus,refreshing:true});
    try{const r=await api.limitsRefresh();renderLimits(r.snapshot);renderLimitStatus(r.status);}catch(e){renderLimitStatus({...limitStatus,refreshing:false,error:e.message});}
  });
  api.onLimitsStatus?.(status => { if (active()) renderLimitStatus(status); });

  view.querySelector('#u-export').addEventListener('click', async () => {
    const r = await api.usageExport();
    if (r.ok) UI.toast('已导出 ' + r.path);
  });

  let revision = 0;
  function update(u) {
    if (!active()) return;
    revision++;
    render(u);
  }
  async function refresh() {
    const id = ++revision;
    try {
      const u = await api.usageAggregate();
      if (id === revision && active()) render(u);
    } catch {
      if (id === revision) view.querySelector('#u-fresh').textContent = '读取用量失败，请刷新重试。';
    }
  }
  api.onUsageUpdated(update);
  api.onAgentsSnapshot(snap => { if (active()) renderLimits(snap); });
  let nextDay;
  function onHidden() {
    clearTimeout(nextDay);
    revision++;
  }
  function onShown() {
    onHidden();
    if (!active()) return;
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    nextDay = setTimeout(onShown, Math.max(100, midnight.getTime() - Date.now() + 100));
    refresh();
    api.agentsSnapshot().then(snap => { if (active()) renderLimits(snap); });
    api.limitsStatus?.().then(status => { if (active()) renderLimitStatus(status); });
  }
  document.addEventListener('visibilitychange', onShown);
  window.TABS.usage = { onShown, onHidden };
})();
