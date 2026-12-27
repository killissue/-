import {solveChain} from "../../shared/skeletal-motion/limb-ik.mjs";
import {humanoidPose,limbDirections} from "../../shared/skeletal-motion/actor-motion.mjs";
// Local humanoid API. VRM reads/updates the skin; the action and its IK are Director Desk's.
import { Vector3, Quaternion } from 'three';
export const V = (x=0,y=0,z=0) => new Vector3(x,y,z);
export const Q = () => new Quaternion();
export const world = node => node.getWorldPosition(V());
export function setWorldRotation(node, q) {
  if (!node.parent) throw new Error('骨节点缺少父级');
  node.quaternion.copy(node.parent.getWorldQuaternion(Q()).invert().multiply(q));
  node.updateWorldMatrix(false,true);
}
function aim(node, child, goal, basis) {
  const rest = child.position.clone().normalize().applyQuaternion(basis);
  const direction = goal.clone().sub(world(node)).normalize();
  setWorldRotation(node, Q().setFromUnitVectors(rest, direction).multiply(basis));
}
/** Input: world-space target and bend direction. Does not stretch bones. */
export function solveTwoBone(root, middle, end, target, pole) {
  if (middle.parent !== root || end.parent !== middle) throw new Error('骨链父级不连续');
  const {joint,end:goal,reached}=solveChain(world(root),target,middle.position.length(),end.position.length(),pole,"clamp");
  aim(root,middle,joint,root.parent.getWorldQuaternion(Q()));
  aim(middle,end,goal,root.getWorldQuaternion(Q()));
  return { reached };
}
export function bindHumanoid(vrm) {
  if (!vrm?.humanoid || vrm.meta?.metaVersion !== '1') throw new Error('需要带 humanoid 的 VRM 1.0 蒙皮模型');
  const bones = Object.fromEntries(Object.entries(vrm.humanoid.normalizedHumanBones).map(([k,{ node }])=>[k,node]));
  const required = ['hips','spine','head', ...['left','right'].flatMap(s=>['UpperArm','LowerArm','Hand','UpperLeg','LowerLeg','Foot'].map(k=>s+k))];
  const missing=required.filter(k=>!bones[k]);
  if(missing.length) throw new Error('缺少骨骼：'+missing.join(', '));
  return { bones, bendBasis:bones.upperChest??bones.chest??bones.spine,
    applyLimbs(pose){
      const segments=limbDirections(pose);
      for(const {bone,child} of segments){
        if(!bones[bone].parent||bones[child].parent!==bones[bone]||bones[child].position.lengthSq()<1e-12)
          throw new Error("不支持的目标骨链："+bone);
      }
      for(const {bone,child,direction} of segments){
        const node=bones[bone];
        aim(node,bones[child],world(node).add(direction),node.parent.getWorldQuaternion(Q()));
      }
      return humanoidPose(bones,pose.time);
    },
    snapshot:time=>humanoidPose(bones,time),
    raw:name=>vrm.humanoid.getRawBoneNode(name),
    pose:()=>Object.fromEntries(Object.entries(bones).map(([n,b])=>[n,b.quaternion.toArray()])),
  };
}
