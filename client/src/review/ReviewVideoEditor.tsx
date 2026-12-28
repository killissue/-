import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import {
  maxReviewClips, maxReviewUpload, reviewClipLength, reviewEditFrames, reviewEditSampleTime, reviewUploadChunk,
  sliceReviewClips, spliceReviewClips, type ReviewEditClip, type ReviewEditAsset, type ReviewEditRange,
} from "../../../shared/review-video-edit";
import { timecode } from "./model";
import type { RulerEdit } from "./ruler-edit";
import "./video-editor.css";
import { apiFetch } from "../control-auth";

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
  const response = await apiFetch(url, init);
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

export function ReviewVideoEditor({ runId, base, sources, fps, initialFrame, previewHost, muted, onTimelineChange }: {
  runId: number;
  base: EditorAsset;
  sources: EditorAsset[];
  fps: number;
  initialFrame: number;
  previewHost: HTMLElement | null;
  muted: boolean;
  onTimelineChange: (state: RulerEdit) => void;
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
  const [future,setFuture] = useState<EditSnapshot[]>([]);
  const [more,setMore] = useState(false);
  const previewEnd = useRef<number|null>(null);
  const parts = useMemo(() => layout(clips), [clips]);
  const trackClips = useMemo(() => parts.map(({ clip, offset }) => {
    const input = clip.source.input;
    const batchId = input.kind === "asset" ? input.batch_id : undefined;
    return {
      href: clip.source.href, start: clip.start, end: clip.end, offset, batchId, label: clip.source.label,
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
    previewEnd.current = null;
    playSequence.current = false;
    player.current?.pause();
    setPlaying(false);
  }, []);

  const applyPosition = useCallback((video: HTMLVideoElement, frame: number) => {
    video.currentTime = Math.max(0, Math.min(video.duration-.001, reviewEditSampleTime(frame,fps)));
    if (playSequence.current && video.paused) {
      void video.play().catch(() => {
        if (!playSequence.current || video!==player.current) return;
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
    seekWhilePaused(frame);
  }, [seekWhilePaused]);

  const boundary=useCallback((side:"start"|"end",value:number)=>{
    const start=side==="start" ? Math.min(total-1,Math.max(0,value)) :
      selection && selection.start<value ? selection.start : 0;
    const end=side==="end" ? Math.max(1,Math.min(total,value)) :
      selection && selection.end>start ? selection.end : total;
    selectRange({start,end},side==="start"?start:end-1);
  },[selection,total,selectRange]);
  const dirty=Boolean(duration && !unchanged && !saved);
  useEffect(()=>{
    if (!dirty) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);

  const controlsLocked = Boolean(busy) || !duration;
  useLayoutEffect(() => {
    onTimelineChange({
      fps, total, head, selection, locked: controlsLocked, busy: Boolean(busy), clips: trackClips,
      seek: seekWhilePaused, selectRange, pause: stop, boundary, dirty, playing,
    });
  }, [onTimelineChange, fps, total, head, selection, controlsLocked, busy, trackClips, seekWhilePaused, selectRange, stop, boundary, dirty, playing]);

  function commit(next: Clip[], position: number, range: ReviewEditRange | null = null) {
    if (next.length > maxReviewClips) { setError("剪辑最多包含 64 个片段"); return false; }
    stop();
    setError("");
    setSaved(null);
    setMode(null);
    setFuture([]);
    setMore(false);
    setHistory(items => [...items.slice(-29), { clips, head, selection }]);
    setClips(next);
    setSelection(range);
    seek(position, layout(next));
    return true;
  }

  function undo(redo=false) {
    const previous = (redo?future:history).at(-1);
    if (!previous) return;
    stop();
    setSaved(null);
    setError("");
    setMode(null);
    setMore(false);
    const snapshot={clips,head,selection};
    setHistory(redo?[...history,snapshot]:history.slice(0,-1));
    setFuture(redo?future.slice(0,-1):[...future,snapshot]);
    setClips(previous.clips);
    setSelection(previous.selection);
    seek(previous.head, layout(previous.clips));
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

  function finishRange() {
    const end=previewEnd.current;
    if(end==null) return;
    stop();
    seek(end-1);
  }

  function advance() {
    if (previewEnd.current!=null && current && current.end>=previewEnd.current) {
      finishRange(); return;
    }
    const next = parts[viewPart+1];
    if (next) seek(next.offset);
    else {
      stop();
      seek(total);
    }
  }

  function togglePreview(rangeOnly=false) {
    if (playing) { stop(); return; }
    if (!total) return;
    setError("");
    previewEnd.current=rangeOnly && selection ? selection.end : null;
    playSequence.current = true;
    setPlaying(true);
    seek(rangeOnly && selection ? selection.start : head >= total ? 0 : head);
  }

  useEffect(() => {
    if (!playing || !current) return;
    let animation = 0;
    const check = () => {
      const video = player.current;
      if (video && !video.seeking && video.readyState >= 2 && playSequence.current) {
        const cursor=current.offset+video.currentTime*fps-current.clip.start;
        if (previewEnd.current!=null && current.end>=previewEnd.current && cursor>=previewEnd.current) {
          finishRange();return;
        }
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
  const split=()=>{if (canSplit) commit(spliceReviewClips(clips,{start:head,end:head}),head);};
  const remove=()=>{if(selection) commit(spliceReviewClips(clips,selection),selection.start);};
  const markStart=()=>boundary("start",head);
  const markEnd=()=>boundary("end",head+1);
  useEffect(()=>{
    const host=previewHost?.closest<HTMLElement>(".review-workspace");
    if(!host) return;
    const keydown=(e:KeyboardEvent)=>{
      if (controlsLocked || e.isComposing || e.defaultPrevented || e.altKey ||
        (e.target as HTMLElement).closest("textarea,select,input:not([type=range]),[contenteditable=true],dialog")) return;
      const key=e.key.toLowerCase();
      if(e.metaKey || e.ctrlKey){
        if(key==="z" || key==="y") {e.preventDefault();undo(e.shiftKey || key==="y");}
        return;
      }
      if(key==="escape") {
        if(mode) setMode(null);
        else if(more) setMore(false);
        else if(selection) selectRange(null,head);
        else stop();
      } else if(!total) return;
      else if(key===" " && !(e.target as HTMLElement).closest("button,a")) {
        if(!e.repeat) togglePreview();
      } else if(key==="i") markStart();
      else if(key==="o") markEnd();
      else if(key==="s" && !e.repeat) split();
      else if(key==="delete" && selection && !e.repeat) remove();
      else if((key==="arrowleft" || key==="arrowright") && !(e.target as HTMLElement).closest("[role=slider],input")){
        seekWhilePaused(head+(key==="arrowleft"?-1:1)*(e.shiftKey?10:1));
      } else return;
      e.preventDefault();
    };
    host.addEventListener("keydown",keydown);
    return ()=>host.removeEventListener("keydown",keydown);
  });

  return <>
    {previewHost && createPortal(<><video key={displayed.href} ref={player} src={displayed.href} data-source={displayed.href}
      onClick={()=>{if(!controlsLocked) togglePreview();}} className="review-edit-video" aria-label="剪辑预览视频" preload="metadata" muted={muted} playsInline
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
      <div className="review-edit-actions cut-toolbar">
        <div className="cut-group cut-transport">
          <button type="button" className="cut-play" aria-label={playing?"暂停剪辑预览":"播放剪辑预览"} disabled={controlsLocked||!total}
            title="播放 / 暂停 · 空格" onClick={()=>togglePreview()}>{playing?"Ⅱ 暂停":"▶ 播放"}</button>
          <button type="button" aria-label="剪辑后退一帧" disabled={controlsLocked||!head} onClick={()=>seekWhilePaused(head-1)}>‹</button>
          <output className="cut-time" aria-live="off">{at(head)}</output>
          <button type="button" aria-label="剪辑前进一帧" disabled={controlsLocked||head>=total} onClick={()=>seekWhilePaused(head+1)}>›</button>
        </div>
        <div className="cut-group">
          <button type="button" title="将当前帧作为第一帧 · I" disabled={controlsLocked||!total} onClick={markStart}>设起点</button>
          <button type="button" title="包含当前帧 · O" disabled={controlsLocked||!total} onClick={markEnd}>设终点</button>
          <button type="button" aria-label="在播放头分割" title="在当前帧前分割 · S" disabled={controlsLocked||!canSplit} onClick={split}>分割</button>
        </div>
        <div className="cut-group cut-history">
          <button type="button" title="撤销 · Ctrl+Z" aria-label="撤销" disabled={controlsLocked||!history.length} onClick={()=>undo()}>↶</button>
          <button type="button" title="重做 · Ctrl+Y" aria-label="重做" disabled={controlsLocked||!future.length} onClick={()=>undo(true)}>↷</button>
        </div>
        <button type="button" aria-expanded={more} disabled={controlsLocked} onClick={()=>{setMore(!more);setMode(null);}}>{more?"收起":"更多"}</button>
        {saved
          ? <a className="app-button is-primary cut-save" href={`?module=runs&run=${saved.run_id}&project=${saved.project_id}`}>打开剪辑版 #{saved.run_id}</a>
          : <button type="button" className="app-button is-primary cut-save" disabled={!total||unchanged||Boolean(busy)} onClick={()=>void save()}>另存剪辑版</button>}
      </div>
      <div className="cut-status review-edit-actions">
        <span className="cut-meta">{clips.length} 段 · {seconds(total)} · {fps} fps</span>
        <p role="status">{busy || (saved ? "已另存剪辑版" : !duration ? "正在读取原片…" : !total ? "时间轴为空，点「更多」插入视频或撤销。"
          : selection ? `已选 ${at(selection.start)} 至 ${at(selection.end)} · ${seconds(reviewClipLength(selection))}`
          : clips.length>1?"点片段选中，拖动可跨段选择。":"拖动缩略图选段，或在播放时设置起点和终点。")}</p>
        {selection && <div className="cut-group cut-choices">
          <button type="button" className="cut-watch" disabled={controlsLocked||playing} onClick={()=>togglePreview(true)}>试看选段</button>
          <button type="button" disabled={controlsLocked||reviewClipLength(selection)===total}
            onClick={()=>commit(sliceReviewClips(clips,selection),0)}>只保留选段</button>
          <button type="button" className="is-danger" disabled={controlsLocked} onClick={remove}>删除选段</button>
          <button type="button" disabled={controlsLocked} aria-label="取消选段" title="取消选段 · Esc" onClick={()=>selectRange(null,head)}>×</button>
        </div>}
      </div>
      {more && <div className="review-edit-actions cut-more">
        <button type="button" disabled={controlsLocked} aria-expanded={mode==="insert"}
          onClick={()=>{stop();setMode(mode==="insert"?null:"insert");}}>在播放头插入</button>
        <button type="button" disabled={controlsLocked||!selection} aria-expanded={mode==="replace"}
          onClick={()=>{stop();setMode(mode==="replace"?null:"replace");}}>替换选段</button>
        <span>空格 播放 · I 起点 · O 终点 · S 分割 · 选区两端用方向键微调 · Esc 取消</span>
      </div>}
      {error && <p role="alert">{error}</p>}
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
    </section>
  </>;
}
