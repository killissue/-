import {Mesh,type Object3D} from "three";
import type {FaceTrack,FaceValues,FaceChannel} from "../../../shared/skeletal-motion/facial-expression";
type Binding=NonNullable<FaceTrack["binding"]>;
/** No guessed names and no shared mutable weights. One instance owns its
 * array and restores original morph values on disable/rebind. */
export function createStoryFaceMorph(root:Object3D){
 type Slot={mesh:Mesh;index:number;base:number};
 const slots=new Map<string,Slot[]>();
 root.traverse(o=>{
  if(!(o instanceof Mesh)||!o.morphTargetDictionary||!o.morphTargetInfluences)return;
  for(const [name,index] of Object.entries(o.morphTargetDictionary)){
   if(!name||name.length>120||!Number.isSafeInteger(index)||index<0||index>=o.morphTargetInfluences.length)continue;
   const list=slots.get(name)??[];list.push({mesh:o,index,base:o.morphTargetInfluences[index]??0});slots.set(name,list);
  }
 });
 let active:Slot[]=[];
 function reset(){for(const {mesh,index,base} of active)mesh.morphTargetInfluences![index]=base;active=[];}
 return {names:[...slots.keys()].sort().slice(0,512),reset,
  apply(binding:Binding|undefined,values:FaceValues|undefined){
   // Check the entire mapping before touching any morph. Invalid mapping
   // restores previously-applied weights and surfaces a real error.
   reset();if(!binding||!values)return;
   const entries=Object.entries(binding.targets) as [FaceChannel,string][];
   const missing=entries.filter(([,name])=>!slots.has(name)).map(([,name])=>name);
   if(missing.length)throw Error("找不到形变目标："+missing.join("、"));
   const used=new Set<string>();
   for(const [channel,name] of entries){
    if(used.has(name)){reset();throw Error("一个形变目标不可由多个表情通道覆盖");}
    used.add(name);const list=slots.get(name)!;
    for(const slot of list){slot.mesh.morphTargetInfluences![slot.index]=values[channel];active.push(slot);}
   }
  }
 };
}
