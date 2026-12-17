import { useCallback, useEffect, useMemo, useState } from "react";
import { sketchHeights, sketchPoseFiles, type SketchDocument } from "../../shared/design-sketch";
import { sketchUsesAppearance } from "../../shared/sketch-appearance.mjs";
import { sketchRenderFrames } from "../../shared/sketch-playback";
import { sketchFrameAt } from "./gsap-sketch";
import { PixiSketchPicture } from "./PixiSketchPicture";
import { sketchPoseSources } from "./pixi-sketch";
import { SketchPicture } from "./SketchPicture";

export default function SketchPlayback({ doc, startFrame }: { doc: SketchDocument; startFrame: number }) {
  const [frame, setFrame] = useState(startFrame);
  const [playFrom, setPlayFrom] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const last = Math.max(0, sketchRenderFrames(doc) - 1);
  const current = Math.min(frame, last);
  const poses = useMemo(() => sketchPoseSources(doc, sketchPoseFiles), [doc]);
  const styled = useMemo(() => sketchUsesAppearance(doc), [doc]);
  const picture = sketchFrameAt(doc, current);
  const onReady = useCallback(() => setReady(true), []);
  const onError = useCallback(() => setFailed(true), []);

  useEffect(() => {
    if (playFrom === null) return;
    const started = performance.now();
    let id: number;
    const advance = (now: number) => {
      const next = Math.min(last, playFrom + Math.floor((now - started) * doc.fps / 1000));
      setFrame(next);
      if (next === last) setPlayFrom(null);
      else id = requestAnimationFrame(advance);
    };
    id = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(id);
  }, [doc.fps, last, playFrom]);

  return <>
    {styled || failed ? <SketchPicture frame={picture} aspect={doc.aspect} /> :
      <PixiSketchPicture frame={picture} aspect={doc.aspect} width={960} height={Math.round(960 * sketchHeights[doc.aspect] / 1000)}
        poses={poses} onReady={onReady} onError={onError} />}
    {styled ? null : failed ? <span role="status" className="cds-muted">PixiJS 预览不可用，已切换到 SVG。</span> :
      !ready ? <span role="status" className="cds-muted">正在加载动画预览…</span> : null}
    <div className="sketch-tools sketch-playback">
      <button type="button" className="app-button" disabled={!styled && !ready && !failed}
        onClick={() => setPlayFrom(playFrom === null ? (current === last ? 0 : current) : null)}>
        {playFrom === null ? "播放" : "暂停"}
      </button>
      <input type="range" aria-label="草图播放进度" min={0} max={last} value={current}
        aria-valuetext={`${(current / doc.fps).toFixed(2)} 秒`}
        onChange={event => { setPlayFrom(null); setFrame(event.currentTarget.valueAsNumber); }} />
      <span>{(current / doc.fps).toFixed(2)} 秒</span>
    </div>
  </>;
}
