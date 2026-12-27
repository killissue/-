import {storyStageSchema,evaluateStoryStage} from "../../shared/story-stage.ts";
import {storybookPersonaIds,storybookPersonas} from "../../shared/storybook-persona.ts";
import {facePreset,neutralFace} from "../../shared/skeletal-motion/facial-expression.ts";
import {compileAnimationStack} from "../../shared/motion-score.ts";
export const FPS=24,DURATION=10,FRAMES=240;
const cam=(time,position,target,fov,cut=false)=>({time,position,target,fov,ease:"smooth",...(cut?{cut:true}:{})});
const key=(time,position,rotation=[0,0,0],gesture="idle")=>({time,position,rotation,gesture});
const face=(time,values)=>({time,values,ease:"smooth"});
export const plan=compileAnimationStack({schema:"forma-animation-stack/v1",fps:FPS,width:1280,height:720,shots:[
{id:"lineup",label:"纸墨人物登场",start:0,frames:72,adapter:"story-stage"},
{id:"left-pair",label:"苔青与麦穗",start:72,frames:48,adapter:"story-stage"},
{id:"right-pair",label:"钟伯与小枣",start:120,frames:48,adapter:"story-stage"},
{id:"turnaround",label:"真实三维转面",start:168,frames:72,adapter:"story-stage"}
],events:[]});
export const env={floor_color:"#d9d3c4",background_color:"#cbd6ce",light_color:"#fff5df",light_intensity:1.1,fill_intensity:.38,light_position:[-4,7,4]};
const heights=[1.05,.95,.99,.87],xs=[-1.74,-.58,.58,1.74];
export function people(){
 return storybookPersonaIds.map((id,i)=>{
  const p=storybookPersonas[id],at=[xs[i],0,0],angle=[0,i===0?7:i===3?-7:0,0],scale=heights[i];
  return {id,name:p.name+" · "+p.label,kind:"actor",position:at,rotation:angle,scale:[scale,scale,scale],color:p.shirt,gesture:"idle",
   actor_look:{kind:"line-art",ink:"#4d3b34",stroke:.0052,surface:"storybook",character:"human",persona:id},
   keys:[key(1.55+i*.12,at,angle),key(1.6+i*.12,at,angle,i%2?"wave":"reach"),key(2.5+i*.11,at,angle,i%2?"wave":"reach"),key(2.53+i*.11,at,angle),
     key(3.08,at,angle,i<2?"wave":"idle"),key(4.75,at,angle),key(5.08,at,angle,i>=2?"wave":"idle"),key(6.82,at,angle)],
   face:{base:i===2?facePreset("relaxed",.25):facePreset("happy",.28),keys:[
     face(.8,{...facePreset("happy",.55),lookRight:i%2?.42:.1}),face(1.2,{...neutralFace(),blinkLeft:.8,blinkRight:.8}),face(1.36,facePreset("happy",.5)),face(3.4,facePreset(i===0?"happy":i===1?"surprised":"focused",.75)),
     face(4.6,facePreset("happy",.65)),face(5.65,facePreset(i===2?"focused":"happy",.75)),face(6.5,facePreset("happy",.8)),face(7.1,facePreset("relaxed",.4)),face(9.5,facePreset("happy",.55))]}};
 });
}
export function story(){return storyStageSchema.parse({title:"纸墨居民 · 原创人物系列",duration:DURATION,environment:env,
 camera:{position:[0,1.25,6.9],target:[0,1.02,0],fov:29,keys:[
 cam(2.95,[.24,1.27,6.75],[0,1.04,0],29),
 cam(3,[-1.28,1.75,3.55],[-1.32,1.48,0],27,true),
 cam(4.95,[-1.22,1.74,3.38],[-1.32,1.48,0],27),
 cam(5,[1.36,1.63,3.5],[1.32,1.44,0],27,true),
 cam(6.95,[1.30,1.66,3.42],[1.32,1.44,0],27),
 cam(7,[3.5,1.45,5.35],[0,1.02,0],29,true),
 cam(8,[5.2,1.57,2.7],[0,1.03,0],32),
 cam(9,[3.7,1.5,-4.4],[0,1.03,0],32),
 cam(10,[0,1.27,-6.85],[0,1.03,0],29)
 ]},objects:people()});}
export function isolated(id,angle,close=false){
 const actor=people().find(p=>p.id===id);actor.position=[0,0,0];actor.rotation=[0,0,0];actor.keys=[];actor.gesture="idle";actor.face={base:facePreset(close?"happy":"relaxed",.55),keys:[]};
 const a=angle*Math.PI/180,d=close?2.2:4.0,target=[0,close?1.75*actor.scale[0]:1.02*actor.scale[0],0];
 return storyStageSchema.parse({title:"纸墨居民 · "+actor.name,duration:1,environment:env,camera:{position:[Math.sin(a)*d,target[1]+.1,Math.cos(a)*d],target,fov:close?28:34,keys:[]},objects:[actor]});
}
