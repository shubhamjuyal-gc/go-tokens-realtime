let manifestTab='sessions', lastManifest=null;
const tabs={sessions:'Sessions',models:'Models',projects:'Workspaces',recent:'Recent events',engineering:'Engineering'};
function metricValue(value){return Number.isFinite(value)?value.toLocaleString():'—';}
function stamp(value){return value?new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—';}
function drawDial(hours){
  const ctx=$('#dial').getContext('2d');ctx.clearRect(0,0,360,324);
  const x=180,y=160,max=Math.max(...hours,1);
  ctx.lineWidth=1; ctx.strokeStyle='#304b56';
  for(const radius of [52,74,96,118]){ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.stroke();}
  for(let h=0;h<24;h++){
    const angle=h*Math.PI/12-Math.PI/2;
    const radius=54+64*Math.sqrt(hours[h]/max);
    ctx.strokeStyle=h%6?'#334e58':'#799298';ctx.beginPath();ctx.moveTo(x+48*Math.cos(angle),y+48*Math.sin(angle));ctx.lineTo(x+124*Math.cos(angle),y+124*Math.sin(angle));ctx.stroke();
    if(hours[h]){
      ctx.fillStyle=h===hours.indexOf(max)?'#ffae61':'#60ddc9';
      ctx.beginPath();ctx.arc(x,y,radius,angle+.014,angle+.22);ctx.arc(x,y,54,angle+.22,angle+.014,true);ctx.closePath();ctx.fill();
    }
    if(h%3===0){ctx.fillStyle='#97b3be';ctx.font='16px monospace';ctx.textAlign='center';ctx.fillText(String(h).padStart(2,'0'),x+140*Math.cos(angle),y+140*Math.sin(angle)+5);}
  }
  ctx.fillStyle='#ddf7ed';ctx.font='bold 24px monospace';ctx.textAlign='center';ctx.fillText('LOCAL',x,y+8);
}
function renderConsole(summary,period){
  const live=Object.entries(summary.providers).filter(([,p])=>p.status==='ok' && p.analytics?.[period]);
  const profiles=live.map(([id,p])=>({id,engine:id==='claude'?'Claude':'GPT',totals:p[period],...p.analytics[period]}));
  const hours=Array.from({length:24},(_,i)=>profiles.reduce((sum,p)=>sum+p.hours[i],0));
  drawDial(hours);
  const peak=hours.indexOf(Math.max(...hours));
  $('#dial-key').textContent=hours[peak]?'Peak '+String(peak).padStart(2,'0')+':00 local · '+format(hours[peak]):'Awaiting readings';
  const kpis=$('#instruments');kpis.replaceChildren();
  const sessions=profiles.reduce((sum,p)=>sum+p.sessions.length,0);
  const count=profiles.reduce((sum,p)=>sum+p.totals.messages,0);
  const allModels=new Set(profiles.flatMap(p=>p.models.map(m=>m.name)).filter(name=>name!=='Unreported'));
  const last=Math.max(0,...profiles.map(p=>p.last||0));
  for(const [label,value] of [['Usage events',profiles.length?metricValue(count):'—'],['Session channels',profiles.length?metricValue(sessions):'—'],['Identified models',profiles.length?allModels.size:'—'],['Largest event',profiles.length?format(Math.max(...profiles.map(p=>p.largest))):'—'],['Last transmission',stamp(last)]]){
    const cell=element('div','instrument');cell.append(element('small','',label),element('b','',value));kpis.append(cell);
  }
  lastManifest=profiles;paintManifest();
}
function paintManifest(){
  const box=$('#manifest-body');box.replaceChildren();
  const nav=$('#manifest-tabs');nav.replaceChildren();
  for(const [key,label] of Object.entries(tabs)){
    const b=element('button','',label);b.setAttribute('aria-pressed',String(key===manifestTab));
    b.onclick=()=>{manifestTab=key;paintManifest();};nav.append(b);
  }
  const table=document.createElement('table'),head=table.createTHead().insertRow(),body=table.createTBody();
  const rows=[], targets=[];let labels;
  if(manifestTab==='engineering'){
    labels=['Instrument','Claude','GPT'];
    for(const [label,field] of [['First transmission','first'],['Latest transmission','last'],['Median event · tokens','median'],['P95 event · tokens','p95'],['Largest event · tokens','largest'],['Reasoning tokens · within output','reasoning'],['5 min cache writes · tokens','shortWrite'],['1 hr cache writes · tokens','longWrite'],['Web search requests','searches'],['Web fetch requests','fetches']]){
      rows.push([label,...['claude','openai'].map(id=>{const p=lastManifest.find(v=>v.id===id);if(!p)return '—';return ['first','last'].includes(field)?stamp(p[field]):metricValue(p[field]??p.mix[field]);})]);
    }
  }else if(manifestTab==='recent'){
    labels=['Local time','Receiver','Model','Tokens','Output','Cache reads'];
    for(const e of lastManifest.flatMap(p=>p.recent.map(r=>({...r,engine:p.engine}))).sort((a,b)=>b.time-a.time).slice(0,32)){
      rows.push([stamp(e.time),e.engine,e.model,metricValue(e.tokens),metricValue(e.output),metricValue(e.cache)]);
    }
  }else{
    labels=[tabs[manifestTab],'Receiver','Tokens','Output','Events','Last seen'];
    for(const r of lastManifest.flatMap(p=>p[manifestTab].map(v=>({...v,engine:p.engine}))).sort((a,b)=>b.tokens-a.tokens)){
      const isChat=manifestTab==='sessions';
      if(isChat)targets.push({id:r.name,provider:r.engine==='Claude'?'claude':'openai',title:r.title||r.project||r.name});
      rows.push([isChat?(r.title||r.project||r.name):r.name,r.engine,metricValue(r.tokens),metricValue(r.output),metricValue(r.events),stamp(r.last)]);
    }
  }
  for(const label of labels)head.append(element('th','',label));
  for(const [i,row] of rows.entries()){
    const tr=body.insertRow();
    for(const value of row){const td=tr.insertCell();td.textContent=value;td.title=value;}
    if(targets[i]){
      const chat=targets[i], btn=element('button','session-link',chat.title);
      btn.title='Open conversation · '+chat.id;
      tr.cells[0].replaceChildren(btn);tr.classList.add('session-row');
      tr.onclick=()=>showConversation(chat);
    }
  }
  box.append(rows.length?table:element('p','empty-note','No readings in this period.'));
}

let activeConversation=null;
async function showConversation(chat){
  const dialog=$('#conversation');
  activeConversation=chat;
  $('#chat-title').textContent=chat.title;
  $('#chat-provider').textContent=(chat.provider==='claude'?'CLAUDE CODE':'CODEX')+'  /  '+chat.id;
  $('#chat-messages').replaceChildren();
  $('#chat-state').textContent='Opening conversation…';
  const resume=$('#chat-resume');resume.hidden=true;resume.disabled=false;
  if(!dialog.open)dialog.showModal();
  try{
    const result=await window.orbit.openChat(chat.provider,chat.id);
    if(activeConversation!==chat || !dialog.open)return;
    $('#chat-state').textContent=result.messages.length?result.messages.length.toLocaleString()+' messages':'No user or assistant text was recorded for this session.';
    resume.hidden=!result.canResume;
    let offset=result.messages.length;
    const pane=$('#chat-messages');
    function earlier(){
      const end=offset;offset=Math.max(0,end-80);
      const batch=document.createDocumentFragment();
      for(const msg of result.messages.slice(offset,end)){
        const article=element('article','transcript-turn');
        article.append(element('small','', (msg.role==='user'?'You':chat.provider==='claude'?'Claude':'GPT')+' · '+stamp(msg.time)),element('p','',msg.text));
        batch.append(article);
      }
      pane.prepend(batch);
      if(offset){const more=element('button','earlier','Load earlier messages');more.onclick=()=>{more.remove();earlier();};pane.prepend(more);}
    }
    earlier();pane.scrollTop=pane.scrollHeight;
    resume.onclick=async()=>{
      resume.disabled=true;
      try{await window.orbit.resumeChat(chat.provider,chat.id);}catch{if(activeConversation===chat)$('#chat-state').textContent='Terminal could not resume the session. Check Terminal automation permission in System Settings.';}
      finally{resume.disabled=false;}
    };
  }catch(error){if(activeConversation===chat)$('#chat-state').textContent=error.message.replace(/^.*?Error: /,'');}
}
document.addEventListener('DOMContentLoaded',()=>{
  const dialog=document.querySelector('#conversation');
  document.querySelector('#chat-back').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(dialog.open)return;activeConversation=null;document.querySelector('#chat-messages').replaceChildren();});
});
