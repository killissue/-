import { useId, useRef, useState, type PointerEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { motionMaxSeconds, motionRange, type MotionAnalysis, type MotionRange, type MotionReference } from "../../shared/motion-reference";
import { MotionMarks, referenceSecond } from "./MotionMarks";
import type { CollectionView } from "../../shared/collection";

type VideoEntry=Extract<CollectionView,{kind:"video"}>;
const fullFrame: MotionRange["region"]=[0,0,100,100];
const seconds=(value:number)=>value.toFixed(2);

function AttachMotion({item,analysis}: {item:VideoEntry;analysis:MotionAnalysis}) {
  const [project,setProject]=useState("");
  const projectId=useId();
  const projects=useQuery({queryKey:["motion-projects"],queryFn:()=>api.listProjects({})});
  const choices=projects.data?.projects??[];
  return <div className="motion-attach">
    <div className="motion-field"><label htmlFor={projectId}>目标项目</label><select id={projectId} value={project} onChange={event=>setProject(event.target.value)}>
      <option value="">选择要使用参考的项目</option>{choices.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
    </select></div>
    {projects.isError?<p role="alert">{projects.error.message}</p>:null}
    {projects.isSuccess&&!choices.length?<p>先在<a href="/?module=projects">创作项目</a>创建项目和段落。</p>:null}
    {project?<AttachToSegment key={project} item={item} analysis={analysis} project={Number(project)}/>:null}
  </div>;
}

function AttachToSegment({item,analysis,project}: {item:VideoEntry;analysis:MotionAnalysis;project:number}) {
  const [segment,setSegment]=useState("");
  const view=useQuery({queryKey:["design-space",project],queryFn:()=>api.getDesignSpace({project_id:project})});
  const segments=view.data?.state.segments??[];
  const attach=useMutation({mutationFn:({part,start}:{part:string;start:number})=>api.applyDesignSpace({
    project_id:project,expected_revision:view.data!.revision,operation:{kind:"motion_reference",segment_id:part,
      reference:{collection_id:item.id,analysis_id:analysis.id,target_start_frame:start}},
  }),onError:()=>void view.refetch()});
  const existing=segments.find(part=>part.id===segment)?.motion_reference;
  const title=useId();
  const segmentId=useId();
  const url=`/?module=design&project=${project}&designView=options`;
  if (view.isError) return <p role="alert">{view.error.message}</p>;
  if (view.isPending) return <p role="status">正在读取项目段落…</p>;
  if (!segments.length) return <p>这个项目还没有设计段落。<a href={url}>打开方案与规则</a></p>;
  return <form className="motion-form" aria-labelledby={title} onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    attach.mutate({part:String(data.get("segment")),start:Number(data.get("target_start_frame"))});
  }}>
    <fieldset disabled={attach.isPending}><legend id={title}>挂到设计段落</legend>
      <div className="motion-field"><label htmlFor={segmentId}>设计段落</label><select id={segmentId} name="segment" value={segment}
        required onChange={event=>{setSegment(event.target.value);attach.reset();}}>
        <option value="">选择段落</option>{segments.map(part=><option key={part.id} value={part.id}>{part.title}</option>)}
      </select></div>
      <label>成片对照起始帧<input name="target_start_frame" key={segment} type="number" min={0} max={1_000_000} step={1} required defaultValue={existing?.target_start_frame??0}/></label>
      <p className="motion-subtle">按全片帧号对齐，从第 0 帧计。{existing?`保存将替换本段的参考「${existing.title}」。`:""}</p>
      <button className="app-button is-primary" type="submit">写入设计空间</button>
    </fieldset>
    {attach.isPending?<p role="status">正在保存参考…</p>:null}
    {attach.isSuccess?<p role="status">已挂到段落。<a href={`${url}&segment=${encodeURIComponent(segment)}`}>打开该段</a></p>:null}
    {attach.isError?<p role="alert">{attach.error.message}</p>:null}
  </form>;
}

