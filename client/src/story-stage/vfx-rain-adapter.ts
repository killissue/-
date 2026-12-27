// Thin Three.js presentation adapter. No new event clock, RNG or physics.
// Use with a scene/camera supplied by the caller; material and visibility are
// presentation choices. This V1 adapter is exercised by the baseline, not yet
// an automatic StoryStage editor track.
import * as THREE from "three";
import type {RainFrame} from "../../../shared/vfx/rain";
export function createRainLineLayer(capacity:number, color=0x8bd0e5){
 if(!Number.isInteger(capacity)||capacity<1||capacity>1200)throw Error("rain capacity invalid");
 const geometry=new THREE.BufferGeometry();
 const positions=new Float32Array(capacity*6);
 const attribute=new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage);
 geometry.setAttribute("position",attribute);
 geometry.setDrawRange(0,0);
 const material=new THREE.LineBasicMaterial({color,transparent:true,opacity:.83,depthWrite:false,depthTest:true});
 const object=new THREE.LineSegments(geometry,material);
 object.frustumCulled=false;
 function update(drops:RainFrame){
  if(drops.length>capacity)throw Error("rain layer capacity exceeded");
  for(let i=0;i<drops.length;i++){
   const {head,tail}=drops[i]!;
   positions.set([tail.x,tail.y,tail.z,head.x,head.y,head.z],i*6);
  }
  geometry.setDrawRange(0,drops.length*2);attribute.needsUpdate=true;
 }
 return {object,update,dispose(){geometry.dispose();material.dispose()}};
}
