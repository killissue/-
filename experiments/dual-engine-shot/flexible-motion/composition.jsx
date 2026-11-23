import React from "react";
import { AbsoluteFill, Composition, Img, interpolate, registerRoot, staticFile, useCurrentFrame } from "remotion";

const chapters = [
  { name: "果冻", motion: "压扁 · 回弹", color: "#ffc18d" },
  { name: "触手", motion: "逐段弯曲", color: "#a1f0db" },
  { name: "丝带", motion: "波浪摆动", color: "#ffbad8" },
];
const framesPerChapter = 90;

function FlexibleMotion() {
  const frame = useCurrentFrame();
  const chapter = chapters[Math.floor(frame / framesPerChapter)];
  const localFrame = frame % framesPerChapter;
  const captionY = interpolate(localFrame, [0, 12], [12, 0], { extrapolateRight: "clamp" });
  const barWidth = 100 * (localFrame + 1) / framesPerChapter;

  return <AbsoluteFill style={{ backgroundColor: "#111218", color: "#faf6f1", fontFamily: '"Microsoft YaHei", "Noto Sans CJK SC", sans-serif' }}>
    <Img src={staticFile(`frames/frame-${String(frame).padStart(4, "0")}.png`)} style={{ width: "100%", height: "100%" }} />
    <div style={{ position: "absolute", left: 125, top: 102, color: chapter.color, fontSize: 27, letterSpacing: ".18em" }}>柔性动画</div>
    <div style={{ position: "absolute", left: 125, top: 385, transform: `translateY(${captionY}px)` }}>
      <div style={{ fontSize: 128, lineHeight: 1.17, letterSpacing: ".035em", fontWeight: 700 }}>{chapter.name}</div>
      <div style={{ marginTop: 42, color: chapter.color, fontSize: 41, letterSpacing: ".095em", fontWeight: 400 }}>{chapter.motion}</div>
    </div>
    <div style={{ position: "absolute", display: "flex", gap: 12, bottom: 112, left: 126 }}>
      {chapters.map((item, index) => <div key={item.name} style={{ width: 76, height: 3, background: "#ffffff26" }}>
        <div style={{ height: "100%", width: index === Math.floor(frame / framesPerChapter) ? `${barWidth}%` : 0, background: chapter.color }} />
      </div>)}
    </div>
  </AbsoluteFill>;
}

registerRoot(() => <Composition id="FlexibleMotion" component={FlexibleMotion} width={1920} height={1080}
  fps={30} durationInFrames={framesPerChapter * chapters.length} />);
