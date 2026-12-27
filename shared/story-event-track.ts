import { z } from "zod";
import { animationStackSchema, compileAnimationStack } from "./motion-score";
import type { ScriptRelationGraph } from "./script-relation-graph";

// A route-neutral semantic program over the EXISTING absolute-frame clock.
// This is not a renderer, physics solver, or a competing animation timeline.
const id=z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const label=z.string().trim().min(1).max(120);
const frame=z.number().int().nonnegative().max(14400);
const value=z.union([z.string().max(120),z.number().finite(),z.null()]);
const objectSchema=z.strictObject({id,label,role:z.enum(["actor","prop","light","group","environment"]),graph_node:id.optional()});
const laneBase=z.strictObject({id,object:id,property:id,label});
const lane=z.discriminatedUnion("type",[
 laneBase.extend({type:z.literal("number"),initial:z.number().min(0).max(1)}),
 laneBase.extend({type:z.literal("enum"),values:z.array(z.string().trim().min(1).max(80)).min(1).max(16),initial:z.string().max(80)}),
 laneBase.extend({type:z.literal("reference"),initial:id.nullable()}),
]);
const effect=z.discriminatedUnion("kind",[
 z.strictObject({kind:z.literal("set"),lane:id,value}),
 z.strictObject({kind:z.literal("ramp"),lane:id,value:z.number().min(0).max(1),frames:frame.positive(),ease:z.enum(["linear","smooth"]).default("smooth")})
]);
const event=z.strictObject({
 id,frame,kind:animationStackSchema.shape.events.element.shape.kind,label,
 actor:id.optional(),target:id.optional(),after:z.array(id).max(12).default([]),
 requires:z.array(z.strictObject({lane:id,equals:value})).max(12).default([]),
 effects:z.array(effect).min(1).max(16),
});
const base=z.strictObject({
 schema:z.literal("forma-story-event-track/v1"),
 fps:animationStackSchema.shape.fps,width:animationStackSchema.shape.width,height:animationStackSchema.shape.height,
 shots:animationStackSchema.shape.shots.element.omit({adapter:true}).array().min(1).max(100),
 objects:z.array(objectSchema).min(1).max(64),
 lanes:z.array(lane).min(1).max(128),
 events:z.array(event).min(1).max(500),
});
type Track=z.output<typeof base>;
type Value=z.output<typeof value>;
type Lane=z.output<typeof lane>;
type Route="storybook"|"paper"|"motion";
const adapters={storybook:"story-stage",paper:"external-clip",motion:"forma-motion"} as const;
type Transition={start:number,end:number,from:Value,to:Value,ease:"linear"|"smooth",event:string};
const identity=(a:Value,b:Value)=>a===b;

function program(raw:Track){
 const baseClock={schema:"forma-animation-stack/v1" as const,fps:raw.fps,width:raw.width,height:raw.height,
  events:raw.events.map(e=>({id:e.id,frame:e.frame,kind:e.kind,label:e.label})),};
 const clockFor=(route:Route)=>compileAnimationStack({...baseClock,shots:raw.shots.map(s=>({...s,adapter:adapters[route]}))});
 const clock=clockFor("storybook"), total=clock.totalFrames;
 const objects=new Map(raw.objects.map(o=>[o.id,o]));
 if(objects.size!==raw.objects.length)throw Error("对象 ID 不唯一");
 const nodes=raw.objects.flatMap(o=>o.graph_node?[o.graph_node]:[]);
 if(new Set(nodes).size!==nodes.length)throw Error("同一图谱对象不可重复映射");
 const lanes=new Map(raw.lanes.map(l=>[l.id,l]));
 if(lanes.size!==raw.lanes.length||new Set(raw.lanes.map(l=>l.object+"."+l.property)).size!==raw.lanes.length)throw Error("对象状态通道不唯一");
 const valid=(l:Lane,v:Value)=>{
  if(l.type==="number")return typeof v==="number"&&v>=0&&v<=1;
  if(l.type==="enum")return typeof v==="string"&&l.values.includes(v);
  return v===null||typeof v==="string"&&objects.has(v)&&v!==l.object;
 };
 for(const l of raw.lanes)if(!objects.has(l.object)||!valid(l,l.initial)||(l.type==="enum"&&new Set(l.values).size!==l.values.length))throw Error("对象状态初值无效："+l.id);
 const transitions=new Map(raw.lanes.map(l=>[l.id,[] as Transition[]]));
 const stateAt=(key:string,f:number):Value=>{
  const l=lanes.get(key);if(!l)throw Error("状态通道不存在："+key);
  let out:Value=l.initial;
  for(const entry of transitions.get(key)!){
   if(f<entry.start)break;
   if(f>=entry.end){out=entry.to;continue;}
   const t=(f-entry.start)/(entry.end-entry.start),k=entry.ease==="smooth"?t*t*(3-2*t):t;
   return (entry.from as number)+((entry.to as number)-(entry.from as number))*k;
  }
  return out;
 };
 const scheduled=new Map<string,{frame:number,end:number}>();
 for(const e of raw.events){
  if(e.actor&&!objects.has(e.actor)||e.target&&!objects.has(e.target))throw Error("事件对象无效："+e.id);
  if(new Set(e.after).size!==e.after.length||e.after.some(a=>!scheduled.has(a)||scheduled.get(a)!.end>e.frame))throw Error("事件前置尚未完成："+e.id);
  if(new Set(e.requires.map(r=>r.lane)).size!==e.requires.length||e.requires.some(r=>!identity(stateAt(r.lane,e.frame),r.equals)))throw Error("事件状态前提未满足："+e.id);
  if(new Set(e.effects.map(x=>x.lane)).size!==e.effects.length)throw Error("同一事件不可重写同状态："+e.id);
  let end=e.frame;
  for(const ef of e.effects){
   const l=lanes.get(ef.lane);if(!l||!valid(l,ef.value)||ef.kind==="ramp"&&l.type!=="number")throw Error("事件状态写入无效："+e.id+"/"+ef.lane);
   const past=transitions.get(ef.lane)!;
   if(past.some(t=>t.start===e.frame||t.start<e.frame&&t.end>e.frame))throw Error("状态写入同帧或区间冲突："+e.id+"/"+ef.lane);
   const stop=e.frame+(ef.kind==="ramp"?ef.frames:0);
   if(stop>total)throw Error("事件过渡超出影片："+e.id);
   past.push({start:e.frame,end:stop,from:stateAt(ef.lane,e.frame),to:ef.value,ease:ef.kind==="ramp"?ef.ease:"linear",event:e.id});
   end=Math.max(end,stop);
  }
  scheduled.set(e.id,{frame:e.frame,end});
 }
 const at=(f:number)=>{
  const t=clock.at(f);
  return {frame:f,shot:t.shot.id,localFrame:t.localFrame,seconds:t.seconds,
   state:Object.fromEntries(raw.lanes.map(l=>[l.id,stateAt(l.id,f)])) as Record<string,Value>,
   events:raw.events.filter(e=>e.frame===f).map(e=>e.id)};
 };
 const eventFrame=(eventId:string)=>{const x=scheduled.get(eventId);if(!x)throw Error("事件不存在："+eventId);return x.frame;};
 const eventEnd=(eventId:string)=>{const x=scheduled.get(eventId);if(!x)throw Error("事件不存在："+eventId);return x.end;};
 return {clockFor,totalFrames:total,at,eventFrame,eventEnd,scheduled,transitions};
}

