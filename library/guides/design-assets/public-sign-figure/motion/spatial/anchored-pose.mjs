import {createPublicSignMotion} from './pose.mjs';
// Same joint solver and mesh as the existing public figure. No additional rig.
/**
 * @typedef {{from:import("three").Vector3,joint:import("three").Vector3,end:import("three").Vector3,lengths:number[]}} Chain
 * @typedef {Chain & {sole:import("three").Vector3,heading:number,planted:boolean,pole:import("three").Vector3}} Leg
 * @typedef {{crouch?:number,reach?:number,target?:import("three").Vector3,side?:"N"|"F",lean?:number,headPitch?:number,elbowPole?:import("three").Vector3,freeArmSwing?:number,approachLift?:number,footTargets?:Partial<Record<"N"|"F",{offset:import("three").Vector3,planted:boolean}>>,walkSwing?:number,bodyOffset?:import("three").Vector3,soleTargets?:Partial<Record<"N"|"F",{sole:import("three").Vector3,planted:boolean}>>}} PoseOptions
 * @param {typeof import("three")} T
 * @returns {(options?:PoseOptions)=>{arms:Record<"N"|"F",Chain>,legs:Record<"N"|"F",Leg>,[key:string]:unknown}}
 */
export function createAnchoredPose(T){
 const {sampleCarry,solveTwoBone}=createPublicSignMotion(T);
 return ({crouch=0,reach=0,target,side='N',lean=0,headPitch=0,elbowPole,freeArmSwing=0,approachLift=0,footTargets,walkSwing=0,bodyOffset,soleTargets}={})=>{
  if(!['N','F'].includes(side)||![crouch,reach,lean,headPitch,freeArmSwing,approachLift,walkSwing].every(Number.isFinite)||crouch<0||crouch>.24||reach<0||reach>1||Math.abs(lean)>.12||Math.abs(freeArmSwing)>.8||approachLift<0||approachLift>.4||Math.abs(walkSwing)>.4)throw RangeError('pose options');
  // All positions are in the same group-local stage coordinates, before camera
  // or group transforms. The pelvis can move independently of planted soles.
  const finiteVector=v=>v?.isVector3&&v.toArray().every(Number.isFinite);
  if(bodyOffset!==undefined&&!finiteVector(bodyOffset))throw RangeError('bodyOffset must be a finite Vector3');
  if(soleTargets!==undefined){
   if(!soleTargets||typeof soleTargets!=='object'||Array.isArray(soleTargets)||footTargets!==undefined)throw RangeError('soleTargets and footTargets are mutually exclusive');
   for(const [k,v] of Object.entries(soleTargets))if(!['N','F'].includes(k)||!finiteVector(v?.sole)||typeof v.planted!=='boolean')throw RangeError('invalid sole target: '+k);
  }
  const pose=sampleCarry(2.55),delta=(bodyOffset?.clone()??new T.Vector3()).add(new T.Vector3(0,-crouch,0)),chest=delta.clone().add(new T.Vector3(0,0,lean));
  pose.root.add(delta);for(const key of ['shoulder','neck','head'])pose[key].add(chest);
  pose.headPitch=headPitch;
  for(const key of ['N','F']){
   const leg=pose.legs[key],hip=leg.from.clone().add(delta);
   const foot=footTargets?.[key];if(foot&&(!foot.offset?.isVector3||!foot.offset.toArray().every(Number.isFinite)))throw RangeError('foot target');
   const absolute=soleTargets?.[key];
   const offset=absolute?absolute.sole.clone().sub(leg.sole):foot?.offset??new T.Vector3();
   const ankle=leg.end.clone().add(offset);
   pose.legs[key]={...leg,...solveTwoBone(hip,ankle,...leg.lengths,leg.pole),sole:leg.sole.clone().add(offset),planted:absolute?.planted??foot?.planted??leg.planted};
   const arm=pose.arms[key],shoulder=arm.from.clone().add(chest);
   if(key===side&&reach>0){
    if(!(target?.isVector3))throw Error('world-transformed local hand target required');
    const hand=arm.end.clone().add(chest).lerp(target,reach);
    // Arc above the contact surface on approach/release rather than crossing it.
    if(reach<1)hand.y+=approachLift*Math.sin(Math.PI*reach);
    pose.arms[key]={...arm,...solveTwoBone(shoulder,hand,...arm.lengths,elbowPole??new T.Vector3(key==='N'?-.9:.9,-.2,-.4)),bow:.008};
   }else{
    const axis=new T.Vector3(1,0,0),swing=(key===side?0:freeArmSwing)+(key==='N'?1:-1)*walkSwing;
    const turn=point=>point.clone().sub(arm.from).applyAxisAngle(axis,swing).add(shoulder);
    pose.arms[key]={...arm,from:shoulder,joint:turn(arm.joint),end:turn(arm.end)};
   }
  }
  return pose;
 };
}

// World-space step tracks; gravity/support is expressed by an anchored stance
// foot and a raised swing foot. This is IK kinematics, not a dynamic human solver.
export function sideStepTrack(t,{start=3.4,end=4.96,distance=1.04,steps=4,direction=-1,firstFoot='F',liftHeight=.09}={}){
 if(![t,start,end,distance,liftHeight].every(Number.isFinite)||end<=start||distance<=0||!Number.isInteger(steps)||steps<2||steps%2!==0||![-1,1].includes(direction)||!['N','F'].includes(firstFoot)||liftHeight<0)throw RangeError('step track');
 const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
 const progress=clamp((t-start)/(end-start)),phase=progress*steps;
 const feet={N:{x:0,lift:0,planted:true},F:{x:0,lift:0,planted:true}};
 for(let i=0;i<steps;i++){
  const key=i%2===0?firstFoot:firstFoot==='F'?'N':'F',u=clamp(phase-i),step=feet[key];
  step.x+=direction*distance/(steps/2)*smooth(u);
  if(u>0&&u<1){step.lift=liftHeight*Math.sin(Math.PI*u)**2;step.planted=false;}
 }
 const moving=progress>0&&progress<1;
 return {progress,bodyX:direction*distance*smooth(progress),feet,moving,walkSwing:moving?.11*Math.sin(Math.PI*phase):0,
  crouch:moving?.065*Math.sin(Math.PI*progress)**2:0};
}
