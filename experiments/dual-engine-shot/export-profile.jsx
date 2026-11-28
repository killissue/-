import React from "react";
import { AbsoluteFill, Composition, registerRoot, useCurrentFrame, useVideoConfig } from "remotion";
import { editFrameAtOutputFrame } from "../../shared/export-timing.mjs";

// An editable export fixture. The same edit time drives every delivered frame, including the frames between 30 fps samples.
function ExportProfile({ directorExport }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const editFrame = editFrameAtOutputFrame(frame, directorExport);
  const seconds = editFrame / directorExport.timeline_fps;
  const progress = seconds / directorExport.duration_seconds;
  return <AbsoluteFill style={{ background: "#0b1525", color: "#ecf9ff", fontFamily: "Noto Sans CJK SC, Microsoft YaHei, sans-serif" }}>
    <svg width={width} height={height} viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet">
      <rect x="100" y="250" width="800" height="480" rx="36" fill="#142b41" />
      <text x="148" y="337" fontSize="39" fill="#ecf9ff">导演台 · 出片时钟</text>
      <path d="M150 475 H850" stroke="#577483" strokeWidth="2" />
      <circle cx={150 + progress * 700} cy="475" r="46" fill="#7ed8e2" />
      <text x="148" y="618" fontSize="27" fill="#accbdb">{seconds < directorExport.duration_seconds / 2 ? "编辑时间轴不变" : "输出独立采样"}</text>
    </svg>
  </AbsoluteFill>;
}
const defaults = { fps: 30, frames: 150, timeline_fps: 30, timeline_frames: 150, duration_seconds: 5, width: 1920, height: 1080 };
registerRoot(() => <Composition id="DirectorExportClock" component={ExportProfile} width={1920} height={1080}
  fps={30} durationInFrames={150} defaultProps={{ directorExport: defaults }}
  calculateMetadata={({ props }) => {
    const plan = props.directorExport;
    return { width: plan.width, height: plan.height, fps: plan.fps, durationInFrames: plan.frames,
      props: { ...props, directorExportAcknowledged: true } };
  }} />);
