import {app,BrowserWindow,ipcMain,globalShortcut,systemPreferences,dialog,shell,Menu,Tray,nativeImage,screen,powerMonitor} from 'electron';
import {registerChatActions} from './session-actions.mjs';
import {createRequire} from 'node:module';
import {Worker} from 'node:worker_threads';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {boundsFor,resizeBounds} from './window-state.mjs';

import {createHoverGate} from './hover-gate.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const smoke=process.argv.includes('--smoke-test');
if(smoke)app.setPath('userData',join(app.getPath('temp'),'token-orbit-smoke'));
const lock=app.requestSingleInstanceLock();
let win,tray,worker,refreshTimer,expanded=false;
let preferences={},drag=null,preferenceWrites=Promise.resolve();
let moving=null, hoverGate, hoverTimer;
const require=createRequire(import.meta.url);
let inputFilter, inputCheck;
let inputAccessGranted=()=>systemPreferences.isTrustedAccessibilityClient(false);
function endInputLock(){
  clearInterval(inputCheck);
  inputFilter?.stop();
  if(!state.inputLocked)return;
  state.inputLocked=false;
  if(win && !win.isDestroyed())send();
}
async function lockInput(){
  if(state.inputLocked)return;
  if(!inputAccessGranted()){
    const {response}=await dialog.showMessageBox(win,{
      type:'info',message:'Allow Token Orbit to lock input',
      detail:'In System Settings → Privacy & Security → Accessibility, enable Token Orbit. Then click the padlock again.',
      buttons:['Open Accessibility Settings','Cancel'],cancelId:1,
    });
    if(response===0){
      systemPreferences.isTrustedAccessibilityClient(true);
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
    }
    return;
  }
  try{
    inputFilter ??= require('./native/input-lock.node');
    if(!inputFilter.start())throw new Error('macOS could not activate the input filter. Check Accessibility access for Token Orbit and try again.');
    state.inputLocked=true;
    stopHover();
    send();
    inputCheck=setInterval(()=>{
      if(inputFilter.active())return;
      endInputLock();
      if(win.isVisible())startHover();
    },80);
  }catch(error){
    endInputLock();
    await dialog.showMessageBox(win,{type:'error',message:'Input lock could not start',detail:error.message});
  }
}

