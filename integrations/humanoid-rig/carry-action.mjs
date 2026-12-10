import {Q,V,world,setWorldRotation,solveTwoBone} from './rig.mjs';
import {sampleWalkArm} from './walk-arms.mjs';

export const carryTiming=Object.freeze({stop:2.7,reach:3.12,grip:4.15,lift:4.85,turn:5.12,endTurn:6.60,duration:7.25});
const sides=['left','right'], Y=V(0,1,0), X=V(1,0,0);
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
const ramp=(t,a,b)=>smooth((t-a)/(b-a));
const yaw=a=>Q().setFromAxisAngle(Y,a);
const blend=(a,b,x)=>a+(b-a)*x;

/** Local choreography. Actor's initial transform defines the final stop and facing.
 * Actor and cup are siblings under a fixed stage (no scaling/shear on the stage).
 * Cup pivot is the grip origin; offset the cup's mesh, not the rig anchor.
 */
export function createCarryAction({rig,actor,cup,sync=()=>{},gripOffset=V(.025,0,0),turnAngle=-Math.PI/3}){
 const {bones:b,bendBasis:torso}=rig, k=carryTiming;
 const gripLocal=gripOffset.clone();
 if(!gripLocal.toArray().every(Number.isFinite))throw Error('握点偏移无效');
 if(actor.parent!==cup.parent || !actor.parent)throw Error('角色和杯子须在同一舞台坐标下');
 if(!Number.isFinite(turnAngle)||Math.abs(turnAngle)>Math.PI/2)throw Error('转身角度必须在 ±90° 内');
 const stage=actor.parent, pos=actor.position.clone(), facing=actor.quaternion.clone(), hip=b.hips.position.clone();
 const home=cup.position.clone(), homeQ=cup.quaternion.clone();
 const raw=rig.raw??(n=>b[n]);
 const aLen=n=>b[n+'LowerArm'].position.length()+b[n+'Hand'].position.length();
 const scale=(aLen('left')+aLen('right'))/(2*.40293);
 const stride=.142*scale, toStage=v=>v.applyQuaternion(facing).add(pos);
 const target=v=>stage.localToWorld(v.clone());
 const rest=sides.map(n=>actor.worldToLocal(world(b[n+'Foot'])));
 const chest0=torso.quaternion.clone();
 const offsets=[[.24,.70,0,-3],[.70,1.16,1,-2],[1.16,1.62,0,-1],[1.62,2.08,1,0],[2.08,2.54,0,0]];
 function tracks(t){
   const distance=t<=.24?-4:t>=2.54?0:blend(-4,0,(t-.24)/2.3);
   const turn=turnAngle*ramp(t,k.turn,k.endTurn);
   const feet=rest.map((r,i)=>{
     let f=r.clone().add(V(0,0,-4*stride)), planted=true, ang=0;
     for(const [a,z,ix,d] of offsets){
       if(i!==ix||t<=a)continue;
       const u=clamp((t-a)/(z-a)), goal=r.clone().add(V(0,0,d*stride));
       f.lerp(goal,smooth(u)); f.y+=.055*scale*Math.sin(Math.PI*u)**2;
       planted=u>=1;
     }
     const a=i===0?5.18:5.90,z=i===0?5.86:6.60;
     if(t>a){
       const u=clamp((t-a)/(z-a)); f.lerp(r.clone().applyQuaternion(yaw(turnAngle)),smooth(u));
       f.y+=.042*scale*Math.sin(Math.PI*u)**2; ang=turnAngle*smooth(u); planted=u>=1;
     }
     return {position:toStage(f),planted,ang};
   });
   return {feet,distance,turn};
 }
 function frame(input){
   if(!Number.isFinite(input))throw Error('动作时间必须为有限秒数');
   const t=Math.max(0,Math.min(input,k.duration)), track=tracks(t);
   actor.position.copy(toStage(V(0,0,track.distance*stride)));
   actor.quaternion.copy(facing).multiply(yaw(track.turn));
   const reaching=ramp(t,k.reach,k.grip), lifting=ramp(t,k.grip,k.lift);
   const pitch=.10*reaching*(1-lifting);
   const moving=ramp(t,.24,.48)*(1-ramp(t,2.10,2.70));
   b.hips.position.copy(hip).add(V(0,scale*(-.040+.008*moving*Math.cos((t-.24)*Math.PI/.46)),0));
   torso.quaternion.copy(chest0).multiply(Q().setFromAxisAngle(X,pitch));
   stage.updateMatrixWorld(true);
   const actorQ=actor.getWorldQuaternion(Q());
   const reached=[];
   for(const [i,n] of sides.entries()){
     const f=track.feet[i];const pole=V(0,0,1).applyQuaternion(actorQ);
     reached.push(solveTwoBone(b[n+'UpperLeg'],b[n+'LowerLeg'],b[n+'Foot'],target(f.position),pole).reached);
     const orientation=stage.getWorldQuaternion(Q()).multiply(facing).multiply(yaw(f.ang));
     setWorldRotation(b[n+'Foot'],orientation);
     const sg=i?-1:1, s=world(b[n+'UpperArm']);
     const resting=actorQ.clone().multiply(Q().setFromAxisAngle(V(0,0,1),sg*-.98));
     const grasp=stage.getWorldQuaternion(Q()).multiply(facing).multiply(yaw(track.turn)).multiply(Q().setFromAxisAngle(V(0,0,1),-.62));
     if(!i)resting.slerp(grasp,reaching);
     const wrist=s.clone().add(V(sg*.019*scale,-.294*scale,
        (.035+sg*.09*moving*Math.sin((t-.24)*Math.PI/.46))*scale).applyQuaternion(actorQ));
     if(!i){
       const carrier=s.clone().add(V(-.022*scale,-.038*scale,.245*scale).applyQuaternion(actorQ));
       const gripDelta=gripLocal.clone().applyQuaternion(resting);
       wrist.lerp(target(home).sub(gripDelta),reaching).lerp(carrier.sub(gripDelta),lifting);
     }
     const d=wrist.clone().sub(s).applyQuaternion(actorQ.clone().invert()).normalize();
     const out=V(sg,0,0), rear=d.clone().cross(out).normalize().multiplyScalar(-sg);
     const poleArm=rear.addScaledVector(out.clone().addScaledVector(d,-out.dot(d)).normalize(),blend(.27,.47,!i?reaching:0)).applyQuaternion(actorQ);
     reached.push(solveTwoBone(b[n+'UpperArm'],b[n+'LowerArm'],b[n+'Hand'],wrist,poleArm).reached);
     setWorldRotation(b[n+'Hand'],resting);
     if(!i)for(const finger of ['Index','Middle','Ring','Little'])for(const [digit,joint] of ['Proximal','Intermediate','Distal'].entries()){
       b['left'+finger+joint]?.quaternion.setFromAxisAngle(V(0,0,1),-.08-[.34,.22,.13][digit]*reaching);
     }
   }
   sync();
   stage.updateMatrixWorld(true);
   const palm=world(raw('leftHand')).add(gripLocal.clone().applyQuaternion(b.leftHand.getWorldQuaternion(Q())));
   const owner=t<k.grip?'table':'hand';
   cup.position.copy(owner==='table'?home:stage.worldToLocal(palm.clone()));
   cup.quaternion.copy(facing).multiply(yaw(track.turn)).multiply(facing.clone().invert()).multiply(homeQ);
   cup.updateWorldMatrix(false,true);
   return {time:t,owner,phase:t<k.stop?'走近':t<k.reach?'停稳':t<k.grip?'伸手':t<k.turn?'拿起':'转身',reached,
     feet:sides.map((n,i)=>({actual:world(raw(n+'Foot')),goal:target(track.feet[i].position),planted:track.feet[i].planted})),
     cup:world(cup), palm, table:target(home), elbows:sides.map(n=>({...sampleWalkArm(b,torso,n),armLength:aLen(n)}))};
 }
 return {frame,timing:k,scale};
}

