import {createReadStream} from 'node:fs';
import {createZstdDecompress} from 'node:zlib';
import {basename} from 'node:path';

// Codex compresses older rollouts to .jsonl.zst; read both forms as UTF-8 text.
export const isTranscript=p=>p.endsWith('.jsonl')||p.endsWith('.jsonl.zst');
export const transcriptId=p=>basename(p).replace(/\.jsonl(\.zst)?$/,'');
export function openTranscript(path){
  const file=createReadStream(path);
  if(!path.endsWith('.zst')){file.setEncoding('utf8');return file;}
  const out=file.pipe(createZstdDecompress());
  file.on('error',e=>out.destroy(e));
  out.setEncoding('utf8');
  const destroy=out.destroy.bind(out);out.destroy=e=>{file.destroy();return destroy(e);};
  return out;
}
