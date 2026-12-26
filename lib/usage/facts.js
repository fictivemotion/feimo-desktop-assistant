'use strict';
/** 用量事实存储与聚合（§6.2）。
 *  - UsageFact 追加式入库，dedupKey = sourceEventId，重复采集不重复计数
 *  - 报告值 / 推断值 / 远端限额 三类分开；费用基于价格表估算并显式标注
 *  - 聚合：今日 / 7 日 / 30 日，按工具与模型分组，输入/输出/缓存细分
 */
const { JsonlStore } = require('../store');

/** 每百万 token 估算价格（USD）。仅用于粗略估算，页面必须标注"估算"。 */
const PRICE_TABLE = {
  // OpenAI API Standard, USD per 1M text tokens. No priority/batch or
  // account-plan assumptions. https://developers.openai.com/api/docs/pricing
  'gpt-6.3-astra': { in: 8, cached: 0.4, out: 40 },
  'gpt-6.2-astra': { in: 8, cached: 0.4, out: 40 },
  'gpt-6-astra': { in: 10, cached: 1, out: 50 },
  'gpt-6.2-sol': { in: 2, cached: 0.1, out: 10 },
  'gpt-6.1-sol': { in: 2, cached: 0.1, out: 10 },
  'gpt-6.1-terra': { in: 1, cached: 0.05, out: 5 },
  'gpt-6-luna': { in: 0.1, cached: 0.01, out: 0.5 },
  'gpt-5.5': { in: 5, cached: 0.5, out: 30 },
  'gpt-5.4': { in: 2.5, cached: 0.25, out: 15 },
  'gpt-5.4-mini': { in: 0.75, cached: 0.075, out: 4.5 },
  'gpt-5.3-codex': { in: 1.75, cached: 0.175, out: 14 },
  'gpt-5.2': { in: 1.75, cached: 0.175, out: 14 },
  'gpt-5.2-codex': { in: 1.75, cached: 0.175, out: 14 },
  'gpt-5.1-codex': { in: 1.25, cached: 0.125, out: 10 },
  'gpt-5-codex': { in: 1.25, cached: 0.125, out: 10 },
  'gpt-5': { in: 1.25, cached: 0.125, out: 10 },
  'gpt-5-mini': { in: 0.25, cached: 0.025, out: 2 },
  'gpt-5-nano': { in: 0.05, cached: 0.005, out: 0.4 },
  'gpt-4.1': { in: 2, cached: 0.5, out: 8 },
  'gpt-4o': { in: 2.5, cached: 1.25, out: 10 }, 'gpt-4o-mini': { in: 0.15, cached: 0.075, out: 0.6 },
  'o3': { in: 2, cached: 0.5, out: 8 }, 'o4-mini': { in: 1.1, cached: 0.275, out: 4.4 },
  'claude-sonnet': { in: 3, out: 15 }, 'claude-opus': { in: 15, out: 75 }, 'claude-haiku': { in: 0.8, out: 4 },
  'glm-4.5': { in: 0.6, out: 2.2 }, 'glm-4.6': { in: 0.6, out: 2.2 }, 'glm-4.5-air': { in: 0.2, out: 1.1 },
  'glm-5': { in: 1.2, out: 4.5 }, 'glm-5.3': { in: 1.2, out: 4.5 },
  'deepseek-chat': { in: 0.27, out: 1.1 }, 'deepseek-reasoner': { in: 0.55, out: 2.19 },
  'qwen-max': { in: 1.6, out: 6.4 }, 'qwen-plus': { in: 0.4, out: 1.2 },
  'gemini-2.5-pro': { in: 1.25, out: 10 }, 'gemini-2.5-flash': { in: 0.3, out: 2.5 },
};
const PRICE_VERSION = '2026-12-14-standard';
const priceKeys = Object.keys(PRICE_TABLE).sort((a, b) => b.length - a.length);
function ratesFor(model) {
  if (typeof model !== 'string') return null;
  const m = model.trim().toLowerCase().split('/').pop().replace(/-\d{4}-\d\d-\d\d$/, '');
  if (Object.hasOwn(PRICE_TABLE, m)) return PRICE_TABLE[m];
  // Never charge an unlisted GPT variant at the base model rate.
  const hit = priceKeys.find(k => !/^gpt-|^o\d/.test(k) && m.startsWith(k + '-'));
  return hit ? PRICE_TABLE[hit] : null;
}

