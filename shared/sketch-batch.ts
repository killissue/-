import { z } from "zod";
import { sketchKeyframeSchema, type SketchKeyframe, type SketchShape } from "./design-sketch";
import { sketchWriteShapeSchema } from "./sketch-write-validation";

const operation=z.strictObject({
  op:z.enum(["create","update"]), id:z.string().min(1),
  set:z.record(z.string(),z.unknown()).default({}), z:z.number().int().nonnegative().optional()
});
export const layerBatchSchema=z.array(operation).min(1).max(512);
export type LayerOp=z.infer<typeof operation>;
export function inspectLayers(frame:SketchKeyframe){
  return frame.shapes.map((shape,z)=>({...shape,z}));
}
const geometry=["x","y","w","h","rotation","ink","vector","image","primitive","font","fontSize","fontWeight","letterSpacing","textAlign"];
const paint=["fill","stroke","shadow","opacity","border","surface","rough","cast","image","vector","ink","font","fontSize","fontWeight","letterSpacing"];
export function previewLayers(frame:SketchKeyframe,input:unknown){
  const shapes=frame.shapes.slice();
  for(const [i,{op,id,set,z}] of layerBatchSchema.parse(input).entries()){
    const index=shapes.findIndex(s=>s.id===id);
    const old=shapes[index];
    const prefix="第 "+(i+1)+" 项 · "+id+" · ";
    if(op==="create"&&old)throw Error(prefix+"ID 已存在");
    if(op==="update"&&!old)throw Error(prefix+"找不到图层");
    if("id" in set || (old && ("locks" in set || ("kind" in set && set.kind!==old.kind))))
      throw Error(prefix+"不能替换 ID、类型或锁定状态");
    const base=old??{id,kind:"rect",name:id,x:10,y:10,w:20,h:20,rotation:0,fill:"#56BBA6",stroke:"#151C2D",
      border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
    const result=sketchWriteShapeSchema.safeParse({...base,...set});
    if(!result.success)throw Error(prefix+result.error.issues.map(e=>e.path.join(".")+" "+e.message).join(" / "));
    const next=result.data;
    if(old){
      const changed=(keys:string[])=>keys.some(k=>JSON.stringify(old[k as keyof SketchShape])!==JSON.stringify(next[k as keyof SketchShape]));
      if((old.locks.position&&changed(geometry)) || (old.locks.color&&changed(paint)))throw Error(prefix+"图层属性已锁定");
      shapes.splice(index,1);
    }
    const target=z??(old?index:shapes.length);
    if(target>shapes.length)throw Error(prefix+"层级超出范围");
    shapes.splice(target,0,next);
    if(frame.shapes.some((s,n)=>s.locks.order && shapes[n]?.id!==s.id))throw Error(prefix+"不能改变已锁定的层级");
  }
  const checked=sketchKeyframeSchema.safeParse({...frame,shapes});
  if(!checked.success)throw Error(checked.error.issues[0]?.message);
  return checked.data;
}

export const arrangements={left:"左对齐",cx:"水平居中",right:"右对齐",top:"顶对齐",cy:"垂直居中",bottom:"底对齐",dx:"水平等间距",dy:"垂直等间距"};
export function arrangeLayers(frame:SketchKeyframe,ids:string[],mode:keyof typeof arrangements):LayerOp[]{
  const horizontal=["left","cx","right","dx"].includes(mode);
  const axis=horizontal?"x":"y",size=horizontal?"w":"h";
  const picked=frame.shapes.filter(s=>ids.includes(s.id)).sort((a,b)=>a[axis]-b[axis]);
  const spread=mode==="dx"||mode==="dy";
  if(picked.length<(spread?3:2))throw Error(spread?"等间距需要至少三个图层":"请先选择至少两个图层");
  if(picked.some(s=>s.locks.position||s.inkGroup))throw Error("请先解除位置锁或笔划分组");
  const low=picked[0]![axis],high=Math.max(...picked.map(s=>s[axis]+s[size]));
  const gap=(high-low-picked.reduce((n,s)=>n+s[size],0))/(picked.length-1);
  if(spread&&gap<0)throw Error("空间不足，请先拉开首尾图层");
  const anchor=(mode==="cx"||mode==="cy") ? 0.5 : (mode==="right"||mode==="bottom") ? 1 : 0;
  let cursor=low;
  return picked.map(s=>{
    const value=spread?cursor:low+(high-low-s[size])*anchor;
    cursor+=s[size]+gap;
    return {op:"update",id:s.id,set:{[axis]:Number(value.toFixed(5))}};
  });
}
export function styleFields(source:SketchShape){
  const {fill,stroke,border,shadow,opacity,surface,cast,font,fontSize,fontWeight,letterSpacing,textAlign}=source;
  return {fill,stroke,border,shadow,opacity,surface,cast,font,fontSize,fontWeight,letterSpacing,textAlign};
}
export function translateLayers(shapes:SketchShape[],ids:string[],dx:number,dy:number){
  const group=shapes.filter(s=>ids.includes(s.id));
  if(!group.length||group.some(s=>s.locks.position))return shapes;
  const x=Math.max(-Math.min(...group.map(s=>s.x)),Math.min(dx,100-Math.max(...group.map(s=>s.x+s.w))));
  const y=Math.max(-Math.min(...group.map(s=>s.y)),Math.min(dy,100-Math.max(...group.map(s=>s.y+s.h))));
  return shapes.map(s=>ids.includes(s.id)?{...s,x:+(s.x+x).toFixed(5),y:+(s.y+y).toFixed(5)}:s);
}
