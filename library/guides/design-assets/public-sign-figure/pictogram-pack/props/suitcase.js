/* pictogram-figure-pack · props/suitcase.js — pull-along suitcase prop + binding solve (requires geo.js)
   Verbatim extraction from 《指路的光》 design-pack/stage.html (2026-12-01).
   Locked figure definition: do not edit geometry, colors, or layer order here. */

/* Prop contract (suitcase):
   - The case drawing is the locked art; never restyle it here.
   - Binding: grip (top of pull rod, case-local (6,-118)) pinned to the pulling
     hand via arm IK (figure/ik.js); wheel bottoms pinned to the ground line.
   - drawSuitcaseBound(caseX, groundY) solves placement only (origin
     y = groundY-66 so wheel bottoms land exactly on groundY) and returns the
     grip in world coordinates for the IK call.
   - Parked exception: when the figure is not holding it (e.g. waving), draw
     the case upright at the same groundX with plain drawSuitcase(caseX,
     groundY-66, 1); switching hold<->parked must not move the groundX.
   Dependencies copied verbatim from the film stage: INK and rr(). */
const INK='#141414';
function rr(x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}
function drawSuitcase(x,y,s){
  ctx.save(); ctx.translate(x,y); ctx.scale(s,s);
  ctx.strokeStyle=INK; ctx.lineWidth=5; ctx.beginPath(); ctx.moveTo(6,-118); ctx.lineTo(20,-44); ctx.stroke();
  rr(-16,-46,76,96,12); ctx.fillStyle='#E30613'; ctx.fill(); ctx.lineWidth=4; ctx.strokeStyle=INK; ctx.stroke();
  ctx.fillStyle=INK; ctx.beginPath(); ctx.arc(6,58,8,0,TAU); ctx.arc(48,58,8,0,TAU); ctx.fill();
  ctx.restore();
}

/* Suitcase binding wrapper: the case drawing itself is untouched; only its
   placement is solved — wheel bottoms land exactly on groundY. Returns the
   grip (top of the pull rod, case-local (6,-118)) in world coordinates, for
   the pulling arm's IK. The rod is the case's own line; nothing extra drawn. */
function drawSuitcaseBound(caseX, groundY){
  drawSuitcase(caseX, groundY-66, 1);
  return [caseX+6, groundY-66-118];
}
