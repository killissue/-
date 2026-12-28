import { designResourceHref } from "../../../../shared/annotation-resources";
import { styleLabels,type StyleKind } from "../../../../shared/reverse-style";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { archiveReverseSkill, skillCover, buildReverseSkill, defaultSkillName, reverseSkillDigest, reverseSkillMap, methodTime, packageSummary, validSkillName,
  type Method, type ReferenceScene, type ReversePacket } from "../../../../shared/reverse-package";
import "./reverse-package.css";
import { apiFetch } from "../../control-auth";

async function loadPacket(projectId:number,signal:AbortSignal):Promise<ReversePacket> {
  const response=await apiFetch("/api/reverse-video/export?project="+projectId,{signal,cache:"no-store"});
  const body=await response.json();
  if(!response.ok || !body.ok || body.data?.schema!=="director-reverse-distillation/v1")
    throw Error(body.error ?? "读取逆向资料失败。");
  return body.data;
}
function usePacket(projectId:number,enabled:boolean) {
  return useQuery({queryKey:["reverse-package",projectId],enabled,staleTime:0,
    queryFn:({signal})=>loadPacket(projectId,signal)});
}

async function downloadArchive(kit:ReturnType<typeof buildReverseSkill>,jpeg?:string) {
  const bytes=await archiveReverseSkill(kit,jpeg ? Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0)) : undefined);
  const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:"application/zip"}));
  const a=document.createElement("a");
  a.href=url;
  a.download=kit.slug+".zip";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function StylePending({kind}:{kind:StyleKind}) {
  return <p className="rm-pending" role="status">尚未提炼{styleLabels[kind]}。{kind==="visual"
    ?"请让 AI 查看原片和标注，提炼造型、配色、运镜与动作规律。"
    :"请让 AI 听原片旁白或阅读实际台词，提炼叙述口吻、句式和节奏。"}</p>;
}

export function SkillExport({projectId,disabled,beforeOpen,initialKind="visual"}:{
  projectId:number;disabled?:boolean;beforeOpen?:()=>void;initialKind?:StyleKind;
}) {
  const [open,setOpen]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const titleId=useId();
  const [kind,setKind]=useState<StyleKind>(initialKind);
  const [name,setName]=useState(defaultSkillName(projectId,initialKind));
  const packet=usePacket(projectId,open);
  const profile=packet.data?.styles?.[kind];
  const [omitCover,setOmitCover]=useState(false);
  const cover=useMemo(()=>packet.data && skillCover(packet.data,kind),[packet.data,kind]);
  const poster=useQuery({
    queryKey:["reverse-skill-poster",projectId,cover?.id,cover?.second],
    enabled:open && !!cover && !omitCover && !packet.isFetching,
    staleTime:Infinity, retry:false,
    queryFn:async({signal}):Promise<string>=>{
      const res=await apiFetch("/api/reverse-video/skill-poster?project="+projectId,{
        method:"POST",headers:{"Content-Type":"application/json"},signal,
        body:JSON.stringify({id:cover!.id,second:cover!.second}),
      });
      const body=await res.json();
      if(!res.ok || !body.ok) throw Error(body.error || "参考图读取失败。");
      return body.data;
    },
  });
  const action=useMutation({mutationFn:async(operation:"download"|"install")=>{
    if(!packet.data || packet.isError || packet.isFetching) throw Error("请等资料读取完成。");
    const kit=buildReverseSkill(packet.data,name,kind,omitCover);
    if(operation==="download") {
      await downloadArchive(kit,kit.cover ? poster.data : undefined);
      return {kind:"download" as const};
    }
    const response=await apiFetch("/api/reverse-video/install-skill?project="+projectId,{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({slug:name,kind,omitCover,digest:await reverseSkillDigest(kit)}),
    });
    const body=await response.json();
    if(!response.ok || !body.ok) throw Error(body.error || "安装失败，请重试。");
    return {kind:"install" as const, id:body.data.id as string, reused:Boolean(body.data.reused)};
  }});
  const blocked=!!cover && !omitCover && !poster.data || packet.isFetching || packet.isError || !profile || !validSkillName(name) || action.isPending;
  const choose=(next:StyleKind)=>{
    action.reset();setOmitCover(false);setKind(next);setName(defaultSkillName(projectId,next));
  };
  useEffect(()=>{if(open) dialog.current?.showModal()},[open]);
  return <>
    <button className="app-button is-primary" type="button" disabled={disabled} onClick={()=>{
      beforeOpen?.();choose(initialKind);setOpen(true);
    }}>导出 Skill</button>
    {open && <dialog className="reverse-export-dialog" ref={dialog} aria-labelledby={titleId}
      onClose={()=>setOpen(false)} onCancel={e=>{if(action.isPending)e.preventDefault()}}>
      <form onSubmit={e=>{e.preventDefault();if(!blocked)action.mutate("download")}}>
        <h2 id={titleId}>导出 Skill</h2>
        <div className="rm-switch" role="group" aria-label="导出风格">
          {(["visual","script"] as const).map(key=><button type="button" key={key} disabled={action.isPending} aria-pressed={kind===key}
            onClick={()=>{if(key!==kind)choose(key)}}>{styleLabels[key]}</button>)}
        </div>
        {packet.isError ? <p role="alert">{packet.error.message} <button className="app-button" type="button" onClick={()=>void packet.refetch()}>重试</button></p>
          : packet.isFetching || !packet.data ? <p role="status">正在核对项目资料…</p>
          : !profile ? <StylePending kind={kind}/> : <>
          <p><strong>{profile.name}</strong> · {profile.rules.length} 条候选规律</p>
          <p>{profile.description}</p>
          {cover && !omitCover && <figure className="reverse-cover">
            {poster.data ? <>
              <img src={"data:image/jpeg;base64,"+poster.data} alt={profile.name+"参考画面"} />
              <figcaption>展示参考图 · {cover.second.toFixed(2)} 秒</figcaption>
            </> : poster.isError ? <p role="alert">{poster.error.message}{" "}
              <button type="button" className="app-button" onClick={()=>void poster.refetch()}>重试</button>{" "}
              <button type="button" className="app-button" onClick={()=>setOmitCover(true)}>不带图继续</button>
            </p> : <p role="status">正在提取参考画面…</p>}
          </figure>}
          <p>包含{styleLabels[kind]}、思维导图、证据时间{cover && !omitCover ? "和上方参考图" : ""}，不附原视频和原稿。</p>
          <p>安装后可在「设计资料库 → 逆向 Skill」查看和引用。</p>
          <details className="reverse-options">
          <summary>导出选项</summary>
          <label>Skill 名称<input aria-label="Skill 名称" required maxLength={63} readOnly={action.isPending} value={name}
            onChange={e=>{action.reset();setName(e.target.value)}}/></label>
          {!validSkillName(name) && <p role="alert">请用小写字母、数字和单个连字符，首尾用字母或数字，避开系统保留名。</p>}
          </details>
          {action.data?.kind==="download" && <p role="status">已生成 {name}.zip。</p>}
          {action.data?.kind==="install" && <p role="status">{action.data.reused ? "相同内容已在设计资料库。" : "已安装到设计资料库。"}{" "}
            <a className="underline" href={designResourceHref(action.data.id)}>查看设计资料</a></p>}
          {action.isError && <p role="alert">{action.error.message}</p>}
        </>}
        <div className="reverse-export-actions">
          <button type="button" className="app-button" disabled={action.isPending} onClick={()=>dialog.current?.close()}>关闭</button>
          <button type="button" className="app-button" disabled={blocked || action.data?.kind==="install"}
            onClick={()=>action.mutate("install")}>{action.isPending && action.variables==="install"?"安装中…":"安装到设计资料库"}</button>
          <button type="submit" className="app-button is-primary" disabled={blocked}>
            {action.isPending && action.variables==="download"?"打包中…":"下载 Skill ZIP"}</button>
        </div>
      </form>
    </dialog>}
  </>;
}

