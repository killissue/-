/* pictogram-figure-pack · figure/ik.js — two-bone arm IK in the skeleton angle convention (requires geo.js + draw.js)
   Verbatim extraction from 《指路的光》 design-pack/stage.html (2026-12-01).
   Locked figure definition: do not edit geometry, colors, or layer order here. */

/* Two-bone IK in the arm swing-angle convention shared by sideSkeleton and
   drawFigureFront: segment direction = [sin A, cos A], A from straight down,
   + toward facing (side) / outward (front). S, T are points in the arm's own
   local frame (front: pre-mirrored so +x is outward). Branch rule: the elbow
   sits as low as possible (gravity-natural). Overshoot -> full extension. */
function ikSolve(S,T){
  const L1=GEO.armU, L2=GEO.armF;
  const dx=T[0]-S[0], dy=T[1]-S[1], raw=Math.hypot(dx,dy)||1e-6;
  const beta=Math.atan2(dx,dy)/D2R;
  if(raw>=L1+L2-1e-4) return {sh:beta, el:0};
  const d=Math.max(raw, Math.abs(L1-L2)+1e-4);
  const alpha=Math.acos(clamp((L1*L1+d*d-L2*L2)/(2*L1*d),-1,1))/D2R;
  let best=null;
  for(const sh of [beta+alpha, beta-alpha]){
    const E=[S[0]+L1*Math.sin(sh*D2R), S[1]+L1*Math.cos(sh*D2R)];
    let el=Math.atan2(T[0]-E[0], T[1]-E[1])/D2R - sh;
    el=((el+540)%360)-180;
    if(!best || E[1]>best.ey) best={sh, el, ey:E[1]};
  }
  return {sh:best.sh, el:best.el};
}
/* Side view: solve the right arm so its hand lands on targetWorld.
   o must carry the pose whose spine places the shoulder (o.pose). */
function solveArmIK(o, targetWorld){
  const S=sideSkeleton(o.pose).armR.sh;
  const T=[(targetWorld[0]-o.x)/(o.face*o.u), (targetWorld[1]-o.y)/o.u];
  return ikSolve(S,T);
}
/* Front view: same solve for armR (side 'R') or armL (side 'L'). */
function solveArmIKFront(o, side, targetWorld){
  const s=side==='L'?-1:1, S=[s*.51,-2.0];
  const T=[s*((targetWorld[0]-o.x)/o.u - S[0]), (targetWorld[1]-o.y)/o.u - S[1]];
  return ikSolve([0,0], T);
}