let cursorPosition=()=>screen.getCursorScreenPoint();
function sampleCursor(point=cursorPosition(), spacePressed=false){
  hoverGate.sample(win.getBounds(),point,{expanded,dragging:Boolean(drag || moving),spacePressed});
}
function activateWithSpace(){
  if(win.isVisible() && !expanded)sampleCursor(cursorPosition(),true);
}
let listeningForSpace=false;
function listenForSpace(listen){
  if(listen===listeningForSpace)return;
  listeningForSpace=listen;
  if(listen){
    if(!globalShortcut.register('Space',activateWithSpace))
      console.warn('Space is unavailable for this hover. Use Show details in the menu bar.');
  }else{
    globalShortcut.unregister('Space');
  }
}
function stopHover(){
  clearInterval(hoverTimer);
  hoverGate.reset();
}
function startHover(){
  stopHover();
  if(state.inputLocked || !win.isVisible())return;
  sampleCursor();
  if(!expanded)hoverTimer=setInterval(sampleCursor,32);
}
let state={summary:null,loading:false,error:null,expanded:false};
const settingsPath=()=>join(app.getPath('userData'),'window-settings.json');
const sizeKey=()=>expanded?'details':'compact';
const currentBounds=(display=area())=>boundsFor(display,expanded,preferences[sizeKey()]);
function saveSizes(){
  const snapshot=JSON.stringify(preferences);
  preferenceWrites=preferenceWrites.then(async()=>{
    await mkdir(app.getPath('userData'),{recursive:true});
    await writeFile(settingsPath()+'.tmp',snapshot);
    await rename(settingsPath()+'.tmp',settingsPath());
  }).catch(error=>console.error('Could not save widget size:',error));
  return preferenceWrites;
}
function finishResize(){
  if(!drag)return;
  const {x,y,width}=win.getBounds();
  preferences[sizeKey()]={x,y,width};
  const display=drag.area;drag=null;
  win.setBounds(currentBounds(display));
  saveSizes();
}
const cachePath=()=>join(app.getPath('userData'),'usage-summary.json');
const send=()=>{if(win && !win.isDestroyed())win.webContents.send('orbit:state',{...state,expanded});};
function area(){return screen.getDisplayMatching(win?.getBounds() ?? screen.getPrimaryDisplay().bounds).workArea;}
function setExpanded(value){
  if(drag || moving || expanded===value)return;
  const previous=win.getBounds();
  preferences[sizeKey()]={...preferences[sizeKey()],x:previous.x,y:previous.y};
  expanded=value;
  const next=currentBounds();
  if(!Number.isFinite(preferences[sizeKey()]?.x)){
    next.x=previous.x+previous.width-next.width;
    next.y=previous.y+previous.height-next.height;
  }
  win.setBounds(boundsFor(area(),expanded,next));
  startHover();
  send();
}
function refresh(){
  if(state.loading || !worker)return;
  state.loading=true;state.error=null;send();worker.postMessage({type:'live'});
}
function show(){win.setBounds(currentBounds());win.showInactive();}
function contextMenu(){
  const login=app.getLoginItemSettings();
  return Menu.buildFromTemplate([
    {label:'Token Orbit',enabled:false},
    {label:win.isVisible()?'Hide widget':'Show widget',click:()=>win.isVisible()?win.hide():show()},
    {label:'Refresh usage',click:refresh},
    {label:expanded?'Close details':'Show details',click:()=>setExpanded(!expanded)},
    {label:'Opacity',submenu:[1,.9,.8,.7,.6,.5,.4,.3].map(value=>({
      label:Math.round(value*100)+'%',type:'radio',checked:(preferences.opacity ?? 1)===value,
      click:()=>{preferences.opacity=value;win.setOpacity(value);saveSizes();}
    }))},
    {label:'Reset widget sizes',click:()=>{for(const key of ['compact','details'])if(preferences[key])delete preferences[key].width;win.setBounds(currentBounds());saveSizes();}},
    {type:'separator'},
    {label:'Open at login',type:'checkbox',checked:login.openAtLogin,enabled:app.isPackaged,click:item=>{
      app.setLoginItemSettings({openAtLogin:item.checked,path:app.getPath('exe')});
    }},
    {label:'Move to display',submenu:screen.getAllDisplays().map((display,i)=>({
      label:display.label || `Display ${i+1}`,
      click:()=>{const next=boundsFor(display.workArea,expanded,{width:win.getBounds().width});preferences[sizeKey()]=next;win.setBounds(next);saveSizes();win.showInactive();},
    }))},
    {type:'separator'},
    {label:'Quit Token Orbit',accelerator:'CommandOrControl+Q',click:()=>app.quit()},
  ]);
}
async function boot(){
  try{preferences=JSON.parse(await readFile(settingsPath(),'utf8'));if(!preferences || typeof preferences!=='object')preferences={};}catch{preferences={};}
  if(smoke)preferences={};
  if(preferences.details && preferences.consoleVersion!==3)delete preferences.details.width;
  preferences.consoleVersion=3;
  const saved=preferences.compact;
  const initialDisplay=Number.isFinite(saved?.x)&&Number.isFinite(saved?.y)
    ?screen.getDisplayNearestPoint({x:saved.x,y:saved.y}):screen.getPrimaryDisplay();
  app.dock?.hide();
  Menu.setApplicationMenu(null);
  win=new BrowserWindow({
    ...boundsFor(initialDisplay.workArea,false,preferences.compact),title:'Token Orbit',
    acceptFirstMouse:true,frame:false,transparent:true,backgroundColor:'#00000000',hasShadow:false,
    alwaysOnTop:true,skipTaskbar:true,resizable:false,maximizable:false,minimizable:false,
    fullscreenable:false,show:false,roundedCorners:false,
    webPreferences:{preload:join(root,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true},
  });
  hoverGate=createHoverGate(active=>{
    win.setIgnoreMouseEvents(!active);
    win.setFocusable(active);
    win.webContents.send('orbit:interactive',active);
  },point=>{
    listenForSpace(point!==null);
    win.webContents.send('orbit:reveal',point);
  });
  win.on('hide',stopHover);
  win.on('show',startHover);
  win.on('closed',()=>{clearInterval(hoverTimer);listenForSpace(false);});
  win.setOpacity(Math.max(.3,Math.min(1,Number(preferences.opacity)||1)));
  win.setAlwaysOnTop(true,'floating');
  win.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_,__,callback)=>callback(false));
  await win.loadFile(join(root,'index.html'));
  let image=nativeImage.createFromPath(join(root,'assets/tray.png')).resize({width:18,height:18});
  image.setTemplateImage(true);
  tray=new Tray(image);tray.setToolTip('Token Orbit · Claude & GPT');
  tray.on('click',()=>contextMenu().popup());
  tray.on('right-click',()=>contextMenu().popup());
  ipcMain.on('orbit:move-start',(_,point)=>{
    if(!hoverGate.active || drag || !Number.isFinite(point?.x) || !Number.isFinite(point?.y))return;
    moving={point,bounds:win.getBounds()};
  });
  ipcMain.on('orbit:move',(_,point)=>{
    if(!moving || !Number.isFinite(point?.x) || !Number.isFinite(point?.y))return;
    const start=moving.bounds;
    const display=screen.getDisplayNearestPoint(point);
    win.setBounds(boundsFor(display.workArea,expanded,{width:start.width,
      x:start.x+point.x-moving.point.x,y:start.y+point.y-moving.point.y}));
  });
  function finishMove(){
    if(!moving)return;
    const previous=moving.bounds;
    moving=null;
    const {x,y,width}=win.getBounds();
    if(x===previous.x && y===previous.y)return;
    preferences[sizeKey()]={x,y,width};
    saveSizes();
  }
  ipcMain.on('orbit:move-end',finishMove);
  win.on('blur',finishMove);
  registerChatActions(ipcMain,()=>state.history ? state.history.summary : state.summary);
  ipcMain.on('orbit:history',(event,asOf)=>{
    if(event.sender!==win.webContents || !expanded || !worker)return;
    if(asOf!==null && (!Number.isSafeInteger(asOf) || asOf<0 || asOf>=Date.now()))return;
    if((state.history?.asOf??null)===asOf && !state.history?.error)return;
    state.history=asOf===null?null:{asOf,summary:null,error:null};
    worker.postMessage({type:'history',asOf});
    send();
  });
  ipcMain.on('orbit:ready',()=>{send();win.webContents.send('orbit:interactive',hoverGate.active);});
  ipcMain.on('orbit:lock-input',event=>{
    if(event.sender===win.webContents && hoverGate.active)void lockInput();
  });
  ipcMain.on('orbit:refresh',()=>{
    if(!hoverGate.active)return;
    refresh();
    if(expanded && state.history)worker?.postMessage({type:'history',asOf:state.history.asOf});
  });
  ipcMain.on('orbit:toggle',()=>{if(hoverGate.active)setExpanded(!expanded);});
  ipcMain.on('orbit:close',()=>setExpanded(false));
  ipcMain.on('orbit:menu',()=>{if(hoverGate.active)contextMenu().popup({window:win});});
  ipcMain.on('orbit:resize-start',(_,point)=>{
    if(!hoverGate.active || drag || !point || !['n','s','e','w','ne','nw','se','sw'].includes(point.edge) || !Number.isFinite(point.x) || !Number.isFinite(point.y))return;
    drag={edge:point.edge,x:point.x,y:point.y,bounds:win.getBounds(),area:area()};
  });
  ipcMain.on('orbit:resize-move',(_,point)=>{
    if(!drag || !point)return;
    win.setBounds(resizeBounds(drag.bounds,drag.edge,point.x-drag.x,point.y-drag.y,drag.area,expanded));
  });
  ipcMain.on('orbit:resize-end',finishResize);
  win.on('blur',finishResize);
  try {
    const saved=JSON.parse(await readFile(cachePath(),'utf8'));
    // Never label last month's cached totals as this month after a restart.
    const updated=new Date(saved.updatedAt), now=new Date();
    if(updated.toDateString()===now.toDateString())state.summary=saved;
  }catch{}
  worker=new Worker(new URL('./usage-worker.mjs',import.meta.url));
  worker.on('message',async result=>{
    if(result.type==='history'){
      if(state.history?.asOf===result.asOf){
        state.history={asOf:result.asOf,summary:result.summary,error:result.error};
        send();
      }
      return;
    }
    state.loading=false;
    if(result.error)state.error=result.error;
    else {
      state.summary=result.summary;state.error=null;
      try{await mkdir(app.getPath('userData'),{recursive:true});await writeFile(cachePath(),JSON.stringify(result.summary));}catch{}
    }
    send();
  });
  worker.on('error',error=>{state.loading=false;state.error=error.message;if(state.history)state.history.error=error.message;send();});
  show();send();refresh();
  refreshTimer=setInterval(refresh,60000);
  const reposition=()=>{win.setBounds(currentBounds());};
  screen.on('display-metrics-changed',reposition);
  screen.on('display-removed',reposition);
  const resume=()=>{if(win.isVisible())startHover();refresh();};
  powerMonitor.on('suspend',stopHover);
  powerMonitor.on('lock-screen',()=>{endInputLock();stopHover();});
  powerMonitor.on('user-did-resign-active',endInputLock);
  powerMonitor.on('resume',resume);
  powerMonitor.on('unlock-screen',()=>{endInputLock();resume();});
  if(smoke)await runSmoke();
}

