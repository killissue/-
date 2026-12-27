import {test} from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {readFileSync} from "node:fs";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {VRMLoaderPlugin} from "../integrations/humanoid-rig/vendor/three-vrm.module.min.js";
import {bindHumanoid} from "../integrations/humanoid-rig/rig.mjs";
import {createPublicSignActionPlayer} from "../integrations/public-sign-action/player.mjs";
import {createPublicSignMotion as canonical} from "../shared/skeletal-motion/public-sign-carry.mjs";
import {createPublicSignMotion as online} from "../library/guides/design-assets/public-sign-figure/motion/spatial/pose.mjs";
import {solveChain as commonSolver} from "../shared/skeletal-motion/limb-ik.mjs";
import {solveChain as onlineSolver} from "../library/guides/design-assets/public-sign-figure/motion/spatial/limb-ik.mjs";
import {stagePose,signPose,limbDirections,stageActionIds} from "../shared/skeletal-motion/actor-motion.mjs";
import {actionLibrary,actionById,sampleSharedAction,publicSignActionPose,stageActionPose} from "../shared/skeletal-motion/action-library.mjs";
import {storyStageGestureSchema,storyStageSchema,createDemoStoryStage} from "../shared/story-stage.ts";
const sameDirs=(a,b)=>{
 const want=limbDirections(a),actual=limbDirections(b);
 want.forEach((d,i)=>assert.ok(d.direction.distanceTo(actual[i].direction)<1e-7,d.bone));
};
test("one catalog, one canonical native recipe, one solver, no duplicated live source",()=>{
 assert.equal(online,canonical);
 assert.equal(onlineSolver,commonSolver);
 assert.deepEqual(actionLibrary.filter(a=>a.channels.includes("stage")).map(a=>a.id),stageActionIds);
 assert.deepEqual(storyStageGestureSchema.options,stageActionIds);
 assert.equal(new Set(actionLibrary.map(a=>a.id)).size,5);
 assert.equal(actionById("reach").source,"public-sign/reach");
 assert.throws(()=>stageActionPose("carry",1),/native contact adapter/);
 assert.throws(()=>sampleSharedAction("invalid",0),/Unknown shared action/);
 assert.throws(()=>sampleSharedAction("reach",NaN),/finite/);
 const stage=createDemoStoryStage();stage.objects.find(o=>o.id==="actor").gesture="reach";
 assert.ok(storyStageSchema.safeParse(stage).success);
});
test("reach derives the public sign right-arm trajectory; all common gestures preserve target bone lengths",()=>{
 const original=canonical(THREE);
 const sign= createPublicSignActionPlayer(THREE);
 const apex=stageActionPose("reach",.95);
 const native=signPose(original.sampleCarry(3.39));
 const wanted=limbDirections(native).filter(seg=>seg.bone.startsWith("right")&&seg.bone.includes("Arm"));
 const actual=limbDirections(apex).filter(seg=>seg.bone.startsWith("right")&&seg.bone.includes("Arm"));
 wanted.forEach((d,i)=>assert.ok(d.direction.distanceTo(actual[i].direction)<1e-7));
 assert.ok(new THREE.Vector3(...stageActionPose("reach",0).joints.rightHand).distanceTo(new THREE.Vector3(...apex.joints.rightHand))>.15);
 for(const id of stageActionIds){
  for(const t of [0,.33,.95,1.4,2.23,.95,0]){
   const shared=sampleSharedAction(id,t);
   assert.deepEqual(shared.pose,stagePose(id,t));
   const pose=sign.applyAction(id,t);
   sameDirs(shared.pose,signPose(pose));
   for(const side of ["N","F"]) for(const chain of [pose.arms[side],pose.legs[side]]){
    assert.ok(Math.abs(chain.from.distanceTo(chain.joint)-chain.lengths[0])<1e-9);
    assert.ok(Math.abs(chain.joint.distanceTo(chain.end)-chain.lengths[1])<1e-9);
   }
   assert.equal(pose.contactPolicy,"not-solved");
   assert.ok(Math.min(pose.legs.N.sole.y,pose.legs.F.sole.y)>=-1e-9);
  }
 }
 sign.dispose();
});
test("native carry retains identical source trajectory, support feet and grasp, not merely the limb directions",()=>{
 const original=canonical(THREE);
 let grabs=0;
 for(let i=0;i<=Math.ceil(original.beats.duration*60);i++){
  const time=i/60, sample=sampleSharedAction("carry",time),native=original.sampleCarry(time);
  assert.deepEqual(sample.native,native);
  assert.deepEqual(publicSignActionPose("carry",time),native);
  assert.equal(sample.contactCues.rightHand,native.grasp);
  assert.ok(native.legs.N.planted||native.legs.F.planted);
  if(native.grasp){grabs++;assert.equal(native.carton.distanceTo(native.arms.N.end),0);}
 }
 assert.ok(grabs>100);
});
test("real VRM plays all common action IDs; contact-rich carry requires explicit partial mapping",async()=>{
 const bytes=readFileSync(new URL("../integrations/humanoid-rig/models/kuangya-miner.vrm",import.meta.url));
 const gltf=await new GLTFLoader().register(parser=>new VRMLoaderPlugin(parser)).parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),"");
 const vrm=gltf.userData.vrm,rig=bindHumanoid(vrm);
 for(const id of stageActionIds) for(const t of [0,.95,1.5,.95,0]){
  const sample=sampleSharedAction(id,t),out=rig.applyAction(id,t);
  vrm.update(0);
  sameDirs(sample.pose,rig.snapshot(t));
  assert.equal(out.contactSolved,false);
 }
 const before=rig.snapshot(0);
 assert.throws(()=>rig.applyAction("carry",3.5),/接触约束/);
 assert.deepEqual(rig.snapshot(0),before);
 const transfer=rig.applyAction("carry",3.5,{allowDirectionOnly:true});vrm.update(0);
 sameDirs(sampleSharedAction("carry",3.5).pose,rig.snapshot(3.5));
 assert.equal(transfer.contactCues.rightHand,true);
 assert.equal(transfer.contactSolved,false);
});
