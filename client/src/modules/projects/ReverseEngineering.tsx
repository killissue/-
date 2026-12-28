import {ReverseSegment} from "./ReverseSegment";
import { referenceChunk, referenceLimit, referenceLimitMiB, proxyThreshold } from "../../../../shared/reverse-upload";
import { SkillExport } from "./ReversePackage";
import { api } from "../../api";
import { clipScenes, clipMarks, contains, decodeMark, encodeMark, gapSource, writeFocus, type Draft, type Focus } from "./ReferenceFocus";
import "./reverse.css";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState, useCallback, useEffect, useId, useLayoutEffect, useMemo, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { MediaStage } from "../../review/MediaStage";
import { ReviewTransport } from "../../review/ReviewTransport";
import type { AnnotationTool } from "../../review/ReviewAnnotationTools";
import { markInstructions, type AnnotationMode } from "../../review/AnnotationSurface";
import { TimelineStrip } from "../../review/TimelineStrip";
import type { ReverseClip } from "../../../../shared/reverse-clip";
import { GhostButton, useInvalidate } from "../../app/shared";
import { apiFetch } from "../../control-auth";

async function request<T>(url:string, init?:RequestInit):Promise<T> {
  const response=await apiFetch(url,init);
  const body=await response.json().catch(()=>null);
  if (!response.ok || !body?.ok) throw new Error(body?.error ?? "参考视频请求失败");
  return body.data as T;
}

export function ReverseEngineering({projectId,visible,actionHost}:{
  projectId:number; visible:boolean; actionHost:HTMLDivElement|null;
}) {
  const url="/api/reverse-video?project="+projectId;
  const list=useQuery({queryKey:["reverse-reference",projectId],queryFn:()=>request<ReverseClip[]>(url)});
  const [entry]=useState(()=>new URLSearchParams(location.search));
  const [selected,setSelected]=useState(entry.get("clip") ?? "");
  const [editing,setEditing]=useState(false);
  const fileInput=useRef<HTMLInputElement>(null);
  const [progress,setProgress]=useState(0);
  const upload=useMutation({mutationFn:async(file:File)=>{
    setProgress(0);
    if(file.size>referenceLimit)throw Error(`文件超过 ${referenceLimitMiB} MiB，请截取片段再导入。`);
    if(file.size>proxyThreshold){
      let token="";
      for(let offset=0;offset<file.size;offset+=referenceChunk){
        const body=new FormData();
        body.append("file",file.slice(offset,offset+referenceChunk),file.name);
        body.append("offset",String(offset));body.append("total",String(file.size));body.append("token",token);
        const part=await request<{clip:ReverseClip}|{offset:number;token:string}>(
          "/api/reverse-video/chunk?project="+projectId,{method:"POST",body});
        if("clip" in part)return part.clip;
        if(part.offset!==offset+referenceChunk)throw Error("上传进度异常，请重新选择文件");
        token=part.token;
        setProgress(Math.floor(part.offset/file.size*100));
      }
      throw Error("未收到参考片导入结果");
    }
    const body=new FormData();body.append("file",file);
    return request<ReverseClip>(url,{method:"POST",body});
  },onSuccess:async clip=>{await list.refetch();setSelected(clip.id)}});
  const clips=list.data ?? [];
  const clip=clips.find(item=>item.id===selected) ?? clips[0];
  const workbench=useRef<HTMLElement>(null);
  return <section ref={workbench} className="review-workspace reverse-work" data-picture-focus="true" aria-label="视频逆向工程">
    {!clip && <input ref={fileInput} type="file" accept=".mp4,.webm,video/mp4,video/webm" hidden aria-label="选择参考视频文件"
      onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file) upload.mutate(file)}} />}
    {clip && actionHost && visible && createPortal(
      <SkillExport projectId={projectId} disabled={editing || upload.isPending} beforeOpen={()=>workbench.current?.querySelector("video")?.pause()}/>,actionHost)}
    {clips.length>1 && clip && <div className="review-topline">
      <label className="review-asset-select">参考片<select aria-label="当前参考片" value={clip.id} disabled={editing || upload.isPending}
        onChange={e=>setSelected(e.target.value)}>
        {clips.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
    </div>}
    {(upload.isError||list.isError) && <p role="alert">{upload.error?.message ?? list.error?.message}</p>}
    {!clip && <div className="review-stage"><div className="review-stage-empty">
      <strong>导入参考片，标出希望 AI 分析的画面</strong>
      <button type="button" className="app-button is-primary" disabled={list.isPending || upload.isPending}
        onClick={()=>fileInput.current?.click()}>{list.isPending?"读取中…":upload.isPending?"导入中 "+progress+"%":"选择参考视频"}</button>
      <span>MP4 或 WebM · 最多 {referenceLimitMiB} MiB，最长 3 分钟，大文件自动准备预览</span></div></div>}
    {clip && <ReferencePlayer visible={visible} key={clip.id} projectId={projectId} clip={clip} entry={entry} setEditing={setEditing} uploading={upload.isPending}/>}
  </section>;
}

