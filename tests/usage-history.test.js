'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { UsageStore, estimateCost, PRICE_VERSION } = require('../lib/usage/facts');
const { FileTailer } = require('../lib/connectors/tailer');
const { CodexConnector } = require('../lib/connectors/codex');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feimo-usage-regression-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  return dir;
}

test('遇到超过 8 MiB 的单行仍能读取后面的完整记录，跨块半行只补一次', async t => {
  const root = fixture(t), f = path.join(root, 'fixture.jsonl');
  const collected = [], tail = new FileTailer({root, onLines:(_, lines) => collected.push(...lines)});
  t.after(() => tail.stop());
  fs.writeFileSync(f, 'first\n' + 'x'.repeat(9 * 1024 * 1024));
  await tail._readNew(f,true);
  fs.appendFileSync(f, 'skip\nsecond\n半');
  await tail._readNew(f);
  assert.deepEqual(collected, ['first','second']);
  fs.appendFileSync(f, '行\n');
  await tail._readNew(f);
  await tail._readNew(f);
  assert.deepEqual(collected, ['first','second','半行']);
  assert.equal(tail.offsets.get(f), fs.statSync(f).size);
});

test('活跃和归档按 response_id 共同去重，归档不重放会话、通知或限额', async t => {
  const root = fixture(t), store = new UsageStore(path.join(root,'facts.jsonl'));
  const filename = 'rollout-11111111-2222-3333-4444-555555555555.jsonl';
  const sessions = path.join(root,'sessions'), archive = path.join(root,'archived_sessions');
  for (const d of [sessions,archive]) fs.mkdirSync(d);
  const timestamp = new Date().toISOString();
  const fact = response_id => ({type:'token_usage_record', timestamp, payload:{
    model:'gpt-6.3-astra', response_id, usage:{ input_tokens:120, cached_input_tokens:100,
      output_tokens:12, reasoning_output_tokens:10, total_tokens:132 }
  }});
  const snapshot = {type:'event_msg', timestamp, payload:{type:'token_count',
    info:{total_token_usage:{input_tokens:120,output_tokens:12},last_token_usage:{input_tokens:120,output_tokens:12}},
    rate_limits:{primary:{used_percent:50,window_minutes:300}}}};
  fs.writeFileSync(path.join(sessions,filename), JSON.stringify(fact('a'))+'\n');
  fs.writeFileSync(path.join(archive,filename), [snapshot,snapshot,fact('a'),fact('b')].map(x=>JSON.stringify(x)).join('\n')+'\n');
  const noise = [];
  const c = new CodexConnector({emit:e=>noise.push(e),onUsage:f=>store.add(f),onLimits:l=>noise.push(l)});
  c.root = sessions;
  t.after(()=>c.stop());
  await c.start().ready;
  const {today,perTool} = store.aggregate();
  assert.equal(today.input + today.output,264);
  assert.equal(today.cacheRead,200);
  assert.equal(today.requests,2);
  assert.equal(perTool[0].today.input,240);
  assert.deepEqual(noise,[]);
});

test('历史价格、缓存与精确匹配，旧 JSONL 不改写，CSV 重新计价', t => {
  const file = path.join(fixture(t),'facts.jsonl');
  const row = {provider:'codex',dedupKey:'resp',timestamp:new Date().toISOString(),model:'gpt-6.3-astra',
    input:1000000,cacheRead:900000,output:10000,estimatedCost:null,priceVersion:null};
  const old = JSON.stringify(row)+'\n';
  fs.writeFileSync(file, old+old);
  const s=new UsageStore(file);
  assert.equal(s.aggregate().today.cost,1.56);
  assert.equal(s.aggregate().today.requests,1);
  assert.equal(s.aggregate().today.unknownCostRequests,0);
  assert.deepEqual(s.aggregate().perModel[0].rates,{in:8,cached:0.4,out:40});
  const csv=s.exportCsv().split('\r\n');
  assert.equal(csv.length,2);
  assert.equal(csv[1].split(',')[7],'1.56');
  assert.ok(csv[1].endsWith(PRICE_VERSION));
  assert.equal(fs.readFileSync(file,'utf8'),old+old);
  assert.equal(estimateCost('openai/gpt-6.2-sol-2026-11-01',1000000,1000000,1000000),10.1);
  assert.equal(estimateCost('gpt-6.2-astra',1000000,0,1000000),0.4);
  assert.equal(estimateCost('gpt-6.1-sol',1000000,0,2000000),0.1);
  assert.equal(estimateCost('gpt-5.8-unpriced',1000000,100),null);
});

test('按本地自然日切换，统计周期严格限定为 7 / 30 日，不重复读取磁盘', t => {
  const s = new UsageStore(path.join(fixture(t),'facts.jsonl'));
  const now = new Date(2025,0,1,20);
  for (const n of [0,1,6,7,29,30]) {
    const date = new Date(now);
    date.setDate(date.getDate() - n);
    date.setHours(n === 1 ? 23 : 16);
    s.add({timestamp:date.toISOString(),input:100+n,output:1,provider:'codex',
      sourceEventId:'dated-'+n,model:n===0?'unknown':'gpt-6.2-sol'});
  }
  s.store.iterate=()=>{throw Error('unexpected disk read')};
  const r=s.aggregate({days:30,now});
  assert.equal(r.perDay.length,5);
  assert.equal(r.today.input,100);
  assert.equal(r.yesterday.input,101);
  assert.equal(r.perTool[0].yesterday.input,101);
  assert.equal(r.totals.unknownCostRequests,1);
  assert.equal(r.totals.requests,5);
  assert.equal(r.week.requests,3);
  assert.equal(s.aggregate({days:7,now}).totals.requests,3);
  assert.equal(s.aggregate({days:7,now:new Date(2025,0,2)}).yesterday.input,100);
});
