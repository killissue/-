import {z} from "zod";
import {interpolateBasicElement} from "./basic-element-motion.mjs";
import {sketchFrameAt,sketchRenderFrames} from "./sketch-playback";
import {sketchHeights,type SketchDocument,type SketchShape} from "./design-sketch";
import {settledFrame} from "./sketch-scripts";
import {displayLumaCode} from "./display-luma";
import {measureSketchText} from "./sketch-typography";
import {resolveSketchCast} from "./sketch-light";

export const sketchInspectionRequestSchema=z.strictObject({
 frame:z.number().int().min(0).max(14399).optional().describe("草图自己的帧号，从 0 起"),
 time:z.number().min(0).max(14400).optional().describe("草图自己的秒数，按草图 fps 四舍五入为帧"),
 offset:z.number().int().min(0).max(256).default(0),
 limit:z.number().int().min(1).max(64).default(32),
}).refine(x=>x.frame===undefined||x.time===undefined,"帧和秒数只能指定一个。");
export type SketchInspectionInput=z.input<typeof sketchInspectionRequestSchema>;

const n=z.number();
const box=z.tuple([n,n,n,n]);
const lowDeltaThreshold=15;
const element=z.strictObject({
 id:z.string(),kind:z.string(),order:z.number().int(),
 x:n,y:n,w:n,h:n,rotation:n,opacity:n,fill:z.string(),shadow:z.boolean(),
 bounds_px:box,low_delta_l:z.boolean().optional(),delta_luma_pp:n,backdrop_delta_luma_pp:n.optional(),outside_pct:n,
 text_width_px:n.optional(),text_font_size_px:n.optional(),text_overflow_px:n.optional(),text_height_overflow:z.boolean().optional(),
 cast:z.strictObject({dx_px:n,dy_px:n,blur_px:n,opacity:n,color:z.string(),box_on_canvas_pct:n}).optional(),
});
export const sketchInspectionSchema=z.strictObject({
 frame:z.number().int().nonnegative(),time:n,fps:n,aspect:z.enum(["wide","portrait","square"]),
 width_px:n,height_px:n,background:z.string(),
 measure:z.strictObject({
  basis:z.literal("evaluated-sketch-box-and-sdr-code/v1"),
  note:z.string(),
  low_delta_l_count:n,delta_l_sample_count:n,low_delta_l_threshold_pp:n,
  shape_count:n,visible_count:n,overlap_count:n,overflow_count:n,text_overflow_count:n,cast_count:n,cast_box_outside_count:n,
  offset:n,limit:n,has_more:z.boolean(),
  elements:z.array(element).max(64),
  overlaps:z.array(z.strictObject({behind:z.string(),front:z.string(),smaller_box_covered_pct:n})).max(16),
  overflow:z.array(z.strictObject({id:z.string(),outside_pct:n})).max(16),
 }),
 scripts:z.array(z.strictObject({id:z.string(),effect:z.string(),anchor_frame:n,start_frame:n,settled_frame:n,settled_in_range:z.boolean(),enabled:z.boolean()})).max(24),
});
export type SketchInspection=z.infer<typeof sketchInspectionSchema>;

const outputDimensions={wide:[1920,1080],portrait:[1080,1920],square:[1080,1080]} as const;
type Point={x:number;y:number};
type RGB=[number,number,number];
type Poly=Point[];
const eps=1e-8;
const round=(v:number)=>Math.round(v*1000)/1000;
const clamp=(v:number,low=0,high=100)=>Math.max(low,Math.min(high,v));
const rgb=(hex:string):RGB=>[1,3,5].map(i=>Number.parseInt(hex.slice(i,i+2),16)) as RGB;
const colorLuma=(v:RGB)=>displayLumaCode(...v)/255*100;
const composite=(fill:RGB,bg:RGB,opacity:number):RGB=>fill.map((x,i)=>x*opacity+bg[i]!*(1-opacity)) as RGB;
const colorDelta=(fill:RGB,bg:RGB,opacity:number)=>Math.abs(colorLuma(composite(fill,bg,opacity))-colorLuma(bg));
const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function polygonArea(p:Poly){return Math.abs(p.reduce((sum,v,i)=>{const u=p[(i+1)%p.length]!;return sum+v.x*u.y-v.y*u.x;},0)/2);}
function bounds(p:Poly):[number,number,number,number]{const xs=p.map(x=>x.x),ys=p.map(x=>x.y);
 const x=Math.min(...xs),y=Math.min(...ys);return [x,y,Math.max(...xs)-x,Math.max(...ys)-y];}
