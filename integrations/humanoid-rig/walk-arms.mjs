import { Q, V, solveTwoBone, world } from './rig.mjs';

const sideSign = side => {
  if (side === 'left') return 1;
  if (side === 'right') return -1;
  throw new Error('摆臂必须指定 left 或 right');
};
const perpendicular = (v, axis) => v.addScaledVector(axis, -v.dot(axis));
const arm = (bones, side) => ['UpperArm', 'LowerArm', 'Hand'].map(name => bones[side + name]);

/**
 * Relaxed walking, not reaching, blocking or grabbing. Works in torso space
 * (+Y up, +Z forward). No previous pose is required, so seeking is deterministic.
 */
export function solveWalkArm(bones, torso, side, target) {
  const sign = sideSign(side);
  const [shoulder, elbow, hand] = arm(bones, side);
  const orientation = torso.getWorldQuaternion(Q());
  const axis = target.clone().sub(world(shoulder)).applyQuaternion(orientation.clone().invert());
  if (!Number.isFinite(axis.lengthSq()) || axis.lengthSq() < 1e-10) throw new Error('摆臂目标无效');
  axis.normalize();
  // Keep the anatomical plane well-conditioned. Raised arms need another action.
  if (axis.y > -0.5) throw new Error('摆臂目标超出放松走路范围；抬手请用独立动作');
  const outside = V(sign,0,0);
  // Back is derived from the arm axis and torso, not a nearly parallel constant pole.
  const backward = axis.clone().cross(outside).normalize().multiplyScalar(-sign);
  const lateral = perpendicular(outside, axis).normalize();
  const pole = backward.addScaledVector(lateral, .27).normalize().applyQuaternion(orientation);
  return solveTwoBone(shoulder, elbow, hand, target, pole);
}

/** Samples actual solved joints in torso coordinates, never camera coordinates. */
export function sampleWalkArm(bones, torso, side) {
  const sign = sideSign(side);
  const [s,e,h] = arm(bones, side).map(node => torso.worldToLocal(world(node)));
  const axis = h.clone().sub(s).normalize();
  const bend = perpendicular(e.clone().sub(s), axis);
  return {side, bend: bend.toArray(), outward: sign*bend.x, elbowOut: sign*e.x};
}

/** Checks one arm's ordered, evenly spaced samples. Torso clearance is optional
 * and supplied by the character author as half-width + elbow thickness.
 * This is a lateral clearance check, not general mesh collision detection.
 */
export function checkWalkArm(samples, {maxTurnDegrees=60, minimumElbowOut=null}={}) {
  if (samples.length < 2) throw new Error('摆臂检查至少需要两个连续采样点');
  const side = samples[0].side;
  sideSign(side);
  const failures = [];
  let prev = null, maxTurn = 0;
  for (const [i, sample] of samples.entries()) {
    const v = V(...sample.bend);
    if (sample.side !== side) throw new Error('摆臂检查须分别检查左右臂');
    if (!Number.isFinite(v.lengthSq()) || v.lengthSq()<1e-10 ||
        !Number.isFinite(sample.outward) || !Number.isFinite(sample.elbowOut)) {
      failures.push({index:i, kind:'undefined-bend'}); prev=null; continue;
    }
    if (sample.outward < -1e-6) failures.push({index:i, kind:'inward'});
    if (minimumElbowOut !== null && sample.elbowOut < minimumElbowOut)
      failures.push({index:i, kind:'torso-clearance'});
    if (prev) {
      const turn = prev.angleTo(v)*180/Math.PI;
      maxTurn = Math.max(maxTurn, turn);
      if (turn > maxTurnDegrees) failures.push({index:i, kind:'bend-flip', degrees:turn});
    }
    prev = v;
  }
  return {passed:!failures.length, maxTurn, failures};
}
