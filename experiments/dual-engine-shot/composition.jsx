import React from "react";
import { AbsoluteFill, Composition, Img, interpolate, registerRoot, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

const font = '"Segoe UI", "Microsoft YaHei", sans-serif';

function Orbit({ useSequence }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const advance = (frame + 1) / (5 * fps);
  const subtitle = frame < Math.round(2.5 * fps)
    ? "固定帧时钟，逐帧生成三维画面。"
    : "将三维画面与字幕合成为同一镜头。";

  return <AbsoluteFill style={{ background: "#0b1525", color: "#ecf9ff", fontFamily: font }}>
    {useSequence ? (
      <Img src={staticFile(`frames/frame-${String(frame).padStart(4, "0")}.png`)}
        style={{ width: "100%", height: "100%", position: "absolute" }} />
    ) : (
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 69% 42%, #19354d, #0b1525 66%)" }}>
        <div style={{ position: "absolute", top: 230, left: 1032, width: 490, height: 490,
          borderRadius: "50%", background: "radial-gradient(circle at 30% 27%, #bcf6ff, #419ba9 29%, #153751 61%, #081421 82%)",
          boxShadow: "0 0 70px #6ae9ff34", overflow: "hidden", rotate: `${advance * 60}deg` }}>
          <div style={{ position: "absolute", inset: "9% 30%", borderRadius: "50%", border: "2px solid #b5f6ff72" }} />
          <div style={{ position: "absolute", inset: "32% 6%", borderRadius: "50%", border: "2px solid #b5f6ff72" }} />
          <div style={{ position: "absolute", top: 126, left: 132, width: 22, height: 22,
            borderRadius: "50%", background: "#ffcc9f", boxShadow: "0 0 28px #ffcc9f" }} />
        </div>
      </AbsoluteFill>
    )}
    <div style={{ position: "absolute", left: 142, top: 275, opacity: interpolate(frame, [0, 12], [0.64, 1], { extrapolateRight: "clamp" }) }}>
      <div style={{ color: "#98e3ec", fontSize: 25, letterSpacing: "0.17em" }}>
        {useSequence ? "THREE.JS  /  REMOTION" : "REMOTION"}
      </div>
      <div style={{ fontSize: 102, fontWeight: 700, marginTop: 18, letterSpacing: "0.05em" }}>轨道</div>
      <div style={{ color: "#b9cbe1", fontSize: 32, marginTop: 10 }}>
        {useSequence ? "双工具协同验证" : "单工具回退样片"}
      </div>
    </div>
    <div style={{ position: "absolute", left: 142, right: 142, bottom: 114, height: 2, background: "#304659" }}>
      <div style={{ width: `${advance * 100}%`, height: "100%", background: "#7ed8e2" }} />
    </div>
    <div style={{ position: "absolute", left: 142, bottom: 55, fontSize: 30, color: "#e0ecfa" }}>{subtitle}</div>
    <div style={{ position: "absolute", right: 142, bottom: 58, fontSize: 24, fontFamily: "Consolas, monospace", color: "#98e3ec" }}>
      {String(frame).padStart(3, "0")} / {5 * fps - 1}
    </div>
  </AbsoluteFill>;
}

function Root() {
  return <>
    <Composition id="OrbitBaseline" component={Orbit} width={1920} height={1080}
      fps={30} durationInFrames={150} defaultProps={{ useSequence: false }} />
    <Composition id="OrbitDual" component={Orbit} width={1920} height={1080}
      fps={30} durationInFrames={150} defaultProps={{ useSequence: true }} />
  </>;
}

registerRoot(Root);
