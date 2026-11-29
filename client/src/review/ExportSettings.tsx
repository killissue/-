import { useState } from "react";
import { planVideoExport } from "../../../shared/export-timing.mjs";

export function ExportSettings({ runId, timeline }: { runId: number; timeline: { fps: number; total: number } }) {
  const [fps, setFps] = useState<30 | 60>(30);
  const [orientation, setOrientation] = useState<"wide" | "vertical">("wide");
  const [feedback, setFeedback] = useState("");
  let plan: ReturnType<typeof planVideoExport> | undefined;
  let error = "";
  try { plan = planVideoExport(timeline, { fps, orientation }); }
  catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
  if (!timeline.total) return null;
  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ run_id: runId, fps, orientation }, null, 2));
      setFeedback("已复制渲染参数");
    } catch { setFeedback("无法复制，可以手动记录画幅与帧率"); }
  }
  return <details className="review-export-profile">
    <summary>重渲染规格</summary>
    <div>
      <p>复制所选画幅和帧率，交给 AI 从源工程重新渲染。</p>
      <label>画幅 <select aria-label="重渲染画幅" value={orientation} onChange={e => {
        setOrientation(e.target.value === "vertical" ? "vertical" : "wide"); setFeedback("");
      }}><option value="wide">横屏 1080p</option><option value="vertical">竖屏 1080p</option></select></label>
      <label>帧率 <select aria-label="重渲染帧率" value={fps} onChange={e => {
        setFps(e.target.value === "60" ? 60 : 30); setFeedback("");
      }}><option value="30">30 fps（默认）</option><option value="60">60 fps</option></select></label>
      {plan ? <p>{plan.width} × {plan.height} · {plan.fps} fps · {plan.frames} 帧 · {Number(plan.duration_seconds.toFixed(3))} 秒</p> : <p role="alert">{error}</p>}
      <button type="button" disabled={!plan} onClick={() => void copy()}>复制渲染参数</button>
      <span role="status">{feedback}</span>
    </div>
  </details>;
}
