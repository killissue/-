// Optional CPU reference renderer. The scene is snapshotted at the already
// evaluated shot time, not advanced here. This is a seeded, multi-bounce Monte
// Carlo path tracer, not a WebGL post-process. It intentionally uses a small
// material vocabulary and bounded work rather than promising feature parity.
import * as THREE from "three";

export type StoryPathTraceOptions = {
  width?:number; height?:number; samples?:number; bounces?:number;
  seed?:number; exposure?:number; exclude?:readonly THREE.Object3D[]; denoise?:boolean;
};
export type StoryPathTraceResult = {
  width:number; height:number; pixels:Uint8ClampedArray;
  report:{triangles:number; meshCount:number; samples:number; bounces:number; seed:number; denoised:boolean; warnings:string[]};
};

type V3 = [number,number,number];
type Surface = {color:V3; emission:V3; metalness:number; roughness:number; unlit:boolean};
type Triangle = {
  a:V3; e1:V3; e2:V3; normal:V3;
  normals?:[V3,V3,V3]; lower:V3; upper:V3; center:V3; surface:Surface; meshIndex:number;
};
type Node = {lower:V3; upper:V3; left?:Node; right?:Node; triangles?:Triangle[]};
type Directional = {towards:V3; radiance:V3};
type Hemisphere = {up:V3; sky:V3; ground:V3};
type Ray = {origin:V3; direction:V3; inverse:V3};
type Hit = {t:number; u:number; v:number; triangle:Triangle};

const EPSILON=.0002;
const LIMIT_TRIANGLES=160_000;
const PI=Math.PI;
const axis=[0,1,2] as const;
const clamp=(v:number,min=0,max=1)=>Math.min(max,Math.max(min,v));
const dot=(a:V3,b:V3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V3,b:V3):V3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const add=(a:V3,b:V3):V3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V3,b:V3):V3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const scale=(a:V3,s:number):V3=>[a[0]*s,a[1]*s,a[2]*s];
const mul=(a:V3,b:V3):V3=>[a[0]*b[0],a[1]*b[1],a[2]*b[2]];
const normal=(v:V3):V3=>{const n=Math.hypot(...v);return n>1e-12?scale(v,1/n):[0,1,0];};
const min=(a:V3,b:V3):V3=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.min(a[2],b[2])];
const max=(a:V3,b:V3):V3=>[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.max(a[2],b[2])];
const xyz=(v:THREE.Vector3):V3=>[v.x,v.y,v.z];
const rgb=(c:THREE.Color):V3=>[c.r,c.g,c.b];
const white:V3=[1,1,1];
const zero:V3=[0,0,0];
const reflect=(d:V3,n:V3)=>sub(d,scale(n,2*dot(d,n)));
const ray=(origin:V3,direction:V3):Ray=>({origin,direction,inverse:[1/direction[0],1/direction[1],1/direction[2]]});

