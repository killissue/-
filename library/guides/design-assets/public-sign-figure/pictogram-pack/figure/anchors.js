/* pictogram-figure-pack · figure/anchors.js — skeleton anchors, compute-only (requires geo.js + draw.js)
   Verbatim extraction from 《指路的光》 design-pack/stage.html (2026-12-01).
   Locked figure definition: do not edit geometry, colors, or layer order here. */

/* palm world position of right arm (side view), for VFX anchoring */
function palmSide(o){
  const sk=sideSkeleton(o.pose);
  return [o.x+o.face*o.u*sk.armR.hd[0], o.y+o.u*sk.armR.hd[1]];
}

/* ================= anchors & prop binding (asset-pack addition, compute-only) =================
   World-space anchors derived from the same skeleton math the draw functions
   use; nothing in this section draws or alters the locked figure. Props must
   attach to anchors, never to free-standing stage coordinates. Pull-along
   props use the two-point solve: grip pinned to the pulling hand (arm IK),
   wheels pinned to the ground line. Binding audit threshold: <= 2 px. */
function anchorsSide(o){
  const sk=sideSkeleton(o.pose);
  const W=p=>[o.x+o.face*o.u*p[0], o.y+o.u*p[1]];
  const hc=W(sk.headC);
  return { handR:W(sk.armR.hd), handL:W(sk.armL.hd),
    elbowR:W(sk.armR.el), elbowL:W(sk.armL.el),
    shoulderR:W(sk.armR.sh), shoulderL:W(sk.armL.sh), shoulder:W(sk.armR.sh),
    headC:hc, headTop:[hc[0], hc[1]-GEO.headR*o.u],
    chest:W(sk.p2), waist:W(sk.p1), pelvis:W(sk.p0),
    footL:W(sk.legL.ft), footR:W(sk.legR.ft) };
}
function frontArmPoints(a,s){
  // identical arm math to drawFigureFront, recomputed purely (no drawing)
  const sh=[s*.51,-2.0];
  const ud=rot(0,1,-s*a.sh), fd=rot(0,1,-s*(a.sh+a.el));
  const el=[sh[0]+ud[0]*GEO.armU, sh[1]+ud[1]*GEO.armU];
  const hd=[el[0]+fd[0]*GEO.armF, el[1]+fd[1]*GEO.armF];
  return {sh,el,hd};
}
function anchorsFront(o){
  const W=p=>[o.x+o.u*p[0], o.y+o.u*p[1]];
  const aR=frontArmPoints(o.armR,1), aL=frontArmPoints(o.armL,-1);
  const hc=W([0,-3.10]);
  return { handR:W(aR.hd), handL:W(aL.hd),
    elbowR:W(aR.el), elbowL:W(aL.el),
    shoulderR:W(aR.sh), shoulderL:W(aL.sh),
    headC:hc, headTop:[hc[0], hc[1]-GEO.headR*o.u],
    footL:W([-.52, GEO.hipY+3.25]), footR:W([.52, GEO.hipY+3.25]) };
}
