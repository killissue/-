import type {Spring,StoryStage} from "./story-stage";
// Normalized cue times within the active interval. Easing belongs to the left key.
export function fieldProgress(s:Spring,t:number){
 const keys=s.progress;
 if(!keys?.length)return t;
 const i=keys.findIndex(k=>k.at>t);
 if(i<0)return keys[keys.length-1]!.value;
 if(!i)return keys[0]!.value;
 const a=keys[i-1]!,b=keys[i]!;
 const v=(t-a.at)/(b.at-a.at);
 const k=a.ease==="hold"?0:a.ease==="smooth"?v*v*(3-2*v):v;
 return a.value+(b.value-a.value)*k;
}
export function spatialField(s:Spring,time:number,duration:number){
 const x=5+Math.abs(s.x),z=5+Math.abs(s.z);
 const far=s.mode==="横扫"?10:s.mode==="方形"?Math.max(x,z):Math.hypot(x,z);
 const u=Math.max(0,Math.min(1,(time/duration-s.start)/(s.end-s.start)));
 const progress=fieldProgress(s,u);
 const front=(s.reverse?1-progress:progress)*(far+s.width+.35+1.2*s.noise)-.6*s.noise;
 function sample(x:number,z:number,delay=0){
  if(s.mode==="关"||Math.max(Math.abs(x),Math.abs(z))>5)return 1;
  const dx=Math.abs(x-s.x),dz=Math.abs(z-s.z);
  const d=s.mode==="横扫"?x+5:s.mode==="方形"?Math.max(dx,dz):Math.hypot(dx,dz);
  const noise=s.noise*(.36*Math.sin(x*2.8+z*1.9)+.24*Math.sin(z*6-x*2));
  const t=Math.max(0,Math.min(1,(front-d-noise-delay)/s.width));
  return t*t*(3-2*t);
 }
 return {front,sample,progress:s.reverse?1-progress:progress};
}
export const fieldGLSL=`
 vec2 q=abs(pos-origin);
 float dist=shape>1.5?pos.x+5.:(shape>.5?max(q.x,q.y):length(q));
 float phase=pos.x*2.8+pos.y*1.9;
 dist+=wobble*(.36*sin(phase)+.24*sin(pos.y*6.-pos.x*2.));
 float age=front-dist;
 float p=smoothstep(0.,softness,age);
 float g=smoothstep(.35,softness+.35,age);`;

// Track options inherit the scene at sampling time, so editing the master stays reversible.
export function sampleTracks(stage:StoryStage,time:number){
 const base=stage.spring;
 const main=base&&base.mode!=="关"?spatialField(base,time,stage.duration):null;
 const tracks=(stage.field_tracks??[]).map(track=>{
  const settings=base?{...base,...track.options}:null;
  const field=settings&&main&&settings.mode!=="关"?spatialField(settings,time,stage.duration):null;
  const progress=field?(track.exit?1-field.progress:field.progress):0;
  return {track,settings,field,progress};
 });
 function amount(o:StoryStage["objects"][number]){
  if(!main||!o.field_response||o.field_response==="不参与")return 1;
  const [x,,z]=o.position;
  if(Math.max(Math.abs(x),Math.abs(z))>5)return 1;
  const row=tracks.find(t=>t.track.id===o.field_track);
  if(row&&!row.field)return 1;
  const a=(row?.field??main).sample(x,z,o.field_delay);
  return row?.track.exit?1-a:a;
 }
 return {main,tracks,amount};
}
