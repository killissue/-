import * as T from "three";
// Stable-topology tapered cloth around the same joint chains used by the
// stage actor. The outline uses a second radially expanded back-face shell.
const RINGS=19,SIDES=18;
function geometry(){
 const g=new T.BufferGeometry(),positions=new Float32Array(RINGS*SIDES*3),uv=new Float32Array(RINGS*SIDES*2),index:number[]=[];
 for(let i=0;i<RINGS;i++)for(let j=0;j<SIDES;j++){
  const a=i*SIDES+j;uv[a*2]=j/SIDES;uv[a*2+1]=i/(RINGS-1);
  if(i<RINGS-1){const b=i*SIDES+(j+1)%SIDES,c=a+SIDES,d=b+SIDES;index.push(a,c,b,b,c,d);}
 }
 for(let j=1;j<SIDES-1;j++){index.push(0,j,j+1);const n=(RINGS-1)*SIDES;index.push(n,n+j+1,n+j);}
 g.setAttribute("position",new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage));
 g.setAttribute("uv",new T.BufferAttribute(uv,2));g.setIndex(index);return g;
}
export function createStorybookGarment(material:T.Material,shell:T.Material,width:number,inkWidth:number){
 const fillGeo=geometry(),inkGeo=geometry(),group=new T.Group();
 group.name="forma-storybook-continuous-garment";
 const fill=new T.Mesh(fillGeo,material),outline=new T.Mesh(inkGeo,shell);
 fill.castShadow=true;outline.castShadow=false;outline.name="forma-ink-silhouette";group.add(fill,outline);
 function update(a:T.Vector3,b:T.Vector3,c:T.Vector3){
  const curve=new T.CatmullRomCurve3([a,b,c]);
  const fa=fillGeo.getAttribute("position") as T.BufferAttribute,ia=inkGeo.getAttribute("position") as T.BufferAttribute;
  const fallback=new T.Vector3(0,0,1),other=new T.Vector3(1,0,0);
  for(let i=0;i<RINGS;i++){
   const u=i/(RINGS-1),p=curve.getPoint(u),tan=curve.getTangent(u),side=new T.Vector3().crossVectors(tan,fallback);
   if(side.lengthSq()<1e-5)side.crossVectors(tan,other);side.normalize();
   const nor=new T.Vector3().crossVectors(side,tan).normalize();
   // Soft shoulder/thigh and a gently tapering cuff; no disconnected spheres.
   const r=width*(1-.33*u)*Math.min(1,.65+5*u,.65+5*(1-u));
   for(let j=0;j<SIDES;j++){
    const angle=j/SIDES*2*Math.PI,vec=side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(nor,Math.sin(angle)*.87),v=p.clone().addScaledVector(vec,r),w=p.clone().addScaledVector(vec,r+inkWidth);
    fa.setXYZ(i*SIDES+j,v.x,v.y,v.z);ia.setXYZ(i*SIDES+j,w.x,w.y,w.z);
   }
  }
  fa.needsUpdate=ia.needsUpdate=true;if(material instanceof T.MeshToonMaterial)fillGeo.computeVertexNormals();fillGeo.computeBoundingSphere();inkGeo.computeBoundingSphere();
 }
 return {group,update,dispose(){fillGeo.dispose();inkGeo.dispose();}};
}
// Closed 3D scalp shape with varying hairline, no front-facing photo planes.
export function storybookHair(style:"part"|"cap"|"elder"|"bob"){
 const rows=19,cols=48,pos:number[]=[],uv:number[]=[],idx:number[]=[];
 for(let r=0;r<=rows;r++)for(let j=0;j<=cols;j++){
  const t=j/cols*Math.PI*2,front=Math.max(0,Math.sin(t));
  const frontEnd=style==="elder"?.66:style==="part"?1.04+.09*Math.cos(t*4):style==="bob"?1.02+.055*Math.sin(t*5):.95;
  const backEnd=style==="bob"?2.45:style==="elder"?1.65:1.90;
  const end=backEnd+(frontEnd-backEnd)*Math.pow(front,.56),a=r/rows*end;
  const rx=.129+(style==="bob"?.006:0),ry=.159+(style==="part"?.015:0),rz=.124;
  pos.push(rx*Math.sin(a)*Math.cos(t),ry*Math.cos(a)+.003,rz*Math.sin(a)*Math.sin(t));uv.push(j/cols,1-r/rows);
  if(r<rows&&j<cols){const i=r*(cols+1)+j;idx.push(i,i+1,i+cols+1,i+1,i+cols+2,i+cols+1);}
 }
 const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(pos,3));g.setAttribute("uv",new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g;
}
// Authored silhouette curve for a coat, from the hem to the collar. Lower
// hem overlaps the unchanged pelvis anchor, hiding the mannequin-like seam.
export function storybookCoat(width:number,style:"scarf"|"pocket"|"glasses"|"suspenders"){
 const profiles={
  scarf:[[0,0],[.88,0],[.95,.025],[.91,.14],[.80,.34],[.96,.48],[.91,.55],[.36,.60],[0,.60]],
  pocket:[[0,0],[.84,0],[1.00,.07],[1.07,.22],[1.00,.37],[.92,.49],[.82,.55],[.35,.60],[0,.60]],
  glasses:[[0,0],[.91,0],[.98,.035],[.95,.17],[.91,.34],[.98,.47],[.84,.55],[.33,.59],[0,.59]],
  suspenders:[[0,0],[.98,0],[1.03,.05],[.93,.21],[.82,.36],[.90,.49],[.81,.55],[.34,.59],[0,.59]]
 } as const;
 const pts=profiles[style].map(([r,y])=>new T.Vector2(r*width*.5,y-.30));
 const smooth=new T.SplineCurve(pts).getPoints(56).map(v=>new T.Vector2(Math.max(0,v.x),Math.max(-.30,Math.min(.30,v.y))));
 return new T.LatheGeometry(smooth,40);
}
