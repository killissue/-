import { useEffect, useRef, useState } from "react";
import { containedRect, mediaHref, type Asset } from "./model";

export type Pin = {
  id: number;
  x: number;
  y: number;
  text: string;
  selected: boolean;
  status: string;
};

export function MediaStage({
  asset,
  reserved = false,
  frame,
  fps,
  total,
  playing,
  muted,
  rate = 1,
  primary = false,
  annotate = false,
  pins = [],
  pending,
  onFrame,
  onPlaying,
  onPoint,
  onPin,
  onMetadata,
}: {
  asset: Asset | null;
  reserved?: boolean;
  frame: number;
  fps: number;
  total: number;
  playing: boolean;
  muted: boolean;
  primary?: boolean;
  annotate?: boolean;
  pins?: Pin[];
  pending?: { x: number; y: number } | null;
  onFrame: (frame: number) => void;
  onPlaying: (playing: boolean) => void;
  onPoint?: (point: { x: number; y: number }, mediaTime: number | null) => void;
  onPin?: (id: number) => void;
  onMetadata?: (key: string, duration: number) => void;
  rate?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState({ width: 640, height: 360 });
  const [intrinsic, setIntrinsic] = useState({ width: 16, height: 9 });
  const [error, setError] = useState("");
  const [duration, setDuration] = useState(0);
  const [crosshair, setCrosshair] = useState({ x: 0.5, y: 0.5 });
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const rect = containedRect(
    size.width,
    size.height,
    intrinsic.width,
    intrinsic.height,
  );
  const href = asset ? mediaHref(asset.ref, window.location.origin) : null;
  const missingFrame =
    asset?.type === "video" &&
    duration > 0 &&
    (frame < asset.start || frame >= asset.start + Math.ceil(duration * fps));

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry)
        setSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setError("");
    setDuration(0);
    setIntrinsic({ width: 16, height: 9 });
  }, [asset?.key]);
  useEffect(() => {
    if (video.current) video.current.playbackRate = rate;
  }, [rate, asset?.key]);

  useEffect(() => {
    const element = video.current;
    if (!element || !asset || element.readyState < 1) return;
    const target = Math.min(
      Math.max(0, element.duration - 0.00001),
      Math.max(0, (frame - asset.start) / fps),
    );
    if (
      (!playing && Math.abs(element.currentTime - target) > 0.3 / fps) ||
      (playing && !primary && Math.abs(element.currentTime - target) > 0.12)
    )
      element.currentTime = target;
  }, [frame, asset, fps, playing, primary]);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (playing)
      void element.play().catch((e: unknown) => {
        setError(`无法播放：${e instanceof Error ? e.message : String(e)}`);
        if (primary) onPlaying(false);
      });
    else element.pause();
  }, [playing, asset?.key, onPlaying, primary]);

  useEffect(() => {
    const element = video.current;
    if (!element || !asset || !primary) return;
    let stopped = false;
    let callback = 0;
    let animation = 0;
    const update = (time: number) => {
      if (playingRef.current)
        onFrame(
          Math.min(
            Math.max(0, total - 1),
            asset.start + Math.floor(time * fps + 0.0001),
          ),
        );
    };
    if (typeof element.requestVideoFrameCallback === "function") {
      const tick: VideoFrameRequestCallback = (_now, metadata) => {
        if (stopped) return;
        update(metadata.mediaTime);
        callback = element.requestVideoFrameCallback(tick);
      };
      callback = element.requestVideoFrameCallback(tick);
    } else {
      const tick = () => {
        if (stopped) return;
        update(element.currentTime);
        animation = requestAnimationFrame(tick);
      };
      animation = requestAnimationFrame(tick);
    }
    return () => {
      stopped = true;
      if (callback) element.cancelVideoFrameCallback(callback);
      if (animation) cancelAnimationFrame(animation);
    };
  }, [asset, fps, total, primary, onFrame]);

  const commit = (point: { x: number; y: number }) => {
    onPlaying(false);
    onPoint?.(point, video.current ? video.current.currentTime : null);
  };

  return (
    <div
      className={`review-stage ${annotate ? "is-annotating" : ""}`}
      ref={host}
      data-testid={primary ? "review-stage" : "comparison-stage"}
    >
      {!asset || !href ? (
        <div className="review-stage-empty">
          <strong>
            {reserved ? "编辑预留空白帧" : asset ? "文件尚不能在这里预览" : "还没有可审片的图片或视频"}
          </strong>
          <span>{reserved ? "这一帧不属于旧批次，可打开设计画布继续制作。" : "交付批次带上图片或视频文件后，会在这里出现。"}</span>
        </div>
      ) : (
        <>
          <div
            className="review-media-box"
            style={{
              width: rect.width,
              height: rect.height,
              left: "50%",
              top: "50%",
              transform: "translate(-50%, -50%)",
              visibility: missingFrame ? "hidden" : "visible",
            }}
          >
            {asset.type === "video" ? (
              <video
                key={asset.key}
                ref={video}
                src={href}
                preload="metadata"
                playsInline
                muted={muted}
                aria-label={asset.label}
                onLoadedMetadata={(event) => {
                  const element = event.currentTarget;
                  setIntrinsic({
                    width: element.videoWidth || 16,
                    height: element.videoHeight || 9,
                  });
                  setDuration(element.duration);
                  onMetadata?.(asset.key, element.duration);
                  element.currentTime = Math.min(
                    Math.max(0, element.duration - 0.00001),
                    Math.max(0, (frameRef.current - asset.start) / fps),
                  );
                }}
                onEnded={(event) => {
                  if (primary) {
                    onFrame(
                      Math.min(
                        total - 1,
                        asset.start +
                          Math.max(
                            0,
                            Math.ceil(event.currentTarget.duration * fps) - 1,
                          ),
                      ),
                    );
                    onPlaying(false);
                  }
                }}
                onError={() => {
                  setError(
                    "视频无法解码或文件不存在，可更换为 MP4 / WebM 文件。",
                  );
                  if (primary) onPlaying(false);
                }}
              />
            ) : (
              <img
                key={asset.key}
                src={href}
                alt={asset.label}
                draggable={false}
                onLoad={(event) =>
                  setIntrinsic({
                    width: event.currentTarget.naturalWidth,
                    height: event.currentTarget.naturalHeight,
                  })
                }
                onError={() =>
                  setError("图片读取失败，请检查文件是否仍然存在。")
                }
              />
            )}
            {annotate ? (
              <button
                type="button"
                className="review-hit-surface"
                aria-label="在画面标记位置，方向键移动，回车确认"
                onClick={(event) => {
                  if (event.detail === 0) {
                    commit(crosshair);
                    return;
                  }
                  // Opening the inspector can scroll to the draft. Commit after
                  // the click so the same tap cannot also select an existing note.
                  const bounds = event.currentTarget.getBoundingClientRect();
                  commit({
                    x: Math.max(
                      0,
                      Math.min(1, (event.clientX - bounds.left) / bounds.width),
                    ),
                    y: Math.max(
                      0,
                      Math.min(1, (event.clientY - bounds.top) / bounds.height),
                    ),
                  });
                }}
                onKeyDown={(event) => {
                  const directions: Record<string, [number, number]> = {
                    ArrowLeft: [-1, 0],
                    ArrowRight: [1, 0],
                    ArrowUp: [0, -1],
                    ArrowDown: [0, 1],
                  };
                  const direction = directions[event.key];
                  if (!direction) return;
                  event.preventDefault();
                  const step = event.shiftKey ? 0.1 : 0.01;
                  setCrosshair((point) => ({
                    x: Math.max(0, Math.min(1, point.x + direction[0] * step)),
                    y: Math.max(0, Math.min(1, point.y + direction[1] * step)),
                  }));
                }}
              >
                <span
                  className="review-crosshair"
                  aria-hidden="true"
                  style={{
                    left: `${crosshair.x * 100}%`,
                    top: `${crosshair.y * 100}%`,
                  }}
                >
                  ＋
                </span>
              </button>
            ) : null}
            {pins.map((pin) => (
              <button
                key={pin.id}
                type="button"
                className={`review-pin ${pin.selected ? "is-selected" : ""} is-${pin.status}`}
                style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
                aria-label={`画面批注 #${pin.id}：${pin.text}`}
                aria-pressed={pin.selected}
                data-label-side={pin.x > 0.65 ? "left" : "right"}
                onClick={() => onPin?.(pin.id)}
              >
                {pin.id}
                <span className="review-pin-label" aria-hidden="true">{pin.text}</span>
              </button>
            ))}
            {pending ? (
              <span
                className="review-pin is-draft"
                style={{
                  left: `${pending.x * 100}%`,
                  top: `${pending.y * 100}%`,
                }}
                aria-label="待提交的画面标记"
              >
                ＋
              </span>
            ) : null}
          </div>
          {missingFrame ? (
            <div className="review-stage-empty">
              <strong>这个时刻没有对应画面</strong>
              <span>
                当前视频从 {(asset.start / fps).toFixed(2)}s 开始，实际时长{" "}
                {duration.toFixed(2)}s。
              </span>
            </div>
          ) : null}
          {error ? (
            <div className="review-media-error" role="alert">
              {error}
              <a href={href} target="_blank" rel="noreferrer">
                打开原文件 ↗
              </a>
            </div>
          ) : null}
          <div className="review-stage-label">
            {asset.type === "image" ? "静帧" : "视频"} · 第{" "}
            {asset.batchIndex + 1} 批
          </div>
        </>
      )}
    </div>
  );
}
