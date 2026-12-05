import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import {
  maxReviewClips, maxReviewUpload, reviewClipLength, reviewEditFrames, reviewUploadChunk,
  sliceReviewClips, spliceReviewClips, type ReviewEditClip, type ReviewEditAsset, type ReviewEditRange,
} from "../../../shared/review-video-edit";
import { timecode } from "./model";
import type { RulerEdit } from "./TimelineStrip";
import "./video-editor.css";

export type EditorAsset = ReviewEditAsset & { key: string; label: string; href: string };
type Source = { href: string; label: string; input: ReviewEditClip["source"]; file?: File };
type Clip = ReviewEditRange & { source: Source };
type TimelineClip = { clip: Clip; offset: number; end: number };
type EditSnapshot = { clips: Clip[]; head: number; selection: ReviewEditRange | null };
type Saved = { run_id: number; project_id: number; ref: string };
type MaterialMode = "insert" | "replace";

function assetSource(asset: EditorAsset): Source {
  return { href: asset.href, label: asset.label, input: { kind: "asset", batch_id: asset.batch_id, ref: asset.ref } };
}

function readDuration(href: string) {
  return new Promise<number>((resolve, reject) => {
    const player = document.createElement("video");
    const finish = (value?: number) => {
      clearTimeout(timeout);
      player.onloadedmetadata = null;
      player.onerror = null;
      player.removeAttribute("src");
      player.load();
      if (value && Number.isFinite(value)) resolve(value);
      else reject(new Error("无法读取素材。请使用浏览器可播放的 MP4 或 WebM 视频。"));
    };
    const timeout = window.setTimeout(() => finish(), 15000);
    player.preload = "metadata";
    player.onloadedmetadata = () => finish(player.duration);
    player.onerror = () => finish();
    player.src = href;
  });
}

async function checkedFetch<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const result = await response.json() as { ok: boolean; data: T; error?: string };
  if (!response.ok || !result.ok) throw new Error(result.error ?? "剪辑请求没有完成");
  return result.data;
}

function layout(clips: Clip[]): TimelineClip[] {
  let offset = 0;
  return clips.map(clip => {
    const end = offset+reviewClipLength(clip);
    const part = { clip, offset, end };
    offset = end;
    return part;
  });
}

