import {useQuery} from "@tanstack/react-query";
import {useState} from "react";
import {api} from "../api";
import {SketchPicture} from "../SketchPicture";
import {sketchFrameAt} from "../../../shared/sketch-playback";
import type {SketchDocument,SketchKeyframe} from "../../../shared/design-sketch";
import type {PaperBranch} from "../../../shared/design-space";

export type TreeProps={
 projectId:number;sketchId:string;revision?:number;parent?:number;
 saveBranch:(b:PaperBranch)=>Promise<number>;
 branchFrom:(doc:SketchDocument,at:number,id:number)=>void;
};
function Board({tree,id,meta,ids,current,restore,disabled}:{
 tree:TreeProps;id:number;meta?:PaperBranch;ids:string[];current:SketchKeyframe;
 restore:(frame:SketchKeyframe)=>boolean;disabled:boolean;
}){
 const [error,report]=useState("");
 const data=useQuery({queryKey:["paper-board",tree.projectId,tree.sketchId,id],
  queryFn:()=>api.getDesignPaperRevision({project_id:tree.projectId,sketch_id:tree.sketchId,design_revision:id}),
  staleTime:Infinity});
 if(!data.data)return <p>{data.error?.message??"正在读取稿纸…"}</p>;
 const doc=data.data.sketch,at=meta?.at??0;
 const frame=sketchFrameAt(doc,at);
 function partial(){
  const old=doc.keyframes.find(f=>f.frame===current.frame);
  if(!old||ids.some(id=>!old.shapes.some(s=>s.id===id)))return report("此版同一关键帧缺少选中层");
  const shapes=current.shapes.map(s=>ids.includes(s.id)?old.shapes.find(x=>x.id===s.id)!:s);
  if(current.shapes.some(s=>ids.includes(s.id)&&Object.values(s.locks).some(Boolean)))return report("所选图层有锁，请先解锁");
  report(restore({...current,shapes})?"已恢复所选层，保留当前层序":"恢复失败");
 }
 return <section>
  <strong>r{id} · {meta?.name??doc.title}</strong>
  <SketchPicture aspect={doc.aspect} frame={frame} light={doc.light}/>
  <p>{meta?.brief}</p><p>{meta?.idea}</p><p>{meta?.feedback}</p>
  <div className="loop-row">
   <button type="button" className="app-button" disabled={disabled} onClick={()=>tree.branchFrom(doc,at,id)}>从 r{id} 分支</button>
   <button type="button" className="app-button" disabled={disabled||!ids.length} onClick={partial}>恢复所选层</button>
  </div>{error&&<p role="status">{error}</p>}
 </section>
}
export function PaperTree({tree,ids,current,restore,disabled}:{
 tree:TreeProps;ids:string[];current:SketchKeyframe;restore:(frame:SketchKeyframe)=>boolean;disabled:boolean;
}){
 const [chosen,pick]=useState<number[]>([]);
 const history=useQuery({queryKey:["paper-tree",tree.projectId,tree.sketchId,tree.revision],
  queryFn:async()=>{
   const rows:Awaited<ReturnType<typeof api.listDesignRevisions>>["revisions"]=[];
   let before:number|undefined;
   for(;;){
    const result=await api.listDesignRevisions({project_id:tree.projectId,before});
    rows.push(...result.revisions.filter(r=>(r.kind==="sketch"||r.kind==="sketch_draw")&&r.affected.includes(tree.sketchId)));
    if(result.revisions.length<50)break;
    before=result.revisions.at(-1)!.revision;
   }
   return rows.reverse();
  }});
 const rows=history.data??[];
 const depth=new Map<number,number>();
 return <div className="paper-tree">
  <strong>项目版本树 · {rows.length} 版</strong>
  <p>勾选两个版本并排比较。从旧版分支只更改工作稿，保存后追加修订。恢复所选层按同帧 ID 匹配。</p>
  {history.error&&<p role="alert">{history.error.message}</p>}
  <div className="tree-rows">{rows.map((row,i)=>{
   const parent=row.branch?row.branch.parent:rows[i-1]?.revision;
   const level=parent?(depth.get(parent)??0)+1:0;
   depth.set(row.revision,level);
   const id=row.revision;
   return <label key={id} style={{paddingLeft:Math.min(level,8)*14+8}}>
    <input type="checkbox" checked={chosen.includes(id)} onChange={()=>pick(chosen.includes(id)?chosen.filter(n=>n!==id):[...chosen.slice(-1),id])}/>
    {parent?"└ r"+parent+" → ":""}r{id} · {row.branch?.name??"草图修订"} {id===tree.revision?"· 已保存":""} {id===tree.parent?"· 分支起点":""}
   </label>
  })}</div>
  {!!chosen.length&&<div className="loop-grid">{chosen.map(id=><Board key={id} tree={tree} id={id} meta={rows.find(r=>r.revision===id)?.branch}
    current={current} ids={ids} restore={restore} disabled={disabled}/>)}</div>}
 </div>
}
