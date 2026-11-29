import { useEffect, useState } from "react";
import { mediaHref, timecode, type Asset } from "./model";

function waitFor(video: HTMLVideoElement, event: "loadeddata" | "seeked", signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); video.removeEventListener(event, done); video.removeEventListener("error", fail); signal.removeEventListener("abort", cancel); };
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error("帧预览不可用")); };
    const cancel = () => { cleanup(); reject(new Error("cancelled")); };
    const timer = window.setTimeout(fail, 6000);
    video.addEventListener(event, done, { once: true }); video.addEventListener("error", fail, { once: true }); signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
  });
}

export function MediaFilmstrip({ asset, fps, total, frame, onSeek }: { asset: Asset | null; fps: number; total: number; frame: number; onSeek: (frame: number) => void }) {
  const [frames, setFrames] = useState<{ frame: number; image: string }[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    setFrames([]); setError(false);
    if (asset?.type !== "video") return;
    const href = mediaHref(asset.ref, location.origin);
    if (!href) return;
    const controller = new AbortController();
    const video = document.createElement("video");
    video.preload = "auto"; video.muted = true; video.playsInline = true; video.crossOrigin = "anonymous";
    const load = waitFor(video, "loadeddata", controller.signal);
    video.src = href; video.load();
    void (async () => {
      await load;
      const canvas = document.createElement("canvas"); canvas.width = 224; canvas.height = 126;
      const drawing = canvas.getContext("2d"); if (!drawing) throw new Error("Canvas unavailable");
      const last = Math.max(0, Math.min(total - asset.start - 1, Math.ceil(video.duration * fps) - 1));
      const positions = [...new Set([0, .25, .5, .75, 1].map(part => Math.round(last * part)))];
      const result = [];
      for (const at of positions) {
        if (controller.signal.aborted) return;
        const target = Math.min(video.duration - .00001, at / fps);
        if (Math.abs(video.currentTime - target) > .001) { const seek = waitFor(video, "seeked", controller.signal); video.currentTime = target; await seek; }
        drawing.drawImage(video, 0, 0, canvas.width, canvas.height);
        result.push({ frame: asset.start + at, image: canvas.toDataURL("image/jpeg", .76) });
      }
      if (!controller.signal.aborted) setFrames(result);
    })().catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => { controller.abort(); video.pause(); video.removeAttribute("src"); video.load(); };
  }, [asset?.key, fps, total]);
  if (asset?.type !== "video") return null;
  const closest = frames.reduce((best, item, i) => Math.abs(item.frame - frame) < Math.abs((frames[best]?.frame ?? 0) - frame) ? i : best, 0);
  return <div className="review-filmstrip" role="group" aria-label="时间轴缩略图">
    {frames.length ? frames.map((item, i) => <button key={item.frame} type="button" data-selected={i === closest} aria-label={`跳到第 ${item.frame} 帧`} onClick={() => onSeek(item.frame)}><img src={item.image} alt="" width={224} height={126} /><span>{timecode(item.frame, fps)}</span></button>) : <p className="review-muted">{error ? "缩略图暂不可用，可直接播放或拖动时间轴。" : "正在生成时间轴缩略图…"}</p>}
  </div>;
}
