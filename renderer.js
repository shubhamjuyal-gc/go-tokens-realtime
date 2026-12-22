const $=selector=>document.querySelector(selector);
const format=n=>n>=1e9?`${(n/1e9).toFixed(2)}B`:n>=1e6?`${(n/1e6).toFixed(2)}M`:n>=1e3?`${(n/1e3).toFixed(1)}K`:Number(n??0).toLocaleString();
let state={summary:null},period='today';
const providers=[['claude','✳ Claude','claude'],['openai','◈ GPT · Codex','gpt']];
const types=[['input','Input · uncached'],['output','Output'],['cacheRead','Cache reads'],['cacheWrite','Cache writes']];

function element(tag,className,text){const node=document.createElement(tag);node.className=className;if(text!==undefined)node.textContent=text;return node;}
const dayLabel=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
const weekdayLabel=new Intl.DateTimeFormat(undefined,{weekday:'short'});
const clockLabel=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',hour12:true});
const zoneClock=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'shortOffset'});
const chartSelection={};

function renderScope(summary){
  const plot=$('.chart'), axis=$('.time-axis'), ledger=$('.flight-log tbody'), scale=$('.y-axis');
  const available=providers.map(([id])=>summary.providers[id]).filter(p=>p.status==='ok');
  $('#traffic').textContent=available.length?format(available.reduce((sum,p)=>sum+p[period].total,0)):'—';
  $('#resolution').textContent={today:'15 MIN',week:'6 HOURS',month:'1 DAY'}[period]+'  /  LOCAL';
  for(const node of [plot,axis,ledger,scale])node.replaceChildren();
  const edges=summary.timeline?.[period];
  if(!edges){
    $('#peak').textContent='Waiting for interval data';
    for(const id of ['interval-label','interval-claude','interval-gpt'])$('#'+id).textContent='—';
    plot.tabIndex=-1;
    return;
  }
  const clock=period==='today' && new Date(edges[0]).getTimezoneOffset()!==new Date(edges.at(-1)).getTimezoneOffset()?zoneClock:clockLabel;
  const key={today:'quarterHours',week:'dayQuarters',month:'days'}[period];
  const points=edges.slice(0,-1).map((start,i)=>{
    const end=edges[i+1],future=start>summary.updatedAt;
    const date=dayLabel.format(start);
    const span=clock.format(start)+' – '+clock.format(end);
    const label=period==='month'?date:period==='today'?span:date+' · '+span;
    const readings=providers.map(([id])=>{
      const p=summary.providers[id];
      if(future || p.status!=='ok' || !p[key])return null;
      return p[key][start]??{total:0,messages:0};
    });
    return {start,label,future,readings,total:readings.reduce((sum,r)=>sum+(r?.total??0),0)};
  });
  const peak=points.reduce((a,b)=>b.total>a.total?b:a);
  $('#peak').textContent=peak.total?'Peak '+format(peak.total)+' tokens':'No measured activity';
  const step=10**Math.floor(Math.log10(Math.max(1,peak.total)));
  const ceiling=Math.max(2,Math.ceil(peak.total/step)*step);
  for(const value of [ceiling,ceiling/2,0])scale.append(element('span','',format(value)));
  function addTick(i,label){
    const tick=element('span','',label);
    tick.style.left=(100*i/points.length)+'%';
    axis.append(tick);
  }
  for(const [i,point] of points.entries()){
    const bar=element('div','sample');
    bar.dataset.index=i;
    if(point.future)bar.classList.add('upcoming');
    else if(!point.total)bar.classList.add('no-usage');
    for(const [j,r] of point.readings.entries()){
      const segment=element('i',j?'signal-gpt':'signal-claude');
      segment.style.height=(100*(r?.total??0)/ceiling)+'%';
      bar.append(segment);
    }
    plot.append(bar);
    const time=new Date(point.start);
    if(period==='today' && time.getMinutes()===0 && time.getHours()%6===0)addTick(i,(time.getHours()%12||12)+(time.getHours()<12?' AM':' PM'));
    if(period==='week' && i%4===0)addTick(i,weekdayLabel.format(time));
    if(period==='month' && i%7===0 && points.length-i>=3)addTick(i,dayLabel.format(time));
    if(point.future)continue;
    const row=document.createElement('tr');
    const events=point.readings.every(r=>r===null)?'—':point.readings.reduce((sum,r)=>sum+(r?.messages??0),0);
    for(const value of [point.label,...point.readings.map(r=>r?r.total.toLocaleString():'—'),events])row.append(element('td','',value));
    ledger.prepend(row);
  }
  if(period==='today')addTick(points.length,'12 AM');
  let selected=-1;
  function inspect(i){
    if(i===selected || i<0 || i>=points.length)return;
    plot.children[selected]?.classList.remove('selected');
    selected=i;
    const p=points[i];
    plot.children[i].classList.add('selected');
    const label=p.label+(p.future?' · Upcoming':!summary.historical && edges[i+1]>summary.updatedAt?' · In progress':'');
    $('#interval-label').textContent=label;
    const counts=p.readings.map(r=>r?r.total.toLocaleString():'—');
    $('#interval-claude').textContent=counts[0];
    $('#interval-gpt').textContent=counts[1];
    plot.setAttribute('aria-valuenow',i+1);
    plot.setAttribute('aria-valuetext',label+', Claude '+counts[0]+', GPT '+counts[1]);
  }
  function select(i){
    inspect(i);
    chartSelection[period]=points[selected].start;
  }
  plot.tabIndex=0;
  plot.setAttribute('aria-valuemin',1);
  plot.setAttribute('aria-valuemax',points.length);
  plot.onpointermove=plot.onclick=event=>{
    const bar=event.target.closest('.sample');
    if(bar)select(Number(bar.dataset.index));
  };
  plot.onkeydown=event=>{
    const next={ArrowLeft:selected-1,ArrowRight:selected+1,Home:0,End:points.length-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    select(Math.max(0,Math.min(points.length-1,next)));
  };
  const remembered=points.findIndex(p=>p.start===chartSelection[period]);
  inspect(remembered<0?points.indexOf(peak):remembered);
}
// Each tab remembers its own last completed day (inclusive) or follows live usage.
const historyEnds={today:null,week:null,month:null};
const fullDate=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric'});
const fullMonth=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'long'});