const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
function estimateCost(model, input, output, cacheRead = 0) {
  const p = ratesFor(model);
  if (!p) return null;
  const cached = Math.min(count(input), count(cacheRead));
  return ((count(input) - cached) * p.in + cached * (p.cached ?? p.in) + count(output) * p.out) / 1e6;
}

/** 累计快照差分器：对 (sessionKey) 维护上次累计值；计数回退视为重置开新片段。 */
class CumulativeDiffer {
  constructor() { this.last = new Map(); }
  diff(sessionKey, snapshot) {
    const prev = this.last.get(sessionKey);
    this.last.set(sessionKey, snapshot);
    if (!prev) return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reset: true };
    const delta = {};
    let reset = false;
    for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) {
      const d = (snapshot[k] ?? 0) - (prev[k] ?? 0);
      if (d < 0) reset = true;
      delta[k] = Math.max(0, d);
    }
    return reset ? { input: snapshot.input || 0, output: snapshot.output || 0, cacheRead: snapshot.cacheRead || 0, cacheWrite: snapshot.cacheWrite || 0, reset: true } : { ...delta, reset: false };
  }
}

function localDay(date) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
}
function emptyTotals() {
  return { input:0, output:0, cacheRead:0, cacheWrite:0, requests:0, cost:0, unknownCostRequests:0 };
}
function merge(target, value) {
  target.input += value.input;
  target.output += value.output;
  target.cacheRead += value.cacheRead;
  target.cacheWrite += value.cacheWrite;
  target.requests += value.requests;
  target.cost += value.cost;
  target.unknownCostRequests += value.unknownCostRequests;
}
function bucket(map, key) {
  if (!map.has(key)) map.set(key, emptyTotals());
  return map.get(key);
}
function repriced(f, model = f.model) {
  const estimatedCost = estimateCost(model, f.input, f.output, f.cacheRead);
  return { ...f, model, estimatedCost, priceVersion: estimatedCost === null ? null : PRICE_VERSION };
}

class UsageStore {
  constructor(file) {
    this.modelRepairs = new Map();
    this.repairTimer = null;
    this._reset();
    // Revalue old records when loading, never replay an old stored $0 or
    // a previously unknown price. Keep only daily counters and IDs in RAM.
    this.store = new JsonlStore(file, f => this._record(f));
  }

  _reset() {
    this.days = new Map();
    this.models = new Map();
    this.latest = 0;
    this.dirty = false;
    this.zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  _record(f) {
    if (!f?.dedupKey || this.models.has(f.dedupKey)) return;
    const model = this.modelRepairs.get(f.dedupKey) || f.model || 'unknown';
    this.models.set(f.dedupKey, model);
    const date = new Date(f.timestamp);
    if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now()+3600e3) return;
    this.latest = Math.max(this.latest, date.getTime());
    const day = localDay(date);
    if (!this.days.has(day)) this.days.set(day, new Map());
    const rows = this.days.get(day);
    const key = f.provider + ' / ' + model;
    if (!rows.has(key)) rows.set(key, { provider:f.provider, model, ...emptyTotals() });
    const row = rows.get(key);
    row.input += count(f.input);
    row.output += count(f.output);
    row.cacheRead += count(f.cacheRead);
    row.cacheWrite += count(f.cacheWrite);
    row.requests++;
    const cost = estimateCost(model, f.input, f.output, f.cacheRead);
    if (cost == null) row.unknownCostRequests++;
    else row.cost += cost;
  }

  _rebuild() {
    this._reset();
    for (const f of this.store.iterate()) this._record(f);
  }

  flushModelRepairs() {
    clearTimeout(this.repairTimer);
    this.repairTimer = null;
    if (!this.modelRepairs.size) return;
    const items = [...this.store.iterate()].map(f => repriced(f, this.modelRepairs.get(f.dedupKey)));
    this.store.rewriteAll(items);
    this.modelRepairs.clear();
    if (this.dirty) {
      this._reset();
      for (const f of items) this._record(f);
    }
  }

