import {z} from "zod";
import {sketchDocumentSchema,type SketchDocument,type SketchShape} from "./design-sketch";
const mode=z.enum(["严格","弹性","自由"]);
export const rulesSchema=z.object({造型:mode,颜色:mode,位置:mode,时间:mode,结构:mode});
export type Rules=z.infer<typeof rulesSchema>;
export const defaults:Rules={造型:"严格",颜色:"严格",位置:"自由",时间:"弹性",结构:"弹性"};
export type Baseline={version:number;revision:number;rules:Rules;doc:SketchDocument};
type Group=keyof Rules;
export type Diff={group:Group;level:Rules[Group];where:string;detail:string;frame?:string;item?:string};
function style(s:SketchShape){return {fill:s.fill,stroke:s.stroke,opacity:s.opacity,shadow:s.shadow,border:s.border,surface:s.surface,rough:s.rough,cast:s.cast,paint:s.ink?.paint}}
function form(s:SketchShape){return {w:s.w,h:s.h,kind:s.kind,text:s.text,font:s.font,fontSize:s.fontSize,fontWeight:s.fontWeight,letterSpacing:s.letterSpacing,textAlign:s.textAlign,pose:s.pose,primitive:s.primitive,width:s.ink?.width,points:s.ink?.points}}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function reference(base:SketchDocument,f:SketchDocument["keyframes"][number]){
 return base.keyframes.find(k=>k.id===f.id)??base.keyframes.filter(k=>k.section_id===f.section_id&&k.frame<=f.frame).sort((l,r)=>r.frame-l.frame)[0];
}
export function compareSketch(base:SketchDocument,now:SketchDocument,rules:Rules){
 const out:Diff[]=[];
 function add(group:Group,where:string,detail:string,frame?:string,item?:string){
   if(rules[group]!=="自由")out.push({group,level:rules[group],where,detail,frame,item});
 }
 if(base.aspect!==now.aspect)add("造型","画布",base.aspect+" → "+now.aspect);
 if(!equal(base.light,now.light))add("颜色","画布","统一投影光源变化");
 if(base.fps!==now.fps||base.frames!==now.frames)add("时间","时间轴",base.fps+" fps / "+base.frames+" 帧 → "+now.fps+" fps / "+now.frames+" 帧");
 const old=new Map(base.keyframes.map(f=>[f.id,f]));
 for(const f of now.keyframes){
   const b=reference(base,f),at="第 "+f.frame+" 帧";
   if(!old.has(f.id))add("结构",at,b?"新增关键帧，对照第 "+b.frame+" 帧":"新增关键帧，无同段基准");
   if(!b)continue;
   old.delete(f.id);
   if(f.id===b.id&&f.frame!==b.frame)add("时间",at,"原位于第 "+b.frame+" 帧");
   if(f.background!==b.background)add("颜色",at,"背景 "+b.background+" → "+f.background,f.id);
   const elements=new Map(b.shapes.map(s=>[s.id,s]));
   const retained=f.shapes.filter(s=>elements.has(s.id)).map(s=>s.id);
   const ids=new Set(retained);
   if(!equal(retained,b.shapes.filter(s=>ids.has(s.id)).map(s=>s.id)))add("结构",at,"图层顺序变化");
   for(const [i,s] of f.shapes.entries()){
     const a=elements.get(s.id),name=at+" · "+s.name+" #"+(i+1);
     if(!a){add("结构",name,"新增元素");continue}
     elements.delete(s.id);
     const report=(g:Group,msg:string)=>add(g,name,msg,f.id,s.id);
     if(!equal(style(a),style(s)))report("颜色",a.fill!==s.fill?a.fill+" → "+s.fill:a.ink?.paint!==s.ink?.paint?"填色变化":"描边、透明度或材质变化");
     if(!equal(form(a),form(s)))report("造型",a.w!==s.w||a.h!==s.h?"尺寸变化 "+a.w.toFixed(1)+" × "+a.h.toFixed(1)+" → "+s.w.toFixed(1)+" × "+s.h.toFixed(1)+" %":"轮廓、笔宽或内容变化");
     if(a.x!==s.x||a.y!==s.y||a.rotation!==s.rotation)report("位置","位移 "+(s.x-a.x).toFixed(1)+"%, "+(s.y-a.y).toFixed(1)+"% · 转角 "+(s.rotation-a.rotation).toFixed(1)+"°");
     if(!equal(a.motion,s.motion))report("时间","运动参数变化");
   }
   if(f.id===b.id)for(const s of elements.values())add("结构",at+" · "+s.name,"缺少原有元素");
 }
 for(const f of old.values())add("结构","第 "+f.frame+" 帧","缺少关键帧");
 return out;
}
export function repair(base:SketchDocument,doc:SketchDocument,d:Diff){
 if(!d.frame&&d.group==="颜色"&&d.where==="画布"){
   const {light:_light,...rest}=doc;
   return sketchDocumentSchema.parse(base.light?{...rest,light:base.light}:rest);
 }
 const b=reference(base,doc.keyframes.find(f=>f.id===d.frame)!)!;
 const keyframes=doc.keyframes.map(f=>{
  if(f.id!==d.frame)return f;
  if(!d.item)return {...f,background:b.background};
  const a=b.shapes.find(s=>s.id===d.item)!;
  return {...f,shapes:f.shapes.map(s=>{
    if(s.id!==d.item)return s;
    if(d.group==="位置")return {...s,x:a.x,y:a.y,rotation:a.rotation};
    if(d.group==="时间")return {...s,motion:a.motion};
    if(d.group==="颜色")return {...s,fill:a.fill,stroke:a.stroke,border:a.border,shadow:a.shadow,opacity:a.opacity,surface:a.surface,rough:a.rough,cast:a.cast,ink:s.ink&&{...s.ink,paint:a.ink?.paint}};
    return {...s,w:a.w,h:a.h,kind:a.kind,primitive:a.primitive,pose:a.pose,text:a.text,font:a.font,fontSize:a.fontSize,fontWeight:a.fontWeight,letterSpacing:a.letterSpacing,textAlign:a.textAlign,ink:a.ink&&{...a.ink,paint:s.ink?.paint}};
  })};
 });
 return sketchDocumentSchema.parse({...doc,keyframes});
}
