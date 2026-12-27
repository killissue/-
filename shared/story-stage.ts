import { z } from "zod";
import {Vector3,Quaternion,Euler} from "three";
import {sampleStoryCamera} from "./story-camera.mjs";
import { isLocalModelFile } from "./design-resources.mjs";
import { evaluateStoryPhysics } from "./story-physics.ts";
import { storyRigMappingSchema } from "./story-model-rig.ts";
import {faceTrackSchema,faceKeySchema,sampleFace,setFaceKey} from "./skeletal-motion/facial-expression.ts";
import {storybookPersonaIds} from "./storybook-persona.ts";
import {stageActionIds} from "./skeletal-motion/actor-motion.mjs";
const coordinate=z.number().min(-100).max(100), angle=z.number().min(-180).max(180), size=z.number().min(.05).max(40), time=z.number().min(0).max(120);
const position=z.tuple([coordinate,coordinate,coordinate]), rotation=z.tuple([angle,angle,angle]), scale=z.tuple([size,size,size]);
const name=z.string().trim().min(1).max(100);
export const storyStageGestureSchema=z.enum(stageActionIds);
export const storyStageKindSchema=z.enum(["box","sphere","cylinder","cone","actor","model"]);
const objectPose=z.strictObject({position,rotation,gesture:storyStageGestureSchema.optional()});
export const actorLookSchema=z.strictObject({kind:z.literal("line-art"),ink:z.string().regex(/^#[0-9a-f]{6}$/i).default("#25333c"),stroke:z.number().min(.0015).max(.009).default(.004),surface:z.enum(["flat","cel","storybook"]).optional(),character:z.enum(["human","cat"]).optional(),persona:z.enum(storybookPersonaIds).optional()});
export type ActorLook=z.output<typeof actorLookSchema>;
export const surfaceProfileSchema=z.strictObject({kind:z.enum(["cel","storybook"]),role:z.enum(["plain","fur","fabric","wood","water","stone","metal"]).default("plain")});
export type SurfaceProfile=z.output<typeof surfaceProfileSchema>;
const cameraPose=z.strictObject({position,target:position});
const objectId=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i);
const objectKey=objectPose.extend({time,scale:scale.optional(),cue:z.string().trim().max(160).optional()});
const cameraKey=cameraPose.extend({time,ease:z.enum(["linear","smooth","smoother"]).optional(),cut:z.boolean().optional(),fov:z.number().min(15).max(85).optional()});
// A library pointer pins an immutable byte version, not a mutable catalogue title or URL.
export const storyStageModelSchema=z.strictObject({
  resource_id:z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/),
  ref:z.string().max(250).refine(isLocalModelFile,{message:"模型引用必须是本机资料库 GLB"}),
  sha256:z.string().regex(/^[a-f0-9]{64}$/),
  bytes:z.number().int().positive().max(64*1024*1024),
});
export type StoryStageModel=z.infer<typeof storyStageModelSchema>;
// Physics is opt-in and serialized with the same scene revision. Null clears a
// previously stored configuration via a JSON partial update; old v1 documents
// omit these properties and retain their original authored transforms.
const velocity=z.number().min(-20).max(20);
export const storyPhysicsSchema=z.strictObject({
 mode:z.enum(["static","kinematic","dynamic"]),
 collider:z.strictObject({kind:z.literal("box"),size:scale,center:position}).optional(),
 mass:z.number().min(.01).max(1000).optional(),restitution:z.number().min(0).max(1).optional(),
 friction:z.number().min(0).max(1).optional(),velocity:z.tuple([velocity,velocity,velocity]).optional(),
});
export const storyContactSchema=z.strictObject({
 target_id:objectId,start:time,end:time,anchor:position,target_anchor:position,
 target_joint:z.enum(["leftHand","rightHand","leftFoot","rightFoot"]).optional(),
});
export type StoryStagePhysics=z.infer<typeof storyPhysicsSchema>;
export type StoryStageContact=z.infer<typeof storyContactSchema>;
// A native visual length connector: local +Y model from origin to one metre.
// Endpoint anchors are evaluated AFTER normal pose / contact / physics.
// It is not a rope solver and never participates in rigid-body collision.
export const storySpanSchema=z.strictObject({from_id:objectId,to_id:objectId,from_anchor:position,to_anchor:position});
export type StorySpan=z.output<typeof storySpanSchema>;

export const storyStageObjectSchema=objectPose.extend({
  id:objectId,
  name,kind:storyStageKindSchema,model:storyStageModelSchema.optional(),color:z.string().regex(/^#[0-9a-f]{6}$/i),scale,keys:z.array(objectKey).max(64),
  physics:storyPhysicsSchema.nullable().optional(),contact:storyContactSchema.nullable().optional(),rig:storyRigMappingSchema.nullable().optional(),face:faceTrackSchema.nullable().optional(),actor_look:actorLookSchema.nullable().optional(),surface_profile:surfaceProfileSchema.nullable().optional(),span:storySpanSchema.nullable().optional(),
});
const cameraSchema=cameraPose.extend({fov:z.number().min(15).max(85),keys:z.array(cameraKey).max(64)});
const environmentColor=z.string().regex(/^#[0-9a-f]{6}$/i);
const lightCoordinate=z.number().min(-32).max(32);
export const storyStageEnvironmentSchema=z.strictObject({
 floor_color:environmentColor,background_color:environmentColor,light_color:environmentColor,
 light_intensity:z.number().min(0).max(8),fill_intensity:z.number().min(0).max(8),
 light_position:z.tuple([lightCoordinate,z.number().min(.5).max(32),lightCoordinate]),
});
export type StoryStageEnvironment=z.infer<typeof storyStageEnvironmentSchema>;
export const DEFAULT_STORY_STAGE_ENVIRONMENT:StoryStageEnvironment={
 floor_color:"#43474a",background_color:"#243039",light_color:"#ffe5bf",light_intensity:2.45,fill_intensity:1.05,light_position:[-6,9,6],
};
const ordered=(keys:readonly {time:number}[],duration:number)=>keys.every((key,i)=>key.time<=duration&&(i===0||key.time>keys[i-1]!.time));
const distance=(a:StoryStageVector,b:StoryStageVector)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export const storyStageSchema=z.strictObject({title:name,duration:z.number().min(.5).max(120),camera:cameraSchema,environment:storyStageEnvironmentSchema.optional(),objects:z.array(storyStageObjectSchema).max(48)})
 .refine(s=>s.objects.every(o=>(o.kind==="model")===!!o.model),{path:["objects"],message:"三维模型对象必须绑定完整 GLB 原件指纹，其他对象不能携带模型引用"})
 .refine(s=>s.objects.every(o=>!o.span||(o.kind==="model"&&!o.physics&&!o.contact&&!o.keys.length&&o.span.from_id!==o.id&&o.span.to_id!==o.id&&o.span.from_id!==o.span.to_id&&[o.span.from_id,o.span.to_id].every(id=>s.objects.some(t=>t.id===id&&!t.span)))),{path:["objects"],message:"空间连接仅用于标准 +Y GLB 线段；端点必须为其他非连接对象，不能同时施加约束、物理或变换关键帧"})
 .refine(s=>s.objects.every(o=>!o.surface_profile||!(o.kind==="actor"||o.kind==="model")),{path:["objects"],message:"内部赛璐珞材质配置目前支持基础几何；角色通过其画风选择"})
 .refine(s=>s.objects.every(o=>!o.actor_look?.persona||(o.actor_look.surface==="storybook"&&o.actor_look.character!=="cat")),{path:["objects"],message:"人物系列仅用于复古手绘人形造型"})
 .refine(s=>s.objects.every(o=>!o.actor_look||o.kind==="actor"),{path:["objects"],message:"三维清线风格目前用于内置演员"})
 .refine(s=>s.objects.every(o=>!o.face||(o.kind==="actor"&&!o.face.binding)||(o.kind==="model"&&o.face.binding?.model_sha256===o.model?.sha256)),{path:["objects"],message:"表情仅用于演员或具有同一模型指纹的显式 morph 映射"})
 .refine(s=>s.objects.every(o=>!o.face||ordered(o.face.keys,s.duration)),{path:["objects"],message:"表情关键帧必须位于场景时间范围内"})
 .refine(s=>s.objects.reduce((sum,o)=>sum+(o.face?.keys.length??0),0)<=640,{path:["objects"],message:"一场最多 640 个表情关键帧"})
 .refine(s=>s.objects.every(o=>!o.rig||(o.kind==="model"&&o.model?.sha256===o.rig.model_sha256)),{path:["objects"],message:"外部蒙皮映射须绑定同一三维模型原件指纹"})
 .refine(s=>s.objects.every(o=>o.kind!=="model"||!!o.rig||((!o.gesture||o.gesture==="idle")&&o.keys.every(k=>!k.gesture||k.gesture==="idle"))),{path:["objects"],message:"三维模型须先配置有效蒙皮映射，才能使用共享骨骼动作（走路、招手或伸手）"})
 .refine(s=>[...new Map(s.objects.flatMap(o=>o.model?[[o.model.ref+":"+o.model.sha256,o.model.bytes] as const]:[])).values()].reduce((a,b)=>a+b,0)<=256*1024*1024,{path:["objects"],message:"单场不同 GLB 原件合计最多 256 MiB，同一原件的多个实例只计一次"})
 .refine(s=>new Set(s.objects.map(o=>o.id)).size===s.objects.length,{path:["objects"],message:"影棚对象标识不能重复"})
 .refine(s=>ordered(s.camera.keys,s.duration)&&s.objects.every(o=>ordered(o.keys,s.duration)),{message:"镜头与表演时间点必须严格递增，并位于场景时长内"})
 .refine(s=>s.camera.keys.length+s.objects.reduce((sum,o)=>sum+o.keys.length,0)<=640,{message:"一场最多 640 个镜头和表演点"})
 .refine(s=>[s.camera,...s.camera.keys].every(c=>distance(c.position,c.target)>=.1),{path:["camera"],message:"镜头不能与取景目标在同一位置"})
 .refine(s=>s.objects.every(o=>!o.physics||o.physics.mode==="kinematic"||o.keys.length===0),{path:["objects"],message:"静态或动态物体不能同时含表演关键点；保留关键点时使用运动学模式"})
 .refine(s=>s.objects.every(o=>!o.physics||(o.kind!=="actor"&&o.kind!=="model")||!!o.physics.collider),{path:["objects"],message:"演员或导入模型启用物理前需要明确的盒形碰撞代理"})
 .refine(s=>s.objects.every(o=>!o.contact||o.physics?.mode!=="static"),{path:["objects"],message:"静态物体不能作为接触约束的跟随者；请使用运动学或动态模式"})
 .refine(s=>s.objects.every(o=>!o.contact||(o.contact.start<o.contact.end&&o.contact.end<=s.duration&&o.contact.target_id!==o.id&&s.objects.some(t=>t.id===o.contact!.target_id))),{path:["objects"],message:"接触约束目标必须是另一现有对象，且时间区间在场景内"})
 .refine(s=>s.objects.every(o=>!o.contact?.target_joint||s.objects.some(t=>t.id===o.contact!.target_id&&t.kind==="actor")),{path:["objects"],message:"骨骼接触目标须为影棚内置演员"} )
 .refine(s=>{
  const targets=new Map(s.objects.flatMap(o=>o.contact?[[o.id,o.contact.target_id] as const]:[]));
  for(const id of targets.keys()){
   const seen=new Set<string>();let at:string|undefined=id;
   while(at){if(seen.has(at))return false;seen.add(at);at=targets.get(at);}
  }
  return true;
 },{path:["objects"],message:"接触约束不能形成循环"});
export type StoryStage=z.infer<typeof storyStageSchema>;
export type StoryStageObject=z.infer<typeof storyStageObjectSchema>;
export type StoryStageVector=z.infer<typeof position>;
export type StoryStageGesture=z.infer<typeof storyStageGestureSchema>;
export type StoryStageKind=z.infer<typeof storyStageKindSchema>;
export const storyStageRecordSchema=z.strictObject({project_id:z.number().int().positive(),revision:z.number().int().positive(),stage:storyStageSchema});
function blend(a:number,b:number,t:number){return a+(b-a)*t;}
function spin(a:number,b:number,t:number){const d=b-a,v=blend(a,a+(d>180?d-360:d< -180?d+360:d),t);return v>180?v-360:v< -180?v+360:v;}
function vector(a:StoryStageVector,b:StoryStageVector,t:number,f=blend):StoryStageVector{return [f(a[0],b[0],t),f(a[1],b[1],t),f(a[2],b[2],t)];}
function adjacent<T extends {time:number}>(base:T,keys:readonly T[],at:number){
 let left=base;
 for(const right of keys){if(right.time>at)return {left,right,t:(at-left.time)/(right.time-left.time)};left=right;}
 return {left,right:left,t:0};
}
function sampleAuthoredObjects(stage:StoryStage,at:number){
 return stage.objects.map(object=>{
  const o=adjacent({time:0,position:object.position,rotation:object.rotation},object.keys,at);
  let gesture:StoryStageGesture=object.gesture??"idle";
  for(const key of object.keys){if(key.time>at)break;if(key.gesture)gesture=key.gesture;}
  // Scale keys are sparse; an unrelated movement key does not reset the size.
  const sizes=adjacent({time:0,scale:object.scale},object.keys.flatMap(key=>key.scale?[{time:key.time,scale:key.scale}]:[]),at);
  return {id:object.id,name:object.name,kind:object.kind,color:object.color,...(object.model&&{model:object.model}),...(object.rig&&{rig:object.rig}),...(object.face&&{face:sampleFace(object.face,at),faceBinding:object.face.binding}),...(object.actor_look&&{actorLook:object.actor_look}),...(object.surface_profile&&{surfaceProfile:object.surface_profile}),scale:vector(sizes.left.scale,sizes.right.scale,sizes.t),position:vector(o.left.position,o.right.position,o.t),rotation:vector(o.left.rotation,o.right.rotation,o.t,spin),gesture};
 });
}
export function evaluateStoryStage(stage:StoryStage,requestedTime:number){
 const at=Math.max(0,Math.min(stage.duration,Number.isFinite(requestedTime)?requestedTime:0));
 const camera=sampleStoryCamera(stage.camera,stage.camera.keys,at);
 const physics=evaluateStoryPhysics(stage,at,time=>sampleAuthoredObjects(stage,time));
 const byId=new Map(physics.objects.map(o=>[o.id,o]));
 const v=(p:StoryStageVector)=>new Vector3(...p),anchor=(o:typeof physics.objects[number],local:StoryStageVector)=>v(local).multiply(v(o.scale)).applyEuler(new Euler(...o.rotation.map(x=>x*Math.PI/180) as [number,number,number])).add(v(o.position));
 for(const def of stage.objects){if(!def.span)continue;const line=byId.get(def.id)!,start=anchor(byId.get(def.span.from_id)!,def.span.from_anchor),end=anchor(byId.get(def.span.to_id)!,def.span.to_anchor),delta=end.clone().sub(start),length=delta.length();
  const e=new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0,1,0),length>1e-9?delta.normalize():new Vector3(0,1,0)));
  line.position=start.toArray();line.rotation=[e.x,e.y,e.z].map(x=>x*180/Math.PI) as StoryStageVector;line.scale=[line.scale[0],Math.max(1e-6,length),line.scale[2]];
 }
 return {camera:{position:camera.position,target:camera.target,fov:camera.fov??stage.camera.fov},...physics};
}
export function createEmptyStoryStage():StoryStage{return {title:"未命名剧情场景",duration:6,camera:{position:[0,2.4,8],target:[0,1,0],fov:40,keys:[]},objects:[]};}
export function createDemoStoryStage():StoryStage{
 return {title:"转角 · 从遮挡到招手",duration:6.5,camera:{position:[0,2.4,8],target:[0,1,0],fov:39,keys:[
  {time:5,position:[0,2.4,8],target:[0,1,0]},
  {time:6.5,position:[1.6,2.15,6.25],target:[0,.95,.75]},
 ]},objects:[
  {id:"post",name:"门柱",kind:"box",color:"#31455e",position:[0,0,0],rotation:[0,0,0],scale:[.95,2.45,.82],keys:[]},
  {id:"island",name:"矮台",kind:"box",color:"#a29a83",position:[2.45,0,-1.65],rotation:[0,-8,0],scale:[1.2,.52,.9],keys:[]},
  {id:"marker",name:"道具球",kind:"sphere",color:"#739fa5",position:[2.35,.52,-1.65],rotation:[0,0,0],scale:[.44,.44,.44],keys:[]},
  {id:"actor",name:"行人",kind:"actor",color:"#e0a06e",position:[-2.15,0,-1.9],rotation:[0,90,0],scale:[1,1,1],gesture:"walk",keys:[
   {time:1.75,position:[0,0,-1.9],rotation:[0,90,0],cue:"经过门柱后方，人物被遮住"},
   {time:2.65,position:[1.15,0,-1.4],rotation:[0,12,0]},
   {time:3.85,position:[1.2,0,1.25],rotation:[0,-30,0]},
   {time:4.8,position:[0,0,1.6],rotation:[0,0,0],gesture:"wave",cue:"走到门柱前方，转身招手"},
   {time:6.1,position:[0,0,1.6],rotation:[0,0,0],gesture:"idle"},
  ]},
 ]};
}

