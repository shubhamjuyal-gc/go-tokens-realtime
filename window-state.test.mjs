import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boundsFor, containsPointer} from './window-state.mjs';

test('click expands upward and left, preserving the bottom right anchor', () => {
  const area={x:0,y:25,width:1512,height:920};
  const small=boundsFor(area,false), large=boundsFor(area,true);
  assert.equal(small.x+small.width,large.x+large.width);
  assert.equal(small.y+small.height,large.y+large.height);
  assert.equal(small.x+small.width,area.width-2);
  assert.ok(containsPointer(large,{x:small.x+50,y:small.y+50}));
  assert.equal(containsPointer(large,{x:0,y:0}),false);
});

test('keeps the card on the selected display and inside a short work area', () => {
  const area={x:-1280,y:-800,width:1280,height:500};
  const bounds=boundsFor(area,true);
  assert.ok(bounds.x>=area.x);
  assert.ok(bounds.y>=area.y);
  assert.ok(bounds.y+bounds.height<=area.y+area.height);
});


test('compact hardware widget is half the original width and height and two pixels from the corner',()=>{
 const area={x:0,y:0,width:1512,height:920};
 const bounds=boundsFor(area,false);
 assert.equal(bounds.width,168);
 assert.equal(bounds.height,121);
 assert.equal(bounds.x+bounds.width,1510);
 assert.equal(bounds.y+bounds.height,918);
});

test('saved sizes scale the display and remain anchored to the corner',()=>{
 const area={x:0,y:0,width:1512,height:920};
 const saved=boundsFor(area,false,{width:336});
 assert.equal(saved.width,336);assert.equal(saved.height,242);
 assert.equal(saved.x+saved.width,1510);assert.equal(saved.y+saved.height,918);
 assert.equal(boundsFor(area,false,{width:NaN}).width,168);
});

test('all eight edges and corners support proportional drag resizing',async()=>{
 const {resizeBounds}=await import('./window-state.mjs');
 const area={x:0,y:0,width:2000,height:1400};
 const initial={x:500,y:500,width:168,height:121};
 for(const edge of ['n','s','e','w','ne','nw','se','sw']){
  const dx=edge.includes('e')?84:edge.includes('w')?-84:0;
  const dy=edge.includes('s')?60.5:edge.includes('n')?-60.5:0;
  const next=resizeBounds(initial,edge,dx,dy,area,false);
  assert.equal(next.width,252,edge);assert.equal(next.height,182,edge);
  if(edge.includes('e'))assert.equal(next.x,initial.x,edge);
  else assert.equal(next.x+next.width,initial.x+initial.width,edge);
  if(edge.includes('s'))assert.equal(next.y,initial.y,edge);
  else assert.equal(next.y+next.height,initial.y+initial.height,edge);
 }
});

test('resize clamps to readable minimums and the selected screen',async()=>{
 const {resizeBounds}=await import('./window-state.mjs');
 const area={x:-1280,y:0,width:1280,height:800};
 const initial=boundsFor(area,false);
 const large=resizeBounds(initial,'nw',-10000,-10000,area,false);
 assert.ok(large.x>=area.x+2);assert.ok(large.y>=area.y+2);
 assert.ok(large.width<=504);assert.ok(large.height<=363);
 const small=resizeBounds(initial,'nw',10000,10000,area,false);
 assert.equal(small.width,134);assert.equal(small.height,97);
 assert.deepEqual(resizeBounds(initial,'bad',0,0,area,false),initial);
});

test('a saved position restores on screen, including after a display disconnects',()=>{
 const area={x:0,y:24,width:1200,height:800};
 const saved={width:168,x:100,y:200};
 assert.equal(boundsFor(area,false,saved).x,100);
 assert.equal(boundsFor(area,false,saved).y,200);
 assert.equal(boundsFor(area,false,{...saved,x:-2000}).x,2);
});
