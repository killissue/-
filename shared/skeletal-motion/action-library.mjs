// One versioned, deterministic action library. Native authored contact
// evidence is deliberately separate from portable limb directions.
import * as THREE from "three";
import {stagePose,sampleActor,signPose,limbDirections,stageActionIds} from "./actor-motion.mjs";
import {createPublicSignMotion} from "./public-sign-carry.mjs";
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const nativeCarry=createPublicSignMotion(THREE);
export const actionLibraryVersion="1.1.0";
const records=[
 {id:"idle",label:"站立",source:"stage",duration:4,timeMode:"absolute",contact:"none"},
 {id:"walk",label:"走路步态预演",source:"stage",duration:1/1.45,timeMode:"absolute",contact:"none"},
 {id:"wave",label:"招手",source:"stage",duration:4,timeMode:"absolute",contact:"none"},
 {id:"reach",label:"伸手与收回",source:"public-sign/reach",duration:2.4,timeMode:"absolute",contact:"none"},
 {id:"carry",label:"走近、取物、转身（原生接触配方）",source:"public-sign/carry",duration:nativeCarry.beats.duration,timeMode:"clamp",contact:"native-sign-only"},
];
export const actionLibrary=Object.freeze(records.map(record=>Object.freeze({...record,version:actionLibraryVersion,
  channels:Object.freeze(record.id==="carry"?["portable-pose","native-sign","root-track","contact-cues"]:["portable-pose","stage","sign-retarget"])})));
export const stageActionLabels=Object.freeze({idle:"站立",walk:"走路",wave:"招手",reach:"伸手 / 收回（无道具约束）"});
export function actionById(id){
 const action=actionLibrary.find(item=>item.id===id);
 if(!action)throw new RangeError("Unknown shared action: "+id);
 return action;
}
export function sampleSharedAction(id,seconds){
 if(!Number.isFinite(seconds))throw new RangeError("Expected finite action seconds");
 const action=actionById(id);
 if(id==="carry"){
  const native=nativeCarry.sampleCarry(seconds);
  return {action,time:native.t,pose:signPose(native),native,
   rootTrack:{position:native.root.toArray(),yaw:native.turn},
   contactCues:{policy:"native-sign-only",feet:{left:native.legs.F.planted,right:native.legs.N.planted},
    rightHand:native.grasp,prop:native.carton.toArray(),stage:native.stage}};
 }
 // Existing stage time sample is authoritative; do not rescale or force
 // a modulo on legacy authored sample times.
 return {action,time:seconds,pose:stagePose(id,seconds),contactCues:{policy:"none"}};
}
/** Common public-sign adapter for the shared library. Its own proportions,
 * skin and style stay unchanged. Non-native gestures do not claim planted
 * contacts; the native carry path keeps the original contact solver intact. */
export function publicSignActionPose(id,seconds){
 const sample=sampleSharedAction(id,seconds);
 if(sample.native)return sample.native;
 const source=sample.pose.joints;
 const directions=new Map(limbDirections(sample.pose).map(segment=>[segment.bone,segment.direction]));
 const root=V(0,.916+(source.hips[1]-.929),0);
 const shoulder=root.clone().add(V(0,.48,0));
 const neck=shoulder.clone().add(V(0,.037,.008));
 const head=neck.clone().add(V(0,.142,.032));
 const arms={},legs={};
 function chain(from,first,middle,a,b) {
  const joint=from.clone().addScaledVector(directions.get(first),a);
  const end=joint.clone().addScaledVector(directions.get(middle),b);
  const bend=joint.clone().sub(from);
  const axis=end.clone().sub(from).normalize();
  bend.addScaledVector(axis,-bend.dot(axis));
  if(bend.lengthSq()>1e-12)bend.normalize();else bend.set(0,0,1);
  return {from,joint,end,bend,lengths:[a,b]};
 }
 for(const [key,side,sign] of [["N","right",-1],["F","left",1]]){
  const arm=chain(shoulder.clone().add(V(sign*.174,-.012,0)),side+"UpperArm",side+"LowerArm",.262,.251);
  arms[key]={...arm,bow:.012};
  const leg=chain(root.clone().add(V(sign*.112,0,0)),side+"UpperLeg",side+"LowerLeg",.425,.419);
  const sole=leg.end.clone().sub(V(0,.085,-.034));
  // This is a directional retarget, not a solved contact target.
  legs[key]={...leg,sole,heading:0,pitch:0,planted:false};
 }
 // Preserve visual ground clearance without pretending that any foot is
 // locked in world space. Shift the whole pose together, never stretch limbs.
 const lift=Math.max(0,-Math.min(legs.N.sole.y,legs.F.sole.y));
 for(const point of [root,shoulder,neck,head,...Object.values(arms).flatMap(c=>[c.from,c.joint,c.end]),...Object.values(legs).flatMap(c=>[c.from,c.joint,c.end,c.sole])])point.y+=lift;
 return {t:seconds,root,shoulder,neck,head,headYaw:0,turn:0,chestYaw:0,legs,arms,grasp:false,carton:null,cartonYaw:0,stage:sample.action.label,contactPolicy:"not-solved"};
}
// Rig adapters explicitly reject native-only contact actions when offered to
// the stage gesture selector. The whole carry remains usable through the
// native sign adapter or as a direction-only portable pose.
export function stageActionPose(id,seconds){
 if(!stageActionIds.includes(id))throw new RangeError("Action requires a native contact adapter: "+id);
 return sampleSharedAction(id,seconds).pose;
}

export function sampleStageActionArt(id,seconds){
 if(!stageActionIds.includes(id))throw new RangeError("Action requires a native contact adapter: "+id);
 return sampleActor(id,seconds);
}
