import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readChat} from './chats.mjs';
test('opens the selected Claude conversation, omits tool payloads and deduplicates repeated responses',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'orbit-chat-')), path=join(dir,'one.jsonl');
 try{
  const line=(sessionId,type,message)=>({sessionId,type,message,timestamp:'2026-12-10T08:00:00Z'});
  const reply=line('one','assistant',{id:'a',content:[{type:'text',text:'Here it is.'}]});
  await writeFile(path,[line('other','user',{content:'unrelated'}),line('one','user',{content:'Locate the report'}),line('one','user',{content:[{type:'tool_result',content:'private tool output'}]}),reply,reply].map(JSON.stringify).join('\n'));
  const chat=await readChat('claude','one',[path]);
  assert.deepEqual(chat.messages.map(m=>m.text),['Locate the report','Here it is.']);
 }finally{await rm(dir,{recursive:true});}
});
test('Codex response-item transcripts show user and assistant messages once',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'orbit-codex-')), path=join(dir,'rollout.jsonl');
 try{
   const msg=(role,text)=>({type:'response_item',payload:{type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text}]}});
   const entries=[{type:'session_meta',payload:{id:'selected'}},msg('developer','internal context'),msg('user','My question'),msg('assistant','My answer'),{type:'event_msg',payload:{type:'agent_message',message:'My answer'}}];
   await writeFile(path,entries.map(JSON.stringify).join('\n'));
   assert.deepEqual((await readChat('openai','selected',[path])).messages.map(m=>m.text),['My question','My answer']);
 }finally{await rm(dir,{recursive:true});}
});
test('compressed Codex .jsonl.zst transcripts are readable',async()=>{
 const {zstdCompressSync}=await import('node:zlib');
 const dir=await mkdtemp(join(tmpdir(),'orbit-zst-')), path=join(dir,'rollout-x.jsonl.zst');
 try{
   const msg=(role,text)=>({type:'response_item',payload:{type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text}]}});
   await writeFile(path,zstdCompressSync(Buffer.from([{type:'session_meta',payload:{id:'z'}},msg('user','Old question'),msg('assistant','Old answer')].map(JSON.stringify).join('\n'))));
   assert.deepEqual((await readChat('openai','z',[path])).messages.map(m=>m.text),['Old question','Old answer']);
 }finally{await rm(dir,{recursive:true});}
});
