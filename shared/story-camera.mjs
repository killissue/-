// Pure camera sampling shared by the existing 3D rehearsal stage and authored
// renders. No subject transforms, render engine, or style dependencies.
/** @typedef {[number,number,number]} V3 */
/** @typedef {{position:V3,target:V3,fov?:number,width?:number}} CameraPose */
/** @typedef {CameraPose & {time:number,ease?:"linear"|"smooth"|"smoother",cut?:boolean}} CameraKey */
const lerp=(a,b,t)=>a+(b-a)*t;
/** @returns {V3} */
const vec=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const ease=(t,mode)=>mode==="smooth"?t*t*(3-2*t):mode==="smoother"?t*t*t*(t*(6*t-15)+10):t;
/** @param {CameraPose} base @param {readonly CameraKey[]} keys @param {number} requestedTime */
export function sampleStoryCamera(base,keys,requestedTime){
 const at=Math.max(0,Number.isFinite(requestedTime)?requestedTime:0);
 let left={time:0,position:base.position,target:base.target,fov:base.fov,width:base.width},right=left;
 for(const key of keys){
  const next={...key,fov:key.fov??left.fov,width:key.width??left.width};
  if(key.time>at){right=key.cut?left:next;break;}
  left=next;right=left;
 }
 const t=right.time>left.time?ease(Math.max(0,Math.min(1,(at-left.time)/(right.time-left.time))),right.ease):0;
 const target=vec(left.target,right.target,t);
 let position=vec(left.position,right.position,t);
 if(distance(position,target)<.001)position=/** @type {V3} */(target.map((v,i)=>v+left.position[i]-left.target[i]));
 const lens=(a,b)=>a===undefined?b:b===undefined?a:lerp(a,b,t);
 return {position,target,...(left.fov!==undefined||right.fov!==undefined?{fov:lens(left.fov,right.fov)}:{}),...(left.width!==undefined||right.width!==undefined?{width:lens(left.width,right.width)}:{})};
}
