import { z } from "zod";

export const MAX_PLAN_BYTES = 65536;
export const MANIM_VERSION = "0.22.1";
export const QUALITIES = Object.freeze({
  preview: { flag: "-ql", width: 854, height: 480, fps: 15, folder: "480p15" },
  standard: { flag: "-qm", width: 1280, height: 720, fps: 30, folder: "720p30" },
});
const n = z.number().finite().min(-100).max(100);
const coordinate = z.tuple([n,n]);
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const text = (max) => z.string().trim().min(1).max(max).refine(s=>!/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(s),"只接受单行普通文字");
const range = z.tuple([n,n]).refine(([lo,hi])=>hi-lo>=0.5&&hi-lo<=100,"坐标范围须递增，长度 0.5~100");
const common = { color: color.default("#5bc4a9"), revealFrames: z.number().int().min(2).max(240).default(15), holdFrames: z.number().int().min(0).max(300).default(0) };
const shape = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind:z.literal("polynomial"), coefficients:z.array(z.number().finite().min(-100).max(100)).min(1).max(5), domain:range }),
  z.strictObject({ ...common, kind:z.literal("polyline"), points:z.array(coordinate).min(2).max(64) }),
  z.strictObject({ ...common, kind:z.literal("segment"), from:coordinate, to:coordinate, dashed:z.boolean().default(false) }),
  z.strictObject({ ...common, kind:z.literal("polygon"), points:z.array(coordinate).min(3).max(32), fillOpacity:z.number().finite().min(0).max(0.65).default(0.15) }),
  z.strictObject({ ...common, kind:z.literal("circle"), center:coordinate, radius:z.number().finite().positive().max(50), fillOpacity:z.number().finite().min(0).max(0.65).default(0.08) }),
  z.strictObject({ ...common, kind:z.literal("point"), at:coordinate }),
  z.strictObject({ ...common, kind:z.literal("label"), at:coordinate, text:text(48), fontSize:z.number().int().min(16).max(30).default(22) }),
]);
const base = z.strictObject({
  schema:z.literal("forma-manim-scene/v1"),
  title:text(60),
  subtitle:text(64).optional(),
  footer:text(86).optional(),
  quality:z.enum(["preview","standard"]).default("preview"),
  background:color.default("#10282d"),
  foreground:color.default("#ede9d7"),
  axes:z.strictObject({ xRange:range, yRange:range, show:z.boolean().default(true), equalScale:z.boolean().default(true), xLabel:text(12).default("x"), yLabel:text(12).default("y") }),
  introFrames:z.number().int().min(2).max(150).default(15),
  finalHoldFrames:z.number().int().min(2).max(300).default(15),
  objects:z.array(shape).min(1).max(24),
});
const issue=(ctx,path,message)=>ctx.addIssue({code:"custom",path,message});
export const scenePlanSchema=base.superRefine((p,ctx)=>{
  const { xRange:x, yRange:y }=p.axes;
  const inBounds=([a,b])=>a>=x[0]&&a<=x[1]&&b>=y[0]&&b<=y[1];
  const total=expectedFrames(p);
  if(total>QUALITIES[p.quality].fps*30)issue(ctx,["objects"],"场景最多 30 秒（含所有显现、停留和首尾）");
  for(let i=0;i<p.objects.length;i++){
    const o=p.objects[i], path=["objects",i];
    if(o.kind==="polynomial"){
      let valid=true;
      for(let k=0;k<=256;k++){
        const a=o.domain[0]+(o.domain[1]-o.domain[0])*k/256;
        const b=o.coefficients.reduceRight((acc,c)=>acc*a+c,0);
        if(!inBounds([a,b])){valid=false;break;}
      }
      if(!valid)issue(ctx,path,"多项式采样须落在指定坐标范围内");
    } else if(o.kind==="circle"){
      const [a,b]=o.center,r=o.radius;
      if(!inBounds([a-r,b-r])||!inBounds([a+r,b+r]))issue(ctx,path,"圆的范围须完全包含在坐标框内");
    } else {
      const points=o.kind==="segment"?[o.from,o.to]:o.kind==="point"||o.kind==="label"?[o.at]:o.points;
      if(!points.every(inBounds))issue(ctx,path,"图形坐标须在坐标框内");
      if((o.kind==="segment"||o.kind==="polyline"||o.kind==="polygon")&&points.some((q,j)=>j>0&&q[0]===points[j-1][0]&&q[1]===points[j-1][1]))issue(ctx,path,"相邻顶点不可重复");
      if(o.kind==="polygon"&&(points[0][0]===points.at(-1)[0]&&points[0][1]===points.at(-1)[1]))issue(ctx,path,"多边形自动闭合，请勿重复首尾顶点");
      if(o.kind==="polygon"){
        const area=points.reduce((sum,q,j)=>{const r=points[(j+1)%points.length];return sum+q[0]*r[1]-q[1]*r[0];},0);
        if(Math.abs(area)<1e-7)issue(ctx,path,"多边形面积不可为零");
      }
    }
  }
});
export function expectedFrames(p){return p.introFrames+p.finalHoldFrames+p.objects.reduce((sum,o)=>sum+o.revealFrames+o.holdFrames,0);}
export function parsePlan(bytes){
  if(bytes.length>MAX_PLAN_BYTES)throw Error("Manim 场景 JSON 超过 64 KiB");
  return scenePlanSchema.parse(JSON.parse(bytes.toString("utf8")));
}
