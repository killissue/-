import type { AnnotationMark } from "../../review/AnnotationSurface";
import { api } from "../../api";
import type { Scene } from "../../app/shared";
import type { ReverseSource } from "../../../../shared/reverse-engineering";

type Mark = Scene["marks"][number];
export type Region = [number,number,number,number];
type Drawing=NonNullable<Mark["source_mark"]>["drawing"];
export type Focus = {id:number; scene:Scene; mark:Mark; second:number; region?:Region};
export type Draft = {
  drawing?:Drawing; second:number; source:ReverseSource; sceneId:number; note:string; prompt:string; region?:Region; original?:Focus;
};
export const contains = (s:ReverseSource,t:number) => s.start<=t && t<s.end;

export function clipScenes(all:Scene[], id:string) {
  return all.filter(s=>s.carry.reverse_source?.id===id)
    .sort((a,b)=>a.carry.reverse_source!.start-b.carry.reverse_source!.start);
}
export function clipMarks(scenes:Scene[]) {
  return scenes.flatMap(scene=>scene.marks.flatMap(mark=>{
    const anchor=mark.source_mark;
    return anchor && anchor.id===scene.carry.reverse_source!.id && contains(scene.carry.reverse_source!,anchor.second)
      ? [{scene,mark,second:anchor.second,region:anchor.roi}] : [];
  })).sort((a,b)=>a.second-b.second).map((m,i)=>({...m,id:i+1}));
}

// Only fill the unplanned interval containing this time. A save is one upsert, including the first mark.
export function gapSource(scenes:Scene[], id:string, duration:number, t:number) {
  let start=0, end=duration;
  for(const s of scenes) {
    const part=s.carry.reverse_source!;
    if(part.end<=t) start=Math.max(start,part.end);
    if(part.start>t) end=Math.min(end,part.start);
  }
  return {id,start,end};
}

export async function writeFocus(project_id:number, draft:Draft, remove=false) {
  const {scenes,fps}=await api.listScenes({project_id});
  const {sceneId,second,source,original,region}=draft;
  const scene=scenes.find(row=>row.id===sceneId);
  const part=scene?.carry.reverse_source;
  if(sceneId ? !part || part.id!==source.id || part.start!==source.start || part.end!==source.end
    : clipScenes(scenes,source.id).some(s=>s.carry.reverse_source!.start<source.end && s.carry.reverse_source!.end>source.start)) {
    throw Error("片段已变化，请取消后重新标注。");
  }
  const marks=[...(scene?.marks ?? [])];
  const index=marks.findIndex(m=>m.name===original?.mark.name);
  if(original && (original.scene.id!==sceneId || JSON.stringify(marks[index])!==JSON.stringify(original.mark))) {
    throw Error("这条标记已被修改，请取消后重新打开。");
  }
  if(remove) {
    if(!scene || !original) throw Error("找不到这条标注。");
    marks.splice(index,1);
    return api.upsertScene({project_id,id:scene.id,marks});
  }
  if(!region || !contains(source,second) || !draft.prompt.trim()) throw Error("请标出画面并填写分析重点。");
  const frames=scene?.dur_frames ?? Math.max(1,Math.round((source.end-source.start)*fps));
  const mark:Mark={
    name:original?.mark.name ?? "focus-"+crypto.randomUUID().slice(0,8),
    frame:original?.mark.frame ?? Math.max(0,Math.min(frames-1,Math.round((second-source.start)*fps))),
    note:draft.note.trim(), prompt:draft.prompt.trim(), skillId:original?.mark.skillId ?? "",
    source_mark:{id:source.id,second,basis:"media",roi:region,drawing:draft.drawing},
  };
  if(index<0) marks.push(mark);
  else marks[index]=mark;
  return api.upsertScene({project_id,marks,...(scene ? {id:scene.id} : {
    title:"参考 "+source.start.toFixed(2)+"–"+source.end.toFixed(2)+"s",
    dur_frames:frames,intent:"分析参考片中的重点元素",carry:{in:"",out:"",hold_frames:0,reverse_source:source},
  })});
}

const clamp=(n:number, max=1)=>Math.max(0,Math.min(max,n));
// Keep the exact arrow/point for the workbench and a bounding box for clients that only read roi.
export function encodeMark(mark:AnnotationMark):{region:Region;drawing?:Drawing} {
  const g=mark.geometry;
  if(g?.kind==="rectangle") return {region:[g.left,g.top,g.right-g.left,g.bottom-g.top]};
  if(!g) return {region:[clamp(mark.x-.025,.95),clamp(mark.y-.025,.95),.05,.05],drawing:{kind:"point",x:mark.x,y:mark.y}};
  const xs=g.points.map(p=>p.x), ys=g.points.map(p=>p.y);
  const x=clamp(Math.min(...xs)-.005),y=clamp(Math.min(...ys)-.005);
  return {region:[x,y,clamp(Math.max(...xs)+.005)-x,clamp(Math.max(...ys)+.005)-y],drawing:g};
}

export function decodeMark(region?:Region,drawing?:Drawing):AnnotationMark|undefined {
  if(!region || drawing?.kind==="frame") return;
  if(drawing?.kind==="point") return {x:drawing.x,y:drawing.y};
  if(drawing?.kind==="stroke") return {...drawing.points[0]!,geometry:drawing};
  const [x,y,w,h]=region;
  return {x,y,geometry:{kind:"rectangle",left:x,top:y,right:x+w,bottom:y+h}};
}