function overlapBounds(a:ReturnType<typeof bounds>,b:ReturnType<typeof bounds>){return a[0]+a[2]>b[0]+eps&&b[0]+b[2]>a[0]+eps&&a[1]+a[3]>b[1]+eps&&b[1]+b[3]>a[1]+eps;}
function rectangle(shape:SketchShape,height:number):Poly{
 const x=shape.x*10,y=shape.y*height/100,w=shape.w*10,h=shape.h*height/100,cx=x+w/2,cy=y+h/2;
 const angle=shape.rotation*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
 return [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}].map(p=>({x:cx+cos*(p.x-cx)-sin*(p.y-cy),y:cy+sin*(p.x-cx)+cos*(p.y-cy)}));
}
function intersect(subject:Poly,clip:Poly):Poly{
 let out=subject;
 for(let k=0;k<clip.length&&out.length;k++){
  const a=clip[k]!,b=clip[(k+1)%clip.length]!,input=out;out=[];
  let prev=input.at(-1)!;let d= cross(a,b,prev);
  for(const next of input){
   const e=cross(a,b,next);
   if((d>=-eps)!==(e>=-eps)){
    const t=d/(d-e);
    out.push({x:prev.x+(next.x-prev.x)*t,y:prev.y+(next.y-prev.y)*t});
   }
   if(e>=-eps)out.push(next);
   prev=next;d=e;
  }
 }
 return out;
}
const contains=(p:Poly,v:Point)=>p.every((a,i)=>cross(a,p[(i+1)%p.length]!,v)>=-eps);

function flatRectangle(s:SketchShape){return s.kind==="rect"&&!s.ink&&!s.rough&&(!s.surface||(s.surface.material==="flat"&&s.surface.texture==="none"));}
const percent=(n:number,d:number)=>d>eps?clamp(n/d*100):0;

/** Evaluate with the same playback sampler used by the SVG preview. This receipt
 * measures authored/evaluated box geometry and nominal fill colours, not raster pixels. */
