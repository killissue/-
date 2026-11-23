import React from "react";
import { AbsoluteFill, Composition, Easing, Img, interpolate, registerRoot, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

const sans = '"Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const serif = '"SimSun", "Noto Serif CJK SC", serif';
const ease = Easing.bezier(.22, .68, .25, 1);
const fit = { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease };

function RibbonFootage({ left, top, width, filter }) {
  const frame = useCurrentFrame();
  return <Img src={staticFile(`frames/frame-${String(frame).padStart(4, "0")}.png`)}
    style={{ position: "absolute", left, top, width, height: width * 9 / 16, filter }} />;
}

function TechnicalDemo() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const progress = 100 * frame / (durationInFrames - 1);
  const reveal = interpolate(frame, [0, .48 * fps], [0, 1], fit);
  return <AbsoluteFill style={{ color: "#f3f3f7", fontFamily: sans, background: "radial-gradient(ellipse at 83% 6%, #212031, #121217 55%, #101014)" }}>
    <div style={{ position: "absolute", left: 105, top: 106, display: "flex", alignItems: "center", gap: 21, color: "#e6bacd", fontSize: "1.85rem", lineHeight: 1.25, letterSpacing: ".19em" }}>
      <span style={{ width: 27, height: 2, background: "#f0a4c4" }} />柔性动画 / 运动演示
    </div>
    <div style={{ position: "absolute", left: 105, top: 265, translate: `0 ${(1 - reveal) * 22}px` }}>
      <h1 style={{ margin: 0, fontSize: "9rem", letterSpacing: ".015em", fontWeight: 700, lineHeight: 1.04 }}>丝带<br />摆动</h1>
      <div style={{ marginTop: 52, width: 62, height: 4, backgroundColor: "#eb9aba" }} />
      <p style={{ margin: "43px 0 0", fontSize: "2.48rem", color: "#d4cbd7", lineHeight: 1.55, letterSpacing: ".025em" }}>波峰沿长度传播<br />带面随之翻转</p>
    </div>
    <div style={{ position: "absolute", left: 646, top: 166, width: 1170, height: 735, overflow: "hidden", border: "1px solid #9b739155", background: "#271a30" }}>
      <RibbonFootage left={-773} top={-180} width={1970} />
      <AbsoluteFill style={{ border: "1px solid #ead2e41a", background: "linear-gradient(180deg, #24152613, transparent 22%, transparent 78%, #15101869)" }} />
      <div style={{ position: "absolute", bottom: 30, left: 35, right: 35, display: "flex", alignItems: "center", gap: 22, fontFamily: '"Consolas", monospace', fontSize: "1.45rem", lineHeight: 1.25, color: "#e3c6d9" }}>
        <div style={{ flex: 1, background: "#d0abbe3d", height: 2 }}><div style={{ width: `${progress}%`, background: "#f1a0be", height: 2 }} /></div>
        <span>{(frame / fps).toFixed(2)} s</span>
      </div>
    </div>
  </AbsoluteFill>;
}

function EditorialOpening() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const reveal = interpolate(frame, [0, .62 * fps], [0, 1], fit);
  const paper = "#efe7d2";
  const ink = "#15140f";
  return <AbsoluteFill style={{ background: "radial-gradient(ellipse at 56% 28%, #f7f1de, #efe7d2 68%, #e9deca)", color: ink, fontFamily: sans }}>
    <div style={{ position: "absolute", left: 108, right: 220, top: 86, height: 1, background: "#887a6548" }} />
    <div style={{ position: "absolute", left: 108, top: 117, color: "#5a5448", fontSize: "1.85rem", letterSpacing: ".2em", lineHeight: 1.3 }}>柔性动画</div>
    <div style={{ position: "absolute", left: 727, top: 122, width: 1074, height: 806, background: "#382137", overflow: "hidden" }}>
      <RibbonFootage left={-866} top={-118} width={1955} filter="saturate(.87) sepia(.12)" />
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(130deg, #73384720, transparent 54%, #29172c1a)" }} />
    </div>
    <div style={{ position: "absolute", left: 102, top: 245, translate: `${-(1 - reveal) * 26}px 0` }}>
      <h1 style={{ margin: 0, fontFamily: serif, fontSize: "10.7rem", lineHeight: 1.035, fontWeight: 700, letterSpacing: ".012em" }}>随形<br />而动</h1>
    </div>
    <div style={{ position: "absolute", left: 109, top: 718 }}>
      <div style={{ width: 77, height: 3, backgroundColor: "#ad4e42" }} />
      <p style={{ margin: "34px 0 0", fontSize: "2rem", color: "#41382f", lineHeight: 1.45, letterSpacing: ".085em" }}>一根丝带的弯曲与翻转</p>
    </div>
    <div style={{ position: "absolute", left: 727, top: 935, width: 1074, height: 1, boxShadow: `0 0 0 1px ${paper}`, background: "#887a6548" }} />
  </AbsoluteFill>;
}

registerRoot(() => <>
  <Composition id="TechnicalDemo" component={TechnicalDemo} durationInFrames={90} fps={30} width={1920} height={1080} />
  <Composition id="EditorialOpening" component={EditorialOpening} durationInFrames={90} fps={30} width={1920} height={1080} />
</>);
