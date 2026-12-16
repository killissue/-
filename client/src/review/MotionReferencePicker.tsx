import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {motionReferences,motionSummary,linearMotion} from "../../../shared/sketch-motion";
import type {MotionReference} from "../../../shared/design-sketch";
import {MotionReplay} from "../SketchMotion";
import {api} from "../api";

const key=(r:MotionReference)=>JSON.stringify([r.sketch_id,r.design_revision,r.shape_id,r.end_id]);
function Sample({reference:r}:{reference:MotionReference}){
  return <div className="review-motion-sample">
    <MotionReplay reference={r} key={key(r)}/>
    <span>{motionSummary(r)}</span>
    <small>草图 v{r.design_revision} · {r.start}–{r.end} 帧 · {r.fps} fps</small>
    <small>控制点 {(r.to.motion??linearMotion).curve.join(" / ")}</small>
  </div>;
}
export function LinkedMotion({reference}:{reference:MotionReference}){
  const [open,setOpen]=useState(false);
  return <details className="review-motion" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>运动参考 · {reference.title} / {reference.to.name}</summary>
    {open?<Sample reference={reference}/>:null}
  </details>;
}
export function MotionReferencePicker({projectId,selected,onChange,inline}:{projectId:number;selected?:MotionReference;onChange:(r?:MotionReference)=>void;inline?:boolean}){
  const [open,setOpen]=useState(false);
  const query=useQuery({queryKey:["design-space",projectId],queryFn:()=>api.getDesignSpace({project_id:projectId}),enabled:open||!!inline});
  const choices=(query.data?.state.sketches??[]).flatMap(d=>motionReferences(d.sketch,d.id,d.revision));
  if(selected&&!choices.some(c=>key(c)===key(selected)))choices.unshift(selected);
  const content=<div>
      {query.isError?<p role="alert">未能读取草图。<button type="button" onClick={()=>void query.refetch()}>重新读取</button></p>:
        query.isPending?<p role="status">正在读取草图…</p>:!choices.length?
        <p>在设计画布选中元素，点「设计动作」并保存草图，即可在这里关联。</p>:
        <select aria-label="选择画布运动" value={selected?key(selected):""} onChange={e=>onChange(choices.find(r=>key(r)===e.target.value))}>
          <option value="">选择已保存的动作</option>
          {choices.map(r=><option key={key(r)} value={key(r)}>{r.title} · {r.to.name} · {r.start}–{r.end} 帧 · v{r.design_revision}</option>)}
        </select>}
      {selected?<><Sample reference={selected}/><button type="button" onClick={()=>onChange()}>移除关联</button></>:null}
    </div>;
  return inline?<div className="review-motion review-motion-inline">{content}</div>:
    <details className="review-motion" onToggle={e=>setOpen(e.currentTarget.open)}>
      <summary>{selected?"已关联运动 · "+selected.to.name:"关联画布运动"}</summary>
      {open?content:null}
    </details>;
}