type Section="methods"|"shots"|"marks"|"studies"|"sources";
function timestamp(projectId:number,scene:ReferenceScene,second?:number) {
  if(!scene.source)return null;
  const href="?module=runs&"+new URLSearchParams({project:String(projectId),clip:scene.source.id,second:String(second??scene.source.start)});
  return <a href={href}>{second===undefined?methodTime(scene):second.toFixed(2)+" 秒"} ↗</a>;
}
function methodBranch(projectId:number,m:Method,index:number) {
  const profile=m.study?.strengths;
  return <li key={index}>
    <span className="rm-meta">{m.verified?"已验证":"候选"} · {m.study?.title || m.scenes[0]?.title}</span>
    <strong>{m.rule}</strong>
    {profile && <p>适用条件　{profile.conditions}<br/>失效边界　{profile.failure_bounds}</p>}
    {m.study?.trial && <p>迁移对照　{m.study.trial.trial.original_subject} → {m.study.trial.trial.transfer_subject}
      <br/>检查　{m.study.trial.trial.check}</p>}
    {profile && <p>判断依据　{profile.evidence}</p>}
    {m.scenes.map(s=><div className="rm-source" key={s.id}>
      {timestamp(projectId,s)} {s.style_goals.intent || s.title}
    </div>)}
  </li>;
}

