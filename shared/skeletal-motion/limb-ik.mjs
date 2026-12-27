/**
 * World-space two-segment IK. Vector methods are provided by the caller's
 * Three.js instance. Never mutate the input anchors or the pole.
 */
export function solveChain(from, goal, a, b, pole, policy="strict") {
  if(policy!=="strict" && policy!=="clamp")throw new RangeError("Unknown reach policy");
  const axis=goal.clone().sub(from), distance=axis.length();
  if(![a,b,distance,pole.length()].every(Number.isFinite)||Math.min(a,b,distance)<1e-5)
    throw new RangeError("退化骨链或目标与起点重合");
  const min=Math.abs(a-b), max=a+b;
  if(policy==="strict" && !(distance>min+.00001 && distance<max-.000001))
    throw new RangeError("Unreachable anchor: "+distance.toFixed(4)+" / "+max);
  const length=Math.min(max-1e-6,Math.max(min+1e-6,distance));
  axis.divideScalar(distance);
  const bend=pole.clone().addScaledVector(axis,-pole.dot(axis));
  if(bend.lengthSq()<(policy==="strict"?1e-7:1e-8))
    throw new RangeError("Bend pole is parallel to chain · 弯曲方向与目标轴平行，请换一个方向");
  bend.normalize();
  const along=(a*a-b*b+length*length)/(2*length);
  const depth=Math.sqrt(Math.max(0,a*a-along*along));
  const joint=from.clone().addScaledVector(axis,along).addScaledVector(bend,depth);
  const end=distance===length?goal:from.clone().addScaledVector(axis,length);
  return {from,joint,end,bend,lengths:[a,b],reached:Math.abs(length-distance)<1e-5};
}
