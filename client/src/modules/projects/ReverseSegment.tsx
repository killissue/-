import {useEffect,useRef,useState} from "react";
import {useMutation} from "@tanstack/react-query";
import type {Focus} from "./ReferenceFocus";
import type {ReverseClip} from "../../../../shared/reverse-clip";
import { apiFetch } from "../../control-auth";

type Props={projectId:number;clip:ReverseClip;second:number;marks:Focus[];fps:number;
  close:()=>void;created:(id:number,start:number,message:string)=>void};

export function ReverseSegment({projectId,clip,second,marks,fps,close,created}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const left=Math.max(0,Math.min(second-1,clip.duration-2));
  const [start,setStart]=useState(left.toFixed(3));
  const [end,setEnd]=useState((Math.floor(Math.min(clip.duration,left+2)*1000)/1000).toString());
  const duration=Number(end)-Number(start);
  const valid=!!start&&!!end&&Number(start)>=0&&Number(end)<=clip.duration&&duration>=.1-1e-8;
  const objects=new Map<string,{name:string;x:number;y:number}>();
  for(const m of marks){
    const name=m.mark.note.trim(),shape=m.mark.source_mark?.drawing;
    if(!name||name.length>80||!m.region||shape?.kind==="frame"||shape?.kind==="stroke"||
        m.second<Number(start)||m.second>=Number(end)||objects.has(name))continue;
    const [x,y,w,h]=m.region;
    objects.set(name,{name,x:shape?.kind==="point"?shape.x:x+w/2,y:shape?.kind==="point"?shape.y:y+h/2});
  }
  useEffect(()=>{const d=dialog.current!;d.showModal();return ()=>d.close()},[]);
  const create=useMutation({
    mutationFn:async(form:FormData)=>{
      const response=await apiFetch("/api/reverse-video/segment?project="+projectId,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({source:{id:clip.id,start:Number(start),end:Number(end)},
          title:form.get("title"),intent:form.get("intent"),motion:form.get("motion"),
          camera:form.get("camera"),material:form.get("material"),timing:form.has("timing"),
          objects:form.has("objects")?[...objects.values()]:[]})});
      const result=await response.json();
      if(!response.ok||!result.ok)throw Error(result.error??"未能建立分镜");
      return result;
    },
    onSuccess:r=>created(r.data.id,Number(start),r.warnings?.[0]||"分镜已保存")
  });
  return <dialog ref={dialog} className="reverse-segment" aria-labelledby="reverse-segment-heading"
    onCancel={e=>{e.preventDefault();if(!create.isPending)close()}}>
    <form onSubmit={e=>{e.preventDefault();if(valid&&!create.isPending)create.mutate(new FormData(e.currentTarget))}}>
      <fieldset disabled={create.isPending}>
        <h3 id="reverse-segment-heading">新建参考分镜</h3>
        <div className="reverse-range">
          <label>起点（秒）<input type="number" step="any" min="0" required value={start} onChange={e=>setStart(e.target.value)}/></label>
          <label>终点（秒）<input type="number" step="any" min="0" max={clip.duration} required value={end} onChange={e=>setEnd(e.target.value)}/></label>
        </div>
        <small>{valid?`${Math.round(duration*fps)} 帧 · ${fps} fps · 新增独立分镜，保留已有分镜`:"请在原片内选择至少 0.1 秒"}</small>
        <label>镜头名称<input name="title" maxLength={90} placeholder="例如，护住幼苗"/></label>
        <label>画面意图<input name="intent" maxLength={500} placeholder="希望观众看到什么？"/></label>
        <label>动作与接触<textarea name="motion" rows={2} maxLength={500} placeholder="例如，双手压下玻璃罩，罩缘碰地后扬尘"/></label>
        <div className="reverse-range">
          <label>运镜<input name="camera" maxLength={500} placeholder="例如，跟拍"/></label>
          <label>材质<input name="material" maxLength={500} placeholder="例如，透明玻璃"/></label>
        </div>
        {objects.size>0&&<label className="reverse-check"><input name="objects" type="checkbox" defaultChecked disabled={objects.size>32}/>
          用片段内命名框选或点选的首个位置建图层（{objects.size}，最多 32 个）</label>}
        <label className="reverse-check"><input name="timing" type="checkbox" defaultChecked disabled={!valid||duration<.5||duration>12}/>
          标出画面变化候选（0.5–12 秒）</label>
        {create.isError&&<p role="alert">{create.error.message}</p>}
        <div className="reverse-buttons">
          <button type="button" className="app-button" onClick={close}>取消</button>
          <button type="submit" className="app-button is-primary" disabled={!valid}>{create.isPending?"分析中…":"保存分镜"}</button>
        </div>
      </fieldset>
    </form>
  </dialog>;
}
