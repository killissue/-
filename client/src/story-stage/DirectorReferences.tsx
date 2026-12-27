import {stageActionLabels} from "../../../shared/skeletal-motion/action-library.mjs";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {api} from "../api";
import {directorReferencePointerSchema,type DirectorReference,type DirectorReferencePointer} from "../../../shared/director-reference";
import "./director-references.css";

const gestures=stageActionLabels;
const stamp=(time:number)=>time.toFixed(2)+" 秒";
const handoffKey=(projectId:number)=>"forma.director-handoff."+projectId;
export function keepDirectorHandoff(projectId:number,pointer:DirectorReferencePointer) {
  try { sessionStorage.setItem(handoffKey(projectId),JSON.stringify(pointer)); return true; } catch { return false; }
}
function readHandoff(projectId:number) {
  try { const result=directorReferencePointerSchema.safeParse(JSON.parse(sessionStorage.getItem(handoffKey(projectId))??"null"));
    return result.success?result.data:undefined;
  } catch { return undefined; }
}

export function DirectorReferenceCard({reference}:{reference:DirectorReference}) {
  const vector=(values:number[])=>values.map(n=>Number(n.toFixed(2))).join(" / ");
  return <details className="director-link-card">
    <summary><span className="director-link-label">导演数据</span><strong>{reference.object?.name??reference.title}</strong>
      <small>{stamp(reference.time)} · r{reference.revision}</small></summary>
    <div className="director-link-detail">
      {reference.object&&<p>{reference.title}{reference.object.gesture?" · "+gestures[reference.object.gesture]:""}</p>}
      {reference.object?.cue&&<p className="director-link-cue">{reference.object.cue}</p>}
      {reference.object&&<p>位置 {vector(reference.object.position)} m · 朝向 {vector(reference.object.rotation)}°</p>}
      {reference.object?.model&&<p title={reference.object.model.sha256}>模型 {reference.object.model.resource_id} · {reference.object.model.sha256.slice(0,8)}{reference.object.scale&&" · 缩放 "+vector(reference.object.scale)}</p>}
      <p>机位 {vector(reference.camera.position)} m · 取景 {vector(reference.camera.target)} m · 视角 {Number(reference.camera.fov.toFixed(2))}°</p>
      <small>这是引用时保存的快照，不随影棚后续修改。</small>
    </div>
  </details>;
}

export function DirectorReferencePicker({projectId,value,onChange}:{projectId:number;value?:DirectorReferencePointer|null;onChange:(value:DirectorReferencePointer|null)=>void}) {
  const {data,isPending,isError}=useQuery({queryKey:["getStoryStage",projectId],queryFn:()=>api.getStoryStage({project_id:projectId}),staleTime:0});
  const [handoff]=useState(()=>readHandoff(projectId));
  const [subject,setSubject]=useState(value?.object_id??"");
  const [second,setSecond]=useState(String(value?.time??0));
  const stage=data?.revision?data.stage:undefined;
  const object=stage?.objects.find(it=>it.id===subject);
  const time=second.trim()===""?NaN:Number(second);
  const valid=!!stage&&Number.isFinite(time)&&time>=0&&time<=stage.duration&&(!subject||!!object);
  const selectedFromLatest=!!value&&data?.revision===value.revision;
  const valueName=stage?.objects.find(it=>it.id===value?.object_id)?.name;
  const availableHandoff=!!(handoff&&stage&&handoff.revision===data?.revision&&handoff.time<=stage.duration&&
    (!handoff.object_id||stage.objects.some(it=>it.id===handoff.object_id)));
  const cues=object?.keys.filter(key=>key.cue).slice(0,12)??[];
  return <div className="director-picker">
    {value&&<div className="director-picker-current">
      <span>{selectedFromLatest?(valueName??"场景与机位"):"已有导演数据"} · {stamp(value.time)} · r{value.revision}</span>
      <button className="app-button" type="button" onClick={()=>onChange(null)}>移除引用</button>
    </div>}
    {isPending?<p role="status">正在读取剧情影棚…</p>:isError?<p role="alert">暂时读不到剧情影棚。</p>:!stage?
      <p>还没有已保存的剧情场景。先到 <a href={`?module=design&project=${projectId}&designView=story`}>剧情影棚</a> 摆场并保存。</p>:<>
      {availableHandoff&&<button className="app-button director-handoff-pick" type="button" onClick={()=>{
        setSubject(handoff!.object_id??"");setSecond(String(handoff!.time));onChange(handoff!);
      }}>使用影棚选中的时刻 · {stamp(handoff!.time)}</button>}
      {handoff&&!availableHandoff&&<small>影棚选中的版本不再是最新版，请重新选择时刻。</small>}
      <div className="director-picker-fields">
        <label>引用对象<select aria-label="导演引用对象" value={object?.id??""} onChange={e=>setSubject(e.currentTarget.value)}>
          <option value="">场景与机位</option>
          {stage.objects.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>影棚时间（秒）<input aria-label="导演引用时间（秒）" type="text" inputMode="decimal" value={second}
          onChange={e=>setSecond(e.currentTarget.value)} /></label>
      </div>
      {cues.length>0&&<label>跳到表演提示<select aria-label="按表演提示选时刻" value="" onChange={e=>{if(e.currentTarget.value)setSecond(e.currentTarget.value);}}>
        <option value="">按已记录的提示定位</option>
        {cues.map(cue=><option key={cue.time} value={cue.time}>{stamp(cue.time)} · {cue.cue}</option>)}
      </select></label>}
      <button type="button" className="app-button" disabled={!valid} onClick={()=>{
        if(valid&&data?.revision)onChange({revision:data.revision,time,...(object?{object_id:object.id}:{})});
      }}>引用此刻</button>
      <small>影棚秒数与分镜起点、成片帧位分开记录。</small>
    </>}
  </div>;
}
