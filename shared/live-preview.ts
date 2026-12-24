import { z } from "zod";

export type Span = {start:number; end:number};
export type Values = Record<string,number>;
export type Control = {
  key:string; label:string; min:number; max:number; step:number; initial:number;
  // First simulation step OR pixel this control can affect. Omit if unknown.
  from?:number;
  // Exclusive end of a proven stateless pixel influence. Never truncate a simulation.
  until?:number;
};
export type SceneInfo = {
  title:string; fps:number; frames:number; width:number; height:number;
  controls:Control[]; focus?:number; assets?:string[];
};

// A state at t holds the result of steps [0,t). draw is read-only.
export type LiveScene<State> = SceneInfo & {
  initial: (values:Readonly<Values>)=>State;
  step?: (state:State, frame:number, values:Readonly<Values>)=>void;
  draw: (ctx:CanvasRenderingContext2D, frame:number, values:Readonly<Values>, state:Readonly<State>)=>void;
  dispose?:()=>void;
};

export function checkSpan(span:Span, total:number, fps:number) {
  if (!Number.isSafeInteger(span.start)||!Number.isSafeInteger(span.end)||span.start<0||span.start>=span.end||
      span.end>total||span.end-span.start>fps*3) throw new Error("请选择有效的帧区间，最长 3 秒");
  return span;
}

export function around(frame:number,total:number,fps:number) {
  const length=Math.min(total,2*fps);
  const start=Math.min(total-length,Math.max(0,frame-Math.floor(length/2)));
  return {start,end:start+length};
}

const key=/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
export function defaults(scene:SceneInfo):Values {
  const {fps,frames,width,height,controls,focus}=scene;
  if(![fps,frames,width,height].every(n=>Number.isSafeInteger(n)&&n>=1)||fps>120||frames>14400||
    width>4096||height>4096||width*height>9000000||controls.length>48||
    (focus!==undefined&&(!Number.isInteger(focus)||focus<0||focus>=frames))) throw new Error("场景规格无效");
  const values:Values={};
  for(const c of controls) {
    if(!key.test(c.key)||c.key in values||![c.min,c.max,c.initial,c.step].every(Number.isFinite)||c.step<=0||
      c.min>=c.max||c.initial<c.min||c.initial>c.max||
      (c.from!==undefined&&(!Number.isSafeInteger(c.from)||c.from<0||c.from>=frames))||
      (c.until!==undefined&&(c.from===undefined||!Number.isSafeInteger(c.until)||c.until<=c.from||c.until>frames))) throw new Error("参数声明无效 "+c.key);
    values[c.key]=c.initial;
  }
  return checkedValues(scene,values);
}

export function checkedValues(scene:SceneInfo, values:Values) {
  const result:Values={};
  if(Object.keys(values).length!==scene.controls.length) throw new Error("参数与场景版本不匹配");
  for(const c of scene.controls) {
    const n=values[c.key]!;
    const steps=(n-c.min)/c.step;
    if(!Number.isFinite(n)||n<c.min||n>c.max||Math.abs(steps-Math.round(steps))>1e-6)
      throw new Error("参数越界或步长不符 "+c.label);
    result[c.key]=n;
  }
  return Object.freeze(result);
}

const params=z.record(z.string().regex(key),z.number().finite()).refine(v=>Object.keys(v).length<=48);
const frame=z.number().int().min(0).max(14400);
export const receiptSchema=z.strictObject({
  source:z.string().min(1).max(300000), hash:z.string().regex(/^[a-f0-9]{64}$/),
  fps:z.number().int().min(1).max(120), frames:frame.positive(),
  start:frame,end:frame,base:params,values:params,
  assets:z.array(z.string().max(512)).max(128),environment:z.string().max(500)
});
export type Receipt=z.infer<typeof receiptSchema>;
const identity={run_id:z.number().int().positive(),scene:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)};
export const previewCommand=z.discriminatedUnion("action",[
  z.strictObject({...identity,action:z.literal("read"),revision:z.number().int().positive().optional()}),
  z.strictObject({...identity,action:z.literal("save"),expected:z.number().int().nonnegative(),receipt:receiptSchema}),
]);
export type PreviewCommand=z.infer<typeof previewCommand>;
export type PreviewRevision={latest:number; revision:number; receipt:Receipt|null};