function Branches({data,projectId}:{data:ReversePacket;projectId:number}) {
  const {candidates,verified,marks,views,regions,prompts}=packageSummary(data);
  const sections:{key:Section;name:string;count:number;hint:string}[]=[
    {key:"methods",name:"原片观察",count:candidates.length,hint:"这些是单片观察。点击时间回看原片。"},
    {key:"shots",name:"镜头与动作",count:views.length,hint:"按片段记录画面、运镜、动作和声音。"},
    {key:"marks",name:"标注证据",count:marks.length,hint:regions+" 个画面标注 · "+(marks.length-regions)+" 个时刻标记 · "+prompts+" 条分析要求"},
    {key:"studies",name:"验证记录",count:data.studies.length,hint:verified.length+" 条方法已验证。仅统计已确认且对照证据可核对的研究。"},
    {key:"sources",name:"原片与文稿",count:data.references.length,hint:"此处的原片与文稿仅供查阅。"},
  ];
  const [selected,setSelected]=useState<Section>();
  const current=sections.find(s=>s.key===selected) ?? (verified.length?sections[3]:sections.find(s=>s.count)) ?? sections[4]!;
  const panel=useId();
  const row=sections.indexOf(current);
  return <div className="rm-tree">
    <div className="rm-branches" role="group" aria-label="资料分支">
      <div className="rm-root"><small>逆向资料包</small><strong>项目 {data.title}</strong><small>{data.scenes.length} 个片段</small></div>
      <svg viewBox="0 0 60 100" preserveAspectRatio="none" aria-hidden="true">
        {sections.map(({key},i)=><path key={key} d={"M0 50 C32 50 22 "+(i*20+10)+" 60 "+(i*20+10)}
          vectorEffect="non-scaling-stroke" className={i===row?"selected":""}/>)}
      </svg>
      <div className="rm-nodes">
        {sections.map(s=><button type="button" key={s.key} aria-controls={panel} aria-pressed={s.key===current.key}
          onClick={()=>setSelected(s.key)}><span>{s.name}</span><b>{s.count}</b></button>)}
      </div>
    </div>
    <div className="rm-detail" id={panel} aria-label={current.name} role="region">
      <div className="rm-legend"><h4>{current.name}</h4><p>{current.hint}</p></div>
      <ul key={current.key} tabIndex={0}>
        {current.key==="methods" && (candidates.length ? candidates.map((m,i)=>methodBranch(projectId,m,i)) :
          <li>还没有提炼出手法。标注画面后，可以请 AI 根据标注总结值得复用的做法。</li>)}
        {current.key==="shots" && (views.length ? views.map(s=><li key={s.id}>
          <strong>{s.title}　{timestamp(projectId,s)}</strong>
          {Object.entries({运镜:s.style_goals.camera,动作:s.production.motion,视觉:s.style_goals.style,材质:s.style_goals.material,声音:s.production.sound})
            .map(([label,text])=>text && <p key={label}><b>{label}</b>　{text}</p>)}
        </li>) : <li>暂无镜头或动作观察。</li>)}
        {current.key==="marks" && (marks.length ? marks.map(({scene,mark,anchor})=>
          <li key={scene.id+":"+mark.name}>
            <span className="rm-meta">{scene.title} · {timestamp(projectId,scene,anchor.second)}</span>
            <strong>{mark.note || "画面重点"}</strong>
            {mark.prompt && <p>分析要求　{mark.prompt}</p>}
          </li>) : <li>在工作台标注元素后，原片时间和分析要求会出现在这里。</li>)}
        {current.key==="studies" && (data.studies.length?data.studies.map((s,i)=>{
          const method=verified.find(m=>m.study===s);
          return method ? methodBranch(projectId,method,i) : <li key={i}><strong>{s.title} · 待验证</strong>
            {s.evidence?.issue && <p>{s.evidence.issue}</p>}
            <p>{s.trial?.trial.rule || s.strengths?.means}</p>
            {s.observations.map((o,j)=><p key={j}>{o.location}　{o.text}</p>)}</li>;
        }):<li>尚无验证记录。用原题和另一题材分别做对照，保留试样并确认结果后，才能判断手法是否适合迁移。</li>)}
        {current.key==="sources" && <>
          {data.references.map(r=><li key={r.id}><strong>{r.title}</strong><a href={"?module=runs&project="+projectId+"&clip="+r.id}>{r.duration.toFixed(2)} 秒 · 回看原片 ↗</a></li>)}
          <li><strong>原片文稿</strong><p>{data.script.trim() || "暂无已保存的文稿"}</p></li>
        </>}
      </ul>
    </div>
  </div>;
}

export function ReverseMindMap({projectId,active}:{projectId:number;active:boolean}) {
  const packet=usePacket(projectId,active);
  const [section,setSection]=useState<StyleKind|"sources">("visual");
  const profile=section==="sources"?undefined:packet.data?.styles?.[section];
  const skillMap=useMemo(()=>profile ? reverseSkillMap(profile,defaultSkillName(projectId,profile.kind)) : "",
    [profile,projectId]);
  return <section className="reverse-map" aria-label="逆向资料包思维导图">
    <header>
      <div className="rm-switch" role="group" aria-label="思维导图">
        {(["visual","script","sources"] as const).map(key=>
          <button type="button" key={key} aria-pressed={section===key} onClick={()=>setSection(key)}>
            {key==="sources"?"逆向资料导图":styleLabels[key]}
          </button>)}
      </div>
      <SkillExport projectId={projectId} initialKind={section==="sources"?"visual":section}/>
    </header>
    {packet.isError?<p role="alert">{packet.error.message} <button className="app-button" onClick={()=>void packet.refetch()}>重试</button></p>:
      !packet.data?<p role="status">正在读取逆向资料…</p>:
      section==="sources"?<Branches data={packet.data} projectId={projectId}/>:
      !profile?<StylePending kind={section}/>:<>
        <p className="rm-description">{profile.description}</p>
        <iframe className="rm-skill" title="Skill 思维导图" sandbox="" srcDoc={skillMap}/>
      </>}
  </section>;
}
