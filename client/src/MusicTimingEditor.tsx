import { useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { useRhythmPreview } from "./RhythmPreview";
import { musicFrame, musicKindLabel, musicMaxSeconds, musicMaxUpload, musicPointId,
  type MusicAnalysis, type MusicMark, type MusicPoint, type MusicReference, type MusicReferenceInput } from "../../shared/music-timing";
import "./music-timing.css";
import { apiFetch } from "./control-auth";

type Upload = {analysis:MusicAnalysis;title:string;source_start_ms:number};
const time=(ms:number)=>(ms/1000).toFixed(3);

function MusicTimingBody({reference,fps,pending,onSave}: {
  reference?:MusicReference;fps:number;pending:boolean;onSave:(reference:MusicReferenceInput|null,done:()=>void)=>void;
}) {
  const [uploaded,setUploaded]=useState<Upload|null>(null);
  const [start,setStart]=useState(reference?.start_frame??0);
  const [marks,setMarks]=useState(reference?.marks??[]);
  const [kind,setKind]=useState<MusicPoint["kind"]>(reference?.marks.length&&reference.marks.every(mark=>mark.kind==="onset")?"onset":"beat");
  const [page,setPage]=useState(0);
  const [notice,setNotice]=useState("");
  const [formError,setFormError]=useState("");
  const [armed,setArmed]=useState(false);
  const formId=useId();
  const preview=useRhythmPreview();
  const saved=useQuery({queryKey:["music-analysis",reference?.key],queryFn:()=>api.getMusicAnalysis({key:reference!.key}),enabled:!!reference&&!uploaded,retry:false});
  const analysis=uploaded?.analysis??saved.data;
  const title=uploaded?.title??reference?.title;
  const sourceStart=uploaded?.source_start_ms??reference?.source_start_ms??0;
  const selection=new Map(marks.map(mark=>[musicPointId(mark),mark]));
  const upload=useMutation({mutationFn:async(form:FormData)=>{
    const response=await apiFetch("/api/music-analysis",{method:"POST",body:form,signal:AbortSignal.timeout(85_000)});
    const result=await response.json();
    if(!response.ok||!result.ok) throw new Error(result.error??"音乐分析服务未响应");
    return result.data as Upload;
  },onSuccess:result=>{
    if(result.analysis.key!==analysis?.key) setMarks([]);
    setUploaded(result);
    setKind(result.analysis.beats.length?"beat":"onset");
    setPage(0);
    setNotice("分析完成，可以试听并指定标记用途。");
  }});
  const candidates=(kind==="beat"?analysis?.beats:analysis?.onsets)??[];
  const pageSize=18;
  return <div className="music-timing-body">
    <form className="music-fields" aria-labelledby={formId} onSubmit={event=>{
      event.preventDefault();
      setFormError("");setNotice("");
      const form=new FormData(event.currentTarget);
      const file=form.get("file");
      if(!(file instanceof File)||!file.size||file.size>musicMaxUpload){setFormError("请选择不超过 15 MB 的音频");return;}
      form.set("start_ms",String(Math.round(Number(form.get("start_seconds"))*1000)));
      form.delete("start_seconds");
      upload.mutate(form);
    }}>
      <h4 id={formId}>分析本地音乐</h4>
      <label>音乐文件<input type="file" name="file" required accept="audio/*,.m4a,.mp3,.wav,.ogg,.flac,.opus,.aac" disabled={upload.isPending}/></label>
      <label>从源文件第几秒开始<input type="number" name="start_seconds" defaultValue={sourceStart/1000} min="0" max="86400" step=".001" required disabled={upload.isPending}/></label>
      <button type="submit" className="app-button is-primary" disabled={upload.isPending||pending}>提取拍点和声音起点</button>
      <small>文件最多 15 MB。每次从指定起点分析最多 {musicMaxSeconds} 秒。</small>
    </form>
    {upload.isPending?<p role="status">FFmpeg 正在读取音轨，librosa 将计算拍点和声音起点…</p>:null}
    {notice?<p role="status">{notice}</p>:null}
    {formError||upload.isError?<p role="alert">{formError||upload.error?.message}</p>:null}
    {saved.isError&&!uploaded?<p role="alert">{saved.error.message}</p>:null}
    {analysis&&title?<div className="music-result">
      <div className="music-summary"><strong>{title}</strong><span>{analysis.bpm===null?"未判定稳定拍速":`约 ${analysis.bpm} BPM`} · {time(analysis.duration_ms)} 秒 · librosa {analysis.version}</span></div>
      <audio key={analysis.key} ref={preview.audio} aria-label="参考音乐" src={`/music-media/${analysis.key}`} controls preload="metadata" onTimeUpdate={preview.check}/>
      {preview.error?<p role="alert">{preview.error}</p>:null}
      <div className="music-controls">
        <label>参考起点对应的全片帧<input type="number" min={0} max={1_000_000} step={1} value={start}
          onChange={event=>setStart(event.currentTarget.valueAsNumber||0)}/></label>
        <div role="group" aria-label="时间点类型">
          {(["beat","onset"] as const).map(option=><button className="app-button" type="button" aria-pressed={kind===option} key={option}
            onClick={()=>{setKind(option);setPage(0);}}>{musicKindLabel[option]} {option==="beat"?analysis.beats.length:analysis.onsets.length}</button>)}
        </div>
      </div>
      <ul className="music-points" aria-label={musicKindLabel[kind]}>
        {candidates.slice(page*pageSize,(page+1)*pageSize).map(ms=>{
          const point={ms,kind};
          const id=musicPointId(point), selected=selection.get(id);
          return <li key={id}>
            <span><strong>{time(ms)} 秒</strong><small>第 {musicFrame(start,ms,fps)} 帧</small></span>
            <button type="button" className="app-button" aria-label={`试听 ${time(ms)} 秒`} onClick={()=>preview.play(point)}>试听</button>
            <select aria-label={`${time(ms)} 秒的用途`} value={selected?.use??""} disabled={pending||(!selected&&marks.length>=40)}
              onChange={event=>{
                const use=event.currentTarget.value;
                const remaining=marks.filter(mark=>musicPointId(mark)!==id);
                setMarks(use?[...remaining,{...point,use:use as MusicMark["use"]}]:remaining);
                setNotice("");
              }}><option value="">不选</option><option value="transition">转场</option><option value="action">主体动作</option></select>
          </li>;
        })}
      </ul>
      {!candidates.length?<p>本段音乐在此类型下没有候选点。</p>:null}
      {candidates.length>pageSize?<nav className="music-controls" aria-label="时间点分页">
        <button type="button" className="app-button" disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
        <span>{page+1} / {Math.ceil(candidates.length/pageSize)}</span>
        <button type="button" className="app-button" disabled={(page+1)*pageSize>=candidates.length} onClick={()=>setPage(page+1)}>下一页</button>
      </nav>:null}
      <div className="music-controls">
        <button type="button" className="app-button is-primary" disabled={pending||upload.isPending||!marks.length||!Number.isSafeInteger(start)||start<0||start>1_000_000}
          onClick={()=>onSave({key:analysis.key,title,source_start_ms:sourceStart,start_frame:start,marks},()=>setNotice("已把选择写入当前设计段落。"))}>保存节拍参考</button>
        <span>选中 {marks.length} / 40 · 转场 {marks.filter(mark=>mark.use==="transition").length} · 主体动作 {marks.filter(mark=>mark.use==="action").length}</span>
      </div>
    </div>:null}
    {reference?<div className="music-controls">
      <button type="button" className="app-button" disabled={pending} onClick={()=>armed?onSave(null,()=>{
        setArmed(false);setNotice("已解除参考。");setUploaded(null);setMarks([]);
      }):setArmed(true)}>{armed?"确认解除节拍参考":"解除节拍参考"}</button>
      {armed?<button className="app-button" type="button" onClick={()=>setArmed(false)}>取消</button>:null}
      <span>当前保存了 {reference.marks.length} 个标记</span>
    </div>:null}
  </div>;
}

export function MusicTimingEditor(props:Parameters<typeof MusicTimingBody>[0]) {
  const [open,setOpen]=useState(false);
  return <details className="music-timing" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>音乐节拍{props.reference?` · ${props.reference.title}`:""}</summary>
    {open?<MusicTimingBody {...props}/>:null}
  </details>;
}
