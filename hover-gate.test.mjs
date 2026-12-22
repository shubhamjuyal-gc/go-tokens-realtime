import assert from 'node:assert/strict';
import test from 'node:test';
import {createHoverGate} from './hover-gate.mjs';

function widget(){
  const input=[], reveals=[];
  const gate=createHoverGate(active=>input.push(active),point=>reveals.push(point));
  const bounds={x:-300,y:80,width:200,height:140};
  const sample=(x,y,options)=>gate.sample(bounds,{x,y},options);
  return {gate,input,reveals,sample};
}

test('hover keeps the reveal until Space activates the widget at the current cursor position',()=>{
  const {gate,input,reveals,sample}=widget();
  sample(-300,80);
  sample(-101,219);
  assert.deepEqual(reveals,[{x:0,y:0},{x:199,y:139}]);
  assert.equal(gate.active,false);
  sample(-200,140,{spacePressed:true});
  assert.equal(gate.active,true);
  assert.equal(reveals.at(-1),null);
  sample(-180,150);
  sample(-100,180);
  assert.deepEqual(input,[false,true,false]);
});

test('Space outside the widget cannot activate it, and re-entry requires another press',()=>{
  const {gate,sample}=widget();
  sample(-250,100);
  sample(-250,220,{spacePressed:true});
  sample(-250,100);
  assert.equal(gate.active,false);
  sample(-250,100,{spacePressed:true});
  gate.reset();
  sample(-250,100);
  assert.equal(gate.active,false);
});

test('a captured drag can finish outside, and explicit details remain interactive',()=>{
  const {gate,sample}=widget();
  sample(-250,100,{spacePressed:true});
  sample(0,0,{dragging:true});
  assert.equal(gate.active,true);
  sample(0,0);
  assert.equal(gate.active,false);
  sample(0,0,{expanded:true});
  assert.equal(gate.active,true);
  gate.reset();
  sample(-250,100);
  assert.equal(gate.active,false);
});