export const storyEventTrackSchema=base.superRefine((track,ctx)=>{
 try{program(track)}catch(error){ctx.addIssue({code:"custom",message:error instanceof Error?error.message:"剧情事件轨无效"});}
});
export type StoryEventTrack=z.output<typeof storyEventTrackSchema>;
export function compileStoryEventTrack(raw:unknown){
 const track=storyEventTrackSchema.parse(raw);
 return {track,...program(track)};
}

// Optional reference to the EXISTING script relation graph: no duplicated graph.
export const storyEventTrackInputSchema=z.strictObject({script_version:z.number().int().positive(),graph_revision:z.number().int().positive().optional(),track:storyEventTrackSchema});
export const storyEventTrackRecordSchema=storyEventTrackInputSchema.extend({track_revision:z.number().int().positive()});
export type StoryEventTrackRecord=z.output<typeof storyEventTrackRecordSchema>;
export function freezeStoryEventTrack(record:StoryEventTrackRecord,scriptVersion:number|undefined,fps:number,shots:readonly {id:string;dur:number}[],graph?:ScriptRelationGraph){
 const r=storyEventTrackRecordSchema.parse(record);
 if(r.script_version!==scriptVersion)throw Error("剧情事件轨文稿版本已变化");
 if(r.track.fps!==fps||r.track.shots.length!==shots.length||r.track.shots.some((s,i)=>s.id!==shots[i]?.id||s.frames!==shots[i]?.dur))throw Error("剧情事件轨镜头顺序、时长或帧率已变化");
 const linked=r.track.objects.flatMap(o=>o.graph_node?[o.graph_node]:[]);
 if(r.graph_revision!==undefined||linked.length){
  if(!graph||graph.graph_revision!==r.graph_revision||graph.script_version!==scriptVersion||linked.some(id=>!graph.nodes.some(n=>n.kind==="object"&&n.id===id)))throw Error("剧情事件轨关系图版本或对象映射已变化");
 }
 return r;
}
export const storyEventSummarySchema=z.object({track_revision:z.number().int().positive(),script_version:z.number().int().positive(),fps:z.number(),frames:z.number(),objects:z.number(),events:z.number(),scene_events:z.array(z.object({id,label,frame:frame})),read_more:z.string()});
export function summarizeStoryEventTrack(raw:unknown,sceneId?:string){
 const parsed=storyEventTrackRecordSchema.safeParse(raw);if(!parsed.success)return undefined;
 const rec=parsed.data,shot=rec.track.shots.find(s=>s.id===sceneId);
 return {track_revision:rec.track_revision,script_version:rec.script_version,fps:rec.track.fps,frames:rec.track.shots.at(-1)!.start+rec.track.shots.at(-1)!.frames,objects:rec.track.objects.length,events:rec.track.events.length,
  scene_events:shot?rec.track.events.filter(e=>e.frame>=shot.start&&e.frame<shot.start+shot.frames).map(e=>({id:e.id,label:e.label,frame:e.frame})):[],
  read_more:"listRuns / task_pack_json.story_event_track（已冻结，不读取新版项目轨）"};
}
