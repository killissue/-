// Opt-in enhancement of existing cartoon-3D reference, not another renderer.
export function createNarrativeLook(T,scene,{sky='#526e9c',ground='#655d76',key='#ffe2bd',fill='#a9caff',density=.035,shadowSpan=5,keyIntensity=3.2}={}){
 if(!Number.isFinite(density)||density<0||density>.3||!(shadowSpan>0&&shadowSpan<=50))throw RangeError('look parameters');
 scene.background=new T.Color(sky);
 scene.fog=new T.FogExp2(sky,density); // distance extinction approximates air; not scattering/shadowed volumetric beams
 const hemisphere=new T.HemisphereLight(fill,ground,1.65);
 const sun=new T.DirectionalLight(key,keyIntensity);
 sun.position.set(-3,6,4);sun.castShadow=true;
 sun.shadow.mapSize.set(2048,2048);
 Object.assign(sun.shadow.camera,{left:-shadowSpan,right:shadowSpan,top:shadowSpan,bottom:-shadowSpan,near:.1,far:30});
 sun.shadow.normalBias=.018;sun.shadow.bias=-.0001;sun.shadow.radius=3;
 const rim=new T.DirectionalLight('#b8cfff',1.35);rim.position.set(4,3,-5);
 scene.add(hemisphere,sun,rim,sun.target);
 return {hemisphere,sun,rim,material({color='#fff4db',roughness=.55,metalness=0,...rest}={}){
   if(![roughness,metalness].every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw RangeError('PBR parameters');
   return new T.MeshStandardMaterial({color,roughness,metalness,...rest});
 },shadows(object){object.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});return object;},
 dispose(){sun.shadow.dispose();scene.remove(hemisphere,sun,rim,sun.target);}};
}
// Analytic comparison for a lever. Same force, different moment arm; load lifts
// only above load moment. No rigid-body or material-break solver is implied.
export function leverMoment({force,arm,load,loadArm}){
 if(![force,arm,load,loadArm].every(v=>Number.isFinite(v)&&v>=0))throw RangeError('lever inputs');
 return {drive:force*arm,resistance:load*loadArm,margin:force*arm-load*loadArm,lifts:force*arm>load*loadArm};
}

// Independent scene background: no object, rig or camera motion required.
export function createScenicSky(T,{canvasFactory=()=>document.createElement('canvas'),palette=[[0,'#537fa8'],[.30,'#9bc9e0'],[.59,'#f9e0b7'],[1,'#a1b6a8']],clouds=[[86,84,95,34,.70],[330,148,114,31,.65],[208,220,88,23,.53]]}={}){
const skyCanvas=canvasFactory();skyCanvas.width=432;skyCanvas.height=768;
const ctx=skyCanvas.getContext('2d'),grad=ctx.createLinearGradient(0,0,0,768);
for(const [pos,color] of palette)grad.addColorStop(pos,color);
ctx.fillStyle=grad;ctx.fillRect(0,0,432,768);
function cloud(x,y,w,h,alpha){
 ctx.save();ctx.translate(x,y);ctx.scale(w,h);ctx.globalAlpha=alpha;
 for(const [a,b,r] of [[-.50,.13,.50],[-.18,-.05,.65],[.22,-.27,.68],[.58,.10,.49]]){
  const g=ctx.createRadialGradient(a,b,0,a,b,r);g.addColorStop(0,'#fff9e8');g.addColorStop(.48,'#fff9e8');g.addColorStop(1,'#fff9e800');
  ctx.fillStyle=g;ctx.fillRect(a-r,b-r,2*r,2*r);
 }ctx.restore();
}
for(const data of clouds)cloud(...data);
const skyTex=new T.CanvasTexture(skyCanvas);skyTex.colorSpace=T.SRGBColorSpace;return skyTex;
}

