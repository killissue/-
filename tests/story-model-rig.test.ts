import {test,expect} from "bun:test";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {clone} from "three/addons/utils/SkeletonUtils.js";
import {stagePose,limbDirections} from "../shared/skeletal-motion/actor-motion.mjs";
import {storyRigMappingSchema,storyRigRoles,suggestStoryRigJoints,validateStoryRigCatalog,type StoryRigRole,type StoryRigMapping} from "../shared/story-model-rig";
import {createStoryRig} from "../client/src/story-stage/story-model-rig";
import {applyStoryStageOperations,createEmptyStoryStage,evaluateStoryStage,storyStageSchema,type StoryStageObject} from "../shared/story-stage";
const raw=await readFile(new URL("../integrations/humanoid-rig/models/kuangya-miner.vrm",import.meta.url));
const sha=createHash("sha256").update(raw).digest("hex");
async function load(){
 const loader=new GLTFLoader();
 const {scene}=await loader.parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength) as ArrayBuffer,"");
 return scene;
}
function nodeAt(root:THREE.Object3D,path:string){
 return path.split("/").reduce((node,index)=>node.children[Number(index)]!,root);
}
function rigFor(instance:THREE.Object3D,frame:THREE.Object3D){
 const adapter=createStoryRig(instance,frame);
 const mapping=storyRigMappingSchema.parse({model_sha256:sha,forward:"+z",joints:suggestStoryRigJoints(adapter.catalog)});
 return {adapter,mapping};
}
const vectors=(instance:THREE.Object3D,mapping:StoryRigMapping)=>storyRigRoles.map(role=>nodeAt(instance,mapping.joints[role]).getWorldPosition(new THREE.Vector3()).toArray());

test("实际矿芽蒙皮使用同一共享表演采样；16 种 seek/方向在变换下保持骨长，重复帧完全一致",async()=>{
 const original=await load();
 const instance=clone(original),other=clone(original);
 const frame=new THREE.Group();frame.position.set(2,0,-3);frame.rotation.set(.26,.56,.13);frame.scale.set(1.3,.85,1.1);frame.add(instance);
 const otherFrame=new THREE.Group();otherFrame.add(other);
 const {adapter,mapping}=rigFor(instance,frame),second=rigFor(other,otherFrame);
 expect(adapter.catalog.length).toBeGreaterThanOrEqual(20);
 expect(validateStoryRigCatalog(mapping,adapter.catalog)).toBeNull();
 frame.updateWorldMatrix(true,true);
 const secondRest=vectors(other,second.mapping),restQuats=storyRigRoles.map(role=>nodeAt(instance,mapping.joints[role]).quaternion.toArray());
 const localLength=(bone:THREE.Object3D,child:THREE.Object3D)=>{const inverse=frame.matrixWorld.clone().invert();return bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse).distanceTo(child.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse));};
 const lengths=new Map(limbDirections(stagePose("wave",0)).map(seg=>{
  const bone=nodeAt(instance,mapping.joints[seg.bone as StoryRigRole]);
  const child=nodeAt(instance,mapping.joints[seg.child as StoryRigRole]);
  return [seg.bone,localLength(bone,child)];
 }));
 for(const forward of ["+z","-z","+x","-x"] as const){
  const config={...mapping,forward};
  const yaw={"+z":0,"-z":Math.PI,"+x":Math.PI/2,"-x":-Math.PI/2}[forward];
  const times=[1.73,.31,0,2.2,.32,.31];
  for(const time of times){
   adapter.apply(config,"wave",time);
   const worldToFrame=frame.matrixWorld.clone().invert();
   for(const seg of limbDirections(stagePose("wave",time))){
    const parent=nodeAt(instance,config.joints[seg.bone as StoryRigRole]),child=nodeAt(instance,config.joints[seg.child as StoryRigRole]);
    const actual=child.getWorldPosition(new THREE.Vector3()).sub(parent.getWorldPosition(new THREE.Vector3())).transformDirection(worldToFrame);
    const desired=seg.direction.clone().applyAxisAngle(new THREE.Vector3(0,1,0),yaw);
    expect(actual.dot(desired)).toBeGreaterThan(.99999999);
    expect(localLength(parent,child)).toBeCloseTo(lengths.get(seg.bone)!,8);
   }
  }
  adapter.apply(config,"walk",.42);const fresh=vectors(instance,mapping);
  adapter.apply(config,"idle",1);adapter.apply(config,"wave",.17);adapter.apply(config,"walk",.42);
  expect(vectors(instance,mapping)).toEqual(fresh);
 }
 expect(vectors(other,second.mapping)).toEqual(secondRest);
 adapter.apply(null,"idle",0);expect(adapter.active).toBe(false);
 expect(storyRigRoles.map(role=>nodeAt(instance,mapping.joints[role]).quaternion.toArray())).toEqual(restQuats);
});
test("映射路径须属于同一蒙皮, 祖先关系正确、绑定原件；失败不悄悄认作同名自动匹配",async()=>{
 const instance=await load(),frame=new THREE.Group();frame.add(instance);
 const {adapter,mapping}=rigFor(instance,frame);
 const mixed={...mapping,joints:{...mapping.joints,leftLowerArm:mapping.joints.rightLowerArm,rightLowerArm:mapping.joints.leftLowerArm}};
 expect(validateStoryRigCatalog(mixed,adapter.catalog)).not.toBeNull();
 expect(()=>adapter.apply(mixed,"wave",0)).toThrow("骨链");
 expect(adapter.active).toBe(false);
 const noMatch=suggestStoryRigJoints(adapter.catalog.map(b=>({...b,name:"unknown_"+b.path})));
 expect(noMatch).toEqual({});
 const duplicates=[...adapter.catalog,{path:"99",name:"leftUpperArm",skins:[0]}];
 expect(suggestStoryRigJoints(duplicates).leftUpperArm).toBeUndefined();
 const object:StoryStageObject={id:"miner",name:"矿芽",kind:"model",model:{resource_id:"miner",ref:"/guides/design-assets/miner/model.glb",sha256:sha,bytes:raw.byteLength},
  color:"#ffffff",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],keys:[],gesture:"wave"};
 const stage={...createEmptyStoryStage(),objects:[object]};
 expect(storyStageSchema.safeParse(stage).success).toBe(false);
 const valid=storyStageSchema.parse({...stage,objects:[{...object,rig:mapping}]});
 expect(evaluateStoryStage(valid,2).objects[0]?.rig).toEqual(mapping);
 expect(storyStageSchema.safeParse({...valid,objects:[{...valid.objects[0],model:{...object.model,sha256:"a".repeat(64)}}]}).success).toBe(false);
 expect(()=>applyStoryStageOperations(valid,[{kind:"update_object",id:"miner",changes:{rig:null}}])).toThrow();
 const removed=applyStoryStageOperations(valid,[{kind:"update_object",id:"miner",changes:{rig:null,gesture:"idle"}}]);
 expect(removed.objects[0]?.model).toEqual(object.model);
});
