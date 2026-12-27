import {storyStageSchema,evaluateStoryStage} from "../../../shared/story-stage.ts";
import {facePreset,neutralFace} from "../../../shared/skeletal-motion/facial-expression.ts";
import {compileStoryRouteClock} from "../../../shared/story-route-clock.ts";
import eventTrack from "../event-track.json" with {type:"json"};
import bindings from "../route-bindings.json" with {type:"json"};
export const routeClock=compileStoryRouteClock(eventTrack,bindings,"storybook");
export const FPS=eventTrack.fps,FRAMES=routeClock.shared.totalFrames,DURATION=FRAMES/FPS;
const p=(x,y,z)=>[x,y,z], rot=(y=0)=>[0,y,0],key=(time,position,rotation=rot(),gesture,scale)=>({time,position,rotation,...(gesture?{gesture}:{}),...(scale?{scale}:{})});
const cam=(time,position,target,fov,cut=false)=>({time,position,target,fov,ease:"smooth",...(cut?{cut:true}:{})});
const face=(time,preset,intensity=.7)=>({time,values:facePreset(preset,intensity),ease:"smooth"});
export const plan=routeClock.shared.clockFor("storybook");
const env={floor_color:"#334f47",background_color:"#1a3043",light_color:"#becfd9",light_intensity:.7,fill_intensity:.45,light_position:[-4,8,5]};
const stop=p(-.79,0,.05),jarPos=p(-.43,.666,.37),capPos=p(-.43,1.045,.37),capOpen=p(-.04,.681,.56);
const dims=p(.87,.87,.87);
const child={id:"child",name:"小枣 · 纸墨旅行者",kind:"actor",position:p(-3.05,0,.05),rotation:rot(65),scale:dims,color:"#b86f60",gesture:"idle",
actor_look:{kind:"line-art",ink:"#3e352e",stroke:.0052,surface:"storybook",character:"human",persona:"coral"},
keys:[key(.65,p(-3.05,0,.05),rot(65),"walk"),key(2.95,stop,rot(83),"idle"),key(3.5,stop,rot(76),"reach"),key(5.98,stop,rot(76),"idle"),key(7.72,stop,rot(83),"reach"),key(9.2,stop,rot(65),"idle"),key(10.45,stop,rot(66),"idle"),key(10.8,stop,rot(73),"walk"),key(14.95,p(3.65,0,.60),rot(72),"walk")],
face:{base:facePreset("relaxed",.45),keys:[face(.35,"surprised",.75),face(1.2,"happy",.52),face(3.4,"focused",.65),face(4.65,"happy",.75),face(5.4,"happy",.6),face(6.55,"sad",.75),face(7.2,"sad",.7),face(8.4,"focused",.55),face(9.8,"surprised",.65),face(10.45,"happy",.8),face(15,"happy",.7)]}};
const mainFly=[
[0,p(-1.18,1.46,.32),1.25],[.55,p(-1.08,1.53,.42),1.25],[1.15,p(-.86,1.41,.53),1.25],[1.9,p(-.59,1.36,.34),1.25],[2.55,p(-.32,1.42,.42),1.25],[3.42,p(-.37,1.37,.39),1.2],[3.95,p(-.49,1.29,.39),1.2],[4.35,p(-.43,1.13,.37),1.0],[4.8,p(-.43,.9,.37),.74],[5.55,p(-.41,.89,.37),.63],[6.35,p(-.45,.86,.35),.37],[7.05,p(-.43,.855,.38),.34],[8.08,p(-.43,.87,.37),.34],[8.65,p(-.43,.87,.37),.34],[9.12,p(-.18,1.48,.41),1.3],[9.72,p(.23,1.65,.38),1.4],[10.48,p(.38,1.52,.48),1.25],[11.2,p(.88,1.42,.52),1.15],[12.1,p(1.62,1.34,.52),1.15],[13,p(2.48,1.58,.63),1.25],[14,p(3.5,1.5,.48),1.25],[15,p(4.4,1.63,.64),1.25]];
const uniform=n=>[n,n,n];
function model(id,name,ref,position,scale=[1,1,1],keys=[]){return {id,name,kind:"model",model:ref,color:"#ffffff",position,rotation:rot(),scale,keys};}
export function story(ref){
 const objs=[model("meadow","月下草坪 · 原创低模景观",ref.meadow,p(0,0,0)),model("stump","树桩桌",ref.stump,p(-.13,0,.56),p(.82,.89,.82)),model("jar","透明玻璃罐 · 空心网格",ref.jar,jarPos,p(.8,.8,.8)),model("lid","可分离木塞",ref.lid,capPos,p(.8,.8,.8),[key(3.8,capPos),key(4.1,p(-.04,.99,.56)),key(4.48,p(-.42,1.26,.38)),key(4.85,capPos),key(8.0,capPos),key(8.36,p(-.42,1.30,.38)),key(8.72,p(-.06,1.13,.56)),key(9.14,capOpen)]),child,
 model("firefly","主萤火虫 · 体积光壳",ref.fly,mainFly[0][1],uniform(mainFly[0][2]),mainFly.slice(1).map(([t,pos,s])=>key(t,pos,rot(),undefined,uniform(s))))];
 for(let i=0;i<7;i++){
 const arrival=10.45+i*.28, x=1.2+i*.58,z=.25+(i%2?-.63:.6), y=.72+(i%3)*.32;
 const start=p(x+1.1,y+.4,z-1.4),middle=p(x+.5,y+.17,z),end=p(x+1.2,y+.24,z+.08);
 objs.push(model("fly-"+i,"林间萤火 "+(i+1),ref.fly,start,uniform(.05),[key(arrival,start,rot(),undefined,uniform(.05)),key(arrival+.45,middle,rot(),undefined,uniform(.8+i%3*.08)),key(13.2,p(x+.65,y+.1,z+.2)),key(15,end)]));
 }
 const authored=storyStageSchema.parse({title:"把光还给夜晚 · 三渲二",duration:DURATION,environment:env,objects:objs,camera:{position:p(-.4,2.05,7.7),target:p(-1.1,1.04,.35),fov:39,keys:[
cam(3.45,p(-.25,1.85,6.7),p(-.9,1.0,.33),38),
cam(3.5,p(1.6,1.65,3.65),p(-.46,.97,.35),31,true),cam(6.95,p(1.52,1.63,3.37),p(-.46,1.02,.36),29),
cam(7,p(1.25,1.72,3.2),p(-.38,1.04,.37),30,true),cam(10.45,p(1.5,1.86,3.9),p(-.1,1.14,.42),32),
cam(10.5,p(2.2,2.55,7.3),p(1.05,1,.4),42,true),cam(15,p(4.9,2.7,7.8),p(2.9,1.08,.4),41)
]}});
 const convert=k=>({...k,time:routeClock.globalFrame(k.time*FPS)/FPS});
 const stage={...authored,camera:{...authored.camera,keys:authored.camera.keys.map(convert)},objects:authored.objects.map(o=>({...o,keys:o.keys.map(convert),...(o.face?{face:{...o.face,keys:o.face.keys.map(convert)}}:{})}))};
 // Keep the native spatial trajectory, but the shared event lane determines
 // light size at its authored beat AND intermediate samples. No parallel solver.
 const fly=stage.objects.find(o=>o.id==="firefly");
 const events=["close-and-dim","release"];
 const eventFrames=events.flatMap(id=>{const a=routeClock.shared.eventFrame(id),b=routeClock.shared.eventEnd(id);return [a,...Array.from({length:Math.floor((b-a)/4)},(_,i)=>a+(i+1)*4),b]});
 const fset=[...new Set([...fly.keys.map(k=>k.time*FPS),...eventFrames])].sort((a,b)=>a-b);
 const sizeAt=f=>uniform(.34+.91*Number(routeClock.shared.at(Math.min(f,FRAMES-1)).state["fly-brightness"]));
 fly.scale=sizeAt(0);
 fly.keys=fset.map(f=>{const o=evaluateStoryStage(authored,routeClock.localFrame(f)/FPS).objects.find(x=>x.id==="firefly");return key(f/FPS,o.position,o.rotation,undefined,sizeAt(f));});
 return storyStageSchema.parse(stage);
}
