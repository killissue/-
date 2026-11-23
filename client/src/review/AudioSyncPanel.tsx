import { useCallback, useEffect, useRef, useState } from "react";
import { audioCueTiming, type AudioSyncCue, type AudioSyncReport } from "../../../shared/audio-sync";
import { mediaHref } from "./model";
import "./audio-sync.css";

function direction(value: number) {
  return value < 0 ? "早" : "晚";
}

function offsetLabel(frames: number, milliseconds: number) {
  const frameText = frames ? `${direction(frames)} ${Math.abs(frames)} 帧` : "同帧";
  return milliseconds ? `${frameText} · ${direction(milliseconds)} ${Math.abs(milliseconds)} ms` : frameText;
}

export function AudioSyncPanel({ report, runId, playing, seek }: {
  report:AudioSyncReport;runId:number;playing:boolean;seek:(frame:number)=>void;
}) {
  const [direct,setDirect]=useState(()=>{
    const query=new URLSearchParams(location.search);
    return query.get("audio")==="1"&&Number(query.get("run"))===runId;
  });
  const [active,setActive]=useState("");
  const [error,setError]=useState("");
  const details=useRef<HTMLDetailsElement>(null);
  const audio=useRef<HTMLAudioElement>(null);
  const attempt=useRef(0);
  const stop=useCallback(()=>{
    attempt.current++;
    audio.current?.pause();
    setActive("");
  },[]);
  useEffect(()=>{
    if (playing) stop();
  },[playing,stop]);
  useEffect(()=>{
    const player=audio.current;
    return ()=>{attempt.current++;player?.pause();};
  },[]);
  useEffect(()=>{
    if (direct) details.current?.scrollIntoView({block:"start"});
  },[direct]);

  const audition=(cue:AudioSyncCue)=>{
    const identified=audioCueTiming(report,cue);
    const src=cue.preview_ref&&mediaHref(cue.preview_ref,location.origin);
    const element=audio.current;
    if (!src || !element || !identified) return;
    stop();
    setError("");
    if (active===cue.id) return;
    seek(identified.measuredFrame);
    const current=attempt.current;
    element.src=src;
    setActive(cue.id);
    void element.play().catch(()=>{
      if (attempt.current!==current) return;
      stop();
      setError("无法试听。请重试，或在主播放器中播放有声批次。");
    });
  };
  const evidence=mediaHref(report.evidence_ref,location.origin);
  return <details className="review-audio-sync" ref={details} open={direct||undefined}
    onToggle={event=>{
      if (!event.currentTarget.open) {stop();setDirect(false);}
    }}>
    <summary>声画对齐 <small>{report.cues.length} 个音效标记</small></summary>
    <div className="audio-sync-content">
      <audio ref={audio} preload="none" hidden onEnded={stop}/>
      <ul className="audio-sync-cues" aria-label="声画对齐标记">
        {report.cues.map(cue=>{
          const timing=audioCueTiming(report,cue);
          const running=active===cue.id;
          return <li className="audio-sync-cue" key={cue.id}>
            <div><strong>{cue.label}</strong><span className="audio-sync-anchor">{cue.anchor==="onset"?"对齐声音起点":"对齐声音峰值"}</span></div>
            <dl>
              <div><dt>计划帧</dt><dd>{cue.planned_frame} 帧</dd></div>
              <div><dt>实测帧</dt><dd>{timing?`${timing.measuredFrame} 帧`:"未测得"}</dd></div>
              <div><dt>偏差</dt><dd>{timing?offsetLabel(timing.deltaFrames,timing.deltaMs):"待核对"}</dd></div>
            </dl>
            <div className="audio-sync-actions">
              <button type="button" className="app-button" aria-label={`定位${cue.label}的计划帧`}
                onClick={()=>{stop();setError("");seek(cue.planned_frame);}}>定位计划帧</button>
              {cue.preview_ref?<button type="button" className="app-button is-primary" aria-label={`${running?"停止":"试听"}${cue.label}`}
                onClick={()=>audition(cue)}>{running?"停止":"试听"}</button>:null}
            </div>
          </li>;
        })}
      </ul>
      {error?<p role="alert">{error}</p>:null}
      <footer><p>试听取自成片音轨，并定位到实测帧。</p>
        {evidence?<a href={evidence} download>下载测量依据</a>:null}
      </footer>
    </div>
  </details>;
}
