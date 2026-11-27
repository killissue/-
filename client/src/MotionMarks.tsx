import { useId, useState } from "react";
import { motionFps, motionKinds, type MotionAnalysis } from "../../shared/motion-reference";
import "./motion-reference.css";

type Point=MotionAnalysis["points"][number];
type Still=Pick<Point,"frame"|"thumbnail">;
export const referenceSecond=(analysis:MotionAnalysis,point:Pick<Point,"frame">)=>analysis.range.start+point.frame/motionFps;

function EvidenceFrame({analysis,still,label,onReviewFrame}: {
  analysis:MotionAnalysis; still:Still; label:string; onReviewFrame?:(frame:number)=>void;
}) {
  const [left,top,width,height]=analysis.range.region;
  const visual=<>
    <span className="motion-evidence-image" style={{aspectRatio:analysis.aspect}}>
      <img src={`data:image/png;base64,${still.thumbnail}`} alt="" />
      <span aria-hidden="true" className="motion-selection" style={{
        left:`${left}%`,top:`${top}%`,width:`${width}%`,height:`${height}%`,
      }}/>
    </span>
    <strong>{label}</strong><small>{referenceSecond(analysis,still).toFixed(3)} 秒</small>
  </>;
  return onReviewFrame?<button type="button" onClick={()=>onReviewFrame(still.frame)}>{visual}</button>:<div>{visual}</div>;
}

export function MotionMarks({analysis,onLocate,available,onReviewFrame}: {
  analysis: MotionAnalysis; onLocate?:(point:Point)=>void; available?:(point:Point)=>boolean;
  onReviewFrame?:(frame:number)=>void;
}) {
  const [selection,setSelection]=useState<{id:string;kind:Point["kind"]}>();
  const detailId=useId();
  const selected=selection?.id===analysis.id?analysis.points.find(point=>point.kind===selection.kind):undefined;
  if(!analysis.points.length) return <p role="status">观察框内未检出足够的像素变化，不代表主体没动。可以缩小观察框，或换一个时间段。</p>;
  return <>
    <p className="motion-subtle">自动标记只反映像素变化，不是已确认的动作。点标记看前后证据，再结合主体位置和运镜判断。</p>
    <ol className="motion-marks" aria-label="画面变化候选">
      {analysis.points.map(point=>{
        const locate=onLocate&&(!available||available(point));
        const show=!!point.evidence;
        const label=<><img src={`data:image/png;base64,${point.thumbnail}`} alt="" width={128} height={72}
          style={{aspectRatio:analysis.aspect,inlineSize:`min(100%, ${7*analysis.aspect}rem)`}}/>
          <strong>{motionKinds[point.kind]}</strong><small>{referenceSecond(analysis,point).toFixed(3)} 秒</small></>;
        return <li key={point.kind}>{onLocate||show?<button type="button" disabled={!locate&&!show}
          aria-expanded={show?selected===point:undefined} aria-controls={show&&selected===point?detailId:undefined} onClick={()=>{
            if(show) setSelection(current=>current?.id===analysis.id&&current.kind===point.kind?undefined:{id:analysis.id,kind:point.kind});
            if(locate) onLocate(point);
            else if(show) onReviewFrame?.(point.frame);
          }}>{label}</button>:<div>{label}</div>}</li>;
      })}
    </ol>
    {selected?.evidence?<section id={detailId} className="motion-evidence" aria-label={`${motionKinds[selected.kind]}的证据`}>
      <p className="motion-subtle" role="status">{selected.kind==="rebound"
        ? selected.evidence.reversal==="supported"
          ? "画面位移支持反向；尚未确认主体回弹，请排除运镜或其他干扰。"
          : "未确认回弹：未得到可靠的主体反向位移证据。"
        : selected.kind==="settle"
          ? "未确认停稳：像素变化变弱，不等于主体停止移动。"
          : "仅表示像素变化；请结合画面确认实际发生了什么。"}</p>
      <div className="motion-evidence-frames">
        {selected.evidence.before.frame<selected.frame?<EvidenceFrame analysis={analysis}
          still={selected.evidence.before} label="前一观察帧" {...(onReviewFrame?{onReviewFrame}:{})}/>:null}
        <EvidenceFrame analysis={analysis} still={selected} label="候选帧" {...(onReviewFrame?{onReviewFrame}:{})}/>
        {selected.evidence.after.frame>selected.frame?<EvidenceFrame analysis={analysis}
          still={selected.evidence.after} label="后一观察帧" {...(onReviewFrame?{onReviewFrame}:{})}/>:null}
      </div>
    </section>:null}
    {analysis.points.every(point=>!point.evidence)?<p className="motion-subtle">旧拆解只有候选帧；若原视频仍在，可重新拆解查看前后证据。</p>:null}
  </>;
}
