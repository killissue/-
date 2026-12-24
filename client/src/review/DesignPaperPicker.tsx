import {useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import type {AnnotationPaper} from "../../../shared/annotation-paper";
import type {SketchDocument} from "../../../shared/design-sketch";
import {sketchFrameAt,sketchRenderFrames} from "../../../shared/sketch-playback";
import {motionReferences} from "../../../shared/sketch-motion";
import {api} from "../api";
import {SketchPicture} from "../SketchPicture";
import {MotionReplay} from "../SketchMotion";
import "./design-paper-picker.css";

const paperKey=(id:string,revision:number)=>id+":"+revision;
const motionKey=(id:string,end:string)=>id+":"+end;
function usePaper(projectId:number,paper:AnnotationPaper|undefined,enabled:boolean){
  return useQuery({
    queryKey:["design-paper-revision",projectId,paper?.sketch_id,paper?.design_revision],
    queryFn:()=>api.getDesignPaperRevision({project_id:projectId,sketch_id:paper!.sketch_id,design_revision:paper!.design_revision}),
    enabled:enabled&&!!paper,staleTime:Infinity,
  });
}
function cover(doc:SketchDocument,paper:AnnotationPaper){
  return (paper.motion&&doc.keyframes.find(frame=>frame.id===paper.motion!.end_id))||
    doc.keyframes.find(frame=>frame.shapes.length)||doc.keyframes[0]!;
}

export function DesignPaperPicker({projectId,selected,onChange}:{
  projectId:number;selected?:AnnotationPaper;onChange:(value?:AnnotationPaper)=>void;
}){
  const choose=useRef<HTMLSelectElement>(null);
  const [status,setStatus]=useState("");
  function update(value?:AnnotationPaper,message="") {
    onChange(value);setStatus(message);
  }
  const query=useQuery({queryKey:["design-space",projectId],queryFn:()=>api.getDesignSpace({project_id:projectId})});
  const drafts=(query.data?.state.sketches??[]).filter(item=>item.live?.status!=="drawing").slice().reverse();
  const active=selected&&drafts.find(item=>item.id===selected.sketch_id&&item.revision===selected.design_revision);
  const pinned=usePaper(projectId,selected,!active);
  const doc=active?.sketch??(selected?pinned.data?.sketch:undefined);
  const motions=selected&&doc?motionReferences(doc,selected.sketch_id,selected.design_revision):[];
  const choices=drafts.map(d=>({sketch_id:d.id,design_revision:d.revision,title:d.sketch.title}));
  const newer=selected&&drafts.find(item=>item.id===selected.sketch_id&&item.revision>selected.design_revision);
  const newerMotion=newer&&selected?.motion?motionReferences(newer.sketch,newer.id,newer.revision)
    .find(item=>item.shape_id===selected.motion!.shape_id&&item.end_id===selected.motion!.end_id):undefined;
  const motionPreview=(item:typeof motions[number])=>({shape_id:item.shape_id,end_id:item.end_id,name:item.to.name,
    start:item.start,end:item.end,fps:item.fps});
  if(selected&&!active)choices.unshift(selected);
  return <div className="review-paper-picker">
    <label className="review-paper-line"><span>设计稿</span>
      <select ref={choose} aria-label="选择设计稿" value={selected?paperKey(selected.sketch_id,selected.design_revision):""}
        onChange={e=>{const next=choices.find(p=>paperKey(p.sketch_id,p.design_revision)===e.currentTarget.value);update(next,next?"":"已移除设计稿引用。");}}>
        <option value="" disabled>选择当前项目的已保存稿纸</option>
        {choices.map(p=><option key={paperKey(p.sketch_id,p.design_revision)} value={paperKey(p.sketch_id,p.design_revision)}>
          {p.title} · v{p.design_revision}
        </option>)}
      </select>
    </label>
    {query.isError?<p role="alert">无法读取项目稿纸。<button type="button" onClick={()=>void query.refetch()}>重试</button></p>:
      query.isPending?<small role="status">正在读取已保存稿纸…</small>:
      !choices.length?<small>在设计画布点「保存草图」，就能在这里引用。</small>:null}
    {selected?<div className="review-paper-selected" data-thumbnail={!!doc}>
      {doc?<div className="review-paper-thumb"><SketchPicture frame={cover(doc,selected)} aspect={doc.aspect} light={doc.light}/></div>:null}
      <div className="review-paper-meta">
        <small>已选 v{selected.design_revision} · 保存后不会随改稿变化</small>
        {motions.length>0?<label className="review-paper-line"><span>范围</span>
          <select aria-label="设计稿引用范围" value={selected.motion?motionKey(selected.motion.shape_id,selected.motion.end_id):""} onChange={e=>{
            const picked=motions.find(item=>motionKey(item.shape_id,item.end_id)===e.currentTarget.value);
            const {motion:_prior,...paper}=selected;
            update(picked?{...paper,motion:motionPreview(picked)}:paper);
          }}>
            <option value="">整张设计稿</option>
            {motions.map(item=><option key={motionKey(item.shape_id,item.end_id)} value={motionKey(item.shape_id,item.end_id)}>
              {item.to.name} · {(item.start/item.fps).toFixed(2)}–{(item.end/item.fps).toFixed(2)} 秒
            </option>)}
          </select>
        </label>:null}
      </div>
    </div>:null}
    {selected?<div className="review-paper-tools">
      {newer?<button className="app-button" type="button" onClick={()=>{
        update({sketch_id:newer.id,design_revision:newer.revision,title:newer.sketch.title,
          ...(newerMotion?{motion:motionPreview(newerMotion)}:{})},`已选新版 v${newer.revision}。保存批注后生效。`);
        choose.current?.focus();
      }}>换用 v{newer.revision}{selected.motion&&!newerMotion?"（整稿）":""}</button>:null}
      <button className="app-button review-paper-remove" type="button" onClick={()=>{
        update(undefined,"已移除设计稿引用。保存批注后生效。");choose.current?.focus();
      }}>移除引用</button>
    </div>:null}
    {status?<small role="status">{status}</small>:null}
    {selected&&!doc&&pinned.isError?<small role="alert">该版本暂不可预览，原引用不会自动替换。</small>:null}
  </div>;
}

function PaperTimeline({doc,paper}:{doc:SketchDocument;paper:AnnotationPaper}){
  const first=cover(doc,paper);
  const last=Math.max(0,sketchRenderFrames(doc)-1);
  const [frame,seek]=useState(Math.min(first.frame,last));
  return <>
    <SketchPicture frame={frame===first.frame&&!doc.motion_scripts?.length?first:sketchFrameAt(doc,frame)} aspect={doc.aspect} light={doc.light}/>
    {(doc.keyframes.length>1||doc.motion_scripts?.some(s=>s.params.on))&&last>0?<label className="review-paper-line"><span>{(frame/doc.fps).toFixed(2)} 秒</span>
      <input type="range" aria-label="浏览设计稿时间" min={0} max={last} value={frame} onChange={e=>seek(e.target.valueAsNumber)}/>
    </label>:null}
  </>;
}

export function LinkedDesignPaper({projectId,paper}:{projectId:number;paper:AnnotationPaper}){
  const [open,setOpen]=useState(false);
  const [preview,setPreview]=useState(false);
  const query=usePaper(projectId,paper,open);
  const doc=query.data?.sketch;
  const motion=paper.motion;
  const controls=doc&&motion?motionReferences(doc,paper.sketch_id,paper.design_revision)
    .find(item=>item.shape_id===motion.shape_id&&item.end_id===motion.end_id):undefined;
  return <details className="review-paper-reference" onToggle={e=>{setOpen(e.currentTarget.open);if(!e.currentTarget.open)setPreview(false);}}>
    <summary><span>设计稿 · {paper.title}</span><small>v{paper.design_revision}</small></summary>
    {open?<div className="review-paper-receipt">
      {motion?<small>{motion.name} · {(motion.start/motion.fps).toFixed(2)}–{(motion.end/motion.fps).toFixed(2)} 秒</small>:null}
      {query.isError?<p role="alert">无法读取这张稿纸的原版本。 <button type="button" onClick={()=>void query.refetch()}>重试</button></p>:
        !doc?<small role="status">正在读取原版本…</small>:
        preview&&controls?<MotionReplay reference={controls} timeOnly/>:
        motion?<SketchPicture frame={cover(doc,paper)} aspect={doc.aspect} light={doc.light}/>:<PaperTimeline doc={doc} paper={paper}/>}
      {doc&&controls?<button type="button" className="app-button" onClick={()=>setPreview(value=>!value)}>
        {preview?"返回原稿预览":"播放引用的动作"}</button>:null}
    </div>:null}
  </details>;
}