async function runSmoke(){
  const {default:assert}=await import('node:assert/strict');
  const output=app.isPackaged ? join(app.getPath('temp'),'token-orbit-packaged-smoke') : join(root,'smoke-output');
  await mkdir(output,{recursive:true});
  try {
    const nativeFilter=require('./native/input-lock.node');
    assert.equal(nativeFilter.active(),false,'input is unlocked on startup');
    nativeFilter.stop();
    assert.equal(nativeFilter.active(),false,'releasing an unused lock is safe');
    const deadline=Date.now()+120000;
    while(state.loading && Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,200));
    assert.ok(state.summary,'usage scan completed');assert.equal(state.error,null);
    for(const p of Object.values(state.summary.providers))assert.equal(p.status,'ok');
    const evaluate=code=>win.webContents.executeJavaScript(code);
    assert.equal(await evaluate("document.querySelector('#locked-panel').hidden"),true);
    assert.equal(await evaluate("document.querySelector('#lock-input').title"),'Lock keyboard and pointer');
    assert.equal(await evaluate("document.querySelector('#locked-panel span').textContent"),'Press ⌃⌘Q to lock your Mac.');
    // The real pointer can be over the new window during its first scan.
    setExpanded(false);
    await new Promise(resolve=>setTimeout(resolve,100));
    const compactBounds=win.getBounds();
    assert.equal(await evaluate("document.querySelectorAll('.usage-row').length"),3);
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.details')).display"),'none');
    await writeFile(join(output,'compact.png'),(await win.webContents.capturePage()).toPNG());
    const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    function visitCompact(){
      cursorPosition=()=>{
        const b=win.getBounds();
        return {x:b.x+50,y:b.y+50};
      };
      const point=cursorPosition();
      hoverGate.reset();
      sampleCursor(point);
      return point;
    }
    function unlockCompact(){
      visitCompact();
      activateWithSpace();
    }
    const {execFileSync}=await import('node:child_process');
    function nativeTarget(point){
      const y=screen.getPrimaryDisplay().bounds.height-point.y;
      const script="ObjC.import('AppKit'); void $.NSApplication.sharedApplication; $.NSWindow.windowNumberAtPointBelowWindowWithWindowNumber($.NSMakePoint("+point.x+","+y+"),0)";
      return Number(execFileSync('/usr/bin/osascript',['-l','JavaScript','-e',script],{encoding:'utf8'}));
    }
    const nativeId=window=>Number(window.getMediaSourceId().split(':')[1]);
    const underlay=new BrowserWindow({...compactBounds,frame:false,show:false,backgroundColor:'#ffffff'});
    underlay.setAlwaysOnTop(true,'floating');
    underlay.showInactive();
    win.moveTop();
    const point=visitCompact();
    await pause(120);
    assert.equal(nativeTarget(point),nativeId(underlay),'macOS routes a click through the widget');
    assert.equal(nativeTarget({x:point.x+70,y:point.y}),nativeId(underlay),'the opaque area also passes clicks');
    assert.equal(await evaluate("document.body.inert"),true);
    await evaluate("window.orbit.toggle()");
    await pause(50);
    assert.equal(expanded,false,'a passive widget cannot open details');
    async function captureAlpha(){
      const frame=await win.webContents.capturePage();
      const bitmap=frame.toBitmap(), pixels=frame.getSize();
      const y=Math.floor(50*pixels.height/compactBounds.height);
      const alphaAtDistance=distance=>{
        const x=Math.floor((50+distance)*pixels.width/compactBounds.width);
        return bitmap[4*(y*pixels.width+x)+3];
      };
      return {frame,alpha:alphaAtDistance(0),midpoint:alphaAtDistance(48),outside:alphaAtDistance(100)};
    }
    const passive=await captureAlpha();
    assert.ok(passive.alpha<8,'cursor reveals the desktop through the board: '+passive.alpha);
    assert.ok(passive.midpoint>20 && passive.midpoint<85,'reveal should be partially transparent 48px from the cursor, alpha='+passive.midpoint);
    assert.ok(passive.outside>240,'board should be opaque 100px from the cursor');
    await writeFile(join(output,'hover.png'),passive.frame.toPNG());
    await pause(2700);
    assert.equal(nativeTarget(point),nativeId(underlay),'hover alone stays click-through');
    assert.equal(globalShortcut.isRegistered('Space'),true,'Space is registered while hovering');
    activateWithSpace();
    await pause(80);
    assert.equal(hoverGate.active,true,'Space immediately activates the compact widget');
    assert.equal(globalShortcut.isRegistered('Space'),false,'Space is released after activation');
    assert.equal(nativeTarget(point),nativeId(win),'macOS routes clicks to the armed widget');
    assert.ok((await captureAlpha()).alpha>240,'widget opacity returns after Space');
    cursorPosition=()=>({x:compactBounds.x-1,y:point.y});
    await pause(80);
    assert.equal(nativeTarget(point),nativeId(underlay),'leaving restores native click-through');
    assert.equal(globalShortcut.isRegistered('Space'),false,'Space is available to other apps outside the widget');
    underlay.destroy();
    unlockCompact();
    await pause(80);
    assert.equal(win.getBounds().width,168);assert.equal(win.getBounds().height,121);
    await evaluate("document.querySelector('.overview').click()");
    await pause(100);assert.equal(expanded,false);
    await evaluate("document.querySelector('.overview').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await new Promise(resolve=>setTimeout(resolve,200));
    assert.equal(expanded,true);assert.equal(win.getBounds().height,boundsFor(area(),true).height);
    assert.equal(win.getBounds().y+win.getBounds().height,compactBounds.y+compactBounds.height);
    await evaluate("document.querySelector('.card').dispatchEvent(new PointerEvent('pointerleave'))");
    await new Promise(resolve=>setTimeout(resolve,600));
    assert.equal(expanded,true,'click-open details stay open when pointer leaves');
    for(const range of ['today','week','month']){
      await evaluate(`document.querySelector('[data-period="${range}"]').click()`);
      const edges=state.summary.timeline[range];
      assert.equal(await evaluate("document.querySelectorAll('.chart .sample').length"),edges.length-1);
      const elapsed=edges.slice(0,-1).filter(t=>t<=state.summary.updatedAt).length;
      assert.equal(await evaluate("document.querySelectorAll('.flight-log tbody tr').length"),elapsed);
      await evaluate("document.querySelector('.chart').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))");
      const first=await evaluate("document.querySelector('#interval-label').textContent");
      await evaluate("document.querySelector('.chart').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
      assert.notEqual(await evaluate("document.querySelector('#interval-label').textContent"),first);
      const bucket={today:'quarterHours',week:'dayQuarters',month:'days'}[range];
      for(const [id,field] of [['claude','claude'],['openai','gpt']]){
        const expected=edges[1]>state.summary.updatedAt?'—':(state.summary.providers[id][bucket][edges[1]]?.total??0).toLocaleString();
        assert.equal(await evaluate(`document.querySelector('#interval-${field}').textContent`),expected);
      }
      const highest=edges.slice(0,-1).map(t=>Object.values(state.summary.providers).reduce((sum,p)=>sum+(p[bucket][t]?.total??0),0));
      const peakBar=highest.indexOf(Math.max(...highest));
      await evaluate(`document.querySelectorAll('.chart .sample')[${peakBar}].dispatchEvent(new PointerEvent('pointermove',{bubbles:true}))`);
      assert.equal(await evaluate("document.querySelector('.chart').getAttribute('aria-valuenow')"),String(peakBar+1));
      await pause(200);
      const rect=await evaluate("(()=>{const r=document.querySelector('.sensor-deck').getBoundingClientRect();return {x:Math.floor(r.x),y:Math.floor(r.y),width:Math.ceil(r.width),height:Math.ceil(r.height)}})()");
      await writeFile(join(output,'timeline-'+range+'.png'),(await win.webContents.capturePage(rect)).toPNG());
    }
    for(const range of ['today','week','month']){
      await evaluate(`document.querySelector('[data-period="${range}"]').click()`);
      await evaluate("document.querySelector('#earlier-period').click()");
      const cutoff=await evaluate(`historyEnds['${range}']`);
      const until=Date.now()+180000;
      while((state.history?.summary?.updatedAt!==cutoff || await evaluate("document.querySelector('.detail-screen').hidden")) && Date.now()<until){
        if(state.history?.error)throw Error(state.history.error);
        await pause(100);
      }
      const history=state.history?.summary;
      assert.equal(history?.updatedAt,cutoff,'history matches selected ending date');
      assert.equal(await evaluate("document.querySelector('.detail-screen').hidden"),false);
      assert.equal(await evaluate("document.querySelectorAll('.chart .sample').length"),history.timeline[range].length-1);
      assert.equal(await evaluate("document.querySelector('#claude-today').textContent"),await evaluate("format(state.summary.providers.claude.today.total)"));
      assert.equal(await evaluate("document.querySelector('#traffic').textContent"),await evaluate(`format(Object.values(state.history.summary.providers).reduce((n,p)=>n+p['${range}'].total,0))`));
      assert.equal(await evaluate("document.querySelectorAll('.chart .upcoming').length"),0);
      if(range==='today'){
        const row=await evaluate("Boolean(document.querySelector('.session-row button'))");
        if(row){
          await evaluate("document.querySelector('.session-row button').click()");
          const ready=Date.now()+20000;
          while(Date.now()<ready && await evaluate("document.querySelector('#chat-state').textContent==='Opening conversation…'"))await pause(100);
          assert.ok(await evaluate("document.querySelectorAll('.transcript-turn').length>0"),'historical session opens');
          await evaluate("document.querySelector('#chat-back').click()");
        }
      }
      await evaluate("document.querySelector('#later-period').click()");
      assert.equal(await evaluate("document.querySelector('#later-period').disabled"),true);
    }
    await evaluate("document.querySelector('[data-period=month]').click()");
    assert.match(await evaluate("document.querySelector('#detail-title').textContent"),new RegExp(state.summary.monthName));
    assert.equal(await evaluate("document.querySelectorAll('.breakdown-row').length"),8);
    assert.ok(await evaluate("document.querySelectorAll('.flight-log tbody tr').length > 0"),'flight recorder contains measured intervals');
    await new Promise(resolve=>setTimeout(resolve,250));
    assert.ok(await evaluate("document.querySelector('#manifest-tabs [aria-pressed=true]').textContent==='Sessions'"));
    for(const receiver of ['Claude','GPT']){
      const exists=await evaluate(`(()=>{const row=[...document.querySelectorAll('.session-row')].find(row=>row.cells[1].textContent===${JSON.stringify(receiver)});if(!row)return false;row.querySelector('button').click();return true;})()`);
      if(!exists)continue;
      const until=Date.now()+20000;
      while(Date.now()<until && await evaluate("document.querySelector('#chat-state').textContent==='Opening conversation…'"))await new Promise(resolve=>setTimeout(resolve,100));
      assert.ok(await evaluate("document.querySelector('#conversation').open && document.querySelectorAll('.transcript-turn').length>0"),receiver+' chat opened: '+await evaluate("document.querySelector('#chat-state').textContent"));
      await evaluate("document.querySelector('#chat-back').click()");
    }
    for(const tab of ['Workspaces','Sessions','Recent events','Engineering','Models']){
      await evaluate(`[...document.querySelectorAll('#manifest-tabs button')].find(b=>b.textContent===${JSON.stringify(tab)}).click()`);
      assert.ok(await evaluate("document.querySelectorAll('#manifest-body tbody tr').length>0"));
    }
    await new Promise(resolve=>setTimeout(resolve,200));
    await writeFile(join(output,'expanded.png'),(await win.webContents.capturePage()).toPNG());
    await evaluate("document.querySelector('#close').click()");
    await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(expanded,false);assert.equal(win.getBounds().height,121);
    unlockCompact();
    await pause(50);
    await evaluate("document.querySelector('.overview').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
    await new Promise(resolve=>setTimeout(resolve,100));assert.equal(expanded,true);
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await new Promise(resolve=>setTimeout(resolve,100));assert.equal(expanded,false);
    assert.equal(await evaluate("document.querySelectorAll('.resize-handle').length"),8);
    const dragEdge=async(edge,dx,dy)=>{
      if(!expanded)unlockCompact();
      win.focus();
      await new Promise(resolve=>setTimeout(resolve,100));
      const start=win.getBounds();
      const point=edge==='body'?{x:50,y:50}:await evaluate(`(()=>{const r=document.querySelector('[data-edge="${edge}"]').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);
      const target={x:start.x+point.x+dx,y:start.y+point.y+dy};
      win.webContents.sendInputEvent({type:'mouseMove',x:point.x,y:point.y,globalX:start.x+point.x,globalY:start.y+point.y});
      win.webContents.sendInputEvent({type:'mouseDown',x:point.x,y:point.y,globalX:start.x+point.x,globalY:start.y+point.y,button:'left',clickCount:1});
      await new Promise(resolve=>setTimeout(resolve,50));
      // Start inside the viewport so Chromium applies pointer capture before
      // the drag crosses the old native window boundary.
      win.webContents.sendInputEvent({type:'mouseMove',x:point.x+1,y:point.y+1,globalX:start.x+point.x+1,globalY:start.y+point.y+1,button:'left',modifiers:['leftButtonDown']});
      await new Promise(resolve=>setTimeout(resolve,30));
      const current=win.getBounds();
      win.webContents.sendInputEvent({type:'mouseMove',x:target.x-current.x,y:target.y-current.y,globalX:target.x,globalY:target.y,button:'left',modifiers:['leftButtonDown']});
      await new Promise(resolve=>setTimeout(resolve,100));
      const moved=win.getBounds();
      win.webContents.sendInputEvent({type:'mouseUp',x:target.x-moved.x,y:target.y-moved.y,globalX:target.x,globalY:target.y,button:'left',clickCount:1});
      await new Promise(resolve=>setTimeout(resolve,250));
      await preferenceWrites;
    };
    await dragEdge('nw',-84,-61);
    assert.ok(win.getBounds().width>=250,'corner drag grows the native window');
    assert.equal(expanded,false,'resize must not open details');
    const afterCorner=win.getBounds();
    await dragEdge('e',-40,0);
    assert.ok(win.getBounds().width<afterCorner.width,'side drag shrinks the native window');
    const compactSize=win.getBounds().width;
    assert.equal(JSON.parse(await readFile(settingsPath(),'utf8')).compact.width,compactSize,'size saved on release');
    const scale=await evaluate("Number(getComputedStyle(document.documentElement).getPropertyValue('--display-scale'))");
    assert.ok(scale>1,'display and text scale with the window');
    await writeFile(join(output,'resized.png'),(await win.webContents.capturePage()).toPNG());
    await evaluate("document.querySelector('.overview').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(expanded,true);
    await dragEdge('nw',-20,-30);
    const detailsSize=win.getBounds().width;
    await evaluate("document.querySelector('#close').click()");
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(win.getBounds().width,compactSize,'closing details restores compact size');
    unlockCompact();
    await pause(50);
    await evaluate("document.querySelector('.overview').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(win.getBounds().width,detailsSize,'details remember their own size');
    await evaluate("document.querySelector('#close').click()");
    await new Promise(resolve=>setTimeout(resolve,100));
    const restored=JSON.parse(await readFile(settingsPath(),'utf8'));
    assert.equal(boundsFor(area(),false,restored.compact).width,compactSize,'saved dimensions restore correctly');
    const beforeMove=win.getBounds();
    await dragEdge('body',-110,-85);
    assert.equal(expanded,false);
    assert.equal(win.getBounds().x,beforeMove.x-110);
    assert.equal(win.getBounds().y,beforeMove.y-85);
    assert.equal(JSON.parse(await readFile(settingsPath(),'utf8')).compact.x,win.getBounds().x);
    const opacityItem=contextMenu().items.find(item=>item.label==='Opacity').submenu.items.find(item=>item.label==='60%');
    opacityItem.click();
    await preferenceWrites;
    assert.ok(Math.abs(win.getOpacity()-.6)<.02);
    assert.equal(JSON.parse(await readFile(settingsPath(),'utf8')).opacity,.6);
    assert.equal(win.isAlwaysOnTop(),true);assert.equal(win.isVisibleOnAllWorkspaces(),true);
    // Exercise the button and both recovery paths without seizing real desktop input.
    let simulatedLock=false;
    inputAccessGranted=()=>true;
    inputFilter={start:()=>simulatedLock=true,stop:()=>simulatedLock=false,active:()=>simulatedLock};
    for(const release of ['shortcut','screen lock']){
      unlockCompact();
      await pause(80);
      await evaluate("document.querySelector('#lock-input').click()");
      await pause(100);
      assert.equal(simulatedLock,true,'padlock enables input filtering');
      assert.equal(await evaluate("document.querySelector('#locked-panel').hidden"),false);
      if(release==='screen lock'){
        powerMonitor.emit('lock-screen');
        assert.equal(simulatedLock,false,'macOS login can accept input');
        powerMonitor.emit('unlock-screen');
      }else{
        inputFilter.stop(); // The native shortcut disables the tap immediately.
      }
      await pause(160);
      assert.equal(state.inputLocked,false,release+' restores input');
      assert.equal(await evaluate("document.querySelector('#locked-panel').hidden"),true);
    }
    await writeFile(join(output,'result.json'),JSON.stringify({passed:true,summary:state.summary,checks:['local scan','compact totals','half size','native click-through','cursor mask alpha','input lock button and recovery','hover + Space activation','reset on exit','double-click expansion','bottom-right anchor','persistent details','month breakdown','close button','keyboard toggle and escape','always on top','all workspaces','edge and corner pointer drags','no click after resize','proportional content scaling','saved sizes','independent compact and detail sizes']},null,2));
    console.log('SMOKE PASS: local usage, half size, native click-through, cursor transparency, input lock button and recovery, hover + Space, double-click, period tabs, close, keyboard, drag-resize, saved sizes, always-on-top');
    app.exit(0);
  }catch(error){console.error(error);app.exit(1);}
}

if(!lock)app.quit();
else {
  app.on('second-instance',()=>{if(win)show();});
  app.whenReady().then(boot).catch(error=>{console.error(error);app.exit(1);});
  app.on('before-quit',()=>{endInputLock();listenForSpace(false);clearInterval(hoverTimer);clearInterval(refreshTimer);worker?.terminate();});
  app.on('window-all-closed',()=>app.quit());
}
