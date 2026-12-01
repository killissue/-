import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGrid,planCues,clicks} from '../integrations/rhythm-metronome/engine.mjs';
import {demos} from '../integrations/rhythm-metronome/demo.mjs';
test("BPM, 3/4, eighth notes and exact half-open end",()=>{
 const p=buildGrid({durationMs:2000,tempos:[{id:'t',fromMs:0,bpm:120,beatsPerBar:3,division:2}]});
 assert.deepEqual(p.map(x=>x.ms),[0,250,500,750,1000,1250,1500,1750]);
 assert.deepEqual(p.filter(x=>x.kind==='downbeat').map(x=>x.ms),[0,1500]);
});
test("phase and tempo changes do not repeat the boundary",()=>{
 const p=buildGrid({durationMs:2400,tempos:[{id:'a',fromMs:0,phaseMs:-500,bpm:120},{id:'b',fromMs:1000,bpm:150}]});
 assert.deepEqual(p.map(x=>x.ms),[0,500,1000,1400,1800,2200]);
});
test("24 / 30 / 60 fps never changes the audio placement",()=>{
 for(const fps of [24,30,60]){
  const b=planCues({...demos.free,fps});
  assert.equal(b.cues[1].sample,131040);
  assert.equal(b.cues[1].frame,Math.round(2.73*fps));
 }
});
test("local music analysis retains changing tempo, trim and speed",()=>{
 const p=buildGrid({durationMs:2800,music:[{id:'m',atMs:400,sourceInMs:110,sourceOutMs:1010,speed:.5,analysis:{duration_ms:1010,beats:[110,490,1010],onsets:[600]}}]});
 assert.deepEqual(p.map(x=>[x.ms,x.kind]),[[400,"beat"],[1160,"beat"],[1380,"onset"]]);
});
test("music with no downbeat evidence does not invent an accent",()=>{
 const p=planCues({durationMs:2000,music:[{id:'m',beats:[400,800]}],cues:[{id:'x',ms:395,snapTo:['downbeat']}]});
 assert.equal(p.cues[0].status,'outside-window');
 assert.equal(clicks(p).filter(x=>x.kind==='downbeat').length,0);
});
test("prioritized lanes, protected sync and manual locks",()=>{
 const b=planCues(demos.live);
 assert.equal(b.cues[2].ms,4390);assert.equal(b.cues[1].ms,2870);assert.equal(b.cues[1].status,'protected');
 assert.equal(planCues(demos.free).cues[3].status,'locked');
});
test("no-context candidate doesn't attract a cue; manually placed marker can",()=>{
 const b=planCues(demos.marks);
 assert.deepEqual(b.cues.map(x=>x.ms),[1400,2440,3912,5110]);
 assert.equal(b.cues[2].status,'outside-window');
});
test("deterministic earlier point and ID tie break",()=>{
 const b=planCues({durationMs:2000,markers:[
  {id:'b',kind:'manual',ms:1000},{id:'a',kind:'manual',ms:1000},{id:'c',kind:'manual',ms:1100}],
  cues:[{id:'f',ms:1050,snapTo:['manual']},{id:'g',ms:1030,snapTo:['manual'],toleranceMs:30}]});
 assert.deepEqual(b.cues.map(x=>x.pointId),['marker:a','marker:a']);
});
test("long fractional tempo has no cumulative rounding and no extra point",()=>{
 const p=buildGrid({durationMs:600000,tempos:[{id:'x',fromMs:0,bpm:137.125,division:2}]});
 const i=p.length-1;assert.ok(Math.abs(p[i].ms-i*30000/137.125)<1e-7);
 assert.ok(p[i].ms<600000&&p[i].ms+30000/137.125>=600000);
});
test("reject duplicate IDs; no trust in malformed import or negative time",()=>{
 assert.throws(()=>planCues({durationMs:2000,music:[{id:'a',beats:[100,50]}]}),/升序/);
 assert.throws(()=>planCues({durationMs:2000,cues:[{id:'x',ms:-8}]}),/无效/);
 assert.throws(()=>planCues({durationMs:2000,cues:[{id:'x',ms:10},{id:'x',ms:20}]}),/重复/);
});
test("a referenced action can move; losing it never substitutes a music beat",()=>{
 const x=structuredClone(demos.free);x.markers.find(m=>m.id==="impact").ms=2790;
 assert.equal(planCues(x).cues[1].ms,2790);assert.equal(planCues(x).cues[1].status,"anchored");
 x.markers.find(m=>m.id==="impact").status="candidate";
 assert.equal(planCues(x).cues[1].ms,2730);assert.equal(planCues(x).cues[1].status,"missing-anchor");
});
