import {z} from "zod";
import {sketchAspectSchema,sketchShapeSchema,sketchHeights,type SketchDocument,type SketchShape} from "./design-sketch";
import {layoutSketchText} from "./sketch-typography";
import {motionScriptSchema,motionScriptSecondsSchema,normalizeMotionScript,bindScripts,type MotionScript} from "./sketch-scripts";
import {sketchWriteDocumentSchema} from "./sketch-write-validation";

const region=z.strictObject({x:z.number().min(0).max(70),y:z.number().min(0).max(80),w:z.number().min(30).max(100),h:z.number().min(20).max(100)})
 .refine(r=>r.x+r.w<=100.000001&&r.y+r.h<=100.000001,"图表区域超出画布");
const color=z.string().regex(/^#[a-f0-9]{6}$/i);
export const sketchChartSchema=z.strictObject({
 idPrefix:z.string().regex(/^[a-z0-9_-]{1,60}$/i),aspect:sketchAspectSchema,
 region,kind:z.enum(["bar","line"]).default("bar"),
 data:z.array(z.strictObject({label:z.string().trim().min(1).max(50),value:z.number().min(-1e12).max(1e12)})).min(1).max(16),
 barColor:color.default("#5ab7a9"),gridColor:color.default("#67788c"),labelColor:color.default("#ece5de"),
 showValues:z.boolean().default(true),showGrid:z.boolean().default(true),
});
export type SketchChartRequest=z.input<typeof sketchChartSchema>;
const locks={position:false,color:false,order:false};
const format=(n:number)=>n.toLocaleString("en-US",{maximumSignificantDigits:5,useGrouping:false});
/** Data-driven chart composition into ordinary editable shapes. No external
 * chart runtime. Signed values use a common zero baseline and an honest domain.
 * Tiny values keep their numeric label instead of exaggerating bar heights. */
export function layoutSketchChart(input:SketchChartRequest){
 const a=sketchChartSchema.parse(input),r=a.region;
 const values=a.data.map(n=>n.value),lo=Math.min(0,...values),hi=Math.max(0,...values),min=lo===hi?0:lo,max=lo===hi?1:hi;
 const gutter=a.showGrid?Math.max(6,Math.min(12,r.w*.16)):0;
 const left=r.x+gutter+1,right=r.x+r.w-1;
 const labelH=Math.max(3,Math.min(7,r.h*.16)),valueH=a.showValues?Math.max(3,Math.min(6,r.h*.13)):0;
 const markerPad=a.kind==="line"?Math.max(1,1000/sketchHeights[a.aspect]+.1):1;
 const top=r.y+valueH+markerPad,bottom=r.y+r.h-labelH-valueH-markerPad;
 if(bottom-top<5||right-left<2)throw Error("图表区域不足，请增大区域或减少标签");
 const slot=(right-left)/a.data.length,barWidth=slot*.65;
 if(slot<2||(a.kind==="bar"&&barWidth<2))throw Error("图表元素太密，请扩大区域或降低数据点数");
 const scale=(value:number)=>bottom-(value-min)/(max-min)*(bottom-top);
 const zero=scale(0),shapes:SketchShape[]=[],warnings:string[]=[],targets:string[]=[];
 const ordinary=(id:string,kind:SketchShape["kind"],name:string,x:number,y:number,w:number,h:number,fill:string,opacity=100)=>sketchShapeSchema.parse({
  id:a.idPrefix+"-"+id,kind,name,x,y,w,h,fill,opacity,rotation:0,stroke:fill,border:false,shadow:false,text:"",note:"",locks,
 });
 const label=(id:string,text:string,x:number,y:number,w:number,h:number,align:"left"|"center"|"right"="center")=>layoutSketchText({
   text,region:{x,y,w,h},aspect:a.aspect,idPrefix:a.idPrefix+"-"+id,mode:"line",align,fill:a.labelColor,
   font:"sans-serif",fontWeight:500,
 }).shapes[0]!;
 if(a.showGrid){
  for(let i=0;i<=4;i++){
   const value=min+(max-min)*i/4,py=scale(value);
   const axis=Math.abs(value)<=1e-10;
   shapes.push(ordinary("grid-"+i,"line",axis?"零线":"参考线 "+format(value),left,py-1,right-left,2,a.gridColor,axis?100:38));
   shapes.push(label("tick-"+i,format(value),r.x,Math.max(r.y,Math.min(r.y+r.h-3,py-1.5)),gutter,3,"right"));
  }
  if(min<0&&max>0&&!Array.from({length:5},(_,i)=>min+(max-min)*i/4).some(v=>Math.abs(v)<=1e-10))
    shapes.push(ordinary("zero","line","零线",left,zero-1,right-left,2,a.gridColor));
 }
 if(a.kind==="line"){
  const points=a.data.map((datum,i)=>[((left+slot*(i+.5)-left)/(right-left))*100,((scale(datum.value)-top)/(bottom-top))*100] as [number,number]);
  const path=ordinary("trend","line","数据折线",left,top,right-left,bottom-top,a.barColor);
  shapes.push(sketchShapeSchema.parse({...path,ink:{width:3,points}}));targets.push(path.id);
 }
 for(const [i,datum] of a.data.entries()){
  const cx=left+slot*(i+.5),p=scale(datum.value),h=Math.abs(p-zero);
  if(a.kind==="line"){
    const markerW=Math.max(2,2*sketchHeights[a.aspect]/1000),markerH=Math.max(2,2000/sketchHeights[a.aspect]);
    const marker=ordinary("point-"+i,"ellipse",datum.label,cx-markerW/2,p-markerH/2,markerW,markerH,a.barColor);
    shapes.push(marker);targets.push(marker.id);
  }else if(h>=2){
    const bar=ordinary("bar-"+i,"rect",datum.label,cx-barWidth/2,Math.min(p,zero),barWidth,h,a.barColor);
    shapes.push(bar);targets.push(bar.id);
  }else if(h>1e-9){
    const marker=ordinary("bar-"+i,"line",datum.label+"（极小值标记）",cx-barWidth/2,p-1,barWidth,2,a.barColor);
    shapes.push(marker);targets.push(marker.id);warnings.push(datum.label+" 的真实柱高小于2%最小元素高度，使用端点标记而非夸大柱高");
  }
  shapes.push(label("label-"+i,datum.label,left+slot*i,r.y+r.h-labelH,slot,labelH));
  if(a.showValues){
    const y=datum.value>=0?p-valueH: p;
    shapes.push(label("value-"+i,String(datum.value),left+slot*i,y,slot,valueH));
  }
 }
 return {shapes,targets,domain:{min,max,zero},ticks:Array.from({length:5},(_,i)=>min+(max-min)*i/4),warnings};
}

export const sketchChartLayoutsSchema=z.array(z.strictObject({
 frame_id:z.string().regex(/^[a-z0-9_-]{1,80}$/i),layout:sketchChartSchema.omit({aspect:true}),
 script:z.union([motionScriptSchema.omit({anchor_id:true,targets:true}),motionScriptSecondsSchema.omit({anchor_id:true,targets:true})]).optional().describe("可选动作只绑定生成的柱、极小值标记或折线点；不改标签或刻度。注意有负值时选择不会颠倒零基准的动画。"),
})).min(1).max(8);
export type SketchChartLayouts=z.input<typeof sketchChartLayoutsSchema>;
export function applySketchChartLayouts(doc:SketchDocument,layouts:SketchChartLayouts|undefined){
 if(!layouts)return doc;
 const keyframes=doc.keyframes.map(frame=>({...frame,shapes:[...frame.shapes]}));
 const scripts:MotionScript[]=[],ids=new Set(doc.motion_scripts?.map(s=>s.id));
 for(const {frame_id,layout,script} of sketchChartLayoutsSchema.parse(layouts)){
  const frame=keyframes.find(f=>f.id===frame_id);
  if(!frame)throw Error("图表关键帧不存在："+frame_id);
  const generated=layoutSketchChart({...layout,aspect:doc.aspect});
  const existing=new Set(frame.shapes.map(shape=>shape.id));
  const collision=generated.shapes.find(s=>existing.has(s.id));
  if(collision)throw Error("图表元素 ID 已存在："+collision.id+"；请修改 idPrefix");
  if(frame.shapes.length+generated.shapes.length>256)throw Error("图表添加后本帧超过 256 个元素");
  frame.shapes.push(...generated.shapes);
  if(script){
   if(ids.has(script.id))throw Error("柱图动作 ID 已存在："+script.id);
   if(!generated.targets.length)throw Error("柱图没有非零柱或端点可绑定动作");
   if(layout.kind==="line"&&script.effect!=="fade")throw Error("折线图请使用保持数据点坐标的 fade 动作");
   if(script.effect==="lamp"&&layout.data.some(d=>d.value<0))throw Error("含负值的柱图请选择保持零基准的动作，例如 fade");
   ids.add(script.id);scripts.push(normalizeMotionScript({...script,anchor_id:frame_id,targets:generated.targets},doc.fps));
  }
 }
 const next={...doc,keyframes};return sketchWriteDocumentSchema.parse(scripts.length?bindScripts(next,scripts):next);
}
