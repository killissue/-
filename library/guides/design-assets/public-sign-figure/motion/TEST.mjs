import assert from 'node:assert/strict';
import {dialoguePresets,dialoguePose,runPose,runCycleSeconds} from './index.mjs';
assert.equal(dialoguePresets.length,8);
assert.throws(()=>dialoguePose('unknown',0));
for(const {id} of dialoguePresets)for(let i=0;i<152;i++){
 const {limbs,joints,contact}=dialoguePose(id,i/24,{anchorSec:1.5});
 const {shoulder:a,elbow:b,wrist:c}=limbs.L;
 const u=[b[0]-a[0],b[1]-a[1]],v=[c[0]-b[0],c[1]-b[1]];
 assert.ok(u[0]>=-4.8&&u[0]<4&&u[0]*v[1]-u[1]*v[0]<0);
 assert.ok(joints.every(j=>Math.abs(j.actual1-j.l1)<1e-7&&Math.abs(j.actual2-j.l2)<1e-7));
 assert.ok(contact.every(x=>x.error<1e-7));
}
let n=0, flex=0, air=0;
for(let i=0;i<2880;i++){
 const t=i/2880*runCycleSeconds*12,p=runPose(t);if(p.phase==='air')air++;
 for(const l of [p.L,p.R]){
  assert.ok(l.orientation<=0);
  if(l.load){assert.deepEqual(l.foot,[l.anchor,0]);n++;flex+=180-l.angle;}
 }
}
assert.ok(flex/n<41&&air>0);
console.log('通过：1216 个对白姿态、2880 个侧跑姿态，以及默认跑姿角度与脚点');
