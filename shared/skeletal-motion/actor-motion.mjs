import {Vector3,Quaternion,Euler} from "three";
import {solveChain} from "./limb-ik.mjs";
import {createPublicSignMotion} from "./public-sign-carry.mjs";

const V=(x,y,z)=>new Vector3(x,y,z);
const rotation=(x,y,z)=>new Quaternion().setFromEuler(new Euler(x,y,z));
const signMotion=createPublicSignMotion({Vector3,Quaternion});
export const stageActionIds=Object.freeze(/** @type {const} */ (["idle","walk","wave","reach"]));
// Derive a repeatable reach-and-return from the public sign actor's authored
// reach (before grasp). No prop acquisition or new contact is inferred.
function reachActor(time){
  const base=sampleActor("idle",time);
  const phase=((time%2.4)+2.4)%2.4;
  const u=phase<.95?phase/.95:phase<1.2?1:Math.max(0,(2.15-phase)/.95);
  const source=signMotion.sampleCarry(2.75+(3.39-2.75)*u).arms.N;
  const torso=rotation(0,0,base.roll),inverse=torso.clone().invert();
  const down=V(0,-1,0),upperDir=source.joint.clone().sub(source.from).normalize();
  const foreDir=source.end.clone().sub(source.joint).normalize();
  const upper=new Quaternion().setFromUnitVectors(down,upperDir.clone().applyQuaternion(inverse));
  const upperWorld=torso.clone().multiply(upper);
  const lower=new Quaternion().setFromUnitVectors(down,foreDir.clone().applyQuaternion(upperWorld.clone().invert()));
  const from=base.sides[0].arm.from.clone();
  const joint=from.clone().addScaledVector(upperDir,.273),end=joint.clone().addScaledVector(foreDir,.224);
  base.sides[0]={...base.sides[0],upper,lower,arm:{from,joint,end}};
  return base;
}

/** @typedef {{from:Vector3,joint:Vector3,end:Vector3}} Chain */
/** @typedef {{hipY:number,roll:number,yaw:number,sides:{upper:Quaternion,lower:Quaternion,leg:Chain,arm:Chain}[]}} ActorSample */
/** Metres, seconds, Y up, +Z forward. Left/right are the actor's own sides.
 * @param {string} gesture @param {number} time @returns {ActorSample} */
export function sampleActor(gesture,time){
  if(!Number.isFinite(time)||!stageActionIds.includes(gesture))
    throw new RangeError("Invalid stage sample");
  if(gesture==="reach")return reachActor(time);
  const walking=gesture==="walk", waving=gesture==="wave";
  const phase=time*2*Math.PI*1.45;
  const hipY=.929+(walking?-.033+.025*(Math.abs(Math.sin(phase))-.45):.005*Math.sin(2.4*time));
  const roll=walking ? .043*Math.sin(phase):.013*Math.sin(1.9*time);
  const yaw=waving ? -.19:.052*Math.sin(time*1.45);
  const torso=rotation(0,0,roll);
  const sides=[-1,1].map(side=>{
    const wave=waving&&side===1;
    const upper=wave?rotation(-.39,0,1.95):rotation(walking?side*.42*Math.sin(phase):-.057,0,side*.13);
    const lower=wave?rotation(-.21,0,.66+.29*Math.sin(time*10)):
      rotation(walking?-.19-.32*Math.max(0,side*Math.sin(phase)):-.2,0,0);
    const angle=phase+(side>0?Math.PI:0);
    const z=walking ? .27*Math.sin(angle):.012;
    const ankle=.101+(walking ? .19*Math.max(0,Math.cos(angle))**1.4:0);
    const x=side*.121;
    const leg=solveChain(V(x,hipY,0),V(x,ankle,z),.425,.425,V(0,0,1),"clamp");
    const from=V(side*.207,1.373,0).applyQuaternion(torso);
    from.y+=hipY-.85;
    const q=torso.clone().multiply(upper);
    const joint=V(0,-.273,0).applyQuaternion(q).add(from);
    const end=V(0,-.224,0).applyQuaternion(q.multiply(lower)).add(joint);
    return {upper,lower,leg,arm:{from,joint,end}};
  });
  return {hipY,roll,yaw,sides};
}

// A portable pose is a snapshot, independent of Three.js and renderer state.
function snapshot(time,hips,head,leftArm,rightArm,leftLeg,rightLeg){
  const joints={hips,head};
  for(const [side,arm,leg] of [["left",leftArm,leftLeg],["right",rightArm,rightLeg]]){
    for(const [chain,names] of [[arm,["UpperArm","LowerArm","Hand"]],[leg,["UpperLeg","LowerLeg","Foot"]]]){
      ["from","joint","end"].forEach((point,i)=>{joints[side+names[i]]=chain[point];});
    }
  }
  return worldPose(time,joints);
}

function worldPose(time,vectors){
  const joints=Object.fromEntries(Object.entries(vectors).map(([name,v])=>[name,v.toArray()]));
  if(!Number.isFinite(time)||!Object.values(joints).flat().every(Number.isFinite))
    throw new RangeError("Invalid joint coordinates");
  return {schema:"forma-pose/v1",time,joints};
}

export function stagePose(gesture,time){
  const {hipY,roll,sides:[right,left]}=sampleActor(gesture,time);
  const head=V(0,1.605,.022).applyQuaternion(rotation(0,0,roll));
  head.y+=hipY-.85;
  return snapshot(time,V(0,hipY,0),head,left.arm,right.arm,left.leg,right.leg);
}

export function signPose(pose){
  return snapshot(pose.t,pose.root,pose.head,pose.arms.F,pose.arms.N,pose.legs.F,pose.legs.N);
}

export function humanoidPose(bones,time){
  const names=["hips","head",...["left","right"].flatMap(side=>
    ["UpperArm","LowerArm","Hand","UpperLeg","LowerLeg","Foot"].map(name=>side+name))];
  return worldPose(time,Object.fromEntries(names.map(name=>[name,bones[name].getWorldPosition(new Vector3())])));
}

// Retarget directions, not absolute distances. The destination keeps its bone lengths.
// Validate the entire source before any adapter mutates a live character.
export function limbDirections(pose){
  if(pose?.schema!=="forma-pose/v1"||!Number.isFinite(pose.time))throw new TypeError("Expected forma-pose/v1");
  const point=name=>{
    const xyz=pose.joints?.[name];
    if(!Array.isArray(xyz)||xyz.length!==3||!xyz.every(Number.isFinite))throw new TypeError("Invalid joint: "+name);
    return new Vector3().fromArray(xyz);
  };
  const segments=[];
  for(const side of ["left","right"]){
    for(const [root,mid,end] of [["UpperArm","LowerArm","Hand"],["UpperLeg","LowerLeg","Foot"]]){
      for(const [a,b] of [[root,mid],[mid,end]]){
        const direction=point(side+b).sub(point(side+a));
        if(direction.lengthSq()<1e-12)throw new RangeError("Degenerate segment: "+side+a);
        segments.push({bone:side+a,child:side+b,direction:direction.normalize()});
      }
    }
  }
  return segments;
}