function checkedInt(name:string,value:number,lo:number,hi:number){
  if(!Number.isInteger(value)||value<lo||value>hi)throw Error(`${name} 须为 ${lo} 到 ${hi} 的整数`);
  return value;
}
function rng(seed:number){
  let t=seed>>>0;
  return ()=>{
    t=(t+0x6D2B79F5)>>>0;
    let n=Math.imul(t^(t>>>15),t|1);
    n^=n+Math.imul(n^(n>>>7),n|61);
    return ((n^(n>>>14))>>>0)/4294967296;
  };
}
function pixelSeed(seed:number,pixel:number,sample:number){
  let x=(seed^Math.imul(pixel+1,0x9e3779b1)^Math.imul(sample+1,0xc2b2ae3d))>>>0;
  x=Math.imul(x^(x>>>16),0x21f0aaad); x=Math.imul(x^(x>>>15),0x735a2d97);
  return (x^(x>>>15))>>>0;
}
function basisSample(n:V3,u:number,v:number,power=1):V3{
  // Cosine hemisphere for power=1; cosine-power reflection lobe otherwise.
  const z=Math.pow(1-u,1/(power+1)), r=Math.sqrt(Math.max(0,1-z*z)), phi=2*PI*v;
  const tangent=normal(cross(Math.abs(n[1])<.85?[0,1,0]:[1,0,0],n));
  const bitangent=cross(n,tangent);
  return normal(add(scale(n,z),add(scale(tangent,r*Math.cos(phi)),scale(bitangent,r*Math.sin(phi)))));
}
function mkNode(triangles:Triangle[]):Node {
  let lower:V3=[Infinity,Infinity,Infinity],upper:V3=[-Infinity,-Infinity,-Infinity];
  let cmin:V3=[Infinity,Infinity,Infinity],cmax:V3=[-Infinity,-Infinity,-Infinity];
  for(const t of triangles){lower=min(lower,t.lower);upper=max(upper,t.upper);cmin=min(cmin,t.center);cmax=max(cmax,t.center);}
  if(triangles.length<=8)return {lower,upper,triangles};
  const ext=sub(cmax,cmin);
  const a=ext[0]>=ext[1]&&ext[0]>=ext[2]?0:ext[1]>=ext[2]?1:2;
  triangles.sort((x,y)=>x.center[a]-y.center[a]);
  const middle=triangles.length>>>1;
  return {lower,upper,left:mkNode(triangles.slice(0,middle)),right:mkNode(triangles.slice(middle))};
}
function boxDistance(r:Ray,node:Node,limit:number){
  let near=EPSILON,far=limit;
  for(const a of axis){
    if(Math.abs(r.direction[a])<1e-14){if(r.origin[a]<node.lower[a]||r.origin[a]>node.upper[a])return Infinity;continue;}
    let t0=(node.lower[a]-r.origin[a])*r.inverse[a],t1=(node.upper[a]-r.origin[a])*r.inverse[a];
    if(t0>t1){const tmp=t0;t0=t1;t1=tmp;}
    near=Math.max(near,t0);far=Math.min(far,t1);
    if(far<near)return Infinity;
  }
  return near;
}
function triangleHit(r:Ray,triangle:Triangle,limit:number):Hit|undefined{
  // Möller-Trumbore; reference pass treats opaque geometry as two-sided.
  const p=cross(r.direction,triangle.e2),det=dot(triangle.e1,p);
  if(Math.abs(det)<1e-12)return;
  const inv=1/det,s=sub(r.origin,triangle.a),u=dot(s,p)*inv;
  if(u<0||u>1)return;
  const q=cross(s,triangle.e1),v=dot(r.direction,q)*inv;
  if(v<0||u+v>1)return;
  const t=dot(triangle.e2,q)*inv;
  if(t>EPSILON&&t<limit)return {t,u,v,triangle};
}
function intersect(root:Node|undefined,r:Ray,limit=Infinity,any=false):Hit|undefined{
  if(!root)return;
  let best:Hit|undefined;
  // Visit near child first; shadow rays may return on any intersection.
  function walk(node:Node,near:number):boolean{
    if(!Number.isFinite(near)||near>limit)return false;
    if(node.triangles){
      for(const triangle of node.triangles){
        const h=triangleHit(r,triangle,limit);
        if(h){best=h;limit=h.t;if(any)return true;}
      }
      return false;
    }
    if(!node.left||!node.right)return false;
    const l=boxDistance(r,node.left,limit),rr=boxDistance(r,node.right,limit);
    if(l<=rr)return walk(node.left,l)||walk(node.right,rr);
    return walk(node.right,rr)||walk(node.left,l);
  }
  walk(root,boxDistance(r,root,limit));
  return best;
}
function acesChannel(linear:number){
  const x=Math.max(0,linear);
  const film=clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14));
  return Math.round(255*(film<=.0031308?12.92*film:1.055*Math.pow(film,1/2.4)-.055));
}

