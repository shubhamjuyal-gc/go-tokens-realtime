import {openTranscript,transcriptId} from './transcript-stream.mjs';
import {createInterface} from 'node:readline';
import {basename,sep} from 'node:path';

export function messageText(value){
  if(typeof value==='string')return value.trim();
  if(!Array.isArray(value))return '';
  return value.filter(b=>['text','input_text','output_text'].includes(b?.type) && typeof b.text==='string').map(b=>b.text).join('\n').trim();
}
export function titleHint(entry,provider){
  if(entry.type==='custom-title')return entry.customTitle;
  const text=provider==='claude' && entry.type==='user' && !entry.isMeta
    ?messageText(entry.message?.content):entry.payload?.type==='user_message'?entry.payload.message:
    entry.type==='response_item' && entry.payload?.role==='user'?messageText(entry.payload.content):'';
  return typeof text==='string' && !text.startsWith('<') && !text.startsWith('# AGENTS.md') ? text.replace(/\s+/g,' ').slice(0,100):'';
}
export async function readChat(provider,id,paths){
  const main=paths.filter(p=>!p.includes(sep+'subagents'+sep));
  const sources=main.length?main:paths;
  const messages=new Map(), responses=new Map();
  let cwd=null;
  for(const path of sources){
    let session=transcriptId(path),lineNumber=0;
    const stream=openTranscript(path);
    const lines=createInterface({input:stream,crlfDelay:Infinity});
    try{
      for await(const line of lines){
        lineNumber++;
        let e;try{e=JSON.parse(line);}catch{continue;}
        const payload=e.payload;
        if(provider==='openai' && e.type==='session_meta'){
          session=payload?.id??session;
          if(session===id)cwd=payload?.cwd??cwd;
        }
        if((provider==='claude'?(e.sessionId??session):session)!==id)continue;
        let role,text,key,target=messages;
        if(provider==='claude'){
          if(e.isMeta || !['user','assistant'].includes(e.type))continue;
          cwd=e.cwd??cwd;role=e.type;text=messageText(e.message?.content);
          key=e.uuid??e.message?.id;
        }else{
          if(e.type==='response_item' && payload?.type==='message' && ['user','assistant'].includes(payload.role)){
            role=payload.role;text=messageText(payload.content);key=payload.id;target=responses;
            if(role==='user' && /^<(environment_context|permissions instructions|user_instructions)>/.test(text))continue;
          }else{
          if(e.type!=='event_msg' || !['agent_message','user_message'].includes(payload?.type))continue;
          role=payload.type==='user_message'?'user':'assistant';text=messageText(payload.message);
          }
        }
        if(!text)continue;
        const time=Date.parse(e.timestamp)||0;
        target.set(key??(time?JSON.stringify([time,role,text]):path+lineNumber),{time,role,text});
      }
    }finally{lines.close();stream.destroy();}
  }
  return {messages:[...(responses.size?responses:messages).values()].sort((a,b)=>a.time-b.time),cwd,canResume:main.length>0 && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)};
}
