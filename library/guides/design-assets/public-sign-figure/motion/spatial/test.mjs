import assert from 'node:assert/strict';
const T=await import('three').catch(()=>import('./vendor/three.module.js'));
import {createPublicSignFigure,createPublicSignMotion,publicSignFigureMode,dialoguePose} from '../index.mjs';
const {sampleCarry,beats}=createPublicSignMotion(T);
assert.equal(publicSignFigureMode,'spatial-flat');
assert.ok(dialoguePose('think',1.18).limbs.R);
const actor=createPublicSignFigure(T);
const root=new T.Scene();root.add(actor.group);
const matSignature=()=>{const keys=new Set();actor.group.traverse(o=>{if(o.isMesh)keys.add(o.material.type);});return [...keys].sort();};
assert.deepEqual(matSignature(),['MeshBasicMaterial','ShaderMaterial']);
const footFreeze={};let samples=0,catches=0,minLane=1,prev=null;
const start=sampleCarry(0).carton;
for(let i=0;i<=Math.ceil(beats.duration*120);i++){
 const p=sampleCarry(i/120); samples++;
 assert.ok(p.legs.N.planted||p.legs.F.planted);
 if(p.grasp){catches++;assert.equal(p.carton.distanceTo(p.arms.N.end),0);}
 else assert.equal(p.carton.distanceTo(start),0);
 for(const s of ['N','F']){
  const leg=p.legs[s];
  if(leg.planted&&prev?.legs[s].planted){
   assert.equal(leg.sole.distanceTo(prev.legs[s].sole),0);
   assert.equal(leg.heading,prev.legs[s].heading);
  }
  const bend=leg.joint.clone().sub(leg.from);
  const axis=leg.end.clone().sub(leg.from).normalize();
  bend.addScaledVector(axis,-bend.dot(axis));
  assert.ok(bend.dot(leg.pole)>0);
  for(const l of [leg,p.arms[s]]){
   assert.ok(Math.abs(l.from.distanceTo(l.joint)-l.lengths[0])<1e-10);
   assert.ok(Math.abs(l.joint.distanceTo(l.end)-l.lengths[1])<1e-10);
  }
 }
 if(p.t>beats.turn)minLane=Math.min(minLane,p.legs.F.sole.clone().sub(p.legs.N.sole).dot(new T.Vector3(Math.cos(p.turn),0,-Math.sin(p.turn))));
 prev=p;
}
assert.ok(minLane>.06);
assert.equal(sampleCarry(beats.grip).carton.distanceTo(start),0);
let matrices=()=>{root.updateMatrixWorld(true);const a=[];actor.group.traverse(o=>a.push(...o.matrixWorld.elements));return a;};
actor.apply(sampleCarry(3.25)); const neutral=matrices();
actor.apply(sampleCarry(5.72)); actor.apply(sampleCarry(3.25));
assert.deepEqual(matrices(),neutral,'random seeks leave no previous frame state');
actor.setStyle('lit');assert.deepEqual(matSignature(),['MeshBasicMaterial','MeshStandardMaterial']);
assert.deepEqual(matrices(),neutral,'materials do not change skeleton or geometry transforms');
actor.setStyle('flat');
const observers=[];actor.group.traverse(o=>{if(o.isMesh&&!observers.includes(o.geometry))observers.push(o.geometry);});
let disposed=0;for(const geo of observers)geo.addEventListener('dispose',()=>disposed++);
actor.dispose();actor.dispose();
assert.equal(disposed,observers.length);assert.equal(actor.group.parent,null);
console.log({samples,catches,minLane,disposeChecked:disposed});
