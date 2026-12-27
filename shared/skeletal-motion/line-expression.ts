// K4/K6/V4-inspired semantic line expressions. Continuous parametric paths in
// actor head-local metres, then projected onto the existing real 3D ellipsoid.
// No 2D overlay, no keyframe topology switch, no new bone system.
import {resolveFace,type FaceValues} from "./facial-expression.ts";
export type FacePoint=readonly [number,number,number];
export type InkCurve={id:string;points:FacePoint[];weight:number};
export const FACE_STEPS=32;
export const HEAD_RADII=[.125,.1535,.119] as const;
// Exact original skull (sphere diameter 1 scaled to .25,.307,.238). Offset
// along the actual outward normal, not a camera-facing billboard.
export function skullPoint(x:number,y:number,offset=.0022):FacePoint{
 const [rx,ry,rz]=HEAD_RADII,q=(x/rx)**2+(y/ry)**2;
 if(![x,y,offset].every(Number.isFinite)||q>=.98)throw RangeError("面部路径超出头部曲面");
 const z=rz*Math.sqrt(1-q),nx=x/(rx*rx),ny=y/(ry*ry),nz=z/(rz*rz),len=Math.hypot(nx,ny,nz);
 return [x+offset*nx/len,y+offset*ny/len,z+offset*nz/len];
}
function curve(id:string,point:(u:number)=>readonly [number,number],weight=1,offset=.003):InkCurve{
 return {id,weight,points:Array.from({length:FACE_STEPS+1},(_,i)=>{const [x,y]=point(i/FACE_STEPS);return skullPoint(x,y,offset);})};
}
export function lineExpression(values:FaceValues){
 const f=resolveFace(values),curves:InkCurve[]=[],pupils:{id:string;position:FacePoint;scale:FacePoint}[]=[];
 for(const side of [-1,1] as const){
  const name=side<0?"right":"left",x=side*.043,y=.022;
  const open=Math.max(0,Math.min(1.5,side<0?f.rightOpen:f.leftOpen));
  const w=.0225,upper=.015*open,lower=.010*open;
  const eyeBase=(u:number)=>y-.003*(1-Math.abs(u*2-1))*(1-Math.min(1,open));
  curves.push(curve(name+"-upper",u=>[x+(u*2-1)*w,eyeBase(u)+upper*Math.sin(Math.PI*u)],1.05,.003));
  // An infinitesimal separation prevents coincident surfaces on the blink,
  // while the visible contour, endpoints and topology remain continuous.
  curves.push(curve(name+"-lower",u=>[x+(u*2-1)*w,eyeBase(u)-lower*Math.sin(Math.PI*u)],.92,.00288));
  curves.push(curve(name+"-brow",u=>{
   const dx=(u*2-1)*.023,inner=-side*dx/.023;
   return [x+dx,.054+.010*f.browHeight+.009*f.innerBrow*inner+.004*Math.sin(Math.PI*u)];
  },1.05));
  const pupilX=x-.010*f.gazeX*Math.min(1,open),pupilY=y+.005*f.gazeY*Math.min(1,open);
  const s=Math.max(.0002,Math.min(1,open));
  pupils.push({id:name,position:skullPoint(pupilX,pupilY,.0027),scale:[.010*s,.014*s,.004*s]});
 }
 // Two arcs share endpoints for every parameter. A closed smile is a
 // continuous curve; opening it smoothly separates upper and lower lip,
 // instead of abruptly switching a line to a dot-matrix oval.
 const w=.037*(1-.42*f.pucker)+.004*values.cheekRaise;
 const jaw=Math.max(0,Math.min(1,f.jaw)),smile=f.smile;
 const baseline=(u:number)=>-.032+.015*smile*((2*u-1)**2-.50);
 curves.push(curve("mouth-upper",u=>[(2*u-1)*w,baseline(u)+.009*jaw*Math.sin(Math.PI*u)],1.12,.003));
 curves.push(curve("mouth-lower",u=>[(2*u-1)*w,baseline(u)-.026*jaw*Math.sin(Math.PI*u)],1.12,.0028));
 return {curves,pupils};
}
