export function profile(records) {
  const models=new Map(), sessions=new Map(), projects=new Map();
  const hours=Array(24).fill(0);
  const mix={reasoning:null,shortWrite:null,longWrite:null,searches:null,fetches:null};
  const totals=[];
  const sorted=records.slice().sort((a,b)=>b.time-a.time);
  function tally(map,name,tokens,record){
    const row=map.get(name) ?? {name,tokens:0,events:0,output:0,last:record.time};
    row.tokens+=tokens;row.events++;row.output+=record.output;
    map.set(name,row);
  }
  const recent=[];
  for(const r of sorted){
    const tokens=r.input+r.output+r.cacheRead+r.cacheWrite;
    if(!tokens)continue;
    totals.push(tokens);
    hours[new Date(r.time).getHours()]+=tokens;
    tally(models,r.model||'Unreported',tokens,r);
    tally(sessions,r.session||'Unattributed',tokens,r);
    const chat=sessions.get(r.session||'Unattributed');
    chat.paths??=[];
    if(r.path && !chat.paths.includes(r.path))chat.paths.push(r.path);
    if(!chat.title || /\.jsonl(\.zst)?$/.test(r.path??'')&&r.path.includes('/'+r.session+'.jsonl'))chat.title=r.title||chat.title;
    chat.project??=r.project;
    tally(projects,r.project||'Unreported',tokens,r);
    for(const key of Object.keys(mix))if(Number.isFinite(r[key]))mix[key]=(mix[key]??0)+r[key];
    if(recent.length<32)recent.push({time:r.time,model:r.model||'Unreported',tokens,output:r.output,cache:r.cacheRead});
  }
  totals.sort((a,b)=>a-b);
  const ranked=map=>[...map.values()].sort((a,b)=>b.tokens-a.tokens);
  const percentile=p=>totals[Math.ceil(p*totals.length)-1]??0;
  return {models:ranked(models),sessions:ranked(sessions),projects:ranked(projects),hours,mix,recent,
    median:percentile(.5),p95:percentile(.95),largest:percentile(1),
    first:sorted.at(-1)?.time,last:sorted[0]?.time};
}