const keyOf=(m:Focus)=>m.scene.id+":"+m.mark.name;

// Keep the scroll local to the inspector. The first and last rows have a half-viewport
// spacer so even a single annotation can sit on the center line.
function FocusWheel({marks,current,time,locked,jump,playing,onJump,onEdit}:{
  marks:Focus[]; current:Focus; time:number; locked:boolean; jump:number; playing:boolean;
  onJump:(id:number)=>void; onEdit:(m:Focus)=>void;
}) {
  const list=useRef<HTMLDivElement>(null);
  const previous=useRef(current.id);
  const moments=marks.filter(m=>!m.region);
  useLayoutEffect(()=>{
    const viewport=list.current!;
    const row=viewport.querySelector<HTMLElement>("[data-current=true]")!;
    const center=()=>{
      viewport.scrollTop=row.offsetTop+(row.offsetHeight-viewport.clientHeight)/2;
    };
    const before=viewport.scrollTop;
    center();
    const delta=viewport.scrollTop-before;
    const animations:Animation[]=[];
    // The focus stays fixed. Only its neighbors roll into their new positions.
    if(Math.abs(current.id-previous.current)===1 && Math.abs(delta)>1 &&
       !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for(const sibling of viewport.querySelectorAll<HTMLElement>('[data-near="true"]')) {
        animations.push(sibling.animate([{translate:"0 "+Math.sign(delta)*42+"px"},{translate:"0 0"}],
          {duration:155,easing:"cubic-bezier(.2,.7,.2,1)"}));
      }
    }
    previous.current=current.id;
    const resize=new ResizeObserver(center);
    resize.observe(viewport);
    resize.observe(row);
    return ()=>{resize.disconnect();animations.forEach(animation=>animation.cancel())};
  },[current,jump,playing]);
  return <>
    <header className="focus-heading">
      <h3>画面标注</h3><span>{current.id} / {marks.length}</span>
    </header>
    <div ref={list} className="focus-list" aria-label="按时间排列的标注" role="group">
      {marks.map(m=>{
        const shape=m.mark.source_mark?.drawing?.kind;
        const offset=m.id-current.id;
        const distance=Math.abs(offset);
        const active=offset===0;
        const depth=active?0:Math.min(1,.24*distance+.34*Math.min(1,Math.abs(m.second-time)));
        return <div className="focus-row" key={keyOf(m)} data-current={active} data-near={distance>0 && distance<=4}
          style={{"--depth":depth,"--tilt":(-Math.sign(offset)*depth*26)+"deg"} as CSSProperties}>
          <button type="button" disabled={locked} onClick={()=>onJump(m.id)} aria-current={active?"time":undefined}>
            <span>#{m.id} · {m.second.toFixed(2)}s · {shape==="point"?"点位":shape==="stroke"?"划线":shape==="frame"?"整帧":m.region?"选区":"时刻"}</span>
            <strong>{m.mark.note || m.mark.prompt || m.mark.name}</strong>
            {m.mark.note && m.mark.prompt && <small>{m.mark.prompt}</small>}
          </button>
          <GhostButton disabled={locked} onClick={()=>onEdit(m)}>{m.region?"编辑":"补框"}</GhostButton>
        </div>;
      })}
    </div>
    {moments.length>0 && <button type="button" className="focus-moments" disabled={locked}
      onClick={()=>onJump((moments.find(m=>m.id>current.id) ?? moments[0]!).id)}>原片时间标记 · {moments.length}</button>}
  </>;
}