type Guide={mesh:number;surface:Surface;normal:V3;depth:number;shadow:string};
/** Two small à-trous passes over linear path radiance. Never cross primary
 * object/material boundaries or direct-shadow discontinuities. Static guides
 * are deterministic and independent of stochastic samples. */
function guidedDenoise(colors:Float32Array,guides:(Guide|undefined)[],width:number,height:number){
 let source=colors;
 const offsets=[-1,0,1] as const;
 for(const stride of [1,2]){
  const target=new Float32Array(source.length);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const i=y*width+x,a=guides[i],ix=i*3;
   if(!a){target.set(source.subarray(ix,ix+3),ix);continue;}
   let sum=0,r=0,g=0,b=0;
   for(const oy of offsets)for(const ox of offsets){
    const xx=x+ox*stride,yy=y+oy*stride;if(xx<0||xx>=width||yy<0||yy>=height)continue;
    const j=yy*width+xx,q=guides[j];
    if(!q||q.mesh!==a.mesh||q.surface!==a.surface||q.shadow!==a.shadow)continue;
    const similarity=Math.max(0,dot(a.normal,q.normal));if(similarity<.88)continue;
    // Relative view depth; preserve silhouette and creases while filtering flat surfaces.
    const dz=Math.abs(a.depth-q.depth)/Math.max(.1,Math.min(a.depth,q.depth));
    if(dz>.10*stride)continue;
    const w=(ox===0?2:1)*(oy===0?2:1)*Math.pow(similarity,16)*Math.exp(-dz*18/stride);
    const k=j*3;sum+=w;r+=source[k]!*w;g+=source[k+1]!*w;b+=source[k+2]!*w;
   }
   if(sum>0){target[ix]=r/sum;target[ix+1]=g/sum;target[ix+2]=b/sum;}else target.set(source.subarray(ix,ix+3),ix);
  }
  source=target;
 }
 return source;
}