  add(fact) {
    const dedupKey = fact.sourceEventId;
    if (!dedupKey) return false;
    if (this.store.has(dedupKey)) {
      if (this.models.get(dedupKey) !== 'unknown' || !fact.model || fact.model === 'unknown') return false;
      this.models.set(dedupKey, fact.model);
      this.modelRepairs.set(dedupKey, fact.model);
      this.dirty = true;
      if (!this.repairTimer) {
        this.repairTimer = setTimeout(() => this.flushModelRepairs(), 500);
        this.repairTimer.unref?.();
      }
      return true;
    }
    const f = repriced({
      dedupKey, provider:fact.provider, model:fact.model || 'unknown',
      timestamp:fact.timestamp, input:count(fact.input), output:count(fact.output),
      cacheRead:count(fact.cacheRead), cacheWrite:count(fact.cacheWrite),
      sourceSessionId:fact.sourceSessionId || null, quality:fact.quality || 'reported', deviceId:'local',
    });
    this.store.append(f);
    this._record(f);
    return true;
  }

  aggregate({ days = 30, now = new Date() } = {}) {
    if (this.dirty || this.zone !== Intl.DateTimeFormat().resolvedOptions().timeZone) this._rebuild();
    const dayAgo = n => {
      const d = new Date(now);
      d.setDate(d.getDate() - n);
      return localDay(d);
    };
    const end = dayAgo(0), previous = dayAgo(1), first = dayAgo(days - 1), weekStart = dayAgo(6);
    const perDay = new Map(), perTool = new Map(), perModel = new Map();
    const totals = emptyTotals(), today = emptyTotals(), yesterday = emptyTotals(), week = emptyTotals();
    for (const [day, rows] of this.days) {
      if (day > end || day < first && day < weekStart) continue;
      for (const [key, row] of rows) {
        if (day === end) merge(today, row);
        if (day === previous) merge(yesterday, row);
        if (day >= weekStart) merge(week, row);
        if (day < first) continue;
        merge(totals, row);
        merge(bucket(perDay, day), row);
        const tool = bucket(perTool, row.provider);
        if (!tool.requests) {
          tool.today = emptyTotals();
          tool.yesterday = emptyTotals();
        }
        merge(tool, row);
        if (day === end) merge(tool.today, row);
        if (day === previous) merge(tool.yesterday, row);
        const model = bucket(perModel, key);
        if (!model.requests) {
          const r = ratesFor(row.model);
          model.rates = r ? { ...r, cached:r.cached ?? r.in } : null;
        }
        merge(model, row);
      }
    }
    const toList = map => [...map].map(([key, v]) => ({key, ...v}));
    const ranked = map => toList(map).sort((a, b) => b.input + b.output - a.input - a.output);
    return {
      today, yesterday, week, totals,
      perDay: toList(perDay).sort((a,b) => a.key.localeCompare(b.key)),
      perTool: ranked(perTool), perModel: ranked(perModel),
      totalFacts: this.models.size, priceVersion: PRICE_VERSION,
      lastTimestamp: this.latest ? new Date(this.latest).toISOString() : null,
      freshness: this.latest ? (now - this.latest) / 1000 : null,
    };
  }

  exportCsv() {
    this.flushModelRepairs();
    const rows = [['timestamp', 'provider', 'model', 'input', 'output', 'cache_read', 'cache_write', 'estimated_cost_usd', 'quality', 'session_id', 'price_version']];
    const seen = new Set();
    for (const raw of this.store.iterate()) {
      if (!raw?.dedupKey || seen.has(raw.dedupKey)) continue;
      seen.add(raw.dedupKey);
      const f = repriced(raw);
      rows.push([
        f.timestamp, f.provider, f.model, f.input, f.output, f.cacheRead || 0, f.cacheWrite || 0,
        f.estimatedCost ?? '', f.quality, f.sourceSessionId || '', f.priceVersion || '',
      ]);
    }
    return rows.map((r) => r.map((c) => {
      const s = String(c ?? '');
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',')).join('\r\n');
  }

  /** 清理 N 天前数据（隐私/体积控制） */
  prune(days = 90) {
    const since = Date.now() - days * 86400000;
    const keep = [];
    for (const f of this.store.iterate()) {
      if (new Date(f.timestamp).getTime() >= since) keep.push(f);
    }
    this.store.rewriteAll(keep);
    this._reset();
    for (const f of keep) this._record(f);
  }
}

module.exports = { UsageStore, CumulativeDiffer, estimateCost, PRICE_TABLE, PRICE_VERSION };
