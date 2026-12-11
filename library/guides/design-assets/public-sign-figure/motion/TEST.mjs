import assert from 'node:assert/strict';
import {dialoguePresets,dialoguePose,profileStandPose,solveProfileGrips,drawFigure,runPose,runCycleSeconds} from './index.mjs';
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

const u2=(a,b)=>[b[0]-a[0],b[1]-a[1]];
const turn=(v,w)=>v[0]*w[1]-v[1]*w[0];
const mag=v=>Math.hypot(...v);
const originals={};
let profiles=0;
function checkProfile(controls,legacy){
 const p=profileStandPose(controls);
 if(legacy)assert.deepEqual(p.limbs,legacy.limbs);
 for(const side of ['L','R']){
  const l=p.legs[side],u=u2(l.hip,l.knee),v=u2(l.knee,l.ankle);
  assert.ok(turn(u,v)>0,'knee bends forward in local profile');
  const bend=Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/(mag(u)*mag(v)))))*180/Math.PI;
  assert.ok(bend>0&&bend<=36,'controlled standing knee flex');
  originals[side]??=l.sole;
  assert.ok(mag(u2(l.sole,originals[side]))<1e-8,'foot stays planted');
 }
 assert.ok(p.legs.L.sole[0]<p.legs.R.sole[0]&&p.legs.L.sole[1]<p.legs.R.sole[1]);
 assert.equal(p.legs.R.support,'primary');
 assert.ok(p.contact.every(c=>c.error<1e-8),'both ankles in reach');
 assert.ok(p.joints.every(j=>Math.abs(j.actual1-j.l1)<1e-7&&Math.abs(j.actual2-j.l2)<1e-7));
 profiles++;
}
for(const {id} of dialoguePresets)for(let i=0;i<152;i++){
 const d=dialoguePose(id,i/24,{anchorSec:1.5});
 checkProfile(d.controls,d);
}
const b=dialoguePose('think',0).controls;
for(const facing of [-1,1])for(const guard of [0,.5,1])for(const weight of [-1,-.5,0,.5,1])checkProfile({...b,facing,guard,weight});
assert.throws(()=>drawFigure({}, {}, b, {x:0,y:0,scale:1,stance:'running'}),RangeError);
console.log('通过：'+profiles+' 个纯侧站姿；支撑脚不移，膝盖同向，手腕轨迹不变');

for(const {id} of dialoguePresets)for(let i=0;i<36;i++){
 const d=dialoguePose(id,i/24,{anchorSec:1.5});
 const origin=profileStandPose(d.controls), [x,y]=origin.limbs.L.shoulder;
 const target=[x+24,y+25];
 const held=profileStandPose(d.controls,{farHandTarget:target});
 assert.deepEqual(held.limbs.R,origin.limbs.R,'near hand stays unchanged');
 assert.deepEqual(held.legs,origin.legs,'grip does not move feet');
 assert.ok(held.farHandContact.error<1e-8);
 assert.ok(mag(u2(target,held.limbs.L.wrist))<1e-8);
}
assert.ok(profileStandPose(b,{farHandTarget:[500,0]}).farHandContact.error>400);
assert.throws(()=>profileStandPose(b,{farHandTarget:[NaN,0]}),RangeError);
const draws=[];
const ctx=new Proxy({drawImage:im=>draws.push(im),createLinearGradient:()=>({addColorStop(){}})},{
 get:(o,k)=>o[k]??(()=>{}),
});
const svgParts=Object.fromEntries(profileStandPose(b).segments.map(({id})=>[id,id]));
drawFigure(ctx,svgParts,b,{x:0,y:0,scale:1,stance:'profile'});
assert.deepEqual(draws.filter(id=>id.startsWith('leg')).sort(),['legL-shin','legL-thigh','legR-shin','legR-thigh']);
console.log('通过：288 个背握点、不可达反馈，侧站使用原版腿部 SVG');

let paired=0;
for(const facing of [-1,1])for(const scale of [.75,2.6])for(let i=0;i<72;i++){
 const controls={...dialoguePose('think',i/24,{anchorSec:1.1}).controls,facing};
 const frame={x:300+i/8,y:180-i/4,scale};
 const base=profileStandPose(controls);
 const toScene=([u,v])=>[frame.x+u*scale*facing,frame.y+v*scale];
 const targets={};
 for(const side of ['L','R']){
  const [x,y]=base.limbs[side].shoulder;
  targets[side]=[x+(side==='L'?8:29)+7*Math.sin(i/9),y+26+5*Math.cos(i/6)];
 }
 const options={...frame,grips:{L:toScene(targets.L),R:toScene(targets.R)},strictGripTolerance:.01};
 const checked=solveProfileGrips(controls,options);
 const painted=drawFigure(ctx,svgParts,controls,{...options,stance:'profile'});
 assert.deepEqual(checked,painted);
 assert.deepEqual(checked.legs,base.legs,'both hands are independent of planted feet');
 for(const side of ['L','R']){
  const {shoulder,elbow,wrist}=painted.limbs[side];
  assert.ok(turn(u2(shoulder,elbow),u2(elbow,wrist))<0,'elbow keeps its bend side');
  assert.ok(mag(u2(wrist,targets[side]))<1e-9);
  assert.ok(painted.gripContacts[side].error<1e-9);
 }
 assert.ok(painted.joints.every(j=>Math.abs(j.actual1-j.l1)<1e-7&&Math.abs(j.actual2-j.l2)<1e-7));
 paired++;
}
const opts={x:100,y:200,scale:2,grips:{R:[1000,200]}};
assert.ok(solveProfileGrips({...b,facing:-1},opts).gripContacts.R.error>500);
let touched=false;
const untouchedCtx={save(){touched=true}};
assert.throws(()=>drawFigure(untouchedCtx,{},b,{...opts,stance:'profile',strictGripTolerance:.01}),/Grip R missed/);
assert.equal(touched,false,'invalid contact must fail before touching the canvas');
assert.throws(()=>drawFigure(ctx,svgParts,b,{...opts,stance:'profile',farHandTarget:[12,2]}),/cannot be mixed/);
assert.throws(()=>solveProfileGrips(b,{...opts,grips:{R:[NaN,50]}}),RangeError);
assert.throws(()=>solveProfileGrips(b,{...opts,scale:0}),RangeError);
assert.throws(()=>solveProfileGrips(b,{...opts,strictGripTolerance:NaN}),RangeError);
console.log('通过：'+paired+' 组移动双手握点（左右朝向、两种缩放），超距在绘制前拦截');