function dateKey(d,monthly){
  const month=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
  return monthly?month:month+'-'+String(d.getDate()).padStart(2,'0');
}
function chooseDate(date){
  const monthly=period==='month';
  const end=+new Date(date.getFullYear(),date.getMonth()+(monthly?1:0),monthly?1:date.getDate()+1)-1;
  if(!Number.isSafeInteger(end) || end<0)return;
  historyEnds[period]=end>=Date.now()?null:end;
  window.orbit.browse(historyEnds[period]);
  renderDetails();
}
function stepPeriod(direction){
  const date=new Date(historyEnds[period]??Date.now());
  if(period==='month')date.setMonth(date.getMonth()+direction,1);
  else date.setDate(date.getDate()+direction*(period==='week'?7:1));
  chooseDate(date);
}
$('#earlier-period').onclick=()=>stepPeriod(-1);
$('#later-period').onclick=()=>stepPeriod(1);
$('#current-period').onclick=()=>chooseDate(new Date());
$('#range-date').onchange=event=>{
  const input=event.target;
  if(!input.value || !input.validity.valid)return;
  const [year,month,day=1]=input.value.split('-').map(Number);
  chooseDate(new Date(year,month-1,day));
};
function renderDetails(){
  const asOf=historyEnds[period];
  const live=asOf===null;
  const history=state.history?.asOf===asOf?state.history:null;
  const summary=live?state.summary:history?.summary;
  const end=new Date(asOf??Date.now());
  const monthly=period==='month';
  const start=new Date(end);
  if(period==='week')start.setDate(end.getDate()-6);
  let title;
  if(monthly)title=live?(state.summary?.monthName??'This month')+' so far':fullMonth.format(end);
  else if(period==='week')title=live?'The last 7 days':fullDate.formatRange(start,end);
  else title=live?'Today’s tokens':fullDate.format(end);
  $('#detail-title').textContent=title;
  const unit={today:'day',week:'week',month:'month'}[period];
  for(const [id,prefix] of [['earlier-period','Previous'],['later-period','Next']]){
    const control=$('#'+id);
    control.setAttribute('aria-label',prefix+' '+unit);
    control.title=prefix+' '+unit;
  }
  $('#later-period').disabled=live;
  const picker=$('#range-date');
  picker.type=monthly?'month':'date';
  picker.min=monthly?'1970-01':'1970-01-01';
  picker.max=dateKey(new Date(),monthly);
  const key=dateKey(end,monthly);
  if(picker.value!==key)picker.value=key;
  $('#earlier-period').disabled=key<=picker.min;
  $('#range-unit').textContent=monthly?'Month':period==='week'?'Week ending':'Date';
  $('#current-period').hidden=live;
  $('#current-period').textContent={today:'Back to today',week:'Latest 7 days',month:'This month'}[period];
  $('[data-period=today]').textContent=historyEnds.today===null?'Today':'Day';
  $('#month-tab').textContent=new Date(historyEnds.month??Date.now()).toLocaleString('en-US',{month:'long'});
  for(const tab of document.querySelectorAll('[data-period]'))tab.setAttribute('aria-selected',String(tab.dataset.period===period));
  const status=$('#range-status');
  status.hidden=Boolean(summary);
  $('.detail-screen').hidden=!summary;
  if(!summary){
    status.textContent=(live?state.error:history?.error) || (live?'Reading local token usage…':'Reading usage for '+title+'…');
    return;
  }
  $('#breakdowns').replaceChildren();
  renderScope(summary);
  renderConsole(summary,period);
  for(const [id,name,color] of providers){
    const provider=summary.providers[id], totals=provider[period];
    const section=element('section','provider-detail'),heading=element('div','provider-heading');
    heading.append(element('span',color,name),element('strong','',provider.status==='ok'?format(totals.total):'—'));section.append(heading);
    if(provider.status!=='ok')section.append(element('div','provider-error',provider.status==='missing'?'No local usage records found.':'Usage unavailable. Refresh to try again.'));
    else for(const [key,label] of types){const row=element('div','breakdown-row');row.append(element('span','',label),element('span','',totals[key].toLocaleString()));row.title=`${label}: ${totals[key].toLocaleString()} tokens`;section.append(row);}
    if(provider.status==='ok'){
      const stats=element('div','diagnostics');
      for(const [label,value] of [
        ['Usage events',totals.messages.toLocaleString()],
        ['Tokens / event',totals.messages?Math.round(totals.total/totals.messages).toLocaleString():'—'],
        ['Cache-read share',totals.total?(100*totals.cacheRead/totals.total).toFixed(1)+'%':'—'],
        ['Exact tokens',totals.total.toLocaleString()]
      ]){
        const cell=element('div','diagnostic');cell.append(element('small','',label),element('b','',value));stats.append(cell);
      }
      section.append(stats);
    }
    $('#breakdowns').append(section);
  }
}
function render(){
  $('#locked-panel').hidden=!state.inputLocked;
  document.body.classList.toggle('expanded',Boolean(state.expanded));
  fitDisplay();
  document.body.classList.toggle('loading',Boolean(state.loading));
  const failed=state.error || Object.values(state.summary?.providers ?? {}).some(p=>p.status==='error');
  document.body.classList.toggle('error',Boolean(failed));
  $('.overview').setAttribute('aria-expanded',String(Boolean(state.expanded)));
  $('#refresh').disabled=Boolean(state.loading);
  if(state.summary){
    const summary=state.summary;
    $('#month-label').textContent=summary.monthName;$('#month-tab').textContent=summary.monthName;
    for(const [id] of providers)for(const key of ['today','week','month']){
      const p=summary.providers[id],node=$(`#${id}-${key}`);
      node.textContent=p.status==='ok'?format(p[key].total):'—';
      node.title=p.status==='ok'?`${p[key].total.toLocaleString()} tokens`:p.error ?? 'No local records found';
    }
  }
  const time=state.summary?new Date(state.summary.updatedAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):null;
  $('#status').textContent=state.loading?'SYNC…':failed?'RETRY':time?`${time}`:'SCANNING…';
  $('#status').title=state.error ?? 'Local Claude Code and Codex totals, including cached tokens. Refreshes every minute.';
  if(state.expanded)renderDetails();
}
$('.card').addEventListener('pointerenter',()=>$('.card').classList.add('is-hovered'));
$('.card').addEventListener('pointerleave',()=>$('.card').classList.remove('is-hovered'));
let motion=null,lastDrag=-Infinity;
const card=$('.card');
card.addEventListener('pointerdown',event=>{
  if(event.button!==0 || event.target.closest('button,input,summary,.flight-log,.chart,.registry,dialog,.details .detail-screen'))return;
  event.target.setPointerCapture(event.pointerId);
  motion={id:event.pointerId,x:event.screenX,y:event.screenY,active:false};
  window.orbit.moveStart({x:motion.x,y:motion.y});
});
window.addEventListener('pointermove',event=>{
  if(!motion || event.pointerId!==motion.id)return;
  if(!motion.active){
    if(Math.hypot(event.screenX-motion.x,event.screenY-motion.y)<4)return;
    motion.active=true;
    card.classList.add('moving');
  }
  window.orbit.move({x:event.screenX,y:event.screenY});
});
function endMove(){
  if(!motion)return;
  if(motion.active){lastDrag=performance.now();card.classList.remove('moving');}
  window.orbit.moveEnd();
  motion=null;
}
for(const name of ['pointerup','pointercancel','blur','lostpointercapture'])window.addEventListener(name,endMove);
$('.overview').addEventListener('dblclick',event=>{
  if(!event.target.closest('button') && performance.now()-lastDrag>350)window.orbit.toggle();
});
$('.overview').addEventListener('keydown',event=>{
  if(event.target!==$('.overview'))return;
  if(event.key==='Enter' || event.key===' '){event.preventDefault();window.orbit.toggle();}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape' && !$('#conversation').open)window.orbit.close();});
$('.card').addEventListener('contextmenu',event=>{event.preventDefault();window.orbit.menu();});
$('#lock-input').addEventListener('click',()=>window.orbit.lockInput());
$('#refresh').addEventListener('click',()=>window.orbit.refresh());
$('#menu').addEventListener('click',()=>window.orbit.menu());
$('#close').addEventListener('click',()=>window.orbit.close());
for(const tab of document.querySelectorAll('[data-period]'))tab.addEventListener('click',()=>{period=tab.dataset.period;window.orbit.browse(historyEnds[period]);renderDetails();});
window.orbit.onState(next=>{state=next;render();});
window.orbit.onInteractive(active=>{
  document.body.inert=!active;
  $('.hover-hint').textContent=active?'2× ↗':'PRESS SPACE';
});
window.orbit.onReveal(point=>{
  if(point){
    document.body.style.setProperty('--reveal-x',point.x+'px');
    document.body.style.setProperty('--reveal-y',point.y+'px');
  }
  document.body.classList.toggle('revealing',Boolean(point));
});
window.orbit.ready();render();


// Keep the OLED and controls proportional as the native window changes size.
function fitDisplay(){
  const base=state.expanded?{width:1040,height:842}:{width:168,height:121};
  const scale=Math.min((window.innerWidth-4)/(base.width-4),(window.innerHeight-4)/(base.height-4));
  document.documentElement.style.setProperty('--display-scale',String(scale));
}
window.addEventListener('resize',fitDisplay);
let resizing=null,suppressClickUntil=0;
for(const edge of ['n','s','e','w','ne','nw','se','sw']){
  const handle=element('div',`resize-handle resize-${edge}`);
  handle.dataset.edge=edge;
  handle.title='Drag to resize';
  handle.setAttribute('aria-label',`Resize from ${edge} edge`);
  handle.addEventListener('pointerdown',event=>{
    if(event.button!==0 || resizing)return;
    event.preventDefault();event.stopPropagation();
    handle.setPointerCapture(event.pointerId);
    resizing={id:event.pointerId,handle};
    document.body.classList.add('resizing');
    window.orbit.resizeStart({edge,x:event.screenX,y:event.screenY});
  });
  document.body.append(handle);
}
window.addEventListener('pointermove',event=>{
  if(resizing?.id===event.pointerId)window.orbit.resizeMove({x:event.screenX,y:event.screenY});
},true);
const finishPointerResize=event=>{
  if(resizing?.id!==event.pointerId)return;
  const {handle}=resizing;
  resizing=null;suppressClickUntil=performance.now()+200;
  document.body.classList.remove('resizing');
  window.orbit.resizeEnd();
  if(handle.hasPointerCapture(event.pointerId))handle.releasePointerCapture(event.pointerId);
};
window.addEventListener('pointerup',finishPointerResize,true);
window.addEventListener('pointercancel',finishPointerResize,true);
window.addEventListener('lostpointercapture',finishPointerResize,true);
document.addEventListener('click',event=>{
  if(performance.now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();}
},true);
window.addEventListener('blur',()=>{
  if(resizing){resizing=null;suppressClickUntil=performance.now()+200;document.body.classList.remove('resizing');window.orbit.resizeEnd();}
});
