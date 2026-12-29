import * as T from "three";
import type {Transfer} from "../../../shared/story-stage";
type Node={object:T.Object3D};
type Face={mesh:T.Mesh;i:number;j:number;k:number;area:number};
type Mark={face:Face;u:number;v:number};
const A=new T.Vector3(),B=new T.Vector3(),C=new T.Vector3();
const smooth=(t:number)=>T.MathUtils.smoothstep(t,0,1);
function random(seed:number){
 return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}
// Select in rest geometry, then follow the same barycentric coordinates at each pose.
function sampleSurface(root:T.Object3D,count:number,seed:number){
 const faces:Face[]=[];let area=0;
 const rand=random(seed);
 root.traverseVisible(child=>{
  if(!(child instanceof T.Mesh)||child instanceof T.InstancedMesh||child.name==="forma-ink-silhouette")return;
  const units=new T.Vector3(1,1,1);
  for(let parent:T.Object3D|null=child;parent&&parent!==root;parent=parent.parent)units.multiply(parent.scale);
  const geo=child.geometry,attr=geo.getAttribute("position"),index=geo.index;
  if(!attr)return;
  const size=index?.count??attr.count;
  const lookup=(n:number)=>index?index.getX(n):n;
  const step=3*Math.max(1,Math.ceil(size/90000));
  for(let n=0;n+2<size;n+=step){
   const i=lookup(n),j=lookup(n+1),k=lookup(n+2);
   A.fromBufferAttribute(attr,i);B.fromBufferAttribute(attr,j);C.fromBufferAttribute(attr,k);
   const weight=B.sub(A).multiply(units).cross(C.sub(A).multiply(units)).length();
   if(!Number.isFinite(weight)||weight<1e-10)continue;
   area+=weight;faces.push({mesh:child,i,j,k,area});
  }
 });
 if(!faces.length)return [];
 return Array.from({length:count},()=>{
  const at=rand()*area;
  let lo=0,hi=faces.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(faces[mid]!.area<at)lo=mid+1;else hi=mid}
  const u=Math.sqrt(rand());return {face:faces[lo]!,u,v:rand()*u};
 });
}
function point(m:Mark,out:T.Vector3){
 const {mesh,i,j,k}=m.face;
 mesh.getVertexPosition(i,A);mesh.getVertexPosition(j,B);mesh.getVertexPosition(k,C);
 return out.copy(A).multiplyScalar(1-m.u).addScaledVector(B,m.u-m.v).addScaledVector(C,m.v).applyMatrix4(mesh.matrixWorld);
}
function makeCloud(scene:T.Scene,a:T.Object3D,b:T.Object3D,t:Transfer){
 const count=Math.max(64,Math.min(8192,Number.isFinite(t.count)?Math.trunc(t.count):64));
 const from=sampleSurface(a,count,t.seed),to=sampleSurface(b,count,t.seed^0x79b9);
 if(!from.length||!to.length)return;
 const geom=new T.BufferGeometry();
 const pos=new T.BufferAttribute(new Float32Array(count*3),3);
 const weights=new T.BufferAttribute(new Float32Array(count),1);
 const rand=random(t.seed^937);
 const params=from.map(()=>[rand(),rand()*Math.PI*2,Math.sqrt(rand()),rand()-.5] as const);
 geom.setAttribute("position",pos);geom.setAttribute("intensity",weights);
 const mat=new T.ShaderMaterial({
  transparent:true,depthWrite:false,uniforms:{ink:{value:new T.Color(t.tint)},pixels:{value:540}},
  vertexShader:`attribute float intensity; uniform float pixels; varying float lum;
  void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;
    lum=intensity;gl_PointSize=clamp(pixels*.059*intensity/max(.2,-p.z),1.,48.);
  }`,
  fragmentShader:`uniform vec3 ink;varying float lum;
  void main(){
    float r=length(gl_PointCoord-.5)*2.;if(r>1.||lum<.01)discard;
    gl_FragColor=vec4(mix(ink,vec3(1.,.91,.63),.74*(1.-r)*lum),min(1.,lum)*pow(1.-r*r,2.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
 });
 const cloud=new T.Points(geom,mat);cloud.frustumCulled=false;cloud.renderOrder=8;scene.add(cloud);
 const dims=new T.Vector2();
 cloud.onBeforeRender=renderer=>{mat.uniforms.pixels!.value=renderer.getDrawingBufferSize(dims).y};
 const p=new T.Vector3(),q=new T.Vector3();
 return {a,b,cloud,seed:t.seed,count,dispose(){scene.remove(cloud);geom.dispose();mat.dispose()},
 draw(cfg:Transfer,u:number){
  a.updateWorldMatrix(true,true);b.updateWorldMatrix(true,true);
  mat.uniforms.ink!.value.set(cfg.tint);
  const envelope=smooth(u/.13)*smooth((1-u)/.13);
  for(let i=0;i<count;i++){
   const [delay,theta,radius,jitter]=params[i]!;
   const f=smooth(((u-.08)/.84-cfg.stagger*delay)/(1-cfg.stagger));
   const h=Math.sin(f*Math.PI),angle=theta+Math.PI*2*f*cfg.turns;
   point(from[i]!,p);point(to[i]!,q);p.lerp(q,f);
   const w=h*radius*cfg.spread;
   pos.setXYZ(i,p.x+w*jitter,p.y+h*cfg.arc+w*Math.cos(angle),p.z+h*cfg.bend+w*Math.sin(angle));
   weights.setX(i,envelope*(.68+.54*delay+.19*Math.sin(angle*3+u*21)));
  }
  pos.needsUpdate=true;weights.needsUpdate=true;cloud.visible=true;
 }};
}
export function transferLayer(scene:T.Scene,nodes:Map<string,Node>){
 const cache=new Map<string,NonNullable<ReturnType<typeof makeCloud>>>();
 let cues:Transfer[]=[],time=0;
 return {
 active:()=>!!cues.length,
 update(items:Transfer[]|undefined,at:number){
  cues=items??[];time=at;
  for(const [id,batch] of cache)if(!cues.some(t=>t.id===id)){batch.dispose();cache.delete(id)}
 },
 paint(restore:Array<()=>void>){
  for(const t of cues){
   const a=nodes.get(t.from)?.object,b=nodes.get(t.to)?.object;
   if(!a||!b)continue;
   const u=T.MathUtils.clamp((time-t.start)/(t.end-t.start),0,1);
   let batch=cache.get(t.id);
   if(batch&&(batch.a!==a||batch.b!==b||batch.seed!==t.seed||batch.count!==t.count)){
    batch.dispose();cache.delete(t.id);batch=undefined;
   }
   if(batch)batch.cloud.visible=false;
   if(u>0&&u<1){
    if(!batch){batch=makeCloud(scene,a,b,t);if(batch)cache.set(t.id,batch)}
    batch?.draw(t,u);
   }
   function blend(root:T.Object3D,amount:number){
    if(amount>=1)return;
    const visible=root.visible,scale=root.scale.clone(),position=root.position.clone();
    restore.push(()=>{root.visible=visible;root.scale.copy(scale);root.position.copy(position);root.updateMatrixWorld(true)});
    if(amount<=.001){root.visible=false;return}
    const center=new T.Box3().setFromObject(root).getCenter(new T.Vector3());
    root.position.lerp(center,1-amount);root.scale.multiplyScalar(amount);
   }
   blend(a,1-smooth((u-.025)/.135));blend(b,smooth((u-.84)/.135));
  }
 },
 dispose(){for(const batch of cache.values())batch.dispose();cache.clear()}
 };
}