/** Near-straight bends are unreliable. Compare substantial poses even across
 * a short straight interval; two nearly-zero opposing bends are not a flip. */
export function findBendFlips(series,{minBend=.018,minTravel=.09,maxAngle=65}={}){
 const failures=[], weak=[];let last=null;
 for(const sample of series){
   const {index,bend,armLength}=sample;
   if(!(Number.isFinite(armLength)&&armLength>0&&bend?.length===3&&bend.every(Number.isFinite))){failures.push({index,kind:'invalid-bend'});last=null;continue;}
   const v=V(...bend).multiplyScalar(1/armLength);
   if(v.length()<minBend){weak.push(index);continue;}
   if(last){
     const angle=last.v.angleTo(v)*180/Math.PI, travel=last.v.distanceTo(v);
     if(angle>maxAngle&&travel>=minTravel)failures.push({index,prior:last.index,kind:'elbow-flip',angle,travel});
   }
   last={index,v};
 }
 return {failures,weak};
}

export function auditCarry(frames,{pointTolerance=.003,handoffTolerance=.008, minLift=null, turnStart=carryTiming.turn}={}){
 const failures=[];const report=(index,kind,detail={})=>failures.push({index,time:frames[index]?.time,kind,...detail});
 let previous=null,count=0,footError=0,tableError=0,gripError=0,supportDrift=0;
 for(const [i,f] of frames.entries()){
   if(!f.reached.every(Boolean))report(i,'unreachable');
   if(i&&f.time<=previous.time)report(i,'time-order');
   if(!f.feet.some(x=>x.planted))report(i,'no-support');
   for(const [side,foot] of f.feet.entries()){
     const error=foot.actual.distanceTo(foot.goal);
     footError=Math.max(footError,error);
     if(!(error<=pointTolerance))report(i,'foot-target',{side,error});
     if(foot.planted&&previous?.feet[side]?.planted){
       const drift=foot.actual.distanceTo(previous.feet[side].actual);
       supportDrift=Math.max(supportDrift,drift);
       if(!(drift<=pointTolerance))report(i,'support-slide',{side,drift});
     }
   }
   if(f.owner!=='table'&&f.owner!=='hand')report(i,'invalid-owner');
   if(f.owner==='table'){
     const error=f.cup.distanceTo(f.table);tableError=Math.max(tableError,error);
     if(!(error<=pointTolerance))report(i,'table-drift',{error});
   }else{
     const error=f.cup.distanceTo(f.palm);gripError=Math.max(gripError,error);
     if(!(error<=pointTolerance))report(i,'grip-slip',{error});
   }
   if(minLift!==null&&f.time>=turnStart&&!(f.cup.y-f.table.y>=minLift))
     report(i,'turn-before-lift',{height:f.cup.y-f.table.y});
   if(previous&&previous.owner!==f.owner){
     count++;const jump=previous.cup.distanceTo(f.cup);
     const contact=f.palm.distanceTo(previous.table);
     if(f.owner!=='hand'||!(jump<=handoffTolerance)||!(contact<=handoffTolerance))report(i,'handoff',{jump,contact});
     if(!f.feet.every(x=>x.planted)||!previous.feet.every(x=>x.planted))report(i,'handoff-without-stop');
   }
   previous=f;
 }
 if(frames.length<2||count!==1||frames[0]?.owner!=='table'||previous?.owner!=='hand')report(0,'expected-one-handoff',{count});
 const weak={};
 for(const [side,n] of sides.entries()){
   const e=findBendFlips(frames.map((f,index)=>({index,...f.elbows[side]})));
   weak[n]=e.weak;
   for(const {index,kind,...details} of e.failures)report(index,kind,{side:n,...details});
 }
 failures.sort((a,b)=>a.index-b.index);
 return {ok:failures.length===0,frames:frames.length,footError,tableError,gripError,supportDrift,handoffs:count,weak,failures};
}
