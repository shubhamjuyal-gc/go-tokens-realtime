import {parentPort} from 'node:worker_threads';
import {activate} from './usage.mjs';
let summarize;
activate({registerCommand:(_,fn)=>{summarize=fn},onDispose(){}});
// Share the transcript cache and keep only the most recent pending browse request.
const pending=new Map();
let busy=false;
parentPort.on('message',async request=>{
  if(request.type==='history' && request.asOf===null){
    pending.delete('history');
    return;
  }
  pending.set(request.type,request);
  if(busy)return;
  busy=true;
  try{
    while(pending.size){
      const [type,job]=pending.entries().next().value;
      pending.delete(type);
      try{
        const summary=await summarize(job.asOf);
        parentPort.postMessage({...job,summary});
      }catch(error){
        parentPort.postMessage({...job,error:String(error.message??error)});
      }
    }
  }finally{busy=false;}
});
