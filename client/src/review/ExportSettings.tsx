import { useState } from "react";
import { planVideoExport, videoQualities } from "../../../shared/export-timing.mjs";

export function ExportSettings({ runId, timeline }: { runId: number; timeline: { fps: number; total: number } }) {
  const [fps, setFps] = useState<30 | 60>(30);
  const [orientation, setOrientation] = useState<"wide" | "vertical">("wide");
  const [quality, setQuality] = useState<keyof typeof videoQualities>("1080p");
  const [feedback, setFeedback] = useState("");
  let plan: ReturnType<typeof planVideoExport> | undefined;
  let error = "";
  try { plan = planVideoExport(timeline, { fps, orientation, quality }); }
  catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
  if (!timeline.total) return null;
  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ run_id: runId, fps, orientation, quality }, null, 2));
      setFeedback("已复制重渲染参数");
    } catch { setFeedback("无法复制，可以手动记录画幅、品质与帧率"); }
  }
  return <details className="review-export-profile">
    <summary aria-label="展开或收起复制重渲染参数">复制重渲染参数</summary>
    <div>
      <p>复制下方参数后，可交给 AI 从源工程重新渲染。已有视频可用右上角「导出视频」。</p>
      <label>画幅 <select aria-label="重渲染画幅" value={orientation} onChange={e => {
        setOrientation(e.target.value === "vertical" ? "vertical" : "wide"); setFeedback("");
      }}><option value="wide">横屏</option><option value="vertical">竖屏</option></select></label>
      <label>品质 <select aria-label="重渲染品质" value={quality} onChange={e => {
        setQuality(e.target.value as keyof typeof videoQualities); setFeedback("");
      }}>{Object.entries(videoQualities).map(([key, q]) => <option key={key} value={key}>{q.label} · {key}</option>)}</select></label>
      <label>成片输出帧率 <select value={fps} onChange={e => {
        setFps(e.target.value === "60" ? 60 : 30); setFeedback("");
      }}><option value="30">30 fps（默认）</option><option value="60">60 fps</option></select></label>
      {plan ? <p>{plan.width} × {plan.height} · {plan.fps} fps · {plan.frames} 帧 · {Number(plan.duration_seconds.toFixed(3))} 秒</p> : <p role="alert">{error}</p>}
      <button type="button" disabled={!plan} onClick={() => void copy()}>复制重渲染参数</button>
      <span role="status">{feedback}</span>
    </div>
  </details>;
}
