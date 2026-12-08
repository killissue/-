// Pure, deterministic pose sampler. Select intent explicitly, never infer by matching the sentence.
export const channels=['weight','gaze','nod','rightLift','leftLift','guard','lean','reach'];
export const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
const mix=(a,b,u)=>a.map((x,i)=>x+(b[i]-x)*u);
export function indexLibrary(data){
 if(data.format!=='director.body-language/v1'||!Array.isArray(data.gestures)||!Array.isArray(data.pairs))throw new TypeError('invalid library');
 const map=new Map;
 for(const g of data.gestures){
  if(typeof g.id!=='string'||map.has(g.id)||![g.prep,g.exit].every(t=>Number.isFinite(t)&&t>0)||!['before','accent','after'].every(k=>g[k]?.length===channels.length&&g[k].every(v=>Number.isFinite(v)&&Math.abs(v)<=1)))throw new TypeError('invalid gesture '+g.id);
  map.set(g.id,g);
 }
 for(const p of data.pairs)if(p.versions?.length!==2||!p.versions.every(id=>map.has(id))||!Number.isFinite(p.at))throw new TypeError('invalid pair');
 return map;
}
export function sample(gesture,t,{anchorSec=1.5,intensity=1,tempo=1,returnNeutral=true,mirror=false}={}){
 if(!gesture||![t,anchorSec,intensity,tempo].every(Number.isFinite)||tempo<=0||intensity<0||intensity>1.3)throw new RangeError('sample: invalid cue');
 const x=(t-anchorSec)*tempo, z=channels.map(()=>0), {prep,exit,before,accent,after}=gesture;
 let p;
 const recover=exit+.76;
 if(x<=-prep) p=z;
 else if(x<-.11) p=mix(z,before,smooth((x+prep)/Math.max(.001,prep-.11)));
 else if(x<0) p=mix(before,accent,smooth((x+.11)/.11));
 else if(x<exit) p=mix(accent,after,smooth(x/exit));
 else p=returnNeutral?mix(after,z,smooth((x-exit)/(recover-exit))):after;
 return {...Object.fromEntries(channels.map((k,i)=>[k,p[i]*intensity])),facing:mirror?-1:1};
}
