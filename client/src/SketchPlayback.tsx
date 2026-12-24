import { useEffect, useState } from "react";
import type { SketchDocument } from "../../shared/design-sketch";
import { sketchRenderFrames } from "../../shared/sketch-playback";
import { sketchFrameAt } from "./gsap-sketch";
import { SketchPicture } from "./SketchPicture";

export default function SketchPlayback({ doc, startFrame }: { doc: SketchDocument; startFrame: number }) {
  const [frame, setFrame] = useState(startFrame);
  const [playFrom, setPlayFrom] = useState<number | null>(null);
  const last = Math.max(0, sketchRenderFrames(doc) - 1);
  const current = Math.min(frame, last);
  const picture = sketchFrameAt(doc, current);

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
    <SketchPicture frame={picture} aspect={doc.aspect} light={doc.light} />
    <div className="sketch-tools sketch-playback">
      <button type="button" className="app-button"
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
