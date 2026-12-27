// Restored from the verified V1 fixture; original commit was not persisted.
import {storyStageSchema,evaluateStoryStage,type StoryStage} from "../story-stage.ts";
import {stageAnchors} from "../rendered-memory.ts";
import {compileAnimationStack,linkShots,type AnimationStack} from "../motion-score.ts";
export const FPS=24,WIDTH=960,HEIGHT=540;
export const INTRO=48,STAGE=96,OUTRO=48,DURATION=4;
export const RELEASE_FRAME=30,RELEASE=RELEASE_FRAME/FPS;
export function referenceStage():StoryStage{
 return storyStageSchema.parse({
 title:"信号 / 物理传递",duration:DURATION,
 environment:{floor_color:"#35424a",background_color:"#182831",light_color:"#fff0d2",light_intensity:2.8,fill_intensity:1.2,light_position:[-5,7,6]},
 camera:{position:[2.7,1.8,5.5],target:[-.35,.82,0],fov:38,keys:[
  {time:1.16,position:[2.15,1.75,5.1],target:[-.35,.82,0],ease:"smooth"},
  {time:2.3,position:[1.15,1.60,4.65],target:[-.35,.6,0],ease:"smooth"},
  {time:4,position:[.7,1.45,4.7],target:[-.35,.54,0],ease:"smooth"}]},
 objects:[
  {id:"actor",name:"actor",kind:"actor",position:[-.5,0,0],rotation:[0,0,0],scale:[1,1,1],color:"#65b8bf",gesture:"reach",keys:[]},
  {id:"pulse",name:"signal",kind:"sphere",position:[-.9,.9,.35],rotation:[0,0,0],scale:[.27,.27,.27],color:"#f6ae37",keys:[],
   physics:{mode:"dynamic",mass:1,restitution:.3,friction:.45},contact:{target_id:"actor",target_joint:"rightHand",start:0,end:RELEASE,anchor:[0,.5,0],target_anchor:[0,-.02,.13]}},
  {id:"column",name:"depth reference",kind:"box",position:[1.25,0,-.7],rotation:[0,0,0],scale:[.5,1.4,.5],color:"#637885",keys:[]},
  {id:"base",name:"floor marker",kind:"box",position:[1.25,0,-.7],rotation:[0,0,0],scale:[.85,.06,.85],color:"#ba8e49",keys:[]},
 ]});
}
export function referenceStack(){
 const stage=referenceStage();
 const sampled=Array.from({length:STAGE},(_,f)=>{
  const sample=evaluateStoryStage(stage,f/FPS);
  return {frame:f,ball:sample.objects.find(o=>o.id==="pulse")!.position,
   contact:sample.diagnostics.contacts.find(c=>c.object_id==="pulse")?.error??null,
   penetration:sample.diagnostics.penetrations.filter(p=>p.a==="pulse"||p.b==="pulse")};
 });
 const impact=sampled.find(row=>row.frame>RELEASE_FRAME&&row.ball[1]<=.001);
 if(!impact)throw Error("基准未观察到落地：不能捏造物理事件");
 function anchor(f:number){
  const found=stageAnchors(stage,f/FPS,WIDTH/HEIGHT).find(a=>a.id==="object:pulse");
  if(!found?.position)throw Error("交接物锚点不在取景范围");
  return {x:found.position[0],y:found.position[1],visibility:found.visibility};
 }
 const start=anchor(0),end=anchor(STAGE-1);
 const plan:AnimationStack={schema:"forma-animation-stack/v1",fps:FPS,width:WIDTH,height:HEIGHT,shots:[
  {id:"signal",label:"二维运动与形变",start:0,frames:INTRO,adapter:"forma-motion"},
  {id:"body",label:"实体、骨骼与物理",start:INTRO,frames:STAGE,adapter:"story-stage"},
  {id:"echo",label:"二维继承与粒子编排",start:INTRO+STAGE,frames:OUTRO,adapter:"forma-motion"},
 ],events:[
  {id:"signal",frame:18,kind:"authored",label:"信号触发",sound:"click",strength:.65},
  {id:"handoff-in",frame:INTRO,kind:"handoff",label:"二维信号进入空间",sound:"swish",strength:.35},
  {id:"grip",frame:INTRO,kind:"contact-start",label:"保持手部接触"},
  {id:"release",frame:INTRO+RELEASE_FRAME,kind:"contact-release",label:"解除接触",sound:"click",strength:.45},
  {id:"impact",frame:INTRO+impact.frame,kind:"physical-impact",label:"实际观察到初次落地",sound:"thud",strength:1},
  {id:"handoff-out",frame:INTRO+STAGE,kind:"handoff",label:"从三维投影回到二维",sound:"swish",strength:.35},
  {id:"echo",frame:INTRO+STAGE+18,kind:"authored",label:"扩散与归组",sound:"click",strength:.6},
 ]};
 const e=(x:number)=>{const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t)};
 const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
 const first=linkShots(INTRO,f=>({x:mix(.1875,start.x,e(f/(INTRO-1))),y:mix(.4722222222222222,start.y,e(f/(INTRO-1)))}),(_,origin)=>origin);
 const cut=INTRO+STAGE;
 const exit=linkShots(cut,()=>({x:end.x,y:end.y}),(elapsed,origin)=>{const u=e(elapsed/(OUTRO*.7));return{x:mix(origin.x,.5,u),y:mix(origin.y,.5-6/1080,u)};});
 return {stage,clock:compileAnimationStack(plan),sampled,anchors:{start,end},impactFrame:INTRO+impact.frame,graphicAnchor:(frame:number)=>frame<=INTRO?first(frame):exit(frame)};
}
