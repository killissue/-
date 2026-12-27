// Shared authored rain: existing particleField supplies deterministic seeded
// absolute-frame sampling. No renderer, camera, mutable simulation or style.
import {z} from "zod";
import {particleField} from "../motion-score";
const val=z.number().finite().min(-1000).max(1000);
const positive=z.number().finite().gt(0).max(100);
const range=z.tuple([positive,positive]).refine(([a,b])=>a<=b,"speed range reversed");
const vec=z.tuple([val,val,val]);
export const rainPlanSchema=z.strictObject({
 schema:z.literal("forma-vfx-rain/v1"), fps:z.number().int().min(1).max(60),
 frames:z.number().int().min(1).max(14400),
 seed:z.number().int().min(0).max(0xffffffff), count:z.number().int().min(1).max(1200),
 start:z.number().int().nonnegative(),end:z.number().int().positive(),
 source:vec, width:positive,depth:positive, floorY:val,
 speed:range, drift:z.tuple([val,val]), trailFrames:z.number().min(0).max(12),
}).superRefine((p,ctx)=>{
 if(p.start>=p.end||p.end>p.frames)ctx.addIssue({code:"custom",path:["end"],message:"有限发射区间必须在全片内，右端不含"});
 if(p.source[1]<=p.floorY)ctx.addIssue({code:"custom",path:["floorY"],message:"发射位置必须高于接触平面"});
});
export type RainPlan=z.input<typeof rainPlanSchema>;
type XYZ=Readonly<{x:number;y:number;z:number}>;
type Drop=Readonly<{id:string;head:XYZ;tail:XYZ;birth:number;hit:number}>;
type Contact=Readonly<{id:string;frame:number;exactFrame:number;position:XYZ}>;
type Particle={id:string;birth:number;hit:number;x:number;z:number;speed:number};
export function compileRain(raw:unknown){
 const p=rainPlanSchema.parse(raw);
 const initial:Particle[]=[];
 const age=(d:Particle,f:number)=>(Math.max(d.birth,Math.min(f,d.hit))-d.birth)/p.fps;
 const xyz=(d:Particle,f:number):XYZ=>{const t=age(d,f);return {x:d.x+p.drift[0]*t,y:Math.max(p.floorY,p.source[1]-d.speed*t),z:d.z+p.drift[1]*t}};
 const field=particleField(p.count,p.seed,(i,r)=>{
   const birth=p.start+(i+r())*(p.end-p.start)/p.count;
   const speed=p.speed[0]+r()*(p.speed[1]-p.speed[0]);
   const d={id:"rain-"+i,birth,hit:birth+(p.source[1]-p.floorY)*p.fps/speed,x:p.source[0]+(r()-.5)*p.width,z:p.source[2]+(r()-.5)*p.depth,speed};
   initial.push(d);return d;
 },(d,f)=>{const a=xyz(d,f);return{x:a.x,y:a.y}});
 // Contacts describe a named horizontal plane, not arbitrary mesh collisions.
 // Recorded once per drop; seeking/rendering never emits extra events.
 const contacts:readonly Contact[]=Object.freeze(initial.map(d=>Object.freeze({id:d.id,frame:Math.ceil(d.hit),exactFrame:d.hit,position:Object.freeze(xyz(d,d.hit))})).filter(c=>c.frame<p.frames).sort((a,b)=>a.frame-b.frame||a.id.localeCompare(b.id)));
 const at=(frame:number):readonly Drop[]=>{
   if(!Number.isFinite(frame)||frame<0||frame>=p.frames)throw Error("特效取样超出全片帧区间");
   const drops:Drop[]=[];
   field(frame,p.trailFrames,(d,head,tail)=>{
    if(frame<d.birth||frame>=d.hit)return;
    drops.push({id:d.id,birth:d.birth,hit:d.hit,head:{...head,z:xyz(d,frame).z},tail:{...tail,z:xyz(d,Math.max(0,frame-p.trailFrames)).z}});
   });return drops;
 };
 return {fps:p.fps,frames:p.frames,at,contacts};
}
export type RainFrame=ReturnType<ReturnType<typeof compileRain>["at"]>;
// Declared planar projection for a crafted paper stage. Positive world Y is up.
// This is not an actual 3D depth renderer; depth/shear are author decisions.
export function projectRainToPaper(frame:RainFrame,view:{origin:readonly [number,number];pixelsPerUnit:number;depthShear:readonly [number,number]}){
 const {origin,pixelsPerUnit:s,depthShear:d}=view;
 if(![...origin,s,...d].every(Number.isFinite)||s<=0)throw Error("纸面投影参数无效");
 const point=(q:XYZ)=>({x:origin[0]+s*(q.x+q.z*d[0]),y:origin[1]+s*(-q.y+q.z*d[1])});
 return frame.map(drop=>({id:drop.id,head:point(drop.head),tail:point(drop.tail)}));
}
