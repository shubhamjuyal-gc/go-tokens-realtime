import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activate } from './usage.mjs';

test('separates providers, counts Codex cumulative deltas once and preserves daily boundaries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'token-tracker-'));
  const oldClaude = process.env.CLAUDE_CONFIG_DIR;
  const oldCodex = process.env.CODEX_HOME;
  process.env.CLAUDE_CONFIG_DIR = join(root, 'claude');
  process.env.CODEX_HOME = join(root, 'codex');
  let dispose;
  try {
    const now = new Date();
    const today = new Date(now).setHours(0, 0, 0, 0);
    const stamp = (n) => new Date(n).toISOString();
    const yesterday = today - 1000;
    const token = (time, input, cached, output) => ({timestamp: stamp(time), type:'event_msg', payload:{type:'token_count', info:{total_token_usage:{input_tokens:input,cached_input_tokens:cached,output_tokens:output,reasoning_output_tokens:5,total_tokens:input+output}}}});
    const claude = {timestamp:stamp(today),message:{id:'claude-1',usage:{input_tokens:10,output_tokens:20,cache_read_input_tokens:30,cache_creation_input_tokens:40}}};
    const events = [token(yesterday,100,40,10), token(today,150,60,15), token(today,150,60,15), token(now.getTime(),230,90,25)];
    for (const [dir, entries] of [['claude/projects/p',[claude,claude]],['codex/sessions/one',events],['codex/archived_sessions',events]]) {
      await mkdir(join(root,dir),{recursive:true});
      await writeFile(join(root,dir,'log.jsonl'),entries.map(x=>JSON.stringify(x)).join('\n')+'\n{partial');
    }
    let summary;
    activate({registerCommand:(_,handler)=>{summary=handler},onDispose:fn=>{dispose=fn},log:{error(){}}});
    const result=await summary();
    assert.equal(result.providers.claude.today.total,100);
    assert.deepEqual(result.providers.openai.today,{input:80,output:15,cacheRead:50,cacheWrite:0,total:145,messages:2});
    assert.equal(result.providers.openai.week.total,255);
    for(const period of ['today','week','month']){
      const starts=result.timeline[period].slice(0,-1);
      for(const provider of Object.values(result.providers)){
        const buckets=period==='today'?provider.quarterHours:period==='week'?provider.dayQuarters:provider.days;
        assert.equal(starts.reduce((sum,key)=>sum+(buckets[key]?.total??0),0),provider[period].total);
        assert.equal(starts.reduce((sum,key)=>sum+(buckets[key]?.messages??0),0),provider[period].messages);
      }
    }
    const telemetry=result.providers.openai.analytics.today;
    assert.equal(telemetry.models[0].tokens,145);
    assert.equal(telemetry.sessions.reduce((sum,row)=>sum+row.events,0),2);
    assert.equal(telemetry.p95,90);
    assert.equal(telemetry.recent.length,2);
    assert.deepEqual((await summary()).providers,result.providers);
    await rm(join(root,'codex'),{recursive:true});
    const missing=await summary();
    assert.equal(missing.providers.openai.status,'missing');
    assert.equal(missing.providers.claude.today.total,100);
  } finally {
    dispose?.();
    if(oldClaude===undefined)delete process.env.CLAUDE_CONFIG_DIR;else process.env.CLAUDE_CONFIG_DIR=oldClaude;
    if(oldCodex===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=oldCodex;
    await rm(root,{recursive:true,force:true});
  }
});


