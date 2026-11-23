import { motionFps, motionKinds, type MotionAnalysis } from "../../shared/motion-reference";
import "./motion-reference.css";

type Point=MotionAnalysis["points"][number];
export const referenceSecond=(analysis:MotionAnalysis,point:Point)=>analysis.range.start+point.frame/motionFps;

export function MotionMarks({analysis,onLocate,available}: {
  analysis: MotionAnalysis; onLocate?:(point:Point)=>void; available?:(point:Point)=>boolean;
}) {
  return analysis.points.length ? <ol className="motion-marks" aria-label="动作标记">
    {analysis.points.map(point=>{
      const label=<><img src={`data:image/png;base64,${point.thumbnail}`} alt="" width={128} height={72}
        style={{aspectRatio:analysis.aspect,inlineSize:`min(100%, ${7*analysis.aspect}rem)`}}/>
        <strong>{motionKinds[point.kind]}</strong><small>{referenceSecond(analysis,point).toFixed(2)} 秒</small></>;
      return <li key={point.kind}>{onLocate?<button type="button" disabled={available&&!available(point)} onClick={()=>onLocate(point)}>{label}</button>:<div>{label}</div>}</li>;
    })}
  </ol> : <p role="status">观察框内没有测到持续的动作。可以缩小观察框，或换一个时间段。</p>;
}
