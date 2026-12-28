/* pictogram-figure-pack · figure/draw.js — side/front figure drawing (requires geo.js)
   Verbatim extraction from 《指路的光》 design-pack/stage.html (2026-12-01).
   Locked figure definition: do not edit geometry, colors, or layer order here. */

/* Side-view skeleton FK. pose: {spine:[d1,d2,d3], armL/armR:{sh,el}, legL/legR:{th,knee}} angles in deg.
   Arm sh: 0 = hanging down, + = raise forward/up. Leg th: + = swing forward; knee: + = bend back. */
function sideSkeleton(P){
  const dirs=[]; let cum=0; const sp=P.spine;
  for(let i=0;i<3;i++){cum+=sp[i];dirs.push(rot(0,-1,cum));}
  const p0=[0,0], p1=[p0[0]+dirs[0][0]*GEO.spine[0],p0[1]+dirs[0][1]*GEO.spine[0]];
  const p2=[p1[0]+dirs[1][0]*GEO.spine[1],p1[1]+dirs[1][1]*GEO.spine[1]];
  const p3=[p2[0]+dirs[2][0]*GEO.spine[2],p2[1]+dirs[2][1]*GEO.spine[2]];
  const hip=[0,GEO.hipY];
  function arm(a){
    const sh=[lerp(p2[0],p3[0],.72),lerp(p2[1],p3[1],.72)];
    const ud=rot(0,1,-a.sh), fd=rot(0,1,-(a.sh+a.el));
    const el=[sh[0]+ud[0]*GEO.armU,sh[1]+ud[1]*GEO.armU];
    const hd=[el[0]+fd[0]*GEO.armF,el[1]+fd[1]*GEO.armF];
    return{sh,el,hd};
  }
  function leg(g){
    const td=rot(0,1,-g.th), sd=rot(0,1,-(g.th-g.knee));
    const kn=[hip[0]+td[0]*GEO.thigh,hip[1]+td[1]*GEO.thigh];
    const ft=[kn[0]+sd[0]*GEO.shin,kn[1]+sd[1]*GEO.shin];
    return{kn,ft};
  }
  return{p0,p1,p2,p3,dirs,hip,
    beltTop:[p2[0]+dirs[1][0]*GEO.beltTopOff,p2[1]+dirs[1][1]*GEO.beltTopOff],
    beltBot:[p1[0]+dirs[0][0]*GEO.beltBotOff,p1[1]+dirs[0][1]*GEO.beltBotOff],
    headC:[p3[0]+dirs[2][0]*.62,p3[1]+dirs[2][1]*.62],
    neckA:[p3[0]-dirs[2][0]*.38,p3[1]-dirs[2][1]*.38], neckB:[p3[0]+dirs[2][0]*.32,p3[1]+dirs[2][1]*.32],
    armL:arm(P.armL),armR:arm(P.armR),legL:leg(P.legL),legR:leg(P.legR)};
}
function drawFigureSide(o){
  // o: {x,y( pelvis stage pos ),u,face,color,pose}
  const sk=sideSkeleton(o.pose);
  ctx.save(); ctx.translate(o.x,o.y); ctx.scale(o.face*o.u,o.u);
  ctx.fillStyle=o.color; ctx.strokeStyle=o.color;
  const R=GEO.limbR;
  // layer order: pelvis -> left leg -> left arm -> neck -> torso(belt) -> head -> right leg -> right arm
  disc(sk.hip,R); ctx.fill();
  bonePath(sk.hip,sk.legL.kn,R); ctx.fill(); bonePath(sk.legL.kn,sk.legL.ft,R); ctx.fill(); disc(sk.legL.kn,R); ctx.fill();
  bonePath(sk.armL.sh,sk.armL.el,R); ctx.fill(); bonePath(sk.armL.el,sk.armL.hd,R); ctx.fill(); disc(sk.armL.el,R); ctx.fill();
  bonePath(sk.neckA,sk.neckB,GEO.neckW/2); ctx.fill();
  bonePath(sk.p0,sk.p1,R); ctx.fill(); bonePath(sk.p1,sk.p2,R); ctx.fill(); bonePath(sk.p2,sk.p3,R); ctx.fill();
  beltPath(sk.beltTop,sk.beltBot); ctx.fill();
  disc(sk.p2,R); ctx.fill();
  disc(sk.headC,GEO.headR); ctx.fill();
  bonePath(sk.hip,sk.legR.kn,R); ctx.fill(); bonePath(sk.legR.kn,sk.legR.ft,R); ctx.fill(); disc(sk.legR.kn,R); ctx.fill();
  bonePath(sk.armR.sh,sk.armR.el,R); ctx.fill(); bonePath(sk.armR.el,sk.armR.hd,R); ctx.fill(); disc(sk.armR.el,R); ctx.fill();
  ctx.restore();
  return sk;
}

/* Front view: symmetric, from FRONT parameters of the locked definition.
   Torso outline (v1.3 fix): shallow top arc (virtual circle Rv) tangent to the
   two shoulder circles (Rd), external tangent down to the lower circle (Rb),
   bottom arc, mirrored back up. The pre-v1.3 code mirrored arc endpoints
   through the centre (atan2(-dy,-dx) = antipode) instead of across the
   vertical axis, so the top/bottom arcs swept the long way round and the
   torso rendered as a lopsided round belly. Locked circle parameters
   (centres/radii/shoulder & hip points) are unchanged; only the outline
   construction now follows them. */
