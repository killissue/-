import {fieldGLSL,spatialField,type sampleTracks} from "../../../shared/spatial-field";
import * as T from "three";
import type {Spring} from "../../../shared/story-stage";
const palettes={
 晴昼:["#a1d5ec","#ffeabb","#b9e3ed","#97bb6b","#6997ae","#ffffd5"],
 晚霞:["#ffb093","#ffb25f","#eb8b95","#b77e55","#745896","#ffd284"],
 月夜:["#28376c","#9fb9ff","#5261a1","#203660","#334291","#9ad9ff"]
} as const;
export function spring(scene:T.Scene){
 const root=new T.Group();scene.add(root);
 const makeUniforms=()=>({leaving:{value:0},clock:{value:0},front:{value:0},origin:{value:new T.Vector2()},shape:{value:0},
  softness:{value:1},windAmp:{value:1},wobble:{value:0},shadeInk:{value:new T.Color()},sunInk:{value:new T.Color()},detail:{value:0}});
 const uniforms=makeUniforms(),urban=makeUniforms();
 const batches:T.InstancedMesh<T.BufferGeometry,T.MeshLambertMaterial>[]=[];
 const obj=new T.Object3D(),color=new T.Color();
 function batch(geo:T.BufferGeometry,capacity:number,effect:string){
  const mat=new T.MeshLambertMaterial({flatShading:true,side:T.DoubleSide});
  const m=new T.InstancedMesh(geo,mat,capacity);m.count=0;
  geo.setAttribute("rootXZ",new T.InstancedBufferAttribute(new Float32Array(capacity*2),2));
  m.frustumCulled=false;m.receiveShadow=true;root.add(m);batches.push(m);
  mat.customProgramCacheKey=()=>effect;
  mat.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,m===city||m===windows?urban:uniforms);
   shader.vertexShader=`uniform float leaving,clock,front,shape,softness,windAmp,wobble,detail;
    uniform vec2 origin; attribute vec2 rootXZ;
    varying float flare; varying vec3 brushPos;
   `+shader.vertexShader.replace("#include <begin_vertex>",`
    vec3 transformed=position;
    vec3 center=instanceMatrix[3].xyz;
    vec2 pos=rootXZ;
    ${fieldGLSL}
    if(leaving>.5){p=1.-p;g=1.-g;}
    float gust=windAmp*(.64*sin(phase*.55+clock*2.)+.36*sin(phase+clock*3.6));
    flare=0.;
    ${effect}
    brushPos=(instanceMatrix*vec4(transformed,1.)).xyz;
   `);
   shader.fragmentShader='varying float flare; varying vec3 brushPos; uniform float detail; uniform vec3 shadeInk,sunInk;\n'+shader.fragmentShader.replace("#include <opaque_fragment>",`
    float light=dot(normal,normalize(mat3(viewMatrix)*vec3(-.6,.8,.35)));
    float band=.24+.45*smoothstep(-.15,.04,light)+.31*smoothstep(.5,.61,light);
    outgoingLight=mix(outgoingLight,diffuseColor.rgb*mix(shadeInk,sunInk,band),.42);
    // Scene-coordinate brush variation and cloud shadow, anchored in the
    // world so it does not swim when the camera moves or time is scrubbed.
    float grain=sin(brushPos.x*37.1+brushPos.z*19.3)*sin(brushPos.z*32.8-brushPos.y*24.1);
    float cloud=smoothstep(-.2,.55,sin(brushPos.x*.48+brushPos.z*.22)+.45*sin(brushPos.z*.9));
    outgoingLight*=1.+detail*(.055*grain-.13*cloud);
    outgoingLight=mix(outgoingLight,outgoingLight*mix(vec3(.87,.96,1.09),vec3(1.08,1.025,.92),band),detail*.43);
    outgoingLight+=flare*vec3(1.,.61,.14);
    #include <opaque_fragment>
   `);
  };
  return m;
 }
 function put(m:typeof batches[number],x:number,y:number,z:number,a:number,b:number,d:number,t:T.ColorRepresentation,angle=0,rx=x,rz=z){
  m.geometry.getAttribute("rootXZ").setXY(m.count,rx,rz);
  obj.position.set(x,y,z);obj.rotation.set(0,angle,0);obj.scale.set(a,b,d);obj.updateMatrix();
  m.setMatrixAt(m.count,obj.matrix);m.setColorAt(m.count++,color.set(t));
 }
 const skyMat=new T.ShaderMaterial({
  side:T.BackSide,depthWrite:false,
  uniforms:{clock:uniforms.clock,horizon:{value:new T.Color()},zenith:{value:new T.Color()},glow:{value:new T.Color()}},
  vertexShader:`varying vec3 ray;
   void main(){ray=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);}`,
  fragmentShader:`varying vec3 ray;uniform vec3 horizon,zenith,glow;uniform float clock;
   void main(){
    vec3 r=normalize(ray); float h=max(r.y,0.);
    vec3 rgb=mix(horizon,zenith,smoothstep(0.,.65,h));
    vec2 v=r.xz/(.1+h);v.x+=clock*.015;
    float a=sin(v.x*4.)+sin(v.y*7.)*.55+sin(11.*v.x+v.y)*.36+sin(v.y*20.)*.18;
    rgb=mix(rgb,glow,.42*smoothstep(.73,.86,a)*smoothstep(.05,.28,h));
    float d=distance(r,normalize(vec3(-.34,.33,-1.)));
    rgb+=glow*(.21*exp(-d*5.)+1.-smoothstep(.065,.069,d));
    gl_FragColor=vec4(rgb,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 });
 const skyMesh=new T.Mesh(new T.SphereGeometry(140,32,18),skyMat);skyMesh.frustumCulled=false;skyMesh.renderOrder=-5;root.add(skyMesh);
 const tiles=batch(new T.BoxGeometry(.401,.12,.401,2,1,2),625,`
  vec2 uvLand=center.xz+position.xz;
  float bank=abs(uvLand.x+3.1+.52*sin(uvLand.y*1.5));
  float path=abs(uvLand.y-.48*sin(1.3*uvLand.x));
  float ripple=sin(uvLand.y*13.+clock*2.7+sin(uvLand.x*24.));
  float current=sin(uvLand.y*25.-clock*4.+sin(uvLand.x*18.));
  vec3 water=mix(vec3(.035,.29,.39),vec3(.23,.7,.73),smoothstep(.25,.54,bank));
  water+=.25*smoothstep(.72,.95,ripple)+detail*.14*smoothstep(.70,.97,current);
  vec3 land=mix(vec3(.72,.52,.22),vec3(.21,.45,.083),smoothstep(.38,.66,path));
  land*=.89+.1*sin(uvLand.x*1.9+uvLand.y+clock*.38);
  land=mix(land,land*(.87+.13*sin(uvLand.x*13.+uvLand.y*17.)*sin(uvLand.y*8.)),detail*.26);
  vColor.rgb=mix(vec3(.135,.168,.21),mix(water,land,smoothstep(.42,.61,bank)),p);
  transformed.y+=.016*p*(1.-smoothstep(.4,.55,bank))*ripple;

  flare=4.*p*(1.-p); transformed.y+=.075*flare;
 `);
 const grass=batch(new T.ConeGeometry(1,1,3),9000,`
  float tip=position.y+.5;
  transformed.y=tip*g; transformed.x=position.x*g+tip*tip*(1.2+gust*2.6)*g+detail*.20*sin(phase*2.4+clock*1.2)*tip*g;
  transformed.z*=g;
  vColor.rgb*=.54+.66*tip;
 `);
 const flowers=batch(new T.IcosahedronGeometry(1),625,`
  transformed*=g;transformed.y+=3.8*g;transformed.x+=1.4*gust*g;
 `);
 const motes=batch(new T.OctahedronGeometry(1),625,`
  float life=sin(p*3.141593);
  transformed*=life;transformed.y+=p*(14.+10.*sin(phase));
  transformed.x+=gust*4.*p;flare=life;
 `);
 const wood=batch(new T.CylinderGeometry(.07,.14,2,8),10,`transformed.y+=1.;transformed*=g;`);
 const crown=batch(new T.DodecahedronGeometry(1,0),160,`
  transformed*=g;transformed.y+=(g-1.)*center.y/instanceMatrix[1].y;
  transformed.xz+=(g-1.)*(center.xz-pos)/vec2(.58,.57);
  transformed.x+=.09*gust*g;
 `);
 const petals=batch(new T.IcosahedronGeometry(1),240,`
  float t=fract(clock*.245+center.x*1.6+center.z*5.3);
  g=smoothstep(.85,1.,g);
  transformed*=g*sin(t*3.14159);
  transformed.x+=t*14.*windAmp; transformed.z+=5.*gust;
  transformed.y-=t*(center.y-.09)/instanceMatrix[1].y;
 `);
 const sprays=batch(new T.OctahedronGeometry(1),2300,`
  transformed*=g;transformed.y+=(g-1.)*center.y/instanceMatrix[1].y;
  transformed.xz+=(g-1.)*(center.xz-pos)/vec2(.12,.12);
  transformed.x+=.55*gust*g;
 `);
 const rise=`
  if(p<.0001)transformed=vec3(0.);
  transformed.y=position.y*p+(p-1.)*center.y/instanceMatrix[1].y;
  flare=4.*p*(1.-p)*.3;
 `;
 const city=batch(new T.BoxGeometry(),1100,rise);
 const windows=batch(new T.BoxGeometry(),500,rise+"flare+=smoothstep(.83,1.,p)*.48;");
 const hills=batch(new T.IcosahedronGeometry(1,1),96,"");
 let seed=73;
 const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 for(let i=0;i<625;i++){
  const x=i%25*.4-4.8,z=Math.floor(i/25)*.4-4.8;
  const water=Math.abs(x+3.1+.52*Math.sin(z*1.5))<.54;
  const path=Math.abs(z-.48*Math.sin(1.3*x))<.56;
  put(tiles,x,-.048,z,1,1,1,new T.Color(water?"#48afbf":path?"#ddbd79":"#86b94f").multiplyScalar(.86+.24*rnd()));
  put(motes,x,.15,z,.025,.06,.03,"#ffcb60");
  if(water||path)continue;
  for(let j=0;j<14;j++)put(grass,x+.4*rnd()-.2,.013,z+.4*rnd()-.2,.022,.085+.2*rnd(),.013,rnd()<.5?"#aaca4d":"#529442",rnd()*2);
  if(rnd()<.45)put(flowers,x,.014,z,.053,.052,.053,rnd()<.4?"#ff7658":"#fff5c0");
 }
 for(const [x,z] of [[-4.4,-2.8],[-4.4,.8],[-2.2,-3.8],[.9,-4],[3.8,-3],[4.3,2.85],[-2,3.5]] as const){
  put(wood,x,0,z,1,1,1,"#714334");
  const pink=x===-2.2||x===4.3||z===.8;
  for(let k=0;k<20;k++){
   const a=k*2.4,r=Math.sqrt(k/20);
   put(crown,x+Math.cos(a)*r,2.9-r*r*.98+.25*rnd(),z+Math.sin(a)*r,.58,.5,.57,
    new T.Color(pink?(k<9?"#ffcfbf":"#e67887"):(k<9?"#a0d551":"#328460")).multiplyScalar(.85+.32*rnd()),0,x,z);
  }
  for(let i=0;i<30;i++)put(petals,x+rnd()*2-1,1.7+rnd(),z+rnd()*2-1,.07,.028,.043,pink?"#ffafba":"#e2ed8b",rnd()*3,x,z);
 }
 for(let i=0;i<crown.count;i++){
  const attr=crown.geometry.getAttribute("rootXZ");
  obj.position.fromArray(crown.instanceMatrix.array,16*i+12);
  const {x,y,z}=obj.position;
  for(let j=0;j<15;j++){
   const a=j*2.4,h=rnd()*1.7-.72,r=Math.sqrt(1-h*h);
   const tint=new T.Color();crown.getColorAt(i,tint);
   put(sprays,x+.59*Math.cos(a)*r,y+.5*h,z+.59*Math.sin(a)*r,.12,.064,.12,tint.multiplyScalar(.8+rnd()*.65),0,attr.getX(i),attr.getY(i));
  }
 }
 // Each facade samples its foundation, including shutters, cornices and shop lights.
 for(const side of [-1,1])for(let i=0;i<5;i++){
  const x=(i-2)*1.96,z=side*3.25,h=2.65+1.7*rnd();
  const wall=["#a76052","#ebc379","#77a8a0","#d09262","#a18292"][(i+(side+1))%5]!;
  const block=(dx:number,y:number,dz:number,w:number,b:number,d:number,t:string,lit=false)=>
   put(lit?windows:city,x+dx,y,z-side*dz,w,b,d,t,0,x,z);
  block(0,h/2,0,1.88,h,2.1,wall);
  block(0,h,.0,2,.15,2.28,"#354257");
  block(.45,h+.32,.3,.31,.55,.36,wall);
  block(0,1.27,1.06,1.94,.08,.19,"#fff1c2");
  for(let k=0;k<3;k++){
   const dx=(k-1)*.55;
   block(dx,.55,1.07,.46,1,.09,"#273c50");
   block(dx,.62,1.13,.38,.69,.04,"#efb35b",true);
   for(let j=0;j<(h>3.45?2:1);j++){
    const y=1.95+.98*j;
    block(dx,y,1.07,.4,.65,.11,"#273446");
    block(dx,y,1.14,.3,.53,.05,"#ffcb7c",rnd()>.48);
    block(dx,y,1.18,.035,.56,.04,"#504054");
    block(dx,y-.36,1.13,.51,.08,.21,"#fff1cb");
   }
  }
  for(let j=0;j<9;j++)block((j-4)*.2,1.11,1.31,.2,.14,.58,j%2?"#fcdfad":"#ad4246");
  block(0,.04,1.47,1.96,.08,1.1,"#b2a797");
  block(-.78,.87,1.84,.047,1.74,.047,"#303543");
  block(-.78,1.77,1.84,.2,.3,.2,"#ffd291",true);
  block(-.78,1.95,1.84,.29,.07,.29,"#303543");
  block(0,.012,3.18,.85,.02,.07,"#f3d999");
 }
 for(let i=0;i<96;i++){
  const a=i*2.4,r=20+8*rnd();
  put(hills,Math.cos(a)*r,-1,Math.sin(a)*r,3+rnd()*3,3+rnd()*6,4,r>24?"#67929b":"#477f70");
 }
 const optionalBatches=[grass,flowers,motes,petals,sprays,hills];
 const maxCount=new Map<T.InstancedMesh,number>();
 for(const m of optionalBatches){
  const n=m.count;maxCount.set(m,n);
  // Reorder matrix, color and world influence anchors together once.
  // Prefixes then form spatially dispersed, reproducible samples.
  const order=Array.from({length:n},(_,i)=>i).sort((a,b)=>((Math.imul(a+1,2654435761)>>>0)-(Math.imul(b+1,2654435761)>>>0)));
  const matrices=m.instanceMatrix.array.slice(),colors=m.instanceColor!.array.slice();
  const attr=m.geometry.getAttribute("rootXZ") as T.InstancedBufferAttribute,anchors=attr.array.slice();
  for(let i=0;i<n;i++){const j=order[i]!;m.instanceMatrix.array.set(matrices.subarray(j*16,j*16+16),i*16);m.instanceColor!.array.set(colors.subarray(j*3,j*3+3),i*3);attr.array.set(anchors.subarray(j*2,j*2+2),i*2);}
  m.instanceMatrix.needsUpdate=true;m.instanceColor!.needsUpdate=true;attr.needsUpdate=true;
 }
 function quality(density:number,detail:number){
  const safeDensity=Number.isFinite(density)?Math.min(1,Math.max(0,density)):1;
  const safeDetail=Number.isFinite(detail)?Math.min(1,Math.max(0,detail)):0;
  uniforms.detail.value=urban.detail.value=safeDetail;
  for(const [m,n] of maxCount)m.count=Math.max(1,Math.round(n*safeDensity));
 }
 return {root,quality,update(s:Spring|undefined,time:number,duration:number,rows:ReturnType<typeof sampleTracks>["tracks"]=[]){
  root.visible=!!s&&s.mode!=="关";if(!s||!root.visible)return;
  const [sky,sun,air,floor,shade,light]=palettes[s.style];
  const cityRow=rows.find(r=>r.track.target==="街道"),natureRow=rows.find(r=>r.track.target==="溪谷");
  const explicit=!!cityRow||!!natureRow;
  const street=explicit?!!cityRow?.field:s.set==="街道";
  const valley=explicit?!!natureRow?.field:(s.set??"溪谷")==="溪谷";
  const bare=!street&&!valley;
  for(const mesh of batches)mesh.visible=mesh===hills?!bare:mesh===city||mesh===windows?street:mesh===motes?!bare:valley;
  function sync(u:typeof uniforms,settings:Spring,exit:boolean){
   u.front.value=spatialField(settings,time,duration).front;
   u.origin.value.set(settings.x,settings.z);u.clock.value=time;
   u.shape.value=settings.mode==="横扫"?2:settings.mode==="方形"?1:0;
   u.windAmp.value=settings.wind;u.wobble.value=settings.noise;u.softness.value=settings.width;
   u.shadeInk.value.set(shade);u.sunInk.value.set(light);u.leaving.value=exit?1:0;
  }
  sync(uniforms,natureRow?.settings??(!valley?cityRow?.settings:null)??s,natureRow?.track.exit??false);
  sync(urban,cityRow?.settings??s,cityRow?.track.exit??false);
  skyMesh.visible=!bare;
  skyMat.uniforms.horizon!.value.set(air);skyMat.uniforms.zenith!.value.set(s.style==="晴昼"?"#3989bf":s.style==="月夜"?"#0c1138":"#86577f");
  skyMat.uniforms.glow!.value.set(light);
  const surface=street&&valley?new T.Color("#505669").lerp(new T.Color(floor),natureRow?.progress??0):street?"#505669":floor;
  return {sky,sun,air,floor:typeof surface==="string"?surface:"#"+surface.getHexString(),night:s.style==="月夜",dusk:s.style==="晚霞"};
 },dispose(){scene.remove(root);skyMesh.geometry.dispose();skyMat.dispose();for(const m of batches){m.dispose();m.geometry.dispose();m.material.dispose()}}};
}
