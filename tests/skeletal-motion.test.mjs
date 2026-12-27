import {test} from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {bindHumanoid} from "../integrations/humanoid-rig/rig.mjs";
import {createPublicSignMotion} from "../library/guides/design-assets/public-sign-figure/motion/spatial/pose.mjs";
import {stagePose,signPose,limbDirections} from "../shared/skeletal-motion/actor-motion.mjs";
import {solveChain} from "../shared/skeletal-motion/limb-ik.mjs";

test("strict anchors reject overreach, clamping preserves segment lengths",()=>{
  const start=new THREE.Vector3(),end=new THREE.Vector3(0,0,5),pole=new THREE.Vector3(0,1,0);
  assert.throws(()=>solveChain(start,end,1,2,pole),/Unreachable/);
  const chain=solveChain(start,end,1,2,pole,"clamp");
  assert.equal(chain.reached,false);
  assert.ok(Math.abs(chain.joint.distanceTo(chain.end)-2)<1e-7);
  assert.equal(end.z,5);
  assert.throws(()=>solveChain(start,end,1,2,end,"clamp"),/parallel/);
});

test("stage and sign motion transfer to a different humanoid without cumulative drift",()=>{
  const normalizedHumanBones={};
  function add(name,parent,x,y){
    const node=new THREE.Bone();
    node.position.set(x,y,0);
    parent.add(node);
    normalizedHumanBones[name]={node};
    return node;
  }
  const hips=add("hips",new THREE.Group(),0,1),spine=add("spine",hips,0,.4);
  add("head",spine,0,.3);
  for(const [side,k] of [["left",1],["right",-1]]){
    const arm=add(side+"UpperArm",spine,k*.23,0);
    add(side+"Hand",add(side+"LowerArm",arm,k*.33,0),k*.24,0);
    const leg=add(side+"UpperLeg",hips,k*.14,0);
    add(side+"Foot",add(side+"LowerLeg",leg,0,-.52),0,-.48);
  }
  const rig=bindHumanoid({meta:{metaVersion:"1"},humanoid:{normalizedHumanBones}});
  const sign=createPublicSignMotion(THREE);
  for(const t of [0,1,3.4,5.4,.25,0]){
    for(const pose of [stagePose("walk",t),stagePose("wave",t),signPose(sign.sampleCarry(t))]){
      const actual=rig.applyLimbs(JSON.parse(JSON.stringify(pose)));
      assert.equal(Object.keys(actual.joints).length,14);
      const segments=limbDirections(actual);
      limbDirections(pose).forEach(({direction},i)=>assert.ok(direction.distanceTo(segments[i].direction)<1e-7));
      assert.equal(rig.bones.leftLowerArm.position.x,.33);
    }
  }
  const before=rig.snapshot(1);
  const bad=stagePose("idle",0);
  delete bad.joints.rightFoot;
  assert.throws(()=>rig.applyLimbs(bad),/rightFoot/);
  assert.deepEqual(rig.snapshot(1),before);
});
import {readFileSync} from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {VRMLoaderPlugin} from '../integrations/humanoid-rig/vendor/three-vrm.module.min.js';

test("real VRM receives both stage and sign poses",async()=>{
  const data=readFileSync(new URL("../integrations/humanoid-rig/models/kuangya-miner.vrm",import.meta.url));
  const loader=new GLTFLoader().register(parser=>new VRMLoaderPlugin(parser));
  const {userData:{vrm}}=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),"");
  const rig=bindHumanoid(vrm), sign=createPublicSignMotion(THREE);
  for(const time of [0,.33,1.1,3.6,5,0]){
    for(const pose of [stagePose("wave",time),stagePose("walk",time),signPose(sign.sampleCarry(time))]){
      rig.applyLimbs(pose);
      vrm.update(0);
      const result=limbDirections(rig.snapshot(time));
      limbDirections(pose).forEach(({direction},i)=>assert.ok(result[i].direction.distanceTo(direction)<1e-6));
    }
  }
});