// Same local procedural textures for any scene using these broad materials.
export function applySurfaceDetail(T,material,kind,{canvasFactory=()=>document.createElement('canvas')}={}){
 if(!['wood','stone','steel','turf','soil'].includes(kind))throw RangeError('material kind');
 const s=v=>v*v*(3-2*v);
 const c=canvasFactory();c.width=512;c.height=256;
 const x=c.getContext('2d'),img=x.createImageData(512,256);
 const b=canvasFactory();b.width=512;b.height=256;const bx=b.getContext('2d'),bump=bx.createImageData(512,256);
 const hash=(i,j)=>{const z=Math.sin(i*113.19+j*37.39)*43758.5;return z-Math.floor(z);};
 const f=(i,j,scale)=>{i/=scale;j/=scale;const a=Math.floor(i),b=Math.floor(j),u=s(i-a),v=s(j-b);return (hash(a,b)*(1-u)+hash(a+1,b)*u)*(1-v)+(hash(a,b+1)*(1-u)+hash(a+1,b+1)*u)*v;};
 for(let j=0;j<256;j++)for(let i=0;i<512;i++){
  const k=4*(j*512+i),n=hash(i,j),coarse=f(i,j,19),fine=f(i,j,4);
  let h,v,r,g,bl;
  if(kind==='wood'){
    const line=Math.sin(j*.29+4*f(i*.25,j,36)+Math.sin(i*.022)*1.5);
    h=.5+.29*line+.12*f(i*.15,j,2)+.045*n;
    v=180+66*h;[r,g,bl]=[v, v*.91, v*.76];
  }else if(kind==='stone'){
    h=.2+.34*coarse+.26*fine+.20*n;v=115+130*h;[r,g,bl]=[v,v*.96,v*.90];
  }else if(kind==='steel'){
    h=.62+.17*Math.sin(j*2.6)+.12*f(i*.03,j,3)+.05*n;v=215+40*h;[r,g,bl]=[v,v,v];
  }else if(kind==='turf'){
    h=.30+.25*coarse+.25*fine+.20*n;v=122+130*h;[r,g,bl]=[v*.85,v,v*.77];
  }else{
    const strata=Math.sin(j*.065+3*f(i,j,80));h=.24+.27*coarse+.24*fine+.18*n+.07*strata;
    v=105+145*h;[r,g,bl]=[v,v*.86,v*.70];
  }
  img.data.set([r,g,bl,255],k);bump.data.set([255*h,255*h,255*h,255],k);
 }
 x.putImageData(img,0,0);bx.putImageData(bump,0,0);
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;
 const bumpTex=new T.CanvasTexture(b);bumpTex.anisotropy=8;
 material.map=tex;material.bumpMap=bumpTex;material.bumpScale=kind==='steel'?.007:kind==='wood'?.022:kind==='stone'?.065:.035;
 material.roughnessMap=bumpTex;material.needsUpdate=true;
}

// Profiles only touch rendering state. They never own transforms, joint poses,
// contact anchors, geometry, dynamics or project timing. Missing role settings
// restore the author's baseline instead of inheriting a previous profile.
export function createVisualProfileController(T,{scene,look,materials,figures=[],baseFigureStyle='lit'}){
 const baseline=Object.fromEntries(Object.entries(materials).map(([role,m])=>[role,{
  color:m.color.clone(),roughness:m.roughness,metalness:m.metalness,map:m.map,bumpMap:m.bumpMap,roughnessMap:m.roughnessMap,
 }]));
 const lights=[look.sun,look.hemisphere,look.rim];
 const baseLights=lights.map(l=>({color:l.color.clone(),intensity:l.intensity}));
 const background=scene.background,environmentIntensity=scene.environmentIntensity;
 function apply(profile={}){
  for(const [role,m] of Object.entries(materials)){
   const b=baseline[role],v=profile.materials?.[role]??{};
   m.color.copy(b.color);if(v.color!==undefined)m.color.set(v.color);
   m.roughness=v.roughness??b.roughness;m.metalness=v.metalness??b.metalness;
   if(![m.roughness,m.metalness].every(a=>Number.isFinite(a)&&a>=0&&a<=1))throw RangeError('visual parameters');
   const texture=v.texture??profile.texture??true;
   m.map=texture?b.map:null;m.bumpMap=texture?b.bumpMap:null;m.roughnessMap=texture?b.roughnessMap:null;m.needsUpdate=true;
  }
  for(const [i,l] of lights.entries()){
   const v=profile.lights?.[['key','fill','rim'][i]]??{},b=baseLights[i];
   l.color.copy(b.color);if(v.color!==undefined)l.color.set(v.color);
   l.intensity=v.intensity??b.intensity;
  }
  scene.background=profile.background===undefined?background:new T.Color(profile.background);
  scene.environmentIntensity=profile.environmentIntensity??environmentIntensity;
  for(const figure of figures)figure.setStyle(profile.figureStyle??baseFigureStyle);
 }
 return {apply,reset:()=>apply()};
}