export function inspectSketchFrame(doc:SketchDocument,input:SketchInspectionInput={}):SketchInspection{
 const request=sketchInspectionRequestSchema.parse(input);
 const frame=request.frame??Math.round((request.time??0)*doc.fps);
 const end=sketchRenderFrames(doc),section=doc.sections?.find(s=>s.start<=frame&&frame<s.end);
 if(frame<0||frame>=end||(doc.sections?.length&&!section))throw Error("指定帧不在草图的有效预览片段内，请核对草图时长和帧率。");
 const evaluated=sketchFrameAt(doc,frame,interpolateBasicElement);
 const height=sketchHeights[doc.aspect], [width_px,height_px]=outputDimensions[doc.aspect];
 const sx=width_px/1000,sy=height_px/height;
 const canvas=[{x:0,y:0},{x:1000,y:0},{x:1000,y:height},{x:0,y:height}];
 const bg=rgb(evaluated.background);
 const items=evaluated.shapes.map((shape,order)=>{
  const poly=rectangle(shape,height),box=bounds(poly),area=polygonArea(poly);
  return {shape,order,poly,box,area};
 });
 const visible=items.filter(v=>v.shape.opacity>eps&&v.area>eps);
 const elements=items.map(({shape,order,poly,box:bb,area})=>{
  const {id,kind,x,y,w,h,rotation,opacity,fill,shadow}=shape;
  const center={x:(x+w/2)*10,y:(y+h/2)*height/100};
  // An approximate centre backdrop is available when all earlier layers at
  // the box centre are flat rectangles. Non-flat/text/image occlusion is unknown.
  let backdrop=bg,known=true;
  for(const v of visible){
   if(v.order>=order)break;
   if(!contains(v.poly,center))continue;
   if(!flatRectangle(v.shape))known=false;
   else {
    backdrop=composite(rgb(v.shape.fill),backdrop,clamp(v.shape.opacity)/100);
    if(v.shape.opacity>=100)known=true;
   }
  }
  const outside_pct=area>eps?round(100-percent(polygonArea(intersect(poly,canvas)),area)):0;
  const extra=kind==="text"?measureSketchText(shape,w*10,h*height/100):undefined;
  const cast=resolveSketchCast(doc.light,shape);
  const castInfo=cast?{dx_px:round(cast.worldDx*sx),dy_px:round(cast.worldDy*sy),blur_px:round(cast.blur*sx),
   opacity:cast.opacity,color:cast.color,box_on_canvas_pct:round(percent(polygonArea(intersect(poly.map(v=>({x:v.x+cast.worldDx,y:v.y+cast.worldDy})),canvas)),area))}:undefined;
  const delta=known?round(colorDelta(rgb(fill),backdrop,clamp(opacity)/100)):undefined;
  const measurable=opacity>eps&&area>eps&&outside_pct<100&&center.x>=0&&center.x<1000&&center.y>=0&&center.y<height;
  return {id,kind,order,x:round(x),y:round(y),w:round(w),h:round(h),rotation:round(rotation),opacity:round(opacity),fill,shadow,
   bounds_px:[round(bb[0]*sx),round(bb[1]*sy),round(bb[2]*sx),round(bb[3]*sy)] as [number,number,number,number],
   delta_luma_pp:round(colorDelta(rgb(fill),bg,clamp(opacity)/100)),
   ...(delta!==undefined&&{backdrop_delta_luma_pp:delta}),
   ...(measurable&&delta!==undefined&&{low_delta_l:delta<lowDeltaThreshold}),
   outside_pct,...(extra&&{text_width_px:round(extra.width*sx),text_font_size_px:round(extra.fontSize*sy),
    text_overflow_px:round(Math.max(0,extra.width-w*10)*sx),text_height_overflow:extra.overflowY}),...(castInfo&&{cast:castInfo})};
 });
 const overlaps:{behind:string;front:string;smaller_box_covered_pct:number}[]=[];
 for(let i=0;i<visible.length;i++)for(let j=i+1;j<visible.length;j++){
  const a=visible[i]!,b=visible[j]!;
  if(!overlapBounds(a.box,b.box))continue;
  const coverage=percent(polygonArea(intersect(a.poly,b.poly)),Math.min(a.area,b.area));
  if(coverage>1e-5)overlaps.push({behind:a.shape.id,front:b.shape.id,smaller_box_covered_pct:round(coverage)});
 }
 overlaps.sort((a,b)=>b.smaller_box_covered_pct-a.smaller_box_covered_pct);
 const overflow=elements.filter(v=>v.opacity>eps&&v.outside_pct>1e-5).map(({id,outside_pct})=>({id,outside_pct})).sort((a,b)=>b.outside_pct-a.outside_pct);
 const scripts=(doc.motion_scripts??[]).flatMap(script=>{
  const anchor=doc.keyframes.find(k=>k.id===script.anchor_id);if(!anchor)return [];
  const done=anchor.frame+settledFrame(script.params,script.targets.length);
  const sectionEnd=anchor.section_id?doc.sections?.find(s=>s.id===anchor.section_id)?.end??end:end;
  return [{id:script.id,effect:script.effect,anchor_frame:anchor.frame,start_frame:anchor.frame+script.params.start,
   settled_frame:done,settled_in_range:done<sectionEnd,enabled:script.params.on}];
 });
 return {frame,time:frame/doc.fps,fps:doc.fps,aspect:doc.aspect,width_px,height_px,background:evaluated.background,
  measure:{basis:"evaluated-sketch-box-and-sdr-code/v1",
   note:"姿态采用真实草图采样（插值和脚本）；x/y/w/h/opacity 为画布百分比，数值保留至 0.001，bounds_px 为标准导出尺寸的旋转盒外接框[x,y,w,h]。重叠/越界是旋转盒面积，不等于实际轮廓或遮挡；未计阴影、纹理、描边和蒙版；cast 另给投影偏移/模糊及未模糊的平移盒落入画幅比例。ΔL 是名义填色与底色的 SDR RGB 编码值 Y′ 百分点代理量（非像素、非线性亮度）；中心底色仅估算扁平矩形，复杂下层省略。文字为字宽估算，不是实际字体测量。中心底色可估算且中心在画内的可见元素，明度差低于 15 个百分点时提示，未知不计。不打分，不阻断。",
   low_delta_l_count:elements.filter(v=>v.low_delta_l).length,
   delta_l_sample_count:elements.filter(v=>v.low_delta_l!==undefined).length,
   low_delta_l_threshold_pp:lowDeltaThreshold,
   shape_count:items.length,visible_count:visible.length,overlap_count:overlaps.length,overflow_count:overflow.length,
   text_overflow_count:elements.filter(v=>v.opacity>eps&&((v.text_overflow_px??0)>eps||v.text_height_overflow)).length,
   cast_count:elements.filter(v=>v.opacity>eps&&v.cast).length,
   cast_box_outside_count:elements.filter(v=>v.opacity>eps&&v.cast&&v.cast.box_on_canvas_pct<100).length,
   offset:request.offset,limit:request.limit,has_more:request.offset+request.limit<items.length,
   elements:elements.slice(request.offset,request.offset+request.limit),overlaps:overlaps.slice(0,16),overflow:overflow.slice(0,16)},scripts};
}
