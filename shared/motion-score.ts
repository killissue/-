// All clocks are absolute timeline frames. Rendering has no dependency on playback order.
import { z } from "zod";
import type { motionContactsSchema } from "./motion-handoff";

type Contacts = Pick<z.output<typeof motionContactsSchema>, "fps" | "points">;
type Accent = { strength?: number; decaySeconds?: number; shake?: number; light?: number; burst?: number; sound?: number };

export function impactTrack({ fps, points }: Contacts, accents: Readonly<Record<string, Accent>> = {}) {
  if (!Number.isSafeInteger(fps) || fps < 1) throw Error("冲击轨帧率无效");
  const ids = new Set<string>();
  const beats = points.map(({id,frame}) => {
    if (!id || ids.has(id) || !Number.isSafeInteger(frame) || frame < 0) throw Error("冲击落点无效或重复");
    ids.add(id);
    const { strength=1, decaySeconds=.18, shake=1, light=1, burst=1, sound=1 } =
      Object.hasOwn(accents,id) ? accents[id]! : {};
    if (![strength,decaySeconds,shake,light,burst,sound].every(x=>Number.isFinite(x) && x>=0) || !decaySeconds)
      throw Error("冲击强度或衰减无效");
    return { id, frame, strength, decaySeconds, shake, light, burst, sound };
  }).sort((a,b)=>a.frame-b.frame);
  for (const key of Object.keys(accents)) if (!ids.has(key)) throw Error("没有对应的冲击落点 "+key);
  return {
    // Schedule once per event, never as a side effect of seeking/drawing a frame.
    audioCues: beats.filter(b=>b.strength*b.sound>0).map(b=>({
      id:b.id, frame:b.frame, seconds:b.frame/fps, gain:b.strength*b.sound,
    })),
    at(frame:number) {
      if (!Number.isFinite(frame)) throw Error("取样帧无效");
      let dx=0, dy=0, light=0, burst=0;
      for (const b of beats) {
        if (b.frame>frame) break;
        const age=(frame-b.frame)/fps;
        const power=b.strength*Math.exp(-age/b.decaySeconds);
        dx+=power*b.shake*Math.cos(86*age);
        dy-=power*b.shake*Math.cos(119*age);
        light+=power*b.light;
        burst+=power*b.burst;
      }
      return {dx,dy,light,burst};
    },
  };
}

// A shared boundary pose carries the exact shapes, colours, anchors, etc. into the next shot.
// Both samplers must be pure. Create a new link when input parameters change.
export function linkShots<Pose>(cut:number, outgoing:(frame:number)=>Pose,
  incoming:(elapsed:number, origin:Readonly<Pose>)=>Pose) {
  if (!Number.isSafeInteger(cut) || cut<0) throw Error("切点必须是非负整数帧");
  const origin=outgoing(cut);
  return (frame:number) => frame<cut ? outgoing(frame) : frame===cut ? origin : incoming(frame-cut,origin);
}

export type Point = Readonly<{x:number; y:number}>;

// Precompute one reproducible description per particle. No mutable simulation or frame history.
export function particleField<P>(count:number,seed:number,init:(index:number,random:()=>number)=>P,
  position:(particle:Readonly<P>,frame:number)=>Point) {
  if (!Number.isSafeInteger(count) || count<1 || count>1_000_000 || !Number.isSafeInteger(seed))
    throw Error("粒子数量或种子无效");
  let state=seed>>>0;
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const particles=Array.from({length:count},(_,i)=>init(i,random));
  return (frame:number, trailFrames:number, visit:(p:Readonly<P>,head:Point,tail:Point)=>void) => {
    if (!Number.isFinite(frame) || frame<0 || !Number.isFinite(trailFrames) || trailFrames<0)
      throw Error("粒子取样时间无效");
    const past=Math.max(0,frame-trailFrames);
    for (const p of particles) {
      const head=position(p,frame);
      visit(p,head,past===frame ? head : position(p,past));
    }
  };
}

// A production contract over the existing renderers, not a second animation
// engine. All authoring time is one integer-frame, half-open film timeline.
const id=z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const frame=z.number().int().nonnegative();
const shot=z.strictObject({id,label:z.string().min(1).max(100),start:frame,frames:z.number().int().positive(),adapter:z.enum(["forma-motion","story-stage","svg-sketch","external-clip"])});
const event=z.strictObject({id,frame,kind:z.enum(["authored","contact-start","contact-release","physical-impact","handoff"]),label:z.string().min(1).max(100),sound:z.enum(["click","thud","swish"]).optional(),strength:z.number().min(0).max(1).default(1)});
export const animationStackSchema=z.strictObject({
 schema:z.literal("forma-animation-stack/v1"),fps:z.union([z.literal(12),z.literal(24),z.literal(30)]),
 width:z.number().int().positive().max(1920).refine(n=>n%2===0),height:z.number().int().positive().max(1920).refine(n=>n%2===0),
 shots:z.array(shot).min(1).max(100),events:z.array(event).max(500),
}).superRefine((p,ctx)=>{
 let next=0;const ids=new Set<string>();const events=new Set<string>();
 for(const [i,s] of p.shots.entries()){
  if(ids.has(s.id)||s.start!==next)ctx.addIssue({code:"custom",path:["shots",i],message:"镜头 ID 必须唯一并且全片区间连续"});
  ids.add(s.id);next=s.start+s.frames;
 }
 if(next>14400||p.width*p.height>1920*1080)ctx.addIssue({code:"custom",path:["shots"],message:"超出基准预算"});
 for(const [i,e] of p.events.entries()){
  if(events.has(e.id)||e.frame>=next||(i>0&&e.frame<p.events[i-1]!.frame))ctx.addIssue({code:"custom",path:["events",i],message:"事件 ID 唯一，按全片帧排序并位于镜头范围内"});
  events.add(e.id);
 }
});
export type AnimationStack=z.input<typeof animationStackSchema>;
export function compileAnimationStack(raw:unknown){
 const plan=animationStackSchema.parse(raw);
 const totalFrames=plan.shots.at(-1)!.start+plan.shots.at(-1)!.frames;
 const points=plan.events.filter(e=>e.sound).map(e=>({id:e.id,frame:e.frame}));
 const score=impactTrack({fps:plan.fps,points},Object.fromEntries(plan.events.filter(e=>e.sound).map(e=>[e.id,{strength:e.strength,decaySeconds:.16,shake:.13,light:.75,burst:1,sound:1}])));
 const at=(frame:number)=>{
  if(!Number.isFinite(frame)||frame<0||frame>=totalFrames)throw Error("帧超出冻结动画栈");
  const shot=plan.shots.find(s=>frame>=s.start&&frame<s.start+s.frames)!;
  return {shot,globalFrame:frame,localFrame:frame-shot.start,seconds:frame/plan.fps,localSeconds:(frame-shot.start)/plan.fps};
 };
 const audioCues=score.audioCues.map(c=>({...c,sound:plan.events.find(e=>e.id===c.id)!.sound!}));
 return {plan,totalFrames,at,audioCues,impact:score.at};
}
