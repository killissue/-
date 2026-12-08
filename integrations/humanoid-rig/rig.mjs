// Local humanoid API. VRM reads/updates the skin; the action and its IK are Director Desk's.
import { Vector3, Quaternion, MathUtils } from 'three';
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
  const start = world(root), d = target.clone().sub(start);
  const l1 = middle.position.length(), l2 = end.position.length(), distance = d.length();
  if (Math.min(l1,l2,distance) < 1e-5) throw new Error('退化骨链或目标与起点重合');
  const direction = d.divideScalar(distance);
  const length = MathUtils.clamp(distance,Math.abs(l1-l2)+1e-6,l1+l2-1e-6);
  const along = (length*length+l1*l1-l2*l2)/(2*length);
  const bend = pole.clone().addScaledVector(direction,-pole.dot(direction));
  if (bend.lengthSq()<1e-8) throw new Error('弯曲方向与目标轴平行，请换一个方向');
  const joint = start.clone().addScaledVector(direction,along)
    .addScaledVector(bend.normalize(),Math.sqrt(Math.max(0,l1*l1-along*along)));
  aim(root,middle,joint,root.parent.getWorldQuaternion(Q()));
  aim(middle,end,start.clone().addScaledVector(direction,length),root.getWorldQuaternion(Q()));
  return { reached: Math.abs(length-distance)<1e-5 };
}
export function bindHumanoid(vrm) {
  if (!vrm?.humanoid || vrm.meta?.metaVersion !== '1') throw new Error('需要带 humanoid 的 VRM 1.0 蒙皮模型');
  const bones = Object.fromEntries(Object.entries(vrm.humanoid.normalizedHumanBones).map(([k,{ node }])=>[k,node]));
  const required = ['hips','spine','head', ...['left','right'].flatMap(s=>['UpperArm','LowerArm','Hand','UpperLeg','LowerLeg','Foot'].map(k=>s+k))];
  const missing=required.filter(k=>!bones[k]);
  if(missing.length) throw new Error('缺少骨骼：'+missing.join(', '));
  return { bones, bendBasis:bones.upperChest??bones.chest??bones.spine,
    raw:name=>vrm.humanoid.getRawBoneNode(name),
    pose:()=>Object.fromEntries(Object.entries(bones).map(([n,b])=>[n,b.quaternion.toArray()])),
  };
}

/** A rigid child pose relative to a parent. Inputs are world poses at the contact moment. */
export function bindAttachment(parentPosition, parentRotation, childPosition, childRotation) {
  const inverse = parentRotation.clone().invert();
  return { position:childPosition.clone().sub(parentPosition).applyQuaternion(inverse),
    rotation:inverse.multiply(childRotation) };
}
/** Solve the parent translation for a desired child point and a chosen parent rotation. */
export function attachmentTarget(childPosition, parentRotation, binding) {
  return childPosition.clone().sub(binding.position.clone().applyQuaternion(parentRotation));
}
/** Read the child's world pose from the solved parent, rather than from the IK target. */
export function resolveAttachment(parent, binding) {
  return { position:parent.localToWorld(binding.position.clone()),
    rotation:parent.getWorldQuaternion(Q()).multiply(binding.rotation) };
}
