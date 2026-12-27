// 3D authoring adapter from the SAME event track; no changed story or second solver.
import {storyStageSchema,evaluateStoryStage} from "../../../shared/story-stage.ts";
import {compileStoryEventTrack} from "../../../shared/story-event-track.ts";
import {weightDistance,beamAngle,gateBottom,LEVER} from "../mechanism.ts";
import source from "../event-track.json" with {type:"json"};
export const compiled=compileStoryEventTrack(source),FPS=source.fps,FRAMES=compiled.totalFrames,DURATION=FRAMES/FPS;
const floor=.205,py=2.96+floor,rz=a=>[0,0,a*180/Math.PI],s1=[1,1,1],zero=[0,0,0],p=(x,y,z)=>[x,y,z];
const state=f=>compiled.at(Math.min(FRAMES-1,Math.max(0,f))).state;
const ev=id=>compiled.eventFrame(id),end=id=>compiled.eventEnd(id);
const orderedFrames=(items)=>[...new Set(items.map(f=>Math.max(0,Math.min(FRAMES-1,f))))].sort((a,b)=>a-b);
const span=(from,to,step)=>[...Array.from({length:Math.floor((to-from)/step)+1},(_,i)=>from+i*step),to];
const times=(...ids)=>orderedFrames([0,...ids.flatMap(id=>span(ev(id),end(id),8)),FRAMES-1]);
const angle=f=>beamAngle(Number(state(f)["gate-open"])),w=f=>Number(state(f)["weight-pos"]);
const root=f=>p(Number(state(f)["robot-x"])*12.8-6.4,floor,.82);
const gateY=f=>floor+(LEVER.ground-gateBottom(Number(state(f)["gate-open"])))/100;
const armAngle=f=>(w(f)-100/330)*13;
const crankPos=p(-1.82,floor+.70,1.19);
const remote=f=>p(crankPos[0]+.23*Math.cos(armAngle(f)),crankPos[1]+.23*Math.sin(armAngle(f)),crankPos[2]+.16);
const blend=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t),cl=u=>Math.max(0,Math.min(1,u)),smooth=u=>{u=cl(u);return u*u*(3-2*u)};
const local=(f)=>{const r=root(f),s=state(f),a=s.action;return p(r[0]+(a==="walk"?.29+.04*Math.sin(f*.35):.29),r[1]+.48,r[2]+.16)};
function handPos(f){
 const r=root(f),s=state(f),a=s.action;
 if(a==="push"){const q=smooth((f-ev("push"))/9);return blend(local(f),p(1.78,floor+.70,.83),q)}
 if(a==="crank"){const start=f<ev("second-crank")?ev("first-crank"):ev("second-crank");return blend(local(f),remote(f),smooth((f-start)/8))}
 if(a==="insert"){return blend(local(f),p(4.25,floor+.42,.92),smooth((f-ev("insert"))/26))}
 return local(f);
}
function headRot(f){let a=state(f).action;let y=f<ev("walk-to-crank")?16: f<ev("cross")?20:-16;return [a==="look"?-10:a==="push"?8:0,y,a==="sit"?-14:0]}
function batteryPos(f){
 let r=root(f);let carried=p(r[0]-.29,r[1]+.47,r[2]+.15);
 if(f>=ev("power"))return p(4.25,floor+.44,.92);
 if(f>=ev("insert"))return blend(carried,p(4.25,floor+.44,.92),smooth((f-ev("insert"))/(ev("power")-ev("insert"))));
 return carried;
}
function key(f,position,rotation=zero,scale=s1){return {time:f/FPS,position,rotation,scale}}
const model=(refs,id,name,asset,base,rotation=zero,scale=s1,keys=[])=>({id,name,kind:"model",model:refs[asset],color:"#ffffff",position:base,rotation,scale,keys});
const cam=(time,position,target,fov,cut=false)=>({time,position,target,fov,ease:"smooth",...(cut?{cut:true}:{})});
export function makeStage(refs){
 const objs=[];
 const add=(id,name,asset,base,rot=zero,scale=s1,keys=[])=>objs.push(model(refs,id,name,asset,base,rot,scale,keys));
 const moveFrames=times("approach","push","recoil","walk-to-crank","cross");
 let actionFrames=orderedFrames([...moveFrames,...["look","push","recoil","inspect","first-crank","first-fail","second-crank","latch","cross","insert","power","sit"].flatMap(id=>[ev(id)-1,ev(id),ev(id)+8])]);
 if(actionFrames.length>64){const must=new Set([0,FRAMES-1,...source.events.flatMap(e=>[e.frame,Math.min(FRAMES-1,e.frame-1)])]);while(actionFrames.length>64){const i=actionFrames.findIndex((f,i)=>i>0&&i<actionFrames.length-1&&!must.has(f));if(i<0)throw Error("Too many facial keys");actionFrames.splice(i,1)}}
 const weightFrames=times("first-crank","second-crank","lift"),liftFrames=times("lift");
 // Pose sampler is existing stage; sparse keys are deterministic approximations of authored curves.
 const keysAt=(frames,fn)=>frames.filter(f=>f!==0).map(f=>fn(f));
 add("set","玩具工房底座","platform",zero);
 add("wall","薄荷色温室的窗墙","wall",p(0,floor,0));
 add("decor","桌面小绿植","decoration",p(0,floor,0));
 add("pivot","固定支点与底座","support",p(0,floor,0));
 add("lever","可编辑横梁","beam",p(0,py,0),rz(-angle(0)),s1,keysAt(liftFrames,f=>key(f,p(0,py,0),rz(-angle(f)))));
 const wp=f=>{let a=angle(f),d=weightDistance(w(f))/100;return p(-d*Math.cos(a)+.18*Math.sin(a),py+d*Math.sin(a)+.18*Math.cos(a),0)};
 add("weight","唯一黄金配重（同一模型）","weight",wp(0),rz(-angle(0)),s1,keysAt(weightFrames,f=>key(f,wp(f),rz(-angle(f)))));
 add("doorframe","立体闸门导轨","gateFrame",p(2.03,floor,0));
 const gp=f=>p(2.03,gateY(f),.75);
 add("gate","橙色闸门","gate",gp(0),zero,s1,keysAt(liftFrames,f=>key(f,gp(f))));
 const line=model(refs,"chain","闸门拉杆·原生端点连接","link",zero);
 line.span={from_id:"lever",to_id:"gate",from_anchor:[2.05,0,0],to_anchor:[0,1.55,-.38]};objs.push(line);
 const lp=f=>p(.27,py+.27-(state(f).latched==="yes"?0:.32),.38);
 add("latch","横梁锁扣","latch",lp(0),zero,s1,keysAt(orderedFrames([ev("latch")-1,ev("latch"),FRAMES-1]),f=>key(f,lp(f))));
 add("crankbase","手轮基座","crankBase",p(-1.82,floor,.96));
 add("crankwheel","手轮（随配重转动）","crankWheel",crankPos,rz(armAngle(0)),s1,keysAt(weightFrames,f=>key(f,crankPos,rz(Math.atan2(Math.sin(armAngle(f)),Math.cos(armAngle(f)))))));
 add("body","机器人身体和玩具轮","robotBody",root(0),zero,s1,keysAt(moveFrames,f=>key(f,root(f))));
 const hp=f=>{let r=root(f);return p(r[0],r[1]+.88,r[2])};
 add("head","机器人头与发光视窗","robotHead",hp(0),headRot(0),s1,keysAt(actionFrames,f=>key(f,hp(f),headRot(f))));
 const crankFrames=orderedFrames([0,...span(ev("first-crank"),end("first-crank"),9),...span(ev("second-crank"),end("lift"),9),ev("first-fail"),ev("latch"),ev("cross")]);
 let handFrames=orderedFrames([...moveFrames,...crankFrames,ev("push")+9,ev("push"),ev("recoil")-1,ev("recoil"),ev("insert"),ev("insert")+13,ev("power"),ev("sit"),FRAMES-1]);
 // Maintain the finite existing per-object key limit without silently changing event boundaries.
 if(handFrames.length>64){const must=new Set([0,FRAMES-1,...source.events.flatMap(e=>[e.frame,Math.min(FRAMES-1,e.frame-1)])]);while(handFrames.length>64){const i=handFrames.findIndex((f,i)=>i>0&&i<handFrames.length-1&&!must.has(f));if(i<0)throw Error("Too many required keys");handFrames.splice(i,1)}}
 add("hand","可编辑活动手","hand",handPos(0),zero,s1,keysAt(handFrames,f=>key(f,handPos(f))));
 const arm=model(refs,"arm","原生空间连杆","arm",zero);arm.span={from_id:"body",to_id:"hand",from_anchor:[.255,.53,.07],to_anchor:[0,0,0]};objs.push(arm);
 const leftHand=f=>{const r=root(f);return p(r[0]-.34,r[1]+.37,r[2]+.17)};
 add("rearhand","另一只手","hand",leftHand(0),zero,s1,keysAt(moveFrames,f=>key(f,leftHand(f))));
 const reararm=model(refs,"reararm","原生空间连杆","arm",zero);reararm.span={from_id:"body",to_id:"rearhand",from_anchor:[-.255,.53,.07],to_anchor:[0,0,0]};objs.push(reararm);
 add("battery","暖色供电电池","battery",batteryPos(0),zero,s1,keysAt(orderedFrames([...moveFrames,...span(ev("insert"),ev("power"),6)]),f=>key(f,batteryPos(f))));
 add("socket","供电插槽","socket",p(4.25,floor,.92));
 add("planter","幼苗陶罐","pot",p(4.92,floor,.85));
 const ps=f=>{const g=Number(state(f)["plant-growth"]);return [.65+.35*g,.40+.60*g,.65+.35*g]};
 add("plant","舒展中的幼苗","plant",p(4.92,floor+.45,.85),zero,ps(0),keysAt(times("unfurl"),f=>key(f,p(4.92,floor+.45,.85),zero,ps(f))));
 add("lampstand","新造型补光灯","lightBase",p(4.92,floor,.5));
 const bs=f=>{const g=Number(state(f)["plant-light"]);return [.05+.95*g,.05+.95*g,.05+.95*g]};
 add("bulb","亮起的补光灯（独立发光材质）","bulb",p(4.92,floor+2.16,.85),zero,bs(0),keysAt(times("power"),f=>key(f,p(4.92,floor+2.16,.85),zero,bs(f))));
 const stage=storyStageSchema.parse({title:"给春天开一扇门 · 玩具工房 3D",duration:DURATION,environment:{floor_color:"#d7ddd3",background_color:"#e6e2d7",light_color:"#fff1ce",light_intensity:2.6,fill_intensity:1.10,light_position:[-4,9,8]},objects:objs,camera:{
 position:p(1.2,5.2,12.8),target:p(-.1,1.65,0),fov:41,keys:[
 cam(3.958,p(.8,4.8,11.6),p(-.1,1.65,0),40),
 cam(4,p(-1.8,2.8,6.3),p(1.7,1.15,.9),38,true),cam(7.458,p(-1.3,2.5,5.4),p(1.7,1.15,.9),39),
 cam(7.5,p(-2.6,4.5,11.7),p(-.8,1.85,.15),42,true),cam(11.958,p(-2.1,4.3,10.9),p(-.7,1.85,.15),42),
 cam(12,p(-1.6,4.8,11.4),p(-.5,1.85,.25),40,true),cam(17.958,p(-1.1,4.2,10.4),p(-.4,1.9,.3),41),
 cam(18,p(2.5,4.8,12.5),p(.9,1.55,0),41,true),cam(21.45,p(5.6,2.65,6.9),p(4.35,1.13,.9),38),
 cam(25.958,p(5.4,2.35,5.8),p(4.45,1.24,.9),36)
 ]}});
 // Cross-check native stage's actual sampled gate and final prop positions.
 const sample=f=>evaluateStoryStage(stage,f/FPS).objects;
 const by=(f,id)=>sample(f).find(v=>v.id===id);
 if(Math.abs(by(268,"gate").position[1]-floor)>.001||by(410,"gate").position[1]<floor+1.5||by(620,"bulb").scale[0]<.99)throw Error("Native semantic bindings diverged");
 return stage;
}
