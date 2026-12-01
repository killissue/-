import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { AudioTrackRows, type AudioRowModel, type PickedAudio } from "./AudioTrackRows";
import { coverSpan, timecode, type Batch, type Timeline } from "./model";

export function TimelineStrip({
  timeline,
  batches,
  frame,
  onSeek,
  onBatch,
  markers,
  onMarker,
  selectedAnnotationId,
  annotationJump,
  activeBatchId,
  showAllBatches = true,
  renderedThrough = timeline.total,
  editableThrough = renderedThrough,
  onExtend,
  mode, onMode, audioFocused, onToggleAudioFocus, audio, audioKey, playing, pause, onMarkAudioTime, onMarkAudioClip, clipNotes, linkedAudioClip,
}: {
  timeline: Timeline;
  batches: Batch[];
  frame: number;
  onSeek: (frame: number) => void;
  onBatch: (id: string, frame: number) => void;
  markers: { id: number; frame: number; status: string }[];
  onMarker: (id: number) => void;
  selectedAnnotationId: number | null;
  annotationJump: number;
  activeBatchId?: string;
  showAllBatches?: boolean;
  renderedThrough?: number;
  editableThrough?: number;
  onExtend?: () => void;
  mode:"picture"|"audio";
  onMode:(mode:"picture"|"audio")=>void;
  audioFocused:boolean;
  onToggleAudioFocus:()=>void;
  audio:AudioRowModel;
  audioKey:string;
  playing:boolean;
  pause:()=>void;
  onMarkAudioTime?:()=>void;
  onMarkAudioClip?:(item:PickedAudio)=>void;
  clipNotes:ReadonlyMap<string,number>;
  linkedAudioClip?:string;
}) {
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [selection, setSelection] = useState<{asset:string; item:PickedAudio}|null>(null);
  const picked=selection?.asset===audioKey && mode==="audio" ? selection.item : null;
  const preview = useRef<HTMLAudioElement>(null);
  const [audioError,setAudioError]=useState("");
  useEffect(()=>{if(playing) preview.current?.pause()},[playing]);
  useEffect(()=>{
    const player=preview.current;
    return ()=>player?.pause();
  },[audioKey,picked?.key,picked?.preview_ref]);
  const onPick=(item:PickedAudio)=>{
    preview.current?.pause();
    setAudioError("");
    setSelection({asset:audioKey,item});
    onSeek(item.frame);
  };
  const scrollport = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const selectedMarker = useRef<HTMLButtonElement>(null);
  const total = Math.max(1, editableThrough);

  useLayoutEffect(() => {
    if (!annotationJump) return;
    const viewport = scrollport.current;
    const target = selectedMarker.current ?? playhead.current;
    if (!viewport?.clientWidth || !target) return;
    const targetBounds = target.getBoundingClientRect();
    const labelWidth = viewport.querySelector<HTMLElement>(".review-track-label")?.offsetWidth ?? 0;
    const left = viewport.getBoundingClientRect().left + viewport.clientLeft;
    const visibleStart = left + labelWidth;
    const visibleEnd = left + viewport.clientWidth;
    if (targetBounds.left < visibleStart) {
      viewport.scrollLeft += targetBounds.left - visibleStart - 4;
    } else if (targetBounds.right > visibleEnd) {
      viewport.scrollLeft += targetBounds.right - visibleEnd + 4;
    }
  }, [annotationJump]);

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    onSeek(
      Math.max(
        0,
        Math.min(
          total - 1,
          Math.round(((event.clientX - bounds.left) / bounds.width) * total),
        ),
      ),
    );
  };
  const groups = new Map<number, typeof markers>();
  for (const marker of markers) {
    const group = groups.get(marker.frame);
    if (group) group.push(marker);
    else groups.set(marker.frame, [marker]);
  }
  const selected = markers.find(marker => marker.id === selectedAnnotationId);
  return (
    <div className="review-timeline">
      <div className="review-timeline-heading">
        <h4>时间轴</h4>
        <span>
          {timeline.fps} fps · 成片 {+(renderedThrough / timeline.fps).toFixed(2)} 秒
          {editableThrough > renderedThrough ? ` · 可编辑到 ${+(editableThrough / timeline.fps).toFixed(2)} 秒` : ""}
        </span>
        <div className="review-time-views" role="group" aria-label="时间轴视图">
          <button type="button" aria-pressed={mode==="picture"} onClick={()=>{preview.current?.pause();onMode("picture")}}>画面</button>
          <button type="button" aria-pressed={mode==="audio"} onClick={()=>onMode("audio")}>音频</button>
        </div>
        {mode === "audio" ? <button type="button" className="review-audio-focus-toggle"
          aria-pressed={audioFocused} aria-label="音轨专注布局" onClick={onToggleAudioFocus}>
          {audioFocused ? "退出专注" : "专注"}
        </button> : null}
        <div className="review-zoom">
          <button
            type="button"
            aria-label="缩小时间轴"
            disabled={zoom === 1}
            onClick={() => setZoom(Math.max(1, zoom / 2))}
          >
            −
          </button>
          <span>{zoom}×</span>
          <button
            type="button"
            aria-label="放大时间轴"
            disabled={zoom === 8}
            onClick={() => setZoom(Math.min(8, zoom * 2))}
          >
            ＋
          </button>
        </div>
      </div>
      <div className="review-timeline-scroll" ref={scrollport}>
        <div
          className="review-timeline-content"
          style={{ width: `${zoom * 100}%` }}
        >
          <div className="review-track-row">
            <span className="review-track-label">时间</span>
            <div
              className={`review-ruler ${dragging ? "is-dragging" : ""}`}
              role="slider"
              tabIndex={0}
              aria-label="审片播放头"
              aria-valuemin={0}
              aria-valuemax={Math.max(0, total - 1)}
              aria-valuenow={frame}
              aria-valuetext={`${timecode(frame, timeline.fps)}，第 ${frame} 帧`}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setDragging(true);
                pick(event);
              }}
              onPointerMove={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  pick(event);
              }}
              onPointerUp={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onLostPointerCapture={() => setDragging(false)}
              onKeyDown={(event) => {
                const delta = event.shiftKey ? 10 : 1;
                const next =
                  event.key === "ArrowLeft" || event.key === "ArrowDown"
                    ? frame - delta
                    : event.key === "ArrowRight" || event.key === "ArrowUp"
                      ? frame + delta
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? total - 1
                          : event.key === "PageUp"
                            ? frame - timeline.fps
                            : event.key === "PageDown"
                              ? frame + timeline.fps
                              : null;
                if (next !== null) {
                  event.preventDefault();
                  onSeek(next);
                }
              }}
            >
              {editableThrough > renderedThrough ? <div className="review-edit-reserve"
                style={{ left: `${(renderedThrough / total) * 100}%` }} aria-hidden="true" /> : null}
              {Array.from({ length: 9 }, (_, index) => (
                <span
                  key={index}
                  style={{ left: `${index * 12.5}%` }}
                  className={index === 8 ? "is-last" : ""}
                >
                  {(((total / timeline.fps) * index) / 8).toFixed(1)}s
                </span>
              ))}
              <div
                ref={playhead}
                className="review-scrubber"
                style={{ left: `${(frame / total) * 100}%` }}
                aria-hidden="true"
              />
            </div>
          </div>
          <div className="review-track-row">
            <span className="review-track-label">场景</span>
            <div className="review-scene-track">
              {timeline.scenes.map((scene) => (
                <button
                  type="button"
                  key={scene.id}
                  style={{
                    left: `${(scene.start / total) * 100}%`,
                    width: `${(scene.dur / total) * 100}%`,
                  }}
                  onClick={() => onSeek(scene.start)}
                  aria-label={`定位场景 ${scene.title}`}
                >
                  {scene.id}
                </button>
              ))}
            </div>
          </div>
          {mode==="audio" ? <AudioTrackRows model={audio} fps={timeline.fps} total={total} frame={frame}
            selected={picked?.key??null} linked={linkedAudioClip} clipNotes={clipNotes} pick={onPick}/> : null}
          {mode==="picture" && batches.filter(batch => showAllBatches || batch.id === activeBatchId).map((batch) => {
            const index = batches.findIndex(item => item.id === batch.id);
            return (
            <div className="review-track-row" key={batch.id}>
              <button
                type="button"
                className="review-track-label"
                aria-label={`预览第 ${index + 1} 批`}
                onClick={() => onBatch(batch.id, frame)}
              >
                第 {index + 1} 批
              </button>
              <div className="review-batch-track">
                {batch.covers.map((cover, i) => {
                  const span = coverSpan(cover, timeline);
                  return span ? (
                    <button
                      type="button"
                      key={`${cover}-${i}`}
                      aria-label={`第 ${index + 1} 批覆盖 ${cover}`}
                      style={{
                        left: `${(span.start / total) * 100}%`,
                        width: `${Math.max(1.5, ((span.end - span.start) / total) * 100)}%`,
                      }}
                      onClick={() => onBatch(batch.id, span.start)}
                    >
                      {cover}
                    </button>
                  ) : null;
                })}
                <span
                  className="review-track-playhead"
                  style={{ left: `${(frame / total) * 100}%` }}
                  aria-hidden="true"
                />
              </div>
            </div>
          );})}
          {mode==="picture" || markers.length ? <div className="review-track-row">
            <span className="review-track-label">{mode==="audio" ? "音频批注" : "批注"}</span>
            <div className="review-marker-track">
              {[...groups].map(([position, group]) => {
                const current = group.findIndex(marker => marker.id === selectedAnnotationId);
                const next = group[(current + 1) % group.length]!;
                const multiple = group.length > 1;
                return (
                  <button
                    type="button"
                    className="review-time-marker"
                    key={position}
                    ref={current >= 0 ? selectedMarker : undefined}
                    style={{ left: `${(position / total) * 100}%` }}
                    aria-label={`定位第 ${position} 帧${mode==="audio" ? "音频" : ""}批注 #${group.map(marker => marker.id).join("、#")}${multiple ? "，按下切换当前批注" : ""}`}
                    aria-pressed={current >= 0}
                    title={multiple ? `选择批注 #${next.id}` : undefined}
                    onClick={() => onMarker(next.id)}
                  >
                    {multiple ? (current >= 0 ? `${current + 1}/${group.length}` : `${group.length}条`) : `#${next.id}`}
                  </button>
                );
              })}
            </div>
          </div> : null}
        </div>
      </div>
      {mode === "audio" ? <div className="review-audio-controls" role="group" aria-label="音频操作">
        <div className="review-audio-selected" aria-label="所选声音">
          <span>{picked ? `${picked.label} · ${timecode(picked.frame,timeline.fps)}${picked.end!==undefined ? ` → ${timecode(picked.end,timeline.fps)}` : ""}` : "尚未选择音效"}</span>
          {picked?.preview_ref ? <>
            <audio key={picked.key} ref={preview} src={"/"+picked.preview_ref} preload="none" hidden onError={()=>setAudioError("无法播放这段试听文件。")}/>
            <button type="button" className="review-audio-listen" onClick={()=>{
              pause();setAudioError("");
              const element=preview.current;
              if (element) {
                element.currentTime=0;
                void element.play().catch(()=>setAudioError("无法播放这段试听文件。"));
              }
            }}>试听片段</button>
            <button type="button" onClick={()=>preview.current?.pause()}>停止试听</button>
            {audioError ? <span role="status">{audioError}</span> : null}
          </> : picked ? <span className="review-audio-muted">从上方播放器听这一段混音</span> : null}
        </div>
        <div className="review-audio-marks">
          <button type="button" className="app-button review-mark-audio-time"
            onClick={onMarkAudioTime} disabled={!onMarkAudioTime}>标记当前时间</button>
          {onMarkAudioClip && picked?.kind==="clip" && picked.track_id && picked.clip_id ?
            <button type="button" className="review-mark-audio-clip"
              onClick={()=>{preview.current?.pause();onMarkAudioClip(picked)}}>标记这条音效</button> : null}
        </div>
      </div> : null}
      <span className="sr-only" role="status">
        {selected ? `已选第 ${selected.frame} 帧批注 #${selected.id}` : ""}
      </span>
      <div className="review-timeline-foot">
      <p className="review-timeline-help">
        {mode==="audio" ? "拖动标尺定位；同一时刻叠加的声音各占一层。点片段跳到起点。" : "拖动标尺定位。方向键逐帧，Shift＋方向键移动 10 帧。色带表示批次声明的交付范围。"}
        {mode==="picture" && [...groups.values()].some(group => group.length > 1) ? " 同帧有多条批注时，点按标记可轮换。" : null}
      </p>
        {mode==="picture" && onExtend ? <button type="button" className="app-button" aria-label="增加 5 秒编辑空间"
          title="只扩展画布编辑范围，不改变当前批次"
          onClick={onExtend}>&gt;&gt;</button> : null}
      </div>
    </div>
  );
}
