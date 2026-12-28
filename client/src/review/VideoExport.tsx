import { useEffect, useRef, useState } from "react";
import { videoExportSize, videoQualities } from "../../../shared/export-timing.mjs";
import "./video-export.css";
import { apiFetch } from "../control-auth";

type Quality = keyof typeof videoQualities;
type Media = { width:number; height:number; fps:number; bytes:number; audio:boolean };
type Job = { id:string; state:"working"|"ready"|"failed"|"cancelled"; quality:Quality;
  progress:number; width:number; height:number; bytes?:number; error?:string };
type Props = { runId:number; batchId:string; videoRef:string; label:string; href:string; onOpen:()=>void };

async function post<T>(body:object):Promise<T> {
  const response = await apiFetch("/api/video-export", {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
  });
  const result = await response.json();
  if (!result.ok) throw new Error(result.error || "视频导出失败");
  return result.data;
}
const size = (bytes:number) => bytes < 1048576 ? Math.ceil(bytes/1024)+" KB" : (bytes/1048576).toFixed(1)+" MB";
const message = (error:unknown) => error instanceof Error ? error.message : "连接失败，请重试";

export function VideoExport({runId,batchId,videoRef,label,href,onOpen}:Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [media,setMedia] = useState<Media>();
  const [quality,setQuality] = useState<Quality|"original">("original");
  const [job,setJob] = useState<Job>();
  const [starting,setStarting] = useState(false);
  const [error,setError] = useState("");
  const source = {run_id:runId,source:{batch_id:batchId,ref:videoRef}};
  const working = job?.state === "working";
  const busy = starting || working;
  const ready = job?.state === "ready";
  const filename = label.replace(/[<>:"/\\|?*]/g,"_").slice(0,80);
  function open() {
    onOpen();
    dialog.current?.showModal();
    if (busy) return;
    setError("");
    if (ready) {
      void post<Job>({op:"status",id:job.id}).then(setJob).catch(e=>{setJob(undefined);setError(message(e));});
    } else {
      void post<Media>({op:"info",...source}).then(setMedia).catch(e=>setError(message(e)));
    }
  }
  useEffect(()=>{
    if (!working) return;
    let stale=false;
    let timer:number;
    async function poll() {
      try {
        const result=await post<Job>({op:"status",id:job?.id});
        if (stale) return;
        setJob(result);
        if (result.state==="working") timer=window.setTimeout(poll,600);
      } catch(e) {
        if (!stale) { setError(message(e)); setJob(undefined); }
      }
    }
    timer=window.setTimeout(poll,400);
    return ()=>{stale=true;window.clearTimeout(timer);};
  },[working,job?.id]);

  async function start() {
    setError(""); setStarting(true);
    try { setJob(await post<Job>({op:"start",...source,quality})); }
    catch(e) { setError(message(e)); }
    finally { setStarting(false); }
  }

  return <>
    <button type="button" className="app-button workbench-export" aria-haspopup="dialog" onClick={open}>
      {working ? "导出中 "+job.progress+"%" : "导出视频"}
    </button>
    <dialog ref={dialog} className="video-export" aria-label="导出视频" onKeyDown={e=>e.stopPropagation()}>
      <header><strong>导出视频</strong>
        <button type="button" className="app-button" aria-label="关闭" onClick={()=>dialog.current?.close()}>×</button>
      </header>
      <p title={label}>{label}</p>
      <fieldset disabled={busy} aria-label="导出品质">
        <label>
          <input type="radio" name="quality" checked={quality==="original"}
            onChange={()=>{setQuality("original");setJob(undefined);setError("");}}/>
          <b>原片</b><span>{media ? media.width+" × "+media.height+" · "+size(media.bytes) : "直接下载"}</span>
        </label>
        {(Object.keys(videoQualities) as Quality[]).map(key=>{
          const profile=videoQualities[key];
          const output=media && videoExportSize(media.width,media.height,key);
          return <label key={key}>
            <input type="radio" name="quality" value={key} checked={quality===key} disabled={!media}
              onChange={()=>{setQuality(key);setJob(undefined);setError("");}}/>
            <b>{profile.label} · {output && Math.max(output.width,output.height)<profile.width ? "最高 " : ""}{key}</b>
            <span>{output ? output.width+" × "+output.height : "—"}</span>
          </label>;
        })}
      </fieldset>
      <small>{media?.fps ? media.fps+" fps · " : ""}右侧为实际尺寸，保留原帧率，不放大原片</small>
      <footer>
        <div role="status">
          {error || job?.error || (working ? "导出中 "+job.progress+"%" :
            ready ? size(job.bytes!)+" · 1 小时内下载" :
            quality==="original" ? "无需转码" : "MP4 · H.264"+(media?.audio?" · AAC "+videoQualities[quality].audio+"k":""))}
          {working && <progress max="100" value={job.progress}/>}
        </div>
        {working ? <button type="button" className="app-button" onClick={()=>{
          void post({op:"cancel",id:job.id}).catch(e=>setError(message(e)));
        }}>取消导出</button> :
        ready ? <a className="app-button" href={"/api/video-export/"+job.id+".mp4"}
          download={filename+"_"+job.width+"x"+job.height+".mp4"}>下载 MP4</a> :
        quality==="original" ? <a className="app-button" href={href} download>下载原片</a> :
        <button className="app-button" type="button" disabled={starting||!media} onClick={start}>{starting?"准备中…":"开始导出"}</button>}
      </footer>
    </dialog>
  </>;
}
