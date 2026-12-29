// Opt-in rendering direction and sampling. Saved stages depend only on the independent schema.
import type {StoryStage} from "./story-stage";
import {sampleTracks} from "./spatial-field.ts";
import type {RenderDirection} from "./render-direction-schema.ts";
export * from "./render-direction-schema.ts";

export const renderPresets={
 "自然柔光":{exposure:1.12,saturation:1.04,contrast:1.07,warmth:.035,bloom:.15,mist:.30,rim:.32,detail:.82,vignette:.09},
 "暖色晚霞":{exposure:1.05,saturation:1.13,contrast:1.12,warmth:.13,bloom:.26,mist:.28,rim:.55,detail:.85,vignette:.13},
 "冷调月夜":{exposure:1.02,saturation:.82,contrast:1.13,warmth:-.12,bloom:.31,mist:.38,rim:.6,detail:.8,vignette:.18}
} satisfies Record<string,Partial<RenderDirection>>;

export type EffectiveQuality="draft"|"balanced"|"final";
export const qualityBudget={
 draft:{pixelRatio:.72,density:.34,shadowSize:0,post:false},
 balanced:{pixelRatio:1,density:.68,shadowSize:1024,post:true},
 final:{pixelRatio:1.25,density:1,shadowSize:2048,post:true}
} as const;
/** Auto is only a preview budget. Consecutive display-frame intervals count,
 * not time between manual UI operations. Hysteresis prevents thrashing. */
export function adaptiveQuality(){
 let level:EffectiveQuality="balanced",slow=0,fast=0;
 const levels:EffectiveQuality[]=["draft","balanced","final"];
 return {get level(){return level},reset(){level="balanced";slow=fast=0},
  observe(ms:number){
   if(!Number.isFinite(ms)||ms<=0||ms>250){slow=fast=0;return level}
   if(ms>48){slow++;fast=0}else if(ms<19){fast++;slow=0}else{slow=Math.max(0,slow-1);fast=0}
   if(slow>=8){level=levels[Math.max(0,levels.indexOf(level)-1)]!;slow=fast=0}
   if(fast>=40){level=levels[Math.min(2,levels.indexOf(level)+1)]!;slow=fast=0}
   return level;
  }};
}
export function effectiveQuality(d:RenderDirection,auto:EffectiveQuality,exporting=false):EffectiveQuality{
 return exporting?"final":d.quality==="auto"?auto:d.quality;
}
export function environmentSoundSamples(stage:StoryStage,sec:number){
 // Exactly the same spatial-field sample used by the visual tracks.
 const {main,tracks}=sampleTracks(stage,sec);
 return (stage.environment_audio??[]).map(l=>{
  const p=l.link==="constant"?1:l.link==="master"?main?.progress??0:tracks.find(t=>t.track.id===l.track_id)?.progress??0;
  const gain=l.gain*(l.invert?1-p:p);
  return {id:l.id,gain:Math.max(0,Math.min(l.gain,gain)),source_seconds:Math.max(0,sec+l.offset)};
 });
}
