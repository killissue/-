import { useEffect, useState, type ReactNode } from "react";
import { timecode } from "./model";

export function ReviewTransport({frame, fps, editableThrough, seek, playing, togglePlayback, video, canPlay,
  frameLabel, rate, setRate, muted, setMuted, showCompactOptions, setShowCompactOptions, children}:{
  frame:number; fps:number; editableThrough:number; seek:(n:number)=>void; playing:boolean;
  togglePlayback:()=>void; video:boolean; canPlay:boolean; frameLabel:string;
  rate:number; setRate:(n:number)=>void; muted:boolean; setMuted:(v:boolean)=>void;
  showCompactOptions:boolean; setShowCompactOptions:(v:boolean)=>void; children:ReactNode;
}) {
  const [compactTransport, setCompactTransport] = useState(() => matchMedia("(max-width: 620px)").matches);
  useEffect(() => {
    const media=matchMedia("(max-width: 620px)");
    const change=()=>setCompactTransport(media.matches);
    media.addEventListener("change",change);
    return ()=>media.removeEventListener("change",change);
  },[]);
  return (
    <div className="review-transport">
      <div className="review-transport-main" role="group" aria-label="播放与逐帧">
      <button
        type="button"
        aria-label="后退一帧"
        disabled={!editableThrough || frame === 0}
        onClick={() => seek(frame - 1)}
      >
        ‹ 帧
      </button>
      <button
        type="button"
        className="review-primary"
        aria-label={playing ? "暂停预览" : "播放预览"}
        disabled={!canPlay}
        onClick={togglePlayback}
      >
        {playing ? "Ⅱ 暂停" : "▶ 播放"}
      </button>
      <button
        type="button"
        aria-label="前进一帧"
        disabled={!editableThrough || frame >= editableThrough - 1}
        onClick={() => seek(frame + 1)}
      >
        帧 ›
      </button>
      <output className="review-timecode" data-testid="review-timecode">
        {timecode(frame, fps)}
      </output>
      </div>
      <details className="review-playback-options" open={!compactTransport || showCompactOptions}
        onToggle={event=>{if(compactTransport) setShowCompactOptions(event.currentTarget.open);}}>
        <summary>播放设置</summary>
        <div>
      <label className="review-speed">
        速度
        <select
          aria-label="审片播放速度"
          value={rate}
          onChange={(event) => setRate(Number(event.target.value))}
        >
          {[0.5, 1, 1.5, 2].map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
      </label>
      <label className="review-frame-input">
        帧
        <input
          aria-label={frameLabel}
          type="number"
          min={0}
          max={Math.max(0, editableThrough - 1)}
          value={frame}
          onChange={(event) => seek(Number(event.target.value) || 0)}
        />
      </label>
      {video ? (
        <button
          type="button"
          aria-pressed={muted}
          onClick={() => setMuted(!muted)}
        >
          {muted ? "静音" : "有声"}
        </button>
      ) : (
        <span className="review-static-note">
          静帧画面固定，时间轴用于定位批注
        </span>
      )}
        </div>
      </details>
      {children}
    </div>
  );
}
