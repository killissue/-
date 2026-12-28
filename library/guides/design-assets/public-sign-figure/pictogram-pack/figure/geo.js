/* pictogram-figure-pack · figure/geo.js — helpers, GEO, drawing primitives (host page must provide global ctx)
   Verbatim extraction from 《指路的光》 design-pack/stage.html (2026-12-01).
   Locked figure definition: do not edit geometry, colors, or layer order here. */

function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const clamp=(v,a,b)=>v<a?a:v>b?b:v, lerp=(a,b,p)=>a+(b-a)*p;
const easeOutExpo=p=>p>=1?1:1-Math.pow(2,-10*p);
const easeInCubic=p=>p*p*p;
const easeOutCubic=p=>1-Math.pow(1-p,3);
const easeInOut=p=>p<.5?2*p*p:1-Math.pow(-2*p+2,2)/2;
const TAU=Math.PI*2, D2R=Math.PI/180;
function rot(x,y,deg){const r=deg*D2R,c=Math.cos(r),s=Math.sin(r);return[x*c-y*s,x*s+y*c];}

const GEO={headR:.5,spine:[.83,.83,.84],hipY:.13,thigh:1.625,shin:1.625,
  armU:1.375,armF:1.375,limbR:.4,beltTopR:.62,beltBotR:.50,beltTopOff:.30,beltBotOff:.20,neckW:.44};

function arcSample(cx,cy,r,a0,a1,through){
  // sample arc from a0 to a1 (rad, canvas angle space) choosing direction whose midpoint is nearer `through`
  let d1=((a1-a0)%TAU+TAU)%TAU, d2=d1-TAU;
  const mid1=a0+d1/2, mid2=a0+d2/2;
  const p1=[cx+r*Math.cos(mid1),cy+r*Math.sin(mid1)], p2=[cx+r*Math.cos(mid2),cy+r*Math.sin(mid2)];
  const dd=(p,q)=>(p[0]-q[0])**2+(p[1]-q[1])**2;
  const d=dd(p1,through)<=dd(p2,through)?d1:d2;
  const n=Math.max(4,Math.ceil(Math.abs(d)/0.09)), pts=[];
  for(let i=0;i<=n;i++){const a=a0+d*i/n;pts.push([cx+r*Math.cos(a),cy+r*Math.sin(a)]);}
  return pts;
}
function polyPath(pts){ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);ctx.closePath();}
function bonePath(a,b,r){
  // closed stadium outline around segment a->b (sampled semicircles)
  const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy)||1e-4,ux=dx/L,uy=dy/L,nx=-uy,ny=ux;
  const base=Math.atan2(ny,nx), pts=[];
  pts.push([a[0]+nx*r,a[1]+ny*r],[b[0]+nx*r,b[1]+ny*r]);
  const arcB=arcSample(b[0],b[1],r,base,base+Math.PI,[b[0]+ux*r,b[1]+uy*r]); pts.push(...arcB.slice(1));
  pts.push([a[0]-nx*r,a[1]-ny*r]);
  const arcA=arcSample(a[0],a[1],r,base+Math.PI,base+TAU,[a[0]-ux*r,a[1]-uy*r]); pts.push(...arcA.slice(1));
  polyPath(pts);
}
function disc(p,r){ctx.beginPath();ctx.arc(p[0],p[1],r,0,TAU);}
function beltPath(topC,botC){
  // two-circle belt envelope: big arc over the far side + external tangents + small arc under
  const Rt=GEO.beltTopR,Rb=GEO.beltBotR;
  const dx=botC[0]-topC[0],dy=botC[1]-topC[1],d=Math.hypot(dx,dy)||1e-4;
  const phi=Math.atan2(dy,dx), beta=Math.acos(clamp((Rt-Rb)/d,-1,1));
  const n1=phi+beta, n2=phi-beta;
  const tT1=[topC[0]+Rt*Math.cos(n1),topC[1]+Rt*Math.sin(n1)], tB1=[botC[0]+Rb*Math.cos(n1),botC[1]+Rb*Math.sin(n1)];
  const tT2=[topC[0]+Rt*Math.cos(n2),topC[1]+Rt*Math.sin(n2)], tB2=[botC[0]+Rb*Math.cos(n2),botC[1]+Rb*Math.sin(n2)];
  const far=[topC[0]-dx/d*Rt,topC[1]-dy/d*Rt], under=[botC[0]+dx/d*Rb,botC[1]+dy/d*Rb];
  const arcT=arcSample(topC[0],topC[1],Rt,Math.atan2(tT1[1]-topC[1],tT1[0]-topC[0]),Math.atan2(tT2[1]-topC[1],tT2[0]-topC[0]),far);
  const arcB=arcSample(botC[0],botC[1],Rb,Math.atan2(tB2[1]-botC[1],tB2[0]-botC[0]),Math.atan2(tB1[1]-botC[1],tB1[0]-botC[0]),under);
  polyPath([...arcT,tB2,...arcB.slice(1)]);
}