function frontTorsoPath(){
  const Cv=[0,-1.08],Rv=1.3,Cd=[.40,-1.886],Rd=.40,Cb=[0,-.75],Rb=.62;
  const tanV=[Cv[0]+Rv*(Cd[0]-Cv[0])/.9, Cv[1]+Rv*(Cd[1]-Cv[1])/.9]; // (0.578,-2.245)
  const D=[Cb[0]-Cd[0],Cb[1]-Cd[1]],d=Math.hypot(...D),phi=Math.atan2(D[1],D[0]),beta=Math.acos(clamp((Rd-Rb)/d,-1,1));
  const n=phi-beta; // outer tangent normal (right side)
  const tD=[Cd[0]+Rd*Math.cos(n),Cd[1]+Rd*Math.sin(n)], tB=[Cb[0]+Rb*Math.cos(n),Cb[1]+Rb*Math.sin(n)];
  const CdL=[-Cd[0],Cd[1]], tDL=[-tD[0],tD[1]], tBL=[-tB[0],tB[1]], tanVL=[-tanV[0],tanV[1]];
  let pts=[];
  const aTanR=Math.atan2(tanV[1]-Cv[1],tanV[0]-Cv[0]), aTanL=Math.atan2(tanV[1]-Cv[1],-tanV[0]);
  pts.push(...arcSample(Cv[0],Cv[1],Rv,aTanL,aTanR,[0,-2.38])); // over the top, left->right
  pts.push(...arcSample(Cd[0],Cd[1],Rd,Math.atan2(tanV[1]-Cd[1],tanV[0]-Cd[0]),n,[Cd[0]+Rd,Cd[1]]).slice(1)); // right shoulder
  pts.push(tB); // external tangent shoulder -> lower circle
  pts.push(...arcSample(Cb[0],Cb[1],Rb,n,Math.PI-n,[0,Cb[1]+Rb]).slice(1)); // under the bottom, right->left
  pts.push(tDL); // external tangent lower circle -> left shoulder
  pts.push(...arcSample(CdL[0],CdL[1],Rd,Math.atan2(tDL[1]-CdL[1],tDL[0]-CdL[0]),Math.atan2(tanVL[1]-CdL[1],tanVL[0]-CdL[0]),[CdL[0]-Rd,CdL[1]]).slice(1)); // left shoulder
  polyPath(pts);
}
function drawFigureFront(o){
  // o:{x,y,u,color, armL/armR:{sh,el} (sh: deg from straight down, + = outward-up rotation for that side), mouth:{kind:'arc',h}|{kind:'o'}|null, legSpread}
  ctx.save(); ctx.translate(o.x,o.y); ctx.scale(o.u,o.u);
  ctx.fillStyle=o.color; ctx.strokeStyle=o.color;
  const R=GEO.limbR, hipL=[-.52,GEO.hipY], hipR=[.52,GEO.hipY];
  disc([0,.1],.44); ctx.fill();
  for(const s of[-1,1]){
    const hip=s<0?hipL:hipR, knee=[hip[0],hip[1]+1.625], foot=[hip[0],hip[1]+3.25];
    bonePath(hip,knee,R); ctx.fill(); bonePath(knee,foot,R); ctx.fill(); disc(knee,R); ctx.fill();
  }
  for(const s of[-1,1]){
    const a=s<0?o.armL:o.armR, sh=[s*.51,-2.0];
    const ud=rot(0,1,-s*a.sh), fd=rot(0,1,-s*(a.sh+a.el));
    const el=[sh[0]+ud[0]*GEO.armU,sh[1]+ud[1]*GEO.armU];
    const hd=[el[0]+fd[0]*GEO.armF,el[1]+fd[1]*GEO.armF];
    bonePath(sh,el,R); ctx.fill(); bonePath(el,hd,R); ctx.fill(); disc(el,R); ctx.fill();
  }
  bonePath([0,-2.72],[0,-2.0],GEO.neckW/2); ctx.fill(); // neck, ends hidden
  frontTorsoPath(); ctx.fill();
  disc([0,-3.10],GEO.headR); ctx.fill();
  if(o.mouth){
    ctx.strokeStyle='#FFFFFF'; ctx.lineWidth=.07; ctx.lineCap='round';
    const my=-2.90;
    ctx.beginPath();
    if(o.mouth.kind==='o'){ ctx.ellipse(0,my,.09,.07,0,0,TAU); }
    else if(o.mouth.kind==='slant'){ ctx.moveTo(-.17,my-.03); ctx.lineTo(.17,my+.03); }
    else { ctx.moveTo(-.18,my); ctx.quadraticCurveTo(0,my+2*o.mouth.h,.18,my); }
    ctx.stroke();
  }
  ctx.restore();
}

/* external symbol chip: white backing, anchor > 0.6u from head center, upper right */
function drawSymbol(kind,cx,cy,u,scalePop){
  ctx.save(); ctx.translate(cx,cy); ctx.scale(u*scalePop,u*scalePop);
  ctx.fillStyle='#FFFFFF'; ctx.strokeStyle='#141414'; ctx.lineWidth=.05;
  ctx.beginPath();
  const r=.36; ctx.roundRect(-r,-r,2*r,2*r,.12); ctx.fill(); ctx.stroke();
  ctx.fillStyle= kind==='heart' ? '#E30613' : '#141414';
  ctx.strokeStyle=ctx.fillStyle;
  if(kind==='?'){ ctx.font='700 .62px sans-serif'; }
  if(kind==='?'||kind==='!'){ ctx.font='700 .58px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(kind,0,.03); }
  else if(kind==='note'){ ctx.font='700 .55px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText('♪',0,.02); }
  else if(kind==='heart'){ ctx.beginPath(); ctx.moveTo(0,.24); ctx.bezierCurveTo(-.34,-.02,-.22,-.30,0,-.13); ctx.bezierCurveTo(.22,-.30,.34,-.02,0,.24); ctx.fill(); }
  ctx.restore();
}