function MotionAnalysisForm({item,duration,aspect,stored}: {
  item:VideoEntry;duration:number;aspect:number;stored:MotionAnalysis|null;
}) {
  const clipEnd=Math.floor(duration*1000)/1000;
  const initialStart=Math.floor(Math.min(item.media.offset,Math.max(0,clipEnd-0.5))*1000)/1000;
  const [region,setRegion]=useState(stored?.range.region??fullFrame);
  const [start,setStart]=useState(String(stored?.range.start??initialStart));
  const [end,setEnd]=useState(String(stored?.range.end??Math.min(initialStart+5,clipEnd)));
  const [drawing,setDrawing]=useState(false);
  const [drawn,setDrawn]=useState<MotionRange["region"]|null>(null);
  const [formError,setFormError]=useState("");
  const pointerStart=useRef<[number,number]|null>(null);
  const video=useRef<HTMLVideoElement>(null);
  const title=useId();
  const client=useQueryClient();
  const scan=useMutation({ mutationFn:(range:MotionRange)=>api.analyzeCollectionMotion({id:item.id,range}),
    onSuccess:analysis=>client.setQueryData(["collection-motion",item.id],{analysis}),
  });
  const analysis=scan.data??stored;
  const [x,y,w,h]=drawn??region;
  const seek=(time:number)=>{
    if(!video.current?.readyState) return;
    video.current.pause();
    video.current.currentTime=time;
  };
  const pointAt=(event:PointerEvent<HTMLDivElement>):[number,number]=>{
    const bounds=event.currentTarget.getBoundingClientRect();
    const percent=(n:number)=>Math.round(Math.min(100,Math.max(0,n))*100)/100;
    return [percent((event.clientX-bounds.left)*100/bounds.width),percent((event.clientY-bounds.top)*100/bounds.height)];
  };
  const boxAt=(event:PointerEvent<HTMLDivElement>):MotionRange["region"]|null=>{
    if(!pointerStart.current) return null;
    const [a,b]=pointerStart.current;
    const [c,d]=pointAt(event);
    return [Math.min(a,c),Math.min(b,d),Math.abs(a-c),Math.abs(b-d)];
  };
  return <div className="motion-editor">
    <div>
      <div className="motion-player" style={{aspectRatio:aspect,width:`min(100%, ${22*aspect}rem)`}}>
        <video ref={video} src={`/collection-media/${item.media.file}`} aria-label="动作参考片段" preload="metadata" controls={!drawing}
          playsInline muted onLoadedMetadata={()=>seek(Number(start))}/>
        <div className="motion-selection" aria-hidden="true" style={{left:`${x}%`,top:`${y}%`,width:`${w}%`,height:`${h}%`}}/>
        {drawing?<div className="motion-picker" aria-hidden="true"
          onPointerDown={event=>{
            if(!event.isPrimary||event.button!==0) return;
            pointerStart.current=pointAt(event);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event=>{if(event.isPrimary) setDrawn(boxAt(event));}}
          onPointerUp={event=>{
            if(!event.isPrimary) return;
            const box=boxAt(event);
            if(box&&box[2]>=5&&box[3]>=5) {setRegion(box.map(value=>Math.round(value*100)/100) as MotionRange["region"]);setDrawing(false);}
            pointerStart.current=null;setDrawn(null);
          }}
          onPointerCancel={()=>{pointerStart.current=null;setDrawn(null);}}/>:null}
      </div>
      <div className="collection-actions motion-pick-actions">
        <button type="button" className="app-button" aria-pressed={drawing} disabled={scan.isPending} onClick={()=>{
          video.current?.pause();setDrawing(!drawing);setDrawn(null);pointerStart.current=null;
        }}>{drawing?"结束画面框选":"在画面框选"}</button>
        <button type="button" className="app-button" disabled={scan.isPending} onClick={()=>setRegion(fullFrame)}>使用全画面</button>
      </div>
      {drawing?<p className="motion-subtle">在画面拖出观察框，或用下方百分比调整。</p>:null}
      <form className="motion-form" aria-labelledby={title} onSubmit={event=>{
        event.preventDefault();
        const parsed=motionRange.safeParse({start:Number(start),end:Number(end),region});
        if(!parsed.success) {setFormError(parsed.error.issues[0]?.message??"请检查拆解区间");return;}
        setFormError("");setDrawing(false);video.current?.pause();scan.mutate(parsed.data);
      }}>
        <fieldset disabled={scan.isPending}><legend id={title}>拆解区间 · {seconds(duration)} 秒</legend>
          <div className="motion-inputs">
            <label>起点（秒）<input name="start" type="number" min="0" max={clipEnd} step=".001" required value={start} onChange={event=>setStart(event.target.value)}/></label>
            <button type="button" className="app-button" onClick={()=>{if(video.current)setStart((Math.floor(video.current.currentTime*1000)/1000).toString());}}>取当前为起点</button>
            <label>终点（秒）<input name="end" type="number" min="0" max={clipEnd} step=".001" required value={end} onChange={event=>setEnd(event.target.value)}/></label>
            <button type="button" className="app-button" onClick={()=>{if(video.current)setEnd((Math.floor(video.current.currentTime*1000)/1000).toString());}}>取当前为终点</button>
          </div>
        </fieldset>
        <fieldset disabled={scan.isPending}><legend>观察框（%）</legend>
          <div className="motion-box-inputs">
            {["左","上","宽","高"].map((label,i)=><label key={label}>{label}
              <input name={`region_${i}`} type="number" min={i<2?0:5} max={100} step=".01" required value={region[i]} onChange={event=>{
                const updated=[...region] as MotionRange["region"];
                updated[i]=Number(event.target.value);
                setRegion(updated);
              }}/>
            </label>)}
          </div>
        </fieldset>
        <button type="submit" className="app-button is-primary" disabled={scan.isPending}>拆解动作</button>
        <small className="motion-subtle">一次取样 0.5–{motionMaxSeconds} 秒。单镜头和固定主体更容易判断。</small>
        {formError||scan.isError?<p role="alert">{formError||scan.error?.message}</p>:null}
        {scan.isPending?<p role="status">FFmpeg 正在取样，Forma 正在计算动作标记…</p>:null}
      </form>
    </div>
    <section aria-label="拆解结果">
      <h4>拆解结果</h4>
      {analysis?<>
        <p className="motion-subtle">FFmpeg · {analysis.frames} 张取样帧 · 参考视频 {seconds(analysis.range.start)}–{seconds(analysis.range.end)} 秒</p>
        <MotionMarks analysis={analysis} onLocate={point=>seek(referenceSecond(analysis,point))}
          onReviewFrame={frame=>seek(referenceSecond(analysis,{frame}))}/>
        {analysis.points.length&&!scan.isPending?<AttachMotion key={analysis.id} item={item} analysis={analysis}/>:null}
      </>:<p className="motion-subtle">完成拆解后在这里查看关键帧。</p>}
    </section>
  </div>;
}

export function CollectionMotion({item}: {item:VideoEntry}) {
  const [open,setOpen]=useState(false);
  const info=useQuery({queryKey:["motion-video",item.id],queryFn:()=>api.probeCollectionMotion({id:item.id}),enabled:open});
  const result=useQuery({queryKey:["collection-motion",item.id],queryFn:()=>api.getCollectionMotion({id:item.id}),enabled:open});
  return <details className="motion-disclosure" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>参考动作拆解{item.motion_ready?" · 已分析":""}</summary>
    {open?info.isError||result.isError?<p role="alert">{info.error?.message??result.error?.message}</p>
      :info.data&&result.data?<MotionAnalysisForm item={item} {...info.data} stored={result.data.analysis}/>
        :<p role="status">正在读取参考视频…</p>:null}
  </details>;
}

export function DesignMotion({reference,pending,onRemove}:{reference:MotionReference;pending:boolean;onRemove:()=>void}) {
  const [armed,setArmed]=useState(false);
  return <details className="motion-disclosure">
    <summary>参考动作 · {reference.title}</summary>
    <p className="motion-subtle">成片从第 {reference.target_start_frame} 帧对照。拆解快照保存在本次设计修订中。</p>
    <MotionMarks analysis={reference.analysis}/>
    <button className="app-button" type="button" disabled={pending} onClick={()=>armed?onRemove():setArmed(true)}>{armed?"确认解除参考":"解除参考"}</button>
    {armed?<button className="app-button" type="button" disabled={pending} onClick={()=>setArmed(false)}>取消</button>:null}
  </details>;
}