test('month totals include older records and exclude prior month while week crosses month boundary', async () => {
  const root = await mkdtemp(join(tmpdir(), 'token-month-'));
  const oldClaude = process.env.CLAUDE_CONFIG_DIR, oldCodex = process.env.CODEX_HOME;
  const realNow = Date.now;
  let dispose;
  try {
    process.env.CLAUDE_CONFIG_DIR = join(root, 'claude');
    process.env.CODEX_HOME = join(root, 'codex');
    Date.now = () => +new Date(2026, 11, 20, 12);
    const dates = [new Date(2026, 10, 30, 12), new Date(2026, 11, 1, 12), new Date(2026, 11, 19, 12), new Date(2026, 11, 20, 8), new Date(2026, 11, 21, 12)];
    for (const provider of ['claude', 'codex']) {
      const dir = join(root, provider, provider === 'claude' ? 'projects' : 'sessions');
      await mkdir(dir, {recursive:true});
      for (const [i, date] of dates.entries()) {
        const timestamp = date.toISOString();
        const entry = provider === 'claude'
          ? {timestamp, message:{id:`m${i}`, usage:{input_tokens:10, output_tokens:20}}}
          : {timestamp, type:'event_msg', payload:{type:'token_count', info:{total_token_usage:{input_tokens:10, output_tokens:20}}}};
        const file = join(dir, `${i}.jsonl`);
        await writeFile(file, JSON.stringify(entry));
        // An unchanged early-month file must still be scanned.
        const {utimes} = await import('node:fs/promises');
        await utimes(file, date, date);
      }
    }
    let summary;
    activate({registerCommand:(_,fn)=>{summary=fn}, onDispose:fn=>{dispose=fn}});
    let result = await summary();
    assert.equal(result.monthName, 'December');
    for (const provider of Object.values(result.providers)) {
      assert.equal(provider.today.total,30);
      assert.equal(provider.week.total,60);
      assert.equal(provider.month.total,90);
    }
    assert.equal(result.timeline.today.length,97);
    assert.equal(result.timeline.week.length,29);
    assert.equal(result.timeline.month.length,32);
    const quarterHour=+new Date(2026,11,20,8);
    const sixHour=+new Date(2026,11,20,6);
    for(const p of Object.values(result.providers)){
      assert.equal(p.quarterHours[quarterHour].total,30);
      assert.equal(p.dayQuarters[sixHour].total,30);
    }
    const previousDay=await summary(+new Date(2026,11,20)-1);
    const previousWeek=await summary(+new Date(2026,11,14)-1);
    const previousMonth=await summary(+new Date(2026,11,1)-1);
    for(const id of ['claude','openai']){
      assert.equal(previousDay.timeline.today.at(-1),+new Date(2026,11,20));
      assert.equal(previousDay.providers[id].today.total,30);
      assert.equal(previousDay.providers[id].analytics.today.last,+dates[2]);
      assert.equal(previousWeek.timeline.week[0],+new Date(2026,11,7));
      assert.equal(previousWeek.providers[id].week.total,0);
      assert.equal(previousMonth.providers[id].month.total,30);
      assert.equal(previousMonth.providers[id].analytics.month.last,+dates[0]);
      assert.equal(previousMonth.timeline.month.at(-1),+new Date(2026,11,1));
    }
    assert.deepEqual((await summary()).providers,result.providers);
    Date.now = () => +new Date(2026, 11, 2, 12);
    result = await summary();
    for (const provider of Object.values(result.providers)) {
      assert.equal(provider.week.total,60);
      assert.equal(provider.month.total,30);
    }
    Date.now = () => +new Date(2027, 0, 1, 12);
    result = await summary();
    assert.equal(result.monthName, 'January');
    for (const provider of Object.values(result.providers)) assert.equal(provider.month.total,0);
  } finally {
    dispose?.(); Date.now=realNow;
    if(oldClaude===undefined)delete process.env.CLAUDE_CONFIG_DIR;else process.env.CLAUDE_CONFIG_DIR=oldClaude;
    if(oldCodex===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=oldCodex;
    await rm(root,{recursive:true,force:true});
  }
});

test('timestamps on quarter-hour and six-hour boundaries start the next bar',async()=>{
  const root=await mkdtemp(join(tmpdir(),'token-intervals-'));
  const realNow=Date.now;
  const oldClaude=process.env.CLAUDE_CONFIG_DIR,oldCodex=process.env.CODEX_HOME;
  let dispose;
  try{
    process.env.CLAUDE_CONFIG_DIR=join(root,'claude');
    process.env.CODEX_HOME=join(root,'codex');
    const stamp=(h,m,s=0)=>new Date(2026,11,15,h,m,s);
    Date.now=()=>+stamp(18,5);
    const times=[stamp(0,14,59),stamp(0,15),stamp(5,59,59),stamp(6,0),stamp(17,59,59),stamp(18,0),stamp(18,6)];
    const dir=join(root,'claude','projects');
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,'sample.jsonl'),times.map((d,i)=>JSON.stringify({
      timestamp:d.toISOString(),message:{id:String(i),usage:{output_tokens:2**i}}
    })).join('\n'));
    let summary;
    activate({registerCommand:(_,fn)=>{summary=fn},onDispose:fn=>{dispose=fn}});
    const p=(await summary()).providers.claude;
    assert.deepEqual(Object.values(p.quarterHours).map(b=>b.total),[1,2,4,8,16,32]);
    assert.equal(p.quarterHours[+stamp(0,15)].total,2);
    assert.deepEqual([0,6,12,18].map(h=>p.dayQuarters[+stamp(h,0)].total),[7,8,16,32]);
    assert.equal(p.days[+stamp(0,0)].total,63);
  }finally{
    dispose?.();Date.now=realNow;
    if(oldClaude===undefined)delete process.env.CLAUDE_CONFIG_DIR;else process.env.CLAUDE_CONFIG_DIR=oldClaude;
    if(oldCodex===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=oldCodex;
    await rm(root,{recursive:true,force:true});
  }
});