export function ReviewVideoEditor({ runId, base, sources, fps, initialFrame, previewHost, muted, onTimelineChange, onClose }: {
  runId: number;
  base: EditorAsset;
  sources: EditorAsset[];
  fps: number;
  initialFrame: number;
  previewHost: HTMLElement | null;
  muted: boolean;
  onTimelineChange: (state: RulerEdit) => void;
  onClose: () => void;
}) {
  const [original] = useState(() => assetSource(base));
  const [clips, setClips] = useState<Clip[]>([]);
  const [duration, setDuration] = useState(0);
  const [viewPart, setViewPart] = useState(0);
  const [history, setHistory] = useState<EditSnapshot[]>([]);
  const [head, setHead] = useState(0);
  const [selection, setSelection] = useState<ReviewEditRange | null>(null);
  const [mode, setMode] = useState<MaterialMode | null>(null);
  const [assetKey, setAssetKey] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [playing, setPlaying] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const playSequence = useRef(false);
  const initialized = useRef(false);
  const pending = useRef({ href: original.href, frame: initialFrame });
  const objectUrls = useRef(new Set<string>());
  const requestId = useRef<{ body: string; id: string } | null>(null);
  const label = useId();
  const parts = useMemo(() => layout(clips), [clips]);
  const trackClips = useMemo(() => parts.map(({ clip, offset }) => {
    const input = clip.source.input;
    const batchId = input.kind === "asset" ? input.batch_id : undefined;
    return {
      start: clip.start, end: clip.end, offset, batchId, label: clip.source.label,
      base: input.kind === "asset" && input.ref === base.ref && batchId === base.batch_id,
    };
  }), [parts, base]);
  const current = parts[viewPart];
  const displayed = current?.clip.source ?? original;
  const total = parts.at(-1)?.end ?? 0;
  const unchanged = clips.length === 1 && clips[0]?.source === original && clips[0].start === 0 && clips[0].end === duration;
  const at = (frame: number) => timecode(frame, fps);
  const seconds = (frame: number) => `${+(frame/fps).toFixed(2)} 秒`;

  useEffect(() => {
    const urls = objectUrls.current;
    return () => { for (const url of urls) URL.revokeObjectURL(url); };
  }, []);

  const stop = useCallback(() => {
    playSequence.current = false;
    player.current?.pause();
    setPlaying(false);
  }, []);

  const applyPosition = useCallback((video: HTMLVideoElement, frame: number) => {
    video.currentTime = Math.max(0, Math.min(video.duration-.001, frame/fps));
    if (playSequence.current && video.paused) {
      void video.play().catch(() => {
        stop();
        setError("浏览器暂时无法播放这段预览");
      });
    }
  }, [fps, stop]);

  const seek = useCallback((frame: number, nextParts = parts) => {
    const end = nextParts.at(-1)?.end ?? 0;
    const next = Math.max(0, Math.min(end, frame));
    const index = nextParts.findIndex(part => next < part.end);
    const targetIndex = index < 0 ? Math.max(0,nextParts.length-1) : index;
    const part = nextParts[targetIndex];
    const href = part?.clip.source.href ?? original.href;
    const sourceFrame = part ? Math.min(part.clip.end-1, part.clip.start+next-part.offset) : 0;
    pending.current = { href, frame: sourceFrame };
    setHead(next);
    setViewPart(targetIndex);
    if (player.current?.dataset.source === href && player.current.readyState >= 1) applyPosition(player.current, sourceFrame);
  }, [parts, original, applyPosition]);

  const seekWhilePaused = useCallback((frame: number) => {
    stop();
    seek(frame);
  }, [stop, seek]);

  const selectRange = useCallback((range: ReviewEditRange | null, frame: number) => {
    setSelection(range);
    setMode(null);
    seekWhilePaused(range?.start ?? frame);
  }, [seekWhilePaused]);

  const controlsLocked = Boolean(busy) || !duration;
  useLayoutEffect(() => {
    onTimelineChange({
      fps, total, head, selection, locked: controlsLocked, busy: Boolean(busy), clips: trackClips,
      seek: seekWhilePaused, selectRange, pause: stop,
    });
  }, [onTimelineChange, fps, total, head, selection, controlsLocked, busy, trackClips, seekWhilePaused, selectRange, stop]);

  function commit(next: Clip[], position: number, range: ReviewEditRange | null = null) {
    if (next.length > maxReviewClips) { setError("剪辑最多包含 64 个片段"); return false; }
    stop();
    setError("");
    setSaved(null);
    setMode(null);
    setHistory(items => [...items.slice(-29), { clips, head, selection }]);
    setClips(next);
    setSelection(range);
    seek(position, layout(next));
    return true;
  }

  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    stop();
    setSaved(null);
    setError("");
    setMode(null);
    setHistory(history.slice(0,-1));
    setClips(previous.clips);
    setSelection(previous.selection);
    seek(previous.head, layout(previous.clips));
  }

  function setBoundary(kind: "start" | "end", value: number) {
    stop();
    setMode(null);
    setSelection(kind === "start"
      ? { start:value, end:selection?.end ?? Math.max(value+1,head) }
      : { start:selection?.start ?? Math.min(value-1,head), end:value });
  }

  function add(source: Source, seconds: number) {
    const frames = reviewEditFrames(seconds, fps);
    if (!frames) throw new Error("这段视频的时长不足一帧");
    const range = mode === "replace" && selection ? selection : { start: head, end: head };
    const next = spliceReviewClips(clips, range, [{ source, start: 0, end: frames }]);
    return commit(next, range.start, { start: range.start, end: range.start+frames });
  }

  async function addAsset() {
    const asset = sources.find(item => item.key === assetKey);
    if (!asset) return;
    stop();
    setBusy("正在读取素材");
    setError("");
    try {
      add(assetSource(asset), await readDuration(asset.href));
    } catch (error) { setError(String((error as Error).message)); }
    finally { setBusy(""); }
  }

  async function addFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    stop();
    setError("");
    if (!file.size || file.size > maxReviewUpload) { setError("单个本地视频大小须在 512 MB 内"); return; }
    setBusy("正在读取本地视频");
    const href = URL.createObjectURL(file);
    objectUrls.current.add(href);
    try {
      if (!add({ href, label: file.name, file,
        input: { kind: "upload", id: crypto.randomUUID(), name: file.name.slice(0,180), size: file.size } }, await readDuration(href))) {
        URL.revokeObjectURL(href);
        objectUrls.current.delete(href);
      }
    } catch (error) {
      URL.revokeObjectURL(href);
      objectUrls.current.delete(href);
      setError(String((error as Error).message));
    } finally { setBusy(""); }
  }

  async function save() {
    if (!total || busy || saved || unchanged) return;
    stop();
    setMode(null);
    setBusy("正在准备素材");
    setError("");
    const draft = { run_id: runId, base: { batch_id: base.batch_id, ref: base.ref }, fps,
      clips: clips.map(({ source, start, end }) => ({ source: source.input, start, end })) };
    const body = JSON.stringify(draft);
    if (requestId.current?.body !== body) requestId.current = { body, id: crypto.randomUUID() };
    try {
      const files = new Map(clips.flatMap(({ source }) => source.input.kind === "upload" && source.file
        ? [[source.input.id,source.file] as const] : []));
      for (const [id,file] of files) {
        for (let offset = 0; offset < file.size; offset += reviewUploadChunk) {
          const params = new URLSearchParams({ run_id: String(runId), id, offset: String(offset), size: String(file.size) });
          setBusy(`正在复制本地素材 · ${Math.floor(100*offset/file.size)}%`);
          const chunk = file.slice(offset, offset+reviewUploadChunk);
          const data = await checkedFetch<{ offset: number }>(`/api/review-video-upload?${params}`, {
            method:"POST", headers:{"Content-Type":"application/octet-stream"}, body:chunk,
          });
          if (data.offset !== offset+chunk.size) throw new Error("片段上传不完整");
        }
      }
      setBusy("正在导出并验证新视频");
      setSaved(await checkedFetch<Saved>("/api/review-video-edit", { method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ ...draft, edit_id: requestId.current.id }) }));
    } catch (error) { setError(String((error as Error).message)); }
    finally { setBusy(""); }
  }

  function advance() {
    const next = parts[viewPart+1];
    if (next) seek(next.offset);
    else {
      stop();
      seek(total);
    }
  }

  function togglePreview() {
    if (playing) { stop(); return; }
    if (!total) return;
    setError("");
    playSequence.current = true;
    setPlaying(true);
    seek(head >= total ? 0 : head);
  }

  useEffect(() => {
    if (!playing || !current) return;
    let animation = 0;
    const check = () => {
      const video = player.current;
      if (video && !video.seeking && video.readyState >= 2 && playSequence.current) {
        if (video.currentTime*fps >= current.clip.end) {
          advance();
          return;
        }
        const elapsed = Math.floor(video.currentTime*fps)-current.clip.start;
        setHead(current.offset+Math.max(0, elapsed));
      }
      animation = requestAnimationFrame(check);
    };
    animation = requestAnimationFrame(check);
    return () => cancelAnimationFrame(animation);
  }, [playing, viewPart, clips, fps]);

  const canSplit = parts.some(part => head > part.offset && head < part.end);
  const range = (title: string, value: number, onChange: (frame: number) => void, min = 0, max = total) =>
    <div className="review-edit-range">
      <label htmlFor={`${label}-${title}`}>{title}<span aria-hidden="true">{at(value)}</span></label>
      <input type="range" id={`${label}-${title}`} min={min} max={max} value={value}
        aria-valuetext={seconds(value)} disabled={controlsLocked || min === max}
        onChange={event=>onChange(Number(event.target.value))} />
    </div>;

  return <>
    {previewHost && createPortal(<><video key={displayed.href} ref={player} src={displayed.href} data-source={displayed.href}
      className="review-edit-video" aria-label="剪辑预览视频" preload="metadata" muted={muted} playsInline
      hidden={!!duration && !total}
      onError={()=>{stop();setError("当前素材无法在浏览器中预览");}}
      onLoadedMetadata={event=>{
        const video = event.currentTarget;
        if (!initialized.current && displayed === original) {
          const frames = reviewEditFrames(video.duration, fps);
          if (!frames) { setError("无法读取原视频时长"); return; }
          initialized.current = true;
          const first = [{ source: original, start: 0, end: frames }];
          setDuration(frames);
          setClips(first);
          seek(initialFrame,layout(first));
        } else if (pending.current.href === displayed.href) applyPosition(video,pending.current.frame);
      }}
      onEnded={()=>{if (playSequence.current) advance();}} />
      {!!duration && !total && <p className="review-edit-empty">没有可预览的片段</p>}
    </>, previewHost)}
    <section className="review-inline-cut" aria-label="时间轴剪辑">
      <header className="review-edit-header review-edit-actions">
        <h5>剪辑</h5>
        <span>{clips.length} 段 · {seconds(total)} · {fps} fps</span>
        <span>播放头 {at(head)}</span>
        <button type="button" className="app-button review-edit-exit" disabled={Boolean(busy)} onClick={()=>{stop();onClose();}}>退出剪辑</button>
      </header>
      {!duration && !error && <p className="review-edit-hint">正在读取原片…</p>}
      {duration > 0 && !total && <p className="review-edit-hint">时间轴为空，可以插入视频片段。</p>}
      {total > 0 && <div className="review-edit-ranges">
        {range("选段开始",selection?.start ?? Math.min(head,total-1),value=>setBoundary("start",value),0,(selection?.end ?? total)-1)}
        {range("选段结束",selection?.end ?? Math.max(head,1),value=>setBoundary("end",value),(selection?.start ?? 0)+1)}
      </div>}
      <div className="review-edit-actions">
        <button type="button" className="app-button" disabled={controlsLocked||!total} onClick={togglePreview}>{playing ? "暂停剪辑预览" : "播放剪辑预览"}</button>
        <button type="button" className="app-button" disabled={controlsLocked||!canSplit} onClick={()=>{
          commit(spliceReviewClips(clips,{start:head,end:head}),head);
        }}>在播放头分割</button>
        <button type="button" className="app-button" disabled={controlsLocked||!selection}
          onClick={()=>selection&&commit(sliceReviewClips(clips,selection),0)}>只保留选段</button>
        <button type="button" className="app-button is-danger" disabled={controlsLocked||!selection}
          onClick={()=>selection&&commit(spliceReviewClips(clips,selection),selection.start)}>删除选段</button>
        <button type="button" className="app-button" disabled={controlsLocked||!selection} aria-expanded={mode==="replace"}
          onClick={()=>{stop();setMode(mode==="replace"?null:"replace");}}>替换选段</button>
        <button type="button" className="app-button" disabled={controlsLocked} aria-expanded={mode==="insert"}
          onClick={()=>{stop();setMode(mode==="insert"?null:"insert");}}>在播放头插入</button>
        <button type="button" className="app-button" disabled={Boolean(busy)||!history.length} onClick={undo}>撤销</button>
      </div>
      {mode && <div className="review-edit-material review-edit-actions">
        <label className="review-edit-label">{mode==="replace" ? "替换素材" : "插入素材"}
          <select value={assetKey} disabled={Boolean(busy)} onChange={event=>setAssetKey(event.target.value)}>
            <option value="">选择批次素材</option>
            {sources.map(item=><option key={item.key} value={item.key}>{item.label} · {item.batch_id}</option>)}
          </select>
        </label>
        <button type="button" className="app-button" disabled={!assetKey||Boolean(busy)} onClick={()=>void addAsset()}>
          {mode==="replace" ? "用选中素材替换" : "插入选中素材"}
        </button>
        <button type="button" className="app-button" disabled={Boolean(busy)} onClick={()=>upload.current?.click()}>
          {mode==="replace" ? "用本地视频替换" : "插入本地视频"}
        </button>
        <input ref={upload} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v" hidden onChange={event=>void addFile(event)} />
      </div>}
      <footer className="review-edit-actions review-edit-footer">
        <p role="status">{busy || (saved ? "已另存剪辑版" : selection
          ? `已选 ${at(selection.start)} 至 ${at(selection.end)} · ${seconds(reviewClipLength(selection))}`
          : "")}</p>
        {error && <p role="alert">{error}</p>}
        {saved
          ? <a className="app-button is-primary" href={`?module=runs&run=${saved.run_id}&project=${saved.project_id}`}>打开剪辑版 #{saved.run_id}</a>
          : <button type="button" className="app-button is-primary" disabled={!total||unchanged||Boolean(busy)} onClick={()=>void save()}>另存剪辑版</button>}
      </footer>
    </section>
  </>;
}
