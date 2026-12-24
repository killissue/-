import {useEffect, useRef, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {api,type ApiResponse} from "../api";

type Details=ApiResponse<typeof api,"listShotControls">;
type Preview=NonNullable<ApiResponse<typeof api,"planShotChange">["preview"]>;
type Job=ApiResponse<typeof api,"getShotTrial">;
type Props={details:Details;refresh:()=>void};
const identity=(d:Details)=>({run_id:d.run_id,scene_id:d.scene_id});
const version=(n:number)=>n?"修订 "+n:"冻结原版";

function Evidence({video}:{video:string}) {
  return <video className="lp-evidence" aria-label="已验证的左右对照" controls playsInline muted
    src={"data:video/mp4;base64,"+video}/>;
}

export function VerifyChoice({details,preview,index,label,refresh}:Props&{preview:Preview;index:number;label:string}) {
  const [busy,setBusy]=useState(false);
  const [job,setJob]=useState<Job>();
  const [reason,setReason]=useState("");
  const [error,setError]=useState("");
  const active=useRef(true);
  const request=useRef(crypto.randomUUID());
  const control=details.controls.find(c=>c.key===label)!;
  const value=preview.trials[index]![label]!;
  useEffect(()=>{
    active.current=true;
    return ()=>{
      active.current=false;
      // Verification is now a durable, explicitly started job. Closing one
      // viewer must not cancel work another viewer may be awaiting.
    };
  },[]);
  async function verify(){
    setBusy(true);setError("");setJob(undefined);
    try {
      const plan=await api.planShotChange({...identity(details),object_id:control.object_id,control:label,
        intent:"试改"+control.label,expected_revision:details.revision!,timebase:"scene",fps:details.fps!,
        span:[preview.start,preview.end],variants:[value],target:"video",
        preserve:details.scene_objects!.filter(id=>!control.affects.includes(id))});
      if(!plan.execution)throw Error([...plan.missing,plan.next].join(" · "));
      if(!active.current)return;
      const saved=(await api.listShotTrials(identity(details))).jobs.find(j=>j.execution.plan_hash===plan.execution!.plan_hash);
      if(!active.current)return;
      let result=await api.runShotTrials({execution:plan.execution,request_key:saved?.request_key??crypto.randomUUID(),
        ...(saved&&{resume:true})});
      const job_id=result.job_id;
      if(!active.current)return;
      while(["queued","running"].includes(result.status)&&active.current){
        setJob(result);
        await new Promise(resolve=>setTimeout(resolve,450));
        if(!active.current)return;
        result=await api.getShotTrial({job_id});
      }
      if(!active.current)return;
      if(result.status==="failed")throw Error(result.error);
      if(result.status==="ready")result=await api.getShotTrial({job_id,trial:1});
      setJob(result);
      request.current=crypto.randomUUID();
    } catch(e){setJob(undefined);setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function adopt(){
    if(!job?.video||!reason.trim())return;
    setBusy(true);setError("");
    try {
      await api.adoptShotTrial({...identity(details),expected_revision:details.revision!,
        job_id:job.job_id,trial:1,media_hash:job.completed[0]!.media_hash,request_key:request.current,
        reason:reason.trim(),actor:"user"});
      refresh();
    } catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const verified=job?.status==="ready"&&job.video&&job.completed[0];
  return <div className="lp-stack lp-revision">
    {verified?<><p>已核对 {preview.end-preview.start} 帧，{verified.changed_frames} 帧有变化。左侧为基准，右侧为候选 {index+1}。</p>
      <Evidence video={job.video!}/>
      <div className="lp-row">
        <label>选择理由 <input className="lp-reason" value={reason} maxLength={300} disabled={busy}
          placeholder="记录这次选择的依据" onChange={e=>setReason(e.target.value)}/></label>
        <button type="button" className="lp-action" disabled={busy||!reason.trim()} onClick={()=>void adopt()}>
          采用候选 {index+1} · {value} {control.unit}</button>
      </div>
      <p>采用后新增镜头修订，交付批次与验收状态保持原样。</p></>:
      <div className="lp-row">
        <button type="button" disabled={busy} className="lp-action" onClick={()=>void verify()}>
          {busy?job?.status==="queued"?"等待试演…":job?.phase==="encoding"?"编码中…":job?.phase==="rendering"?"绘制中…":"逐帧验证中…":"验证候选 "+(index+1)}</button>
        {busy&&job&&<button type="button" onClick={()=>void api.cancelShotTrial({job_id:job.job_id}).catch(e=>setError(e.message))}>取消验证</button>}
        <span>{job?.status==="cancelled"?"已取消，未采用；再次验证可续跑":"只验证当前选择，核对视频后再采用"}</span>
      </div>}
    {error&&<div role="alert">{error} <button type="button" onClick={refresh}>刷新版本</button></div>}
  </div>;
}

export function ShotHistory({details,refresh}:Props) {
  const shot=identity(details);
  const [at,select]=useState<number>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const {data,error:readError}=useQuery({queryKey:["shot-revisions",shot.run_id,shot.scene_id,at??0,details.revision],
    queryFn:()=>api.listShotRevisions({...shot,evidence_sequence:at}),retry:false});
  async function restore(n:number){
    setBusy(true);setError("");
    try {
      await api.restoreShotRevision({...shot,actor:"user",expected_revision:details.revision!,request_key:crypto.randomUUID(),
        restore_sequence:n,reason:"恢复到"+version(n)});
      refresh();
    } catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const current=data?.items[0];
  const canRestore=details.can_adopt&&details.revision===current?.revision;
  return <>
    {current&&<div className="lp-stack lp-revision">
      <div className="lp-row">
        <strong>当前{version(current.sequence)}</strong>
        {canRestore&&<button type="button" disabled={busy} onClick={()=>void restore(current.sequence-1)}>撤销本次修订</button>}
      </div>
      <details><summary>修订历史与原件</summary>
        {data.items.map(r=><div key={r.sequence} className="lp-row lp-entry">
          <span>{version(r.sequence)} · {r.reason}</span>
          {r.evidence&&<button type="button" onClick={()=>select(r.sequence)}>回看修订 {r.sequence}</button>}
          {canRestore&&r.sequence<current.sequence&&<button type="button" disabled={busy} onClick={()=>void restore(r.sequence)}>恢复修订 {r.sequence}</button>}
        </div>)}
        {canRestore&&current.sequence>1&&<button type="button" disabled={busy} onClick={()=>void restore(0)}>恢复冻结原版</button>}
        {data.video&&<><p>修订 {at} · 归档对照</p><Evidence video={data.video}/></>}
      </details>
    </div>}
    {(error||readError)&&<div role="alert">{error||readError?.message} <button type="button" onClick={refresh}>刷新版本</button></div>}
  </>;
}
