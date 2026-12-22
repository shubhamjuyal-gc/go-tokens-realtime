import { readdir, stat } from "node:fs/promises";
import {openTranscript,isTranscript,transcriptId} from "./transcript-stream.mjs";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import {titleHint} from './chats.mjs';
import {profile} from './analytics.mjs';
import { basename,join } from "node:path";

const WINDOW_DAYS = 7;
const FIFTEEN_MINUTES = 15 * 60 * 1000;
function timelineEdges(today, weekStart, monthStart) {
  const year=today.getFullYear(), month=today.getMonth(), day=today.getDate();
  const tomorrow=+new Date(year,month,day+1);
  const quarters=[];
  for(let time=+today;time<tomorrow;time+=FIFTEEN_MINUTES)quarters.push(time);
  quarters.push(tomorrow);
  const week=[];
  for(let offset=0;offset<WINDOW_DAYS;offset++){
    for(const hour of [0,6,12,18]){
      week.push(+new Date(weekStart.getFullYear(),weekStart.getMonth(),weekStart.getDate()+offset,hour));
    }
  }
  week.push(tomorrow);
  const days=[];
  for(let date=1;date<=new Date(year,month+1,0).getDate()+1;date++){
    days.push(+new Date(monthStart.getFullYear(),monthStart.getMonth(),date));
  }
  return {today:quarters,week,month:days};
}
const cache = new Map();
const count = (n) => Number.isFinite(n) && n > 0 ? n : 0;
const emptyTotals = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, messages: 0 });

async function listTranscripts(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const out = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listTranscripts(path));
    else if (isTranscript(entry.name)) out.push(path);
  }
  return out;
}

async function parseTranscript(path, provider) {
  const records = new Map();
  let title='',model,project,session=transcriptId(path);
  let previous = { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 };
  const inputStream = openTranscript(path);
  const lines = createInterface({ input: inputStream, crlfDelay: Infinity });
  try {
  for await (const line of lines) {
    if(!title || line.includes('"custom-title"')){
      if(line.includes('"user"') || line.includes('"user_message"') || line.includes('"custom-title"')){
        try{title=titleHint(JSON.parse(line),provider)||title;}catch{}
      }
    }
    if(provider==='claude' ? !line.includes('"usage"') : !/"(?:token_count|turn_context|session_meta)"/.test(line))continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if(provider==='openai' && (entry.type==='turn_context' || entry.type==='session_meta')){
      const data=entry.payload??{};
      model=data.model??model;
      project=data.cwd?basename(data.cwd):project;
      if(entry.type==='session_meta')session=data.id??session;
      continue;
    }
    const time = Date.parse(entry.timestamp);
    if (!Number.isFinite(time)) continue;
    if (provider === 'claude') {
      const message = entry.message;
      const u = message?.usage;
      if (!u) continue;
      records.set(message.id ?? entry.uuid ?? `${path}:${time}`, {
        time, model:message.model,project:entry.cwd?basename(entry.cwd):null,session:entry.sessionId??session,
        shortWrite:u.cache_creation?.ephemeral_5m_input_tokens,longWrite:u.cache_creation?.ephemeral_1h_input_tokens,
        searches:u.server_tool_use?.web_search_requests,fetches:u.server_tool_use?.web_fetch_requests,
        input: count(u.input_tokens), output: count(u.output_tokens),
        cacheRead: count(u.cache_read_input_tokens), cacheWrite: count(u.cache_creation_input_tokens),
      });
    } else {
      if (entry.type !== 'event_msg' || entry.payload?.type !== 'token_count') continue;
      const u = entry.payload.info?.total_token_usage;
      if (!u) continue;
      // Codex logs cumulative session totals and may repeat an event for rate-limit updates.
      // Subtract the previous snapshot; cached input and reasoning output are subsets.
      const reset = count(u.input_tokens) < previous.input_tokens || count(u.output_tokens) < previous.output_tokens;
      const delta = (key) => Math.max(0, count(u[key]) - (reset ? 0 : previous[key]));
      const cacheRead = delta('cached_input_tokens');
      const cacheWrite = delta('cache_write_input_tokens');
      const input = Math.max(0, delta('input_tokens') - cacheRead - cacheWrite);
      const output = delta('output_tokens');
      const reasoning=Number.isFinite(u.reasoning_output_tokens)?delta('reasoning_output_tokens'):null;
      previous = Object.fromEntries(Object.keys(previous).map(key => [key, count(u[key])]));
      if (input + output + cacheRead + cacheWrite === 0) continue;
      // Identical historical events can exist in copied/forked or archived transcripts.
      const id = `${entry.timestamp}:${JSON.stringify(previous)}`;
      records.set(id, { time, input, output, cacheRead, cacheWrite, reasoning,model,session,project });
    }
  }
  } finally {
    lines.close();
    inputStream.destroy();
  }
  for(const record of records.values()){record.path=path;record.title=title;}
  return records;
}

