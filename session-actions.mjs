import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {access,realpath,stat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {homedir} from 'node:os';
import {join,sep,isAbsolute} from 'node:path';
import {readChat} from './chats.mjs';
const run=promisify(execFile);
export function registerChatActions(ipcMain,getSummary){
  let current=null;
  ipcMain.handle('orbit:open-chat',async(_,provider,id)=>{
    current=null;
    if(!['claude','openai'].includes(provider)||typeof id!=='string')throw Error('Unknown session.');
    const analytics=getSummary()?.providers?.[provider]?.analytics;
    const row=Object.values(analytics??{}).flatMap(a=>a.sessions).find(r=>r.name===id);
    if(!row?.paths?.length)throw Error('Refresh usage to locate this transcript.');
    const codex=process.env.CODEX_HOME||join(homedir(),'.codex');
    const dirs=provider==='claude'?[join(process.env.CLAUDE_CONFIG_DIR||join(homedir(),'.claude'),'projects')]:[join(codex,'sessions'),join(codex,'archived_sessions')];
    const roots=await Promise.all(dirs.map(p=>realpath(p).catch(()=>null)));
    const paths=await Promise.all(row.paths.map(p=>realpath(p).catch(()=>null)));
    const files=paths.filter(p=>/\.jsonl(\.zst)?$/.test(p??'') && roots.some(r=>r&&p.startsWith(r+sep)));
    if(!files.length)throw Error('This transcript is no longer on disk.');
    const chat=await readChat(provider,id,files);
    const program=provider==='claude'?'claude':'codex';
    const bins=[join(homedir(),'.local/bin'),'/opt/homebrew/bin','/usr/local/bin',...(process.env.PATH??'').split(':').filter(isAbsolute)];
    let binary=null;
    for(const dir of bins){try{await access(join(dir,program),constants.X_OK);binary=join(dir,program);break;}catch{}}
    current={id,provider,binary,cwd:chat.cwd,canResume:chat.canResume&&Boolean(binary)};
    return {messages:chat.messages,title:row.title||row.project||id,canResume:current.canResume};
  });
  ipcMain.handle('orbit:resume-chat',async(_,provider,id)=>{
    if(!current?.canResume || current.id!==id || current.provider!==provider)throw Error('Reopen the conversation to continue.');
    const {binary,cwd}=current;
    const directory=cwd&&isAbsolute(cwd)&&(await stat(cwd).catch(()=>null))?.isDirectory()?cwd:homedir();
    const flag=provider==='claude'?'--resume':'resume';
    const script='on run a\nset cmd to "cd -- " & quoted form of (item 1 of a) & " && " & quoted form of (item 2 of a) & " " & quoted form of (item 3 of a) & " " & quoted form of (item 4 of a)\ntell application "Terminal"\ndo script cmd\nactivate\nend tell\nend run';
    await run('/usr/bin/osascript',['-e',script,'--',directory,binary,flag,id]);
  });
}
