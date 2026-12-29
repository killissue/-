import * as T from "three";
import {EffectComposer} from "three/addons/postprocessing/EffectComposer.js";
import {RenderPass} from "three/addons/postprocessing/RenderPass.js";
import {ShaderPass} from "three/addons/postprocessing/ShaderPass.js";
import {UnrealBloomPass} from "three/addons/postprocessing/UnrealBloomPass.js";
import {OutputPass} from "three/addons/postprocessing/OutputPass.js";
import type {RenderDirection} from "../../../shared/render-direction";

/** Same linear-color path for the editor and final raster capture. Bypass it
 * for legacy stages and diagnostic passes, not via CSS filters. */
export function createRenderLook(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.Camera){
 const composer=new EffectComposer(renderer);
 const scenePass=new RenderPass(scene,camera);
 const bloom=new UnrealBloomPass(new T.Vector2(1,1),0,.35,.78);
 const grade=new ShaderPass({
  uniforms:{tDiffuse:{value:null},saturation:{value:1},contrast:{value:1},warmth:{value:0},vignette:{value:0}},
  vertexShader:"varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader:`varying vec2 vUv; uniform sampler2D tDiffuse; uniform float saturation,contrast,warmth,vignette;
    void main(){vec4 c=texture2D(tDiffuse,vUv);vec3 rgb=max(c.rgb,vec3(0.));
      float lum=dot(rgb,vec3(.2126,.7152,.0722)); rgb=mix(vec3(lum),rgb,saturation);
      rgb=max(vec3(0.),(rgb-.18)*contrast+.18);
      rgb*=vec3(1.+warmth*.65,1.+warmth*.10,1.-warmth*.65);
      float edge=smoothstep(.20,.79,length((vUv-.5)*vec2(1.05,.85)));
      gl_FragColor=vec4(rgb*(1.-vignette*edge),c.a);
    }`
 });
 const output=new OutputPass();
 composer.addPass(scenePass);composer.addPass(bloom);composer.addPass(grade);composer.addPass(output);
 let w=0,h=0,ratio=0;
 return {
  setSize(width:number,height:number,pixelRatio:number){
   if(ratio!==pixelRatio){ratio=pixelRatio;composer.setPixelRatio(ratio);}
   if(w!==width||h!==height){w=width;h=height;composer.setSize(w,h);}
  },
  draw(cam:T.Camera,d:RenderDirection){
   scenePass.camera=cam;bloom.enabled=d.bloom>0.001;bloom.strength=d.bloom;bloom.radius=.32;
   grade.uniforms.saturation!.value=d.saturation;grade.uniforms.contrast!.value=d.contrast;grade.uniforms.warmth!.value=d.warmth;
   grade.uniforms.vignette!.value=d.vignette;composer.render();
  },
  dispose(){bloom.dispose();grade.dispose();output.dispose();composer.dispose();}
 };
}