export function renderStoryPathTrace(scene:THREE.Scene,camera:THREE.PerspectiveCamera,options:StoryPathTraceOptions={}):StoryPathTraceResult{
  const width=checkedInt("路径追踪宽度",options.width??240,1,480);
  const height=checkedInt("路径追踪高度",options.height??135,1,270);
  const samples=checkedInt("每像素采样数",options.samples??8,1,32);
  const bounces=checkedInt("最大光线段数",options.bounces??3,1,6);
  const seed=checkedInt("随机种子",options.seed??20261227,0,0xffffffff);
  const exposure=options.exposure??1.16;
  if(!Number.isFinite(exposure)||exposure<=0||exposure>10)throw Error("曝光须为 (0,10] 内的数值");
  if(width*height*samples*bounces>2_400_000)throw Error("路径追踪工作预算超限，请降低分辨率、采样数或反弹次数");
  if(!camera.isPerspectiveCamera)throw Error("当前路径追踪需要透视机位");
  const warnings=new Set<string>();
  if(scene.fog)warnings.add("参考路径追踪不模拟雾");
  if(scene.environment)warnings.add("不采样环境贴图；使用半球灯与常色背景");
  const excluded=new Set(options.exclude??[]);
  const background=scene.background instanceof THREE.Color?rgb(scene.background):zero;
  if(scene.background&&!(scene.background instanceof THREE.Color))warnings.add("背景纹理不受支持");
  const triangles:Triangle[]=[];
  const directional:Directional[]=[],hemispheres:Hemisphere[]=[];
  let ambient:V3=[0,0,0],meshCount=0;
  const materials=new Map<THREE.Material,Surface>();
  function getSurface(material:THREE.Material):Surface{
    const saved=materials.get(material); if(saved)return saved;
    const m=material as THREE.MeshStandardMaterial;
    const isStandard=(m.isMeshStandardMaterial===true);
    const isBasic=(material as THREE.MeshBasicMaterial).isMeshBasicMaterial===true;
    if(!isStandard&&!isBasic)warnings.add("非标准材质用底色漫反射近似");
    if((material as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial)warnings.add("高级物理材质（透射、清漆等）用基础不透明材质近似");
    if(material.transparent||material.opacity<1||material.alphaTest>0)warnings.add("透明、遮罩材质作为不透明几何处理");
    if(m.map||m.normalMap||m.roughnessMap||m.metalnessMap||m.emissiveMap||m.alphaMap||m.aoMap||m.bumpMap||m.lightMap)
      warnings.add("不采样 UV、纹理或法线贴图，使用材质底色");
    if(material.vertexColors)warnings.add("不采样顶点色");
    const surface:Surface={
      color:m.color?rgb(m.color):[.6,.6,.6],
      emission:isStandard&&m.emissive?scale(rgb(m.emissive),m.emissiveIntensity):zero,
      metalness:isStandard?clamp(m.metalness):0,
      roughness:isStandard?clamp(m.roughness):1,
      unlit:isBasic
    };
    materials.set(material,surface);return surface;
  }
  const scratch=new THREE.Vector3(),nScratch=new THREE.Vector3(),nm=new THREE.Matrix3();
  function captureMesh(mesh:THREE.Mesh){
    if((mesh as THREE.InstancedMesh).isInstancedMesh||(mesh as THREE.BatchedMesh).isBatchedMesh){warnings.add("实例化、批处理网格在本版不进入路径追踪");return;}
    const g=mesh.geometry;
    if(!g.isBufferGeometry)return;
    const pos=g.getAttribute("position"),normals=g.getAttribute("normal"),index=g.getIndex();
    if(!pos||pos.itemSize<3){warnings.add("缺少顶点位置的网格已跳过");return;}
    const rawCount=index?index.count:pos.count;
    const from=Math.max(0,g.drawRange.start),to=Math.min(rawCount,from+g.drawRange.count);
    const list=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    const ranges=Array.isArray(mesh.material)?g.groups.map(g=>({start:g.start,count:g.count,mat:g.materialIndex??0})):[{start:0,count:rawCount,mat:0}];
    if(!ranges.length)return;
    const smooth=!(mesh as THREE.SkinnedMesh).isSkinnedMesh&&!(g.morphAttributes.position?.length);
    if(!smooth)warnings.add("变形/蒙皮网格取当前顶点姿势并使用面法线");
    for(const group of ranges){
      const m=list[group.mat]; if(!m?.visible)continue;
      const surface=getSurface(m);
      const start=Math.max(from,group.start),end=Math.min(to,group.start+group.count);
      if(start%3!==0){warnings.add("非三角形对齐网格范围已跳过");continue;}
      if(triangles.length+Math.floor((end-start)/3)>LIMIT_TRIANGLES)throw Error(`路径追踪网格超出 ${LIMIT_TRIANGLES} 个三角形限制，请减少模型复杂度`);
      nm.getNormalMatrix(mesh.matrixWorld);
      for(let i=start;i+2<end;i+=3){
        const ia=index?index.getX(i):i,ib=index?index.getX(i+1):i+1,ic=index?index.getX(i+2):i+2;
        const point=(idx:number)=>xyz(mesh.getVertexPosition(idx,scratch).applyMatrix4(mesh.matrixWorld));
        const a=point(ia),b=point(ib),c=point(ic),e1=sub(b,a),e2=sub(c,a),n=cross(e1,e2);
        if(![...a,...b,...c].every(Number.isFinite)||dot(n,n)<1e-18)continue;
        const face=normal(n);
        const vertexN=(idx:number):V3=>xyz(nScratch.fromBufferAttribute(normals!,idx).applyNormalMatrix(nm));
        const pad:V3=[1e-8,1e-8,1e-8];
        triangles.push({a,e1,e2,normal:face,
          ...(!((m as THREE.MeshStandardMaterial).flatShading)&&smooth&&normals?{normals:[vertexN(ia),vertexN(ib),vertexN(ic)] as [V3,V3,V3]}:{}),
          lower:sub(min(min(a,b),c),pad),upper:add(max(max(a,b),c),pad),center:scale(add(add(a,b),c),1/3),surface,meshIndex:meshCount});
      }
    }
    meshCount++;
  }
  scene.updateMatrixWorld(true);
  camera.updateWorldMatrix(true,false);
  function visit(object:THREE.Object3D){
    if(excluded.has(object)||!object.visible)return;
    if((object as THREE.Mesh).isMesh)captureMesh(object as THREE.Mesh);
    if((object as THREE.DirectionalLight).isDirectionalLight){
      const l=object as THREE.DirectionalLight;
      const target=l.target.getWorldPosition(new THREE.Vector3()),p=l.getWorldPosition(new THREE.Vector3());
      if(p.distanceToSquared(target)>1e-12)directional.push({towards:normal(xyz(p.sub(target))),radiance:scale(rgb(l.color),Math.max(0,l.intensity))});
    }else if((object as THREE.HemisphereLight).isHemisphereLight){
      const l=object as THREE.HemisphereLight;
      hemispheres.push({up:normal(xyz(l.getWorldPosition(new THREE.Vector3()))),sky:scale(rgb(l.color),Math.max(0,l.intensity)*.5),ground:scale(rgb(l.groundColor),Math.max(0,l.intensity)*.5)});
    }else if((object as THREE.AmbientLight).isAmbientLight){
      const l=object as THREE.AmbientLight;ambient=add(ambient,scale(rgb(l.color),Math.max(0,l.intensity)*.5));
    }else if((object as THREE.Light).isLight)warnings.add("当前仅支持方向光、半球光和环境光");
    // Helpers (lines, points, grid) are omitted. Real meshes can be excluded as groups.
    for(const child of object.children)visit(child);
  }
  visit(scene);
  const count=triangles.length,root=count?mkNode(triangles):undefined;
  const shot=camera.clone(false);
  shot.aspect=width/height;shot.updateProjectionMatrix();shot.matrixWorld.copy(camera.matrixWorld);
  const origin=xyz(new THREE.Vector3().setFromMatrixPosition(shot.matrixWorld));
  const forward=normal(xyz(new THREE.Vector3(0,0,-1).transformDirection(shot.matrixWorld)));
  const screenPoint=new THREE.Vector3();
  function sky(d:V3){
    if(!hemispheres.length)return add(background,ambient);
    let c:V3=ambient;
    for(const h of hemispheres){const u=clamp(.5+.5*dot(d,h.up));c=add(c,add(scale(h.sky,u),scale(h.ground,1-u)));}
    return c;
  }
  function trace(initial:Ray,primaryLimit:number,random:()=>number):V3{
    let r=initial,throughput:V3=white,radiance:V3=zero;
    for(let depth=0;depth<bounces;depth++){
      const hit=intersect(root,r,depth===0?primaryLimit:Infinity);
      if(!hit){radiance=add(radiance,mul(throughput,depth===0?background:sky(r.direction))); break;}
      const t=hit.triangle,s=t.surface,p=add(r.origin,scale(r.direction,hit.t));
      let geometric=t.normal,ns=geometric;
      if(t.normals){
        const [a,b,c]=t.normals;ns=normal(add(scale(a,1-hit.u-hit.v),add(scale(b,hit.u),scale(c,hit.v))));
        if(dot(ns,geometric)<0)ns=scale(ns,-1);
      }
      if(dot(geometric,r.direction)>0){geometric=scale(geometric,-1);ns=scale(ns,-1);}
      if(dot(ns,r.direction)>=0)ns=geometric;
      if(s.unlit){radiance=add(radiance,mul(throughput,s.color));break;}
      radiance=add(radiance,mul(throughput,s.emission));
      const offset=add(p,scale(geometric,EPSILON*2));
      const diffuse=1-s.metalness;
      for(const l of directional){
        const cosine=Math.max(0,dot(ns,l.towards));
        if(cosine>0&&dot(geometric,l.towards)>0&&!intersect(root,ray(offset,l.towards),Infinity,true)){
          const direct=scale(mul(s.color,l.radiance),cosine*diffuse/PI);
          radiance=add(radiance,mul(throughput,direct));
        }
      }
      if(depth+1===bounces)break;
      // Energy-partitioned simplified BRDF: Lambertian diffuse and a rough
      // glossy reflection lobe. No transmission or full GGX/MDL parity.
      const spec=clamp(.04+.96*s.metalness,.04,1);
      let direction:V3;
      if(random()<spec){
        const mirror=normal(reflect(r.direction,ns));
        const rough=s.roughness;
        const power=Math.min(1024,Math.max(1,2/(rough*rough+.002)-2));
        direction=rough<.03?mirror:basisSample(mirror,random(),random(),power);
        if(dot(direction,geometric)<=0)break;
        throughput=mul(throughput,add(scale(white,1-s.metalness),scale(s.color,s.metalness)));
      }else{
        direction=basisSample(ns,random(),random());
        if(dot(direction,geometric)<=0)break;
        throughput=mul(throughput,s.color);
      }
      if(Math.max(...throughput)<1e-5)break;
      r=ray(offset,direction);
    }
    return radiance;
  }
  const pixels=new Uint8ClampedArray(width*height*4);
  const linear=new Float32Array(width*height*3),guides:(Guide|undefined)[]=new Array(width*height);
  const useDenoise=options.denoise===true;
  function primary(x:number,y:number){
    screenPoint.set((x/width)*2-1,1-(y/height)*2,.5).unproject(shot);
    const direction=normal(sub(xyz(screenPoint),origin));
    const cos=Math.max(1e-8,dot(forward,direction)),near=shot.near/cos,far=shot.far/cos;
    return {ray:ray(add(origin,scale(direction,near)),direction),limit:far-near,near};
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const pixel=y*width+x;
    let color:V3=zero;
    if(useDenoise){
      const p=primary(x+.5,y+.5),hit=intersect(root,p.ray,p.limit);
      if(hit){
        const t=hit.triangle;
        let n=t.normal,ns=n;
        if(t.normals){const [a,b,c]=t.normals;ns=normal(add(scale(a,1-hit.u-hit.v),add(scale(b,hit.u),scale(c,hit.v))));if(dot(ns,n)<0)ns=scale(ns,-1);}
        if(dot(n,p.ray.direction)>0){n=scale(n,-1);ns=scale(ns,-1);}
        const point=add(add(p.ray.origin,scale(p.ray.direction,hit.t)),scale(n,EPSILON*2));
        const shadow=directional.map(l=>dot(n,l.towards)>0&&dot(ns,l.towards)>0&&!intersect(root,ray(point,l.towards),Infinity,true)?"1":"0").join("");
        guides[pixel]={mesh:t.meshIndex,surface:t.surface,normal:ns,depth:hit.t+p.near,shadow};
      }
    }
    for(let sample=0;sample<samples;sample++){
      const random=rng(pixelSeed(seed,pixel,sample));
      const p=primary(x+random(),y+random());
      color=add(color,trace(p.ray,p.limit,random));
    }
    const factor=exposure/samples,i=pixel*3;
    linear[i]=color[0]*factor;linear[i+1]=color[1]*factor;linear[i+2]=color[2]*factor;
  }
  const result=useDenoise?guidedDenoise(linear,guides,width,height):linear;
  for(let i=0;i<width*height;i++){
    pixels[i*4]=acesChannel(result[i*3]!);pixels[i*4+1]=acesChannel(result[i*3+1]!);pixels[i*4+2]=acesChannel(result[i*3+2]!);pixels[i*4+3]=255;
  }
  return {width,height,pixels,report:{triangles:count,meshCount,samples,bounces,seed,denoised:useDenoise,warnings:[...warnings]}};
}