const stageChanges=z.strictObject({title:name.optional(),duration:z.number().min(.5).max(120).optional()});
const cameraChanges=cameraSchema.omit({keys:true}).partial();
const objectChanges=storyStageObjectSchema.omit({id:true,kind:true,keys:true}).partial();
export const storyStageOperationSchema=z.discriminatedUnion("kind",[
 z.strictObject({kind:z.literal("update_scene"),changes:stageChanges}),
 z.strictObject({kind:z.literal("update_environment"),changes:storyStageEnvironmentSchema.partial()}),
 z.strictObject({kind:z.literal("update_camera"),changes:cameraChanges}),
 z.strictObject({kind:z.literal("set_camera_key"),key:cameraKey}),
 z.strictObject({kind:z.literal("remove_camera_key"),time}),
 z.strictObject({kind:z.literal("add_object"),object:storyStageObjectSchema}),
 z.strictObject({kind:z.literal("update_object"),id:objectId,changes:objectChanges}),
 z.strictObject({kind:z.literal("remove_object"),id:objectId}),
 z.strictObject({kind:z.literal("set_object_key"),id:objectId,key:objectKey}),
 z.strictObject({kind:z.literal("remove_object_key"),id:objectId,time}),
 z.strictObject({kind:z.literal("set_face_key"),id:objectId,key:faceKeySchema}),
 z.strictObject({kind:z.literal("remove_face_key"),id:objectId,time}),
]);
export const storyStageOperationsSchema=z.array(storyStageOperationSchema).min(1).max(48);
export type StoryStageOperation=z.infer<typeof storyStageOperationSchema>;
function setTimeKey<T extends {time:number}>(keys:T[],key:T):T[]{
 const old=keys.find(k=>k.time===key.time);
 return [...keys.filter(k=>k.time!==key.time),{...old,...key}].sort((a,b)=>a.time-b.time);
}
function removeTimeKey<T extends {time:number}>(keys:T[],at:number):T[]{
 if(!keys.some(k=>k.time===at))throw new Error(`找不到 ${at} 秒的表演或镜头点`);
 return keys.filter(k=>k.time!==at);
}
/** Edit stable IDs and seconds, not array positions. Commit nothing until the entire batch validates. */
export function applyStoryStageOperations(stage:StoryStage,operations:StoryStageOperation[]):StoryStage{
 const next=structuredClone(stage);
 for(const op of operations){
  if(op.kind==="update_scene"){Object.assign(next,op.changes);continue;}
  if(op.kind==="update_environment"){
   if(Object.keys(op.changes).length)next.environment=structuredClone({...DEFAULT_STORY_STAGE_ENVIRONMENT,...next.environment,...op.changes});
   continue;
  }
  if(op.kind==="update_camera"){Object.assign(next.camera,op.changes);continue;}
  if(op.kind==="set_camera_key"){next.camera.keys=setTimeKey(next.camera.keys,op.key);continue;}
  if(op.kind==="remove_camera_key"){next.camera.keys=removeTimeKey(next.camera.keys,op.time);continue;}
  if(op.kind==="add_object"){
   if(next.objects.some(o=>o.id===op.object.id))throw new Error(`对象标识已存在：${op.object.id}`);
   next.objects.push(structuredClone(op.object));continue;
  }
  const i=next.objects.findIndex(o=>o.id===op.id);
  if(i<0)throw new Error(`找不到影棚对象：${op.id}`);
  const object=next.objects[i]!;
  if(op.kind==="update_object")Object.assign(object,op.changes);
  else if(op.kind==="remove_object")next.objects.splice(i,1);
  else if(op.kind==="set_object_key")object.keys=setTimeKey(object.keys,op.key);
  else if(op.kind==="remove_object_key")object.keys=removeTimeKey(object.keys,op.time);
  else if(op.kind==="set_face_key"){if(!object.face)throw Error("请先启用表情轨");object.face=setFaceKey(object.face,op.key);}
  else if(op.kind==="remove_face_key"){if(!object.face)throw Error("未启用表情轨");object.face={...object.face,keys:removeTimeKey(object.face.keys,op.time)};}
 }
 const result=storyStageSchema.safeParse(next);
 if(!result.success)throw new Error(`批量修改后的剧情场景无效：${result.error.issues[0]?.message??"请选择有效的参数"}`);
 return result.data;
}

// Small utility used only in deletion preflight: a reference is a validated
// pin, never an arbitrary path found in textual notes.
export function collectPinnedModelRefs(value:unknown,refs:Set<string>){
  const queue=[value];while(queue.length){
    const item=queue.pop();if(!item||typeof item!=="object")continue;
    if(Array.isArray(item)){queue.push(...item);continue;}
    const rec=item as Record<string,unknown>;
    if("model" in rec){const result=storyStageModelSchema.safeParse(rec.model);if(result.success)refs.add(result.data.ref);}
    for(const [key,child] of Object.entries(rec))if(key!=="model"&&child&&typeof child==="object")queue.push(child);
  }
}
