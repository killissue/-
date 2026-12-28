import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { readConditioningPacket } from "../story-stage/clay-drive";
import { readRouteTrack } from "../route-track";

export function ReviewClayCompare({
  projectId,
  outputSrc,
}: {
  projectId: number;
  outputSrc: string | null;
}) {
  const [mode, setMode] = useState<"split" | "clay" | "output">("split");
  const packet = useQuery({
    queryKey: ["conditioning-packet", projectId],
    queryFn: () => readConditioningPacket(projectId),
  });
  const track = readRouteTrack(projectId);
  const data = packet.data?.packet;
  if (!data) return track === "lightweight" ? <p className="review-clay-note">当前项目走轻量快速通道，未强制三维逐镜对照。</p> : null;
  const claySrc = data.assets.start_frame
    ? `/deliverables/project-${projectId}/conditioning/${data.assets.start_frame.rel_path}`
    : null;
  const jump = `?module=design&designView=story&project=${projectId}&shot_id=${encodeURIComponent(data.source.shot_id ?? "")}&start_sec=${data.source.start_sec}&end_sec=${data.source.end_sec}`;
  return (
    <section className="review-clay-compare" aria-label="白模底稿与成片对照">
      <header>
        <h3>白模底稿 vs 成片</h3>
        <div role="group" aria-label="对照方式">
          <button type="button" aria-pressed={mode === "split"} onClick={() => setMode("split")}>并排</button>
          <button type="button" aria-pressed={mode === "clay"} onClick={() => setMode("clay")}>白模</button>
          <button type="button" aria-pressed={mode === "output"} onClick={() => setMode("output")}>成片</button>
        </div>
        <a className="app-button" href={jump}>回影棚微调机位</a>
      </header>
      <div className="review-clay-frames" data-mode={mode}>
        {mode !== "output" ? (claySrc ? <img src={claySrc} alt="白模底稿" /> : <p>还没有白模静帧。</p>) : null}
        {mode !== "clay" ? (outputSrc ? <video src={outputSrc} controls muted playsInline /> : <p>当前批次还没有成片。</p>) : null}
      </div>
      <p>镜头 {data.source.shot_id ?? "未编号"} · {data.source.start_sec.toFixed(2)}s – {data.source.end_sec.toFixed(2)}s</p>
    </section>
  );
}