type Format="mp4"|"webm";
function ReferencePlayer({projectId,clip,entry,setEditing,uploading,visible}:{
  projectId:number;clip:ReverseClip;entry:URLSearchParams;setEditing:(v:boolean)=>void;uploading:boolean;visible:boolean;
}) {
  const linked=entry.get("clip")===clip.id;
  const initial=linked? Math.min(clip.duration,Math.max(0,Number(entry.get("second"))||0)):0;
  const [time,setTime]=useState(initial);
  const [sceneId,setSceneId]=useState(linked?Number(entry.get("scene")):0);
  const [segment,setSegment]=useState<number>();
  const [notice,setNotice]=useState("");
  const [draft,setDraft]=useState<Draft>();
  const [ready,setReady]=useState(false);
  const invalidate=useInvalidate();
  const list=useQuery({queryKey:["scenes",projectId],queryFn:()=>api.listScenes({project_id:projectId})});
  const refresh=async()=>{invalidate();await list.refetch()};
  const scenes=useMemo(()=>clipScenes(list.data?.scenes ?? [],clip.id),[list.data,clip.id]);
  const marks=useMemo(()=>clipMarks(scenes),[scenes]);
  const t=draft?.second ?? time;
  const matches=scenes.filter(s=>contains(s.carry.reverse_source!,t));
  const scene=matches.find(s=>s.id===(draft?.sceneId ?? sceneId)) ?? matches[0];
  const save=useMutation({
    mutationFn:({data,remove}:{data:Draft;remove:boolean})=>writeFocus(projectId,data,remove),
    onSuccess:async result=>{setSceneId(result.id);await refresh();setDraft(undefined);setMode(null);setEditing(false)},
    onError:()=>{void list.refetch()},
  });
  const [format,setFormat]=useState<Format|null>(null);
  const [failed,setFailed]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [muted,setMuted]=useState(false);
  const [rate,setRate]=useState(1);
  const [options,setOptions]=useState(false);
  const [mode,setMode]=useState<AnnotationMode|null>(null);
  const [selection,setSelection]=useState("");
  const [jump,setJump]=useState(0);
  const [inspector,setInspector]=useState(true);
  const root=useRef<HTMLDivElement>(null);
  const descriptionId=useId();
  const fps=list.data?.fps ?? 30;
  const total=Math.max(1,Math.ceil(clip.duration*fps));
  const toFrame=(seconds:number)=>Math.min(total-1,Math.max(0,Math.floor(seconds*fps+.00001)));
  const frame=toFrame(t);
  const asset=useMemo(()=>({
    key:clip.id+":"+format,type:"video" as const,label:"参考视频预览",start:0,end:total,
  }),[clip.id,format,total]);
  const onFrame=useCallback((n:number,second?:number)=>setTime(Math.min(clip.duration-.00001,second ?? n/fps)),[fps,clip.duration]);
  const timeline={fps,total,scenes:scenes.map(s=>{
    const part=s.carry.reverse_source!;
    const start=toFrame(part.start);
    return {id:s.slug,title:s.title,start,dur:Math.max(1,Math.ceil(part.end*fps)-start),moments:{}};
  })};
  const preview=useMutation({
    mutationFn:(target:Format)=>request<{format:Format}>("/api/reverse-video/preview?project="+projectId,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:clip.id,format:target})}),
    onSuccess:data=>{setFailed(false);setReady(false);setFormat(data.format)},
  });
  const autoProxy=useQuery({
    queryKey:["reverse-proxy",projectId,clip.id],
    enabled:visible && clip.bytes>proxyThreshold && !format,
    staleTime:Infinity,retry:false,
    queryFn:()=>request<{format:Format}>("/api/reverse-video/preview?project="+projectId,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:clip.id,format:
        document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"')?"mp4":"webm"})}),
  });
  useEffect(()=>{
    if(autoProxy.data && !format && !playing && !draft && !preview.isPending){
      setReady(false);setFormat(autoProxy.data.format);setFailed(false);
    }
  },[autoProxy.data,format,playing,draft,preview.isPending]);
  function convert(video?:HTMLVideoElement) {
    if(preview.isPending || draft) return;
    setPlaying(false);
    const preferMp4=(video ?? document.createElement("video")).canPlayType('video/mp4; codecs="avc1.42E01E"');
    preview.mutate(format==="mp4"||(!format&&!preferMp4)?"webm":"mp4");
  }
  const locked=!ready || preview.isPending || save.isPending || uploading;
  // Explicit choices disambiguate multiple marks on one frame. Between marks
  // the rail follows the closest timestamp, but overlays only exist on the exact frame.
  const current=marks.find(m=>keyOf(m)===selection) ?? marks.reduce<Focus|undefined>((best,m)=>{
    if(!best) return m;
    const exact=toFrame(m.second)===frame;
    if(exact!==(toFrame(best.second)===frame)) return exact?m:best;
    return Math.abs(m.second-t)<Math.abs(best.second-t)?m:best;
  },undefined);
  const selected=current && toFrame(current.second)===frame ? current.id-1 : -1;
  const pins=marks.flatMap((m,i)=>{
    if(draft || toFrame(m.second)!==frame) return [];
    const mark=decodeMark(m.region,m.mark.source_mark?.drawing);
    return mark?[{...mark,id:i+1,status:"open",text:m.mark.note,selected:i===selected}]:[];
  });
  function seek(second:number,id=0) {
    if(draft) return;
    setPlaying(false);setSelection("");setSceneId(id);save.reset();
    setTime(Math.max(0,Math.min(second,clip.duration-.00001)));
  }
  function seekFrame(n:number) {
    const target=Math.max(0,Math.min(total-1,Math.floor(n)));
    seek(target/fps);
  }
  function jumpTo(id:number) {
    const focus=marks[id-1];
    if(!focus || draft) return;
    seek(focus.second,focus.scene.id);setSelection(keyOf(focus));setJump(j=>j+1);
    setInspector(true);
  }
  function togglePlayback(){
    if(locked || draft) return;
    if(!playing && frame===total-1) {
      seek(0);
      const video=root.current?.querySelector("video");
      if(video) video.currentTime=0;
    }
    setPlaying(!playing);setSelection("");
  }
  function cancel() {
    setMode(null);setDraft(undefined);setEditing(false);save.reset();
  }
  function begin(tool:AnnotationTool|null,focus?:Focus) {
    if(locked || !list.data) return;
    const second=focus?.second ?? t;
    const target=focus?.scene ?? scene;
    const next=draft ?? {second,source:target?.carry.reverse_source ?? gapSource(scenes,clip.id,clip.duration,second),
      sceneId:target?.id ?? 0,note:focus?.mark.note ?? "",prompt:focus?.mark.prompt ?? "",
      region:focus?.region,original:focus,drawing:focus?.mark.source_mark?.drawing};
    if(!draft) seek(second,target?.id);
    setPlaying(false);setInspector(true);setEditing(true);
    setDraft(tool==="frame"?{...next,region:[0,0,1,1],drawing:{kind:"frame"}}:next);
    setMode(tool==="frame"?null:tool);
  }
  useEffect(()=>{if(!visible) setPlaying(false)},[visible]);
  useEffect(()=>{
    if(mode) root.current?.querySelector<HTMLButtonElement>(".review-hit-surface")?.focus({preventScroll:true});
  },[mode]);
  return <>
    <div ref={root} className="review-body" data-library="hidden" data-inspector={inspector?"visible":"hidden"}
      onKeyDown={e=>{
        if(e.key==="Escape" && mode) {e.preventDefault();setMode(null);if(!draft?.region && !draft?.note && !draft?.prompt) cancel();return}
        if(draft || (e.target as HTMLElement).closest("button,select,input,textarea,[role=slider],summary,a")) return;
        if(e.key===" "){e.preventDefault();togglePlayback()}
        if(e.key==="ArrowLeft" || e.key==="ArrowRight"){e.preventDefault();seekFrame(frame+(e.key==="ArrowLeft"?-1:1)*(e.shiftKey?10:1))}
      }}>
      <div className="review-viewer-column" tabIndex={0}>
        <div className="review-corner-actions" role="group" aria-label="预览窗口角标入口">
          {document.fullscreenEnabled && <button type="button" className="review-corner review-corner--expand"
            aria-label="切换全屏" title="切换全屏" onClick={()=>{
              const element=root.current?.closest<HTMLElement>(".review-workspace");
              void (document.fullscreenElement?document.exitFullscreen():element?.requestFullscreen())?.catch(()=>{});
            }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/></svg>
          </button>}
          <button type="button" className="review-corner review-corner--inspector" aria-label="批注面板"
            aria-expanded={inspector} disabled={!!draft} onClick={()=>setInspector(v=>!v)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M4 4h16v13H9l-5 4zM8 9h8M8 13h5"/>
            </svg>
          </button>
        </div>
        <div className="review-viewers"><figure>
          <figcaption><span className="reverse-title" title={clip.title}>{format?"预览":autoProxy.isFetching?"原片 · 准备预览中":"原片"} · {clip.title}</span><span>{t.toFixed(2)} 秒</span>
            <button className="reverse-cut" type="button" disabled={locked||!!draft||!list.data}
              onClick={()=>{setPlaying(false);setNotice("");setSegment(t);setEditing(true)}}>转为分镜</button></figcaption>
          <MediaStage asset={asset} frame={frame} fps={fps} total={total} playing={playing && visible} muted={muted} rate={rate} primary
            reference={{projectId,clipId:clip.id,format,second:t,onReady:()=>setReady(true),
              onError:video=>{setReady(false);if(format) setFailed(true);else if(!preview.isError) convert(video)}}}
            annotationMode={mode} annotationDescriptionId={descriptionId} pins={pins} onPin={jumpTo}
            pending={draft && !mode ? decodeMark(draft.region,draft.drawing):null}
            onFrame={onFrame} onPlaying={setPlaying}
            onMark={mark=>{setDraft(d=>d?{...d,...encodeMark(mark)}:d);setMode(null)}}/>
        </figure></div>
        <ReviewTransport frame={frame} fps={fps} editableThrough={draft?0:total} seek={seekFrame}
          playing={playing} togglePlayback={togglePlayback} video canPlay={!locked && !draft} frameLabel="原片当前帧"
          rate={rate} setRate={setRate} muted={muted} setMuted={setMuted} showCompactOptions={options} setShowCompactOptions={setOptions}>
          {!draft && <button type="button" className="review-primary reverse-mark" disabled={locked || !list.data}
            onClick={()=>begin("rectangle")}>＋ 标注画面</button>}
        </ReviewTransport>
        {mode && <p className="review-instruction" id={descriptionId}>{markInstructions[mode]} 按 Esc 退出绘制。</p>}
        <div className="reverse-timeline" inert={!!draft}>
          <TimelineStrip timeline={timeline} referenceDuration={clip.duration} batches={[]} frame={frame}
            onSeek={seekFrame} onBatch={()=>{}} markers={marks.map((m,i)=>({id:i+1,frame:toFrame(m.second),status:"open"}))}
            onMarker={jumpTo} selectedAnnotationId={selected<0?null:selected+1} annotationJump={jump}
            mode="picture" onMode={()=>{}} audio={{status:"empty",tracks:[],cues:[]}} audioKey={clip.id}
            playing={playing} pause={()=>setPlaying(false)} clipNotes={new Map()}/>
        </div>
        {scene && <p className="review-current-address">{scene.title}</p>}
      </div>
      {inspector && <aside className="review-inspector" data-wheel={!!current && !draft} aria-label="画面标注">
        {list.isError && <p role="alert">{list.error.message}</p>}
        {draft ?
          <fieldset className="review-draft reverse-form" disabled={save.isPending}>
            <h3>画面标注 · {draft.second.toFixed(2)} 秒</h3>
            <div className="reverse-shapes" role="group" aria-label="标注方式">
              {(["rectangle","point","stroke","frame"] as const).map((tool,i)=>
                <button type="button" key={tool} aria-pressed={(mode ?? draft.drawing?.kind ?? (draft.region?"rectangle":null))===tool}
                  onClick={()=>begin(tool)}>{["框选","点选","箭头","整帧"][i]}</button>)}
            </div>
            {!mode && draft.region && draft.drawing?.kind!=="frame" &&
              <GhostButton onClick={()=>begin(draft.drawing?.kind ?? "rectangle")}>重新标注</GhostButton>}
            <label>希望 AI 重点分析什么？<textarea rows={3} placeholder="例如，卫星是怎么转向并停下来的？" value={draft.prompt}
              onChange={e=>setDraft({...draft,prompt:e.target.value})}/></label>
            <label>元素名称（选填）<input placeholder="例如，卫星" value={draft.note}
              onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
            <small>同一分镜内，在不同帧用相同名称点选或框选同一物体，可生成手动位置轨迹。</small>
            <div className="flex flex-wrap gap-2">
              <button className="app-button is-primary" type="button"
                disabled={!!mode || !draft.region || !draft.prompt.trim() || save.isPending}
                onClick={()=>save.mutate({data:draft,remove:false})}>{save.isPending?"保存中…":"保存标注"}</button>
              <GhostButton onClick={cancel}>取消</GhostButton>
              {draft.original?.region && <GhostButton onClick={()=>{
                if(window.confirm("删除这条画面标注和分析要求？")) save.mutate({data:draft,remove:true});
              }}>删除标注</GhostButton>}
            </div>
          </fieldset>
          : current ? <FocusWheel marks={marks} current={current} time={t} locked={locked} playing={playing} jump={jump}
              onJump={jumpTo} onEdit={m=>begin(m.region?null:"rectangle",m)} />
          : <><h3>画面标注</h3><p>点击「标注画面」，圈出重点，写下希望 AI 分析的内容。</p></>}
        {save.isError && <p role="alert">{save.error.message}</p>}
        {save.isSuccess && <p role="status">{save.variables.remove?"已删除标注":"标注已保存"}</p>}
      </aside>}
    </div>
    {segment!==undefined&&<ReverseSegment projectId={projectId} clip={clip} second={segment} fps={fps} marks={marks}
      close={()=>{setSegment(undefined);setEditing(false)}}
      created={(id,start,message)=>{setSegment(undefined);setEditing(false);seek(start,id);setNotice(message);void refresh()}}/>}
    {notice&&<footer className="review-tool-shelf"><span role="status">{notice}</span><GhostButton onClick={()=>setNotice("")}>关闭提示</GhostButton></footer>}
    {(preview.isPending || preview.isError || failed) && <footer className="review-tool-shelf">
      {preview.isPending ? <span role="status">正在准备播放…</span> : <>
        <span role="alert">{preview.error?.message ?? "当前视频无法播放。"}</span>
        <GhostButton disabled={!!draft} onClick={()=>convert()}>重新加载视频</GhostButton>
      </>}
    </footer>}
  </>;
}
