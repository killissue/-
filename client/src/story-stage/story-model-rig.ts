import * as THREE from "three";
import {limbDirections} from "../../../shared/skeletal-motion/actor-motion.mjs";
import {stageActionPose} from "../../../shared/skeletal-motion/action-library.mjs";
import {storyRigRoles,validateStoryRigCatalog,type StoryRigBone,type StoryRigMapping,type StoryRigRole} from "../../../shared/story-model-rig";
import type {StoryStageGesture} from "../../../shared/story-stage";

export type StoryRigReport={modelKey:string;bones:StoryRigBone[];error?:string;active:boolean;morphNames?:string[];faceError?:string};

type Entry={bone:THREE.Bone;initial:THREE.Quaternion};

/** One instance only. SkeletonUtils cloned all joint nodes; never mutate the
 * pooled original or another instance's skeleton. */
export function createStoryRig(instance:THREE.Object3D,frame:THREE.Object3D){
 const skinMeshes:THREE.SkinnedMesh[]=[];
 instance.traverse(node=>{if(node instanceof THREE.SkinnedMesh)skinMeshes.push(node);});
 const skins=[...new Set(skinMeshes.map(mesh=>mesh.skeleton))];
 const membership=new Map<THREE.Bone,number[]>();
 skins.forEach((skin,index)=>skin.bones.forEach(bone=>{
  const list=membership.get(bone)??[];list.push(index);membership.set(bone,list);
 }));
 const catalog:StoryRigBone[]=[];
 const byPath=new Map<string,Entry>();
 const culling=new Map(skinMeshes.map(mesh=>[mesh,mesh.frustumCulled]));
 const visit=(node:THREE.Object3D,path:string)=>{
  if(node instanceof THREE.Bone&&membership.has(node)&&path&&path.length<=384){
   catalog.push({path,name:node.name||"未命名骨骼",skins:membership.get(node)!});
   byPath.set(path,{bone:node,initial:node.quaternion.clone()});
  }
  node.children.forEach((child,i)=>visit(child,path?path+"/"+i:String(i)));
 };
 visit(instance,"");

 let current:StoryRigMapping|null=null,selected:Record<StoryRigRole,Entry>|null=null;
 let key="null",active=false;
 const impacted=new Set<Entry>();
 function reset(){
  for(const e of impacted){e.bone.quaternion.copy(e.initial);e.bone.updateMatrix();}
  frame.updateWorldMatrix(true,true);
 }
 function restoreCulling(){for(const [mesh,visible] of culling)mesh.frustumCulled=visible;}
 function clear(){reset();impacted.clear();restoreCulling();selected=null;current=null;active=false;}
 function configure(rig:StoryRigMapping|null){
  const next=JSON.stringify(rig);
  if(next===key)return;
  clear();key="null";
  if(!rig){return;}
  const invalid=validateStoryRigCatalog(rig,catalog);
  if(invalid)throw Error(invalid);
  const entries=Object.fromEntries(storyRigRoles.map(role=>[role,byPath.get(rig.joints[role])!])) as Record<StoryRigRole,Entry>;
  // Validate all rest-chain vectors before accepting any live mapping.
  for(const segment of limbDirections(stageActionPose("idle",0))){
   const parent=entries[segment.bone as StoryRigRole].bone,child=entries[segment.child as StoryRigRole].bone;
   if(!parent.parent||parent.getWorldPosition(new THREE.Vector3()).distanceToSquared(child.getWorldPosition(new THREE.Vector3()))<1e-14)
    throw Error("骨链长度为零或父级缺失："+segment.bone);
  }
  selected=entries;current=rig;key=next;
  for(const segment of limbDirections(stageActionPose("idle",0)))impacted.add(entries[segment.bone as StoryRigRole]);
  for(const mesh of skinMeshes)mesh.frustumCulled=false;
  active=true;
 }
 const orientation=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0);
 const forwardYaw:Record<StoryRigMapping["forward"],number>={"+z":0,"-z":Math.PI,"+x":Math.PI/2,"-x":-Math.PI/2};
 const inverse=new THREE.Matrix4(),from=new THREE.Vector3(),to=new THREE.Vector3();
 const desired=new THREE.Vector3(),delta=new THREE.Quaternion();
 function apply(rig:StoryRigMapping|null,gesture:StoryStageGesture,seconds:number){
  configure(rig);
  if(!selected||!current)return;
  reset();
  try{
   orientation.setFromAxisAngle(up,forwardYaw[current.forward]);
   const segments=limbDirections(stageActionPose(gesture,seconds));
   // Direction expressed in stage-model's local +Y-up frame. Convert through
   // actual parent inverse matrix, including outer object nonuniform scale.
   for(const segment of segments){
    const node=selected[segment.bone as StoryRigRole].bone,child=selected[segment.child as StoryRigRole].bone;
    if(!node.parent||Math.abs(node.parent.matrixWorld.determinant())<1e-14)throw Error("骨骼父级变换不可逆："+segment.bone);
    inverse.copy(node.parent.matrixWorld).invert();
    node.getWorldPosition(from);child.getWorldPosition(to);
    from.subVectors(to,from).transformDirection(inverse);
    desired.copy(segment.direction).applyQuaternion(orientation).transformDirection(frame.matrixWorld).transformDirection(inverse);
    if(from.lengthSq()<.99||desired.lengthSq()<.99||![...from.toArray(),...desired.toArray()].every(Number.isFinite))
     throw Error("骨链方向无效："+segment.bone);
    node.quaternion.premultiply(delta.setFromUnitVectors(from,desired)).normalize();
    node.updateMatrix();node.updateWorldMatrix(false,true);
   }
   frame.updateWorldMatrix(true,true);
  }catch(error){reset();throw error;}
 }
 return {catalog,apply,get active(){return active;},dispose(){clear();key="null";}};
}
