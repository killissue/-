import * as THREE from "three";
import {FACE_STEPS,lineExpression,skullPoint,type FacePoint,type FaceLayout} from "./skeletal-motion/line-expression.ts";
import type {FaceValues} from "./skeletal-motion/facial-expression.ts";
const RINGS=FACE_STEPS+1,SIDES=8;
type Stroke={mesh:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;update:(points:FacePoint[],radius:number)=>void;dispose:()=>void};
function makeStroke(material:THREE.MeshBasicMaterial):Stroke{
 // Stable indexed tube mesh; update vertices only, never create/destroy
 // topology at expression transitions. Caps close the actual 3D stroke.
 const positions=new Float32Array((RINGS*SIDES+2)*3),indices:number[]=[];
 for(let i=0;i<RINGS-1;i++)for(let j=0;j<SIDES;j++){const a=i*SIDES+j,b=i*SIDES+(j+1)%SIDES,c=a+SIDES,d=b+SIDES;indices.push(a,c,b,b,c,d);}
 const first=RINGS*SIDES,last=first+1;
 for(let j=0;j<SIDES;j++){indices.push(first,j,(j+1)%SIDES,last,(RINGS-1)*SIDES+(j+1)%SIDES,(RINGS-1)*SIDES+j);}
 const g=new THREE.BufferGeometry();const attr=new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage);g.setAttribute("position",attr);g.setIndex(indices);
 const mesh=new THREE.Mesh(g,material);mesh.castShadow=false;mesh.receiveShadow=false;
 const tangent=new THREE.Vector3(),normal=new THREE.Vector3(),side=new THREE.Vector3(),p=new THREE.Vector3(),q=new THREE.Vector3(),fallback=new THREE.Vector3(0,0,1);
 function update(points:FacePoint[],radius:number){
  if(points.length!==RINGS)throw Error("线条曲线拓扑改变");
  for(let i=0;i<RINGS;i++){
   const a=points[Math.max(0,i-1)]!,b=points[Math.min(RINGS-1,i+1)]!;p.fromArray(points[i]!);
   tangent.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
   // Surface normal is smooth on the ellipsoid; outward stroke sits on skull.
   normal.set(p.x/(.125*.125),p.y/(.1535*.1535),p.z/(.119*.119)).normalize();
   side.crossVectors(tangent,normal);if(side.lengthSq()<1e-10)side.crossVectors(tangent,fallback);
   side.normalize();normal.crossVectors(side,tangent).normalize();
   for(let j=0;j<SIDES;j++){const t=j/SIDES*Math.PI*2;q.copy(p).addScaledVector(side,radius*Math.cos(t)).addScaledVector(normal,radius*Math.sin(t));attr.setXYZ(i*SIDES+j,q.x,q.y,q.z);}
  }
  attr.setXYZ(first,...points[0]!);attr.setXYZ(last,...points.at(-1)!);attr.needsUpdate=true;g.computeBoundingSphere();
 }
 return {mesh,update,dispose:()=>g.dispose()};
}
export function createLineFace(ink:THREE.MeshBasicMaterial,sphere:THREE.BufferGeometry,width:number,layout:FaceLayout={}){
 const group=new THREE.Group();group.name="forma-line-expression";
 const strokes=new Map<string,Stroke>(),dots=new Map<string,THREE.Mesh>();
 const whites=new Map<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>>();
 const mouthMeshes=new Map<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>>();
 const mouthColors={cavity:"#65353b",tongue:"#c47a78",teeth:"#f2e3ca"} as const;
 function mouthFill(id:keyof typeof mouthColors,points:FacePoint[],visible:boolean){
  let mesh=mouthMeshes.get(id);
  if(!mesh){
   const geo=new THREE.BufferGeometry(),positions=new Float32Array(RINGS*7*3),indices:number[]=[];
   geo.setAttribute("position",new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
   for(let i=0;i<RINGS-1;i++)for(let j=0;j<6;j++){const a=i*7+j;indices.push(a,a+1,a+7,a+7,a+1,a+8);}
   geo.setIndex(indices);mesh=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:mouthColors[id],toneMapped:false}));
   mesh.name="mouth-"+id;mesh.castShadow=false;mesh.receiveShadow=false;group.add(mesh);mouthMeshes.set(id,mesh);
  }
  const attr=mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  points.forEach((p,i)=>attr.setXYZ(i,...p));attr.needsUpdate=true;mesh.geometry.computeBoundingSphere();mesh.visible=visible;
 }
 const whiteMaterial=layout.eyeWhite?new THREE.MeshBasicMaterial({color:layout.eyeWhiteColor??"#f9efd9",toneMapped:false}):null;
 function eyeWhite(id:string,upper:FacePoint[],lower:FacePoint[]){
  if(!whiteMaterial)return;
  let mesh=whites.get(id);
  if(!mesh){const geo=new THREE.BufferGeometry(),positions=new Float32Array(RINGS*7*3),indices:number[]=[];geo.setAttribute("position",new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
   for(let i=0;i<RINGS-1;i++)for(let j=0;j<6;j++){const a=i*7+j;indices.push(a,a+1,a+7,a+7,a+1,a+8);}geo.setIndex(indices);mesh=new THREE.Mesh(geo,whiteMaterial);mesh.name=id+"-sclera";mesh.castShadow=false;mesh.receiveShadow=false;group.add(mesh);whites.set(id,mesh);
  }
  const attr=mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  for(let i=0;i<RINGS;i++){const a=upper[i]!,b=lower[i]!;for(let j=0;j<=6;j++){const t=j/6;attr.setXYZ(i*7+j,...skullPoint(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,.0016));}}
  attr.needsUpdate=true;mesh.geometry.computeBoundingSphere();
 }
 return {group,apply(values:FaceValues){
  const f=lineExpression(values,layout);
  if(whiteMaterial)for(const id of ["left","right"]){const up=f.curves.find(c=>c.id===id+"-upper"),lo=f.curves.find(c=>c.id===id+"-lower");if(up&&lo)eyeWhite(id,up.points,lo.points);}
  for(const region of f.mouthRegions)mouthFill(region.id,region.points,f.mouthOpen);
  for(const c of f.curves){let s=strokes.get(c.id);if(!s){s=makeStroke(ink);s.mesh.name=c.id;group.add(s.mesh);strokes.set(c.id,s);}s.update(c.points,width*c.weight*.5);}
  for(const p of f.pupils){let dot=dots.get(p.id);if(!dot){dot=new THREE.Mesh(sphere,ink);dot.name=p.id+"-pupil";dot.castShadow=false;group.add(dot);dots.set(p.id,dot);}dot.position.fromArray(p.position);dot.scale.fromArray(p.scale);}
 },dispose(){for(const s of strokes.values())s.dispose();for(const m of whites.values())m.geometry.dispose();whiteMaterial?.dispose();for(const m of mouthMeshes.values()){m.geometry.dispose();m.material.dispose();}}};
}
