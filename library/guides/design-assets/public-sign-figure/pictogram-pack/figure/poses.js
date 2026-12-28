/* pictogram-figure-pack · figure/poses.js — pose library
   standPose / gaitPose / guideAt / childAt are verbatim from 《指路的光》
   design-pack/stage.html (2026-12-01). Signature poses are parameterized
   from film-verified values (sources noted per pose). All poses live in the
   existing pose parameter space {spine[3], armL/armR{sh,el}, legL/legR{th,knee}};
   no new bones. Requires geo.js (lerp). guideAt/childAt need global GY;
   INK2 is the film's alias of INK ('#141414'). */
const INK2='#141414';
function guideAt(x){ return {x, y:GY-3.38*66, u:66, face:1, color:INK2}; }
function childAt(x){ return {x, y:GY-3.38*66*.66, u:66*.66, face:1, color:INK2}; }
function standPose(sway){ return {spine:[sway,0,0],armL:{sh:6,el:8},armR:{sh:-6,el:8},legL:{th:3,knee:2},legR:{th:-3,knee:2}}; }
function gaitPose(ph,amp){
  const s=Math.sin(ph), c=Math.sin(ph+Math.PI);
  return {spine:[3,1,0],
    legL:{th:26*s, knee:Math.max(0,-38*c)}, legR:{th:26*c, knee:Math.max(0,-38*s)},
    armL:{sh:-16*c,el:10}, armR:{sh:-16*s,el:10}};
}

/* ---- signature poses (film-verified) ---- */
/* Pointing the way — film shot6 guide pose (armR sh:82 series). */
function pointPose(){ return {spine:[3,1,0],armL:{sh:8,el:8},armR:{sh:82,el:4},legL:{th:3,knee:2},legR:{th:-3,knee:2}}; }
/* Bowing thanks — film shot9 bow: spine bends [bend, bend/2, 0]; the caller
   also drops the figure by bowDrop(bend) px (film: g.y + bowA*.9 at u=66,
   scale linearly with u/66). */
function bowPose(bend){ return {spine:[bend,bend*.5,0],armL:{sh:10,el:8},armR:{sh:12,el:8},legL:{th:3,knee:2},legR:{th:-3,knee:2}}; }
function bowDrop(bend){ return bend*.9; }
/* Bending guide — film shot4 guide showing the way (bend up to ~22);
   same bowDrop(bend) caller offset as bowPose. */
function guideBendPose(bend){ return {spine:[bend,bend*.5,0],armL:{sh:14,el:10},armR:{sh:20,el:12},legL:{th:4,knee:3},legR:{th:-4,knee:3}}; }
/* Thinking — slight spine lean, right hand raised to the side of the head
   (elbow out, forearm folded up). Pair with drawSymbol('?', ...) outside the
   head per the locked expression rules (symbols only, never eyes). */
function thinkPose(){ return {spine:[8,4,0],armL:{sh:6,el:8},armR:{sh:84,el:132},legL:{th:3,knee:2},legR:{th:-3,knee:2}}; }
/* Waving welcome (FRONT figure fragment) — film shot9: armR raised with a
   sine sway; returns {armL, armR, mouth} for drawFigureFront. */
function waveFrontAt(t){ return {armL:{sh:6,el:6}, armR:{sh:150+Math.sin(t*7)*16, el:-8}, mouth:{kind:'arc',h:.06}}; }

/* Full-field pose interpolation for transitions. */
function lerpPose(a,b,p){
  const seg=(u,v)=>({sh:lerp(u.sh,v.sh,p), el:lerp(u.el,v.el,p)});
  const leg=(u,v)=>({th:lerp(u.th,v.th,p), knee:lerp(u.knee,v.knee,p)});
  return { spine:[lerp(a.spine[0],b.spine[0],p), lerp(a.spine[1],b.spine[1],p), lerp(a.spine[2],b.spine[2],p)],
    armL:seg(a.armL,b.armL), armR:seg(a.armR,b.armR), legL:leg(a.legL,b.legL), legR:leg(a.legR,b.legR) };
}