function add(totals, record) {
  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite']) totals[key] += record[key];
  totals.total += record.input + record.output + record.cacheRead + record.cacheWrite;
  totals.messages += 1;
}

async function summarizeProvider(provider, dirs, startOfToday, windowStart, monthStart, now, seen) {
  const result = { today: emptyTotals(), week: emptyTotals(), month: emptyTotals(), hours:{}, days:{}, quarterHours:{}, dayQuarters:{}, status: 'ok' };
  try {
    let exists = false;
    for (const dir of dirs) {
      try { await stat(dir); exists = true; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!exists) return { ...result, status: 'missing' };
    const records = new Map();
    for (const dir of dirs) {
      for (const path of await listTranscripts(dir)) {
        let info;
        try { info = await stat(path); }
        catch (error) { if (error.code === 'ENOENT') continue; throw error; }
        seen.add(path);
        if (info.mtimeMs < Math.min(windowStart, monthStart)) continue;
        const key = `${info.mtimeMs}:${info.size}`;
        let cached = cache.get(path);
        if (!cached || cached.key !== key) {
          cached = { key, records: await parseTranscript(path, provider) };
          cache.set(path, cached);
        }
        for (const [id, record] of cached.records) records.set(id, record);
      }
    }
    for (const record of records.values()) {
      if (record.time < Math.min(windowStart, monthStart) || record.time > now) continue;
      const stamp=new Date(record.time);
      const day=new Date(stamp.getFullYear(),stamp.getMonth(),stamp.getDate()).getTime();
      add(result.days[day] ??= emptyTotals(),record);
      if(record.time>=startOfToday){
        add(result.hours[stamp.getHours()] ??= emptyTotals(),record);
        const quarter=startOfToday+Math.floor((record.time-startOfToday)/FIFTEEN_MINUTES)*FIFTEEN_MINUTES;
        add(result.quarterHours[quarter] ??= emptyTotals(),record);
      }
      if(record.time>=windowStart){
        const quarter=new Date(stamp.getFullYear(),stamp.getMonth(),stamp.getDate(),6*Math.floor(stamp.getHours()/6));
        add(result.dayQuarters[+quarter] ??= emptyTotals(),record);
      }
      if (record.time >= windowStart) add(result.week, record);
      if (record.time >= monthStart) add(result.month, record);
      if (record.time >= startOfToday) add(result.today, record);
    }
    const relevant=[...records.values()].filter(r=>r.time<=now && r.time>=Math.min(windowStart,monthStart));
    result.analytics={};
    for(const [key,start] of Object.entries({today:startOfToday,week:windowStart,month:monthStart})){
      result.analytics[key]=profile(relevant.filter(r=>r.time>=start));
    }
    return result;
  } catch (error) {
    // Never present an incomplete scan as a valid zero or hide the other provider.
    return { ...result, status: 'error', error: String(error.message ?? error) };
  }
}

async function summarize(asOf) {
  const now = asOf ?? Date.now();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const window = new Date(today);
  window.setDate(window.getDate() - (WINDOW_DAYS - 1));
  const month = new Date(today);
  month.setDate(1);
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const codexDir = process.env.CODEX_HOME || join(homedir(), '.codex');
  const seen = new Set();
  const claude = await summarizeProvider('claude', [join(claudeDir, 'projects')], +today, +window, +month, now, seen);
  const openai = await summarizeProvider('openai', [join(codexDir, 'sessions'), join(codexDir, 'archived_sessions')], +today, +window, +month, now, seen);
  for (const path of cache.keys()) if (!seen.has(path)) cache.delete(path);
  return { historical:asOf!=null, timeline:timelineEdges(today,window,month), providers: { claude, openai }, windowDays: WINDOW_DAYS, monthName: month.toLocaleString('en-US', { month: 'long' }), updatedAt: now };
}

export function activate(api) {
  api.registerCommand({ id: 'summary', title: 'Token usage by provider' }, summarize);
  api.onDispose(() => cache.clear());
}
