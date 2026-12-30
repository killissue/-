// Optional Three.js-native surface improvements for the existing viewport.
// The scope is deliberately narrow: one horizontal ground receiver and rigid
// native MeshStandardMaterial props. No mutation of imported GLB materials,
// storybook actors, asset geometry, scene keys, or global Three shader chunks.
import * as T from "three";
import {Reflector} from "three/addons/objects/Reflector.js";
import type {EffectiveQuality} from "../../../shared/render-direction";

const vertex = /* glsl */`
 uniform mat4 textureMatrix;
 varying vec4 reflectedClip;
 varying vec3 worldPoint;
 void main() {
   reflectedClip = textureMatrix * vec4(position, 1.0);
   worldPoint = (modelMatrix * vec4(position, 1.0)).xyz;
   gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
 }
`;
const fragment = /* glsl */`
 uniform sampler2D tDiffuse;
 uniform float strength, ripple, clockSeconds;
 varying vec4 reflectedClip;
 varying vec3 worldPoint;
 void main() {
   vec3 eye = cameraPosition - worldPoint;
   float distanceToEye = max(length(eye), .001);
   vec2 p = worldPoint.xz;
   float a = sin(p.x * 3.4 + p.y * 1.1 - clockSeconds * 1.7);
   float b = sin(p.y * 7.3 - p.x * 1.6 + clockSeconds * 2.15);
   vec2 wobble = ripple * vec2(a + b * .35, b + a * .6) * .0035 / (1.0 + distanceToEye * .025);
   vec2 uv = reflectedClip.xy / max(reflectedClip.w, .0001) + wobble;
   float grazing = pow(1.0 - clamp(eye.y / distanceToEye, 0.0, 1.0), 2.0);
   vec3 reflected = texture2D(tDiffuse, clamp(uv, .001, .999)).rgb;
   gl_FragColor = vec4(reflected, strength * (.22 + .78 * grazing));
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
 }
`;

/** Existing floor remains the opaque shadow/contact receiver; a single
 * transparent planar mirror overlay adds reflection without changing its
 * color or geometry. Reflector supplies mirrored camera and oblique clip. */
export function createGroundReflection(scene:T.Scene,helpers:readonly T.Object3D[]){
 const geometry=new T.PlaneGeometry(260,260);
 const mirror=new Reflector(geometry,{textureWidth:1,textureHeight:1,multisample:0,clipBias:.003,
  shader:{name:"FormaGroundReflection",uniforms:{
   tDiffuse:{value:null},color:{value:new T.Color()},textureMatrix:{value:new T.Matrix4()},
   strength:{value:0},ripple:{value:0},clockSeconds:{value:0}
  },vertexShader:vertex,fragmentShader:fragment}});
 const material=mirror.material as T.ShaderMaterial;
 material.transparent=true;material.depthWrite=false;
 // A tiny polygon offset avoids competing with the unchanged y=0 floor.
 material.polygonOffset=true;material.polygonOffsetFactor=-1;material.polygonOffsetUnits=-1;
 mirror.rotation.x=-Math.PI/2;mirror.position.y=.001;mirror.renderOrder=-1;
 mirror.name="forma-ground-reflection";
 mirror.castShadow=false;mirror.receiveShadow=false;
 const before=mirror.onBeforeRender;
 mirror.onBeforeRender=function(renderer,root,camera,geo,mat,group){
  const hidden=helpers.map(o=>[o,o.visible] as const);
  // Reflection pass must never reproduce editor handles, grid or selection.
  try{for(const [o] of hidden)o.visible=false;before.call(this,renderer,root,camera,geo,mat,group);}
  finally{for(const [o,visible] of hidden)o.visible=visible;}
 };
 scene.add(mirror);
 let w=1,h=1;
 return {
  configure(width:number,height:number,quality:EffectiveQuality,amount:number,wave:number,seconds:number,enabled:boolean){
   mirror.visible=enabled&&amount>0;
   if(!mirror.visible)return;
   const density=quality==="draft"?.25:quality==="balanced"?.375:.5;
   const scale=Math.min(density,1024/Math.max(width,height));
   const nw=Math.max(1,Math.round(width*scale)),nh=Math.max(1,Math.round(height*scale));
   if(w!==nw||h!==nh){w=nw;h=nh;mirror.getRenderTarget().setSize(w,h);}
   material.uniforms.strength!.value=amount;material.uniforms.ripple!.value=wave;
   material.uniforms.clockSeconds!.value=seconds;
  },
  dispose(){scene.remove(mirror);mirror.dispose();geometry.dispose();}
 };
}

