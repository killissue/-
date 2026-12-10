import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bakePaperScarf,auditRibbon,starter } from './paper-scarf.mjs';
const fixture=Array.from({length:96},(_,f)=>{const x=Math.max(0,Math.min(1,(f-14)/36));return 180*x*x*(3-2*x)});
const neutral=bakePaperScarf(fixture,{deform:false})[0];
const tip=f=>f.points.at(-1);
const displacement=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
test('opt-in baking is repeatable, and rigid mode stays fixed at any time',()=>{
 const a=bakePaperScarf(fixture), b=bakePaperScarf(fixture);
 assert.deepEqual(a,b);
 assert(bakePaperScarf(fixture,{deform:false}).every(f=>JSON.stringify(f)===JSON.stringify(neutral)));
 assert.deepEqual(a[75],b[75]); // export or review out of order
});
test('after the stop frame the ribbon still moves, then settles, with locked attachment',()=>{
 const frames=bakePaperScarf(fixture), stop=50;
 const values=frames.map(f=>displacement(tip(f),tip(neutral)));
 assert(Math.max(...values.slice(stop))>=6);
 const peak=values.indexOf(Math.max(...values.slice(stop)),stop);
 assert(peak>stop);
 const settled=values.findIndex((x,i)=>i>peak&&values.slice(i).every(v=>v<2));
 assert(settled>stop&&settled-stop<=24);
 for(const frame of frames)for(let i=0;i<2;i++)assert(displacement(frame.points[i],neutral.points[i])<1e-9);
});
test('measured walk and its reversed track keep length and do not fold or self-cross',()=>{
 for(const lane of [fixture,fixture.map(v=>-v),fixture.map(v=>v*0.5),fixture.map(()=>0)]){
   const q=auditRibbon(bakePaperScarf(lane),neutral);
   assert(q.stretchMax<0.02,JSON.stringify(q));assert.equal(q.intersections,0);assert.equal(q.inverted,0);
 }
 const split=structuredClone(neutral);
 split.edges[3].reverse();
 assert(auditRibbon([split],neutral).inverted>0);
});
test('reject unsupported timestamp grids and degenerate geometry',()=>{
 assert.throws(()=>bakePaperScarf([0,1],{fps:25}));
 assert.throws(()=>bakePaperScarf([0,Infinity]));
 assert.throws(()=>bakePaperScarf([0,1],{config:{...starter,rest:[[0,0]]}}));
});