const noise = /* glsl */`
 varying vec3 formaSurfacePoint;
 uniform float formaGrainAmount;
 float formaCell(vec3 p){
   p=fract(p*vec3(.1031,.11369,.13787));p+=dot(p,p.yxz+19.19);
   return fract((p.x+p.y)*p.z);
 }
 float formaNoise(vec3 p){
   vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
   return mix(mix(mix(formaCell(i),formaCell(i+vec3(1,0,0)),f.x),
                  mix(formaCell(i+vec3(0,1,0)),formaCell(i+vec3(1,1,0)),f.x),f.y),
              mix(mix(formaCell(i+vec3(0,0,1)),formaCell(i+vec3(1,0,1)),f.x),
                  mix(formaCell(i+vec3(0,1,1)),formaCell(i+vec3(1,1,1)),f.x),f.y),f.z);
 }
`;
const grainFragment = /* glsl */`
 #include <color_fragment>
 vec3 p = formaSurfacePoint;
 float pixelFootprint = max(length(dFdx(p)),length(dFdy(p)));
 float fineWeight = 1.0-smoothstep(.025,.15,pixelFootprint);
 float coarseWeight = 1.0-smoothstep(.10,.60,pixelFootprint);
 float coarse = (formaNoise(p*1.9)-.5)*coarseWeight;
 float fine = (formaNoise(p*13.0)-.5)*fineWeight;
 diffuseColor.rgb *= 1.0 + formaGrainAmount*(.48*coarse+.25*fine);
`;

/** Receiver-plane correction borrowed conceptually from Ashen, not its
 * slope/caster texture pipeline. The native PCF kernel and shadow depth
 * texture remain Three.js-owned; only per-tap comparison depth is adjusted.
 * The derivative is evaluated before the frustum branch and bounded at
 * grazing angles. Pinning the replacement to the exact r182 chunk avoids
 * silently applying a broken shader on future Three upgrades. */
export function slopeCorrectedShadowChunk(source=T.ShaderChunk.shadowmap_pars_fragment){
 const marker="shadowCoord.z += shadowBias;";
 const first=source.indexOf(marker);
 if(first<0)throw Error("Three.js PCF shadow contract changed");
 const derivative=/* glsl */`
   vec3 formaReceiverPlane = cross(dFdx(shadowCoord.xyz),dFdy(shadowCoord.xyz));
   vec2 formaReceiverGradient = vec2(0.0);
   if(abs(formaReceiverPlane.z)>1e-5*length(formaReceiverPlane))
     formaReceiverGradient = -formaReceiverPlane.xy / formaReceiverPlane.z;
 `;
 let result=source.slice(0,first+marker.length)+derivative+source.slice(first+marker.length);
 let changed=0;
 result=result.replace(/vec3\( shadowCoord\.xy \+ (vogelDiskSample\( [0-4], 5, phi \) \* radius), shadowCoord\.z \)/g,
  (_whole,offset:string)=>{changed++;return `vec3( shadowCoord.xy + ${offset}, shadowCoord.z + clamp(dot(formaReceiverGradient, ${offset}), -.0015, .0015) )`;});
 if(changed!==5)throw Error("Three.js PCF sample contract changed");
 return result;
}

type MaterialState={original:T.Material["onBeforeCompile"];cache:T.Material["customProgramCacheKey"];grain:{value:number};key:string};
const surfaces=new WeakMap<T.MeshStandardMaterial,MaterialState>();
/** Keep original shaders and program cache keys byte-for-byte on old
 * scenes; only opt-in rigid standard materials are patched. */
export function configureNativeSurface(material:T.MeshStandardMaterial,grain:number,slope:boolean){
 const key=(grain>0?"g":"")+(slope?"s":"");
 const previous=surfaces.get(material);
 if(previous?.key===key){previous.grain.value=grain;return;}
 if(!key){
  if(previous){material.onBeforeCompile=previous.original;material.customProgramCacheKey=previous.cache;material.needsUpdate=true;surfaces.delete(material);}
  return;
 }
 const state:MaterialState={original:previous?.original??material.onBeforeCompile,cache:previous?.cache??material.customProgramCacheKey,grain:{value:grain},key};
 surfaces.set(material,state);
 material.onBeforeCompile=function(shader,renderer){
  state.original.call(this,shader,renderer);
  if(key.includes("g")){
   shader.uniforms.formaGrainAmount=state.grain;
   shader.vertexShader="varying vec3 formaSurfacePoint;\n"+shader.vertexShader.replace("#include <project_vertex>",
    "#include <project_vertex>\nformaSurfacePoint=(modelMatrix*vec4(transformed,1.0)).xyz;");
   shader.fragmentShader=noise+shader.fragmentShader.replace("#include <color_fragment>",grainFragment);
  }
  if(key.includes("s"))shader.fragmentShader=shader.fragmentShader.replace("#include <shadowmap_pars_fragment>",slopeCorrectedShadowChunk());
 };
 material.customProgramCacheKey=function(){return state.cache.call(this)+"|forma-native-surface-v1:"+key;};
 material.needsUpdate=true;
}
