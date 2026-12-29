import { DEFAULT_MOTION_BPM, MAX_BPM, MIN_BPM, beatGridTicks, isMotionBpm } from "../../../shared/beat-grid";
import { reviewRulerTicks } from "../../../shared/review-ruler";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { projectReviewEditRange, type ReviewEditRange } from "../../../shared/review-video-edit";
import { AudioTrackRows, type AudioRowModel, type PickedAudio } from "./AudioTrackRows";
import { coverSpan, timecode, type Batch, type Timeline } from "./model";

import { CutTrack } from "./CutTrack";

import type { RulerClip, RulerEdit } from "./ruler-edit";
export type { RulerClip, RulerEdit } from "./ruler-edit";

export function TimelineStrip({
  timeline, referenceDuration,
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
  onEditVideo, editOriginHref,
  editing, rulerEdit, editSourceStart = 0, editControls,
  mode, onMode, audio, audioKey, playing, pause, onMarkAudioTime, onMarkAudioClip, clipNotes, linkedAudioClip,
}: {
  timeline: Timeline;
  referenceDuration?:number;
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
  onEditVideo?: () => void;
  editOriginHref?: string;
  editing?: boolean;
  rulerEdit?: RulerEdit | null;
  editSourceStart?: number;
  editControls?: ReactNode;
  mode:"picture"|"audio";
  onMode:(mode:"picture"|"audio")=>void;
  audio:AudioRowModel;
  audioKey:string;
  playing:boolean;
  pause:()=>void;
  onMarkAudioTime?:()=>void;
  onMarkAudioClip?:(item:PickedAudio)=>void;
  clipNotes:ReadonlyMap<string,number>;
  linkedAudioClip?:string;
}) {
  const [details,setDetails] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [beatGrid, setBeatGrid] = useState(false);
  const [bpm, setBpm] = useState(DEFAULT_MOTION_BPM);
  const [dragging, setDragging] = useState(false);
  const cutDrag = useRef<{ pointer: number; x: number; start: number } | null>(null);
  useEffect(()=>{if(!editing) setDetails(false)},[editing]);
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
  const ruler = useRef<HTMLDivElement>(null);
  const viewAnchor = useRef<{ mode: typeof mode; fraction: number; inset: number } | null>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(520);
  useLayoutEffect(() => {
    const element=ruler.current;
    if(!element)return;
    const measure=()=>{ if (element.clientWidth) setTrackWidth(element.clientWidth); };
    measure();
    const watcher=new ResizeObserver(measure);
    watcher.observe(element);
    return ()=>watcher.disconnect();
  },[]);
  const selectedMarker = useRef<HTMLButtonElement>(null);
  const total = Math.max(1, rulerEdit?.total ?? editableThrough);
  const fps = rulerEdit?.fps ?? timeline.fps;
  const position = rulerEdit?.head ?? frame;
  const maxFrame = rulerEdit?.total ?? total - 1;
  const rulerLocked = editing && (!rulerEdit || rulerEdit.locked || !rulerEdit.total);
  const shownSelection = editing ? rulerEdit?.selection : null;
  const pct = (value: number) => `${(value / total) * 100}%`;
  const clipSpan = (clip: RulerClip): ReviewEditRange => ({ start: clip.offset, end: clip.offset + clip.end - clip.start });
  const sourceFrame = (value: number) => Math.round((value - editSourceStart) * fps / timeline.fps);
  const project = (span: ReviewEditRange, clip: RulerClip) =>
    projectReviewEditRange({ start: sourceFrame(span.start), end: sourceFrame(span.end) }, clip);
  const seekTrack = (next: number) => {
    if (editing) {
      if (!rulerLocked) rulerEdit?.seek(next);
    } else onSeek(next);
  };
  const sceneTrack = timeline.scenes.map(({ id, title, start, dur }) => ({ id, title, start, end: start + dur }));
  const displayedScenes = rulerEdit ? rulerEdit.clips.flatMap(clip => {
    const projected = clip.base ? sceneTrack.flatMap(scene => {
      const span = project(scene, clip);
      return span ? [{ ...scene, ...span }] : [];
    }) : [];
    return projected.length ? projected : [{ id: clip.label, title: clip.label, ...clipSpan(clip) }];
  }) : sceneTrack;

  const timelineViewport = () => {
    const viewport = scrollport.current;
    const track = ruler.current;
    if (!viewport || !track || !viewport.clientWidth) return null;
    const left = viewport.getBoundingClientRect().left + viewport.clientLeft;
    const label = track.previousElementSibling?.getBoundingClientRect().width ?? 0;
    const bounds = track.getBoundingClientRect();
    return { viewport, left: left + label, width: Math.max(1, viewport.clientWidth - label), bounds };
  };
  const switchView = (next: typeof mode, animate: boolean) => {
    if (next === mode) return;
    const view = timelineViewport();
    if (view && view.bounds.width > 0) {
      const fraction = position / total;
      const head = view.bounds.left + fraction * view.bounds.width;
      const headVisible = head >= view.left && head <= view.left + view.width;
      // Preserve the visible head; when it is offscreen, preserve the leftmost visible time instead.
      viewAnchor.current = { mode: next, inset: headVisible ? (head - view.left) / view.width : 0,
        fraction: headVisible ? fraction : Math.max(0, Math.min(1, (view.left - view.bounds.left) / view.bounds.width)) };
    }
    setAnimateAudio(animate && next === "audio" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (next === "picture") preview.current?.pause();
    onMode(next);
  };
  const [animateAudio, setAnimateAudio] = useState(false);
  useLayoutEffect(() => {
    const anchor = viewAnchor.current;
    viewAnchor.current = null;
    if (mode !== "audio") setAnimateAudio(false);
    if (!anchor || anchor.mode !== mode) return;
    const view = timelineViewport();
    if (view) view.viewport.scrollLeft += view.bounds.left + anchor.fraction * view.bounds.width
      - (view.left + anchor.inset * view.width);
  }, [mode]);

  useLayoutEffect(() => {
    if (editing || !annotationJump) return;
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
  }, [annotationJump, editing]);

  const zoomAnchor=useRef<number|null>(null);
  const changeZoom=(next:number)=>{
    if (editing) zoomAnchor.current=position/total;
    setZoom(next);
  };
  useLayoutEffect(()=>{
    const anchor=zoomAnchor.current;
    zoomAnchor.current=null;
    const v=timelineViewport();
    if(v && anchor!==null) v.viewport.scrollLeft+=v.bounds.left+anchor*v.bounds.width-v.left-v.width/2;
  },[zoom]);
  useLayoutEffect(()=>{
    if (!rulerEdit?.playing || zoom===1) return;
    const view=timelineViewport();
    if (!view) return;
    const x=view.bounds.left+position/total*view.bounds.width-view.left;
    if (x<0 || x>view.width) view.viewport.scrollLeft+=x-view.width*.15;
  },[rulerEdit?.playing,position,total,zoom]);
  const frameAt = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(maxFrame, Math.round((event.clientX - bounds.left) * total / Math.max(1, bounds.width))));
  };
  const rangeAt = (event: PointerEvent<HTMLDivElement>, drag: NonNullable<typeof cutDrag.current>, end: number) =>
    end === drag.start || Math.abs(event.clientX - drag.x) < 4 ? null : { start: Math.min(drag.start, end), end: Math.max(drag.start, end) };
  const resetDrag = () => {
    cutDrag.current = null;
    setDragging(false);
  };
  const groups = new Map<number, typeof markers>();
  for (const marker of markers) {
    const source = sourceFrame(marker.frame);
    const markerFrames = rulerEdit ? rulerEdit.clips.flatMap(clip => clip.base && source >= clip.start && source < clip.end
      ? [clip.offset + source - clip.start] : []) : [marker.frame];
    for (const mapped of markerFrames) {
      const group = groups.get(mapped);
      if (group) group.push(marker);
      else groups.set(mapped, [marker]);
    }
  }
  const selected = markers.find(marker => marker.id === selectedAnnotationId);
  return (
    <div className={"review-timeline"+(editing?" cut-active":"")}>
      <div className="review-timeline-heading">
        <h4>{editing?"剪辑":"时间轴"}</h4>
        <span>
          {fps} fps · {referenceDuration!==undefined ? `原片 ${+referenceDuration.toFixed(2)}` : rulerEdit ? `草稿 ${+(rulerEdit.total / fps).toFixed(2)}` : `成片 ${+(renderedThrough / fps).toFixed(2)}`} 秒
          {!editing && editableThrough > renderedThrough ? ` · 可编辑到 ${+(editableThrough / fps).toFixed(2)} 秒` : ""}
        </span>
        {editing && <button type="button" className="cut-details" aria-expanded={details} onClick={()=>setDetails(v=>!v)}>辅助轨道 {details?"−":"＋"}</button>}
        {!editing && referenceDuration===undefined && <div className="review-time-views" role="group" aria-label="时间轴视图">
          <button type="button" aria-pressed={mode==="picture"} onClick={event => switchView("picture", event.detail > 0)}>画面</button>
          <button type="button" aria-pressed={mode==="audio"} disabled={editing} onClick={event => switchView("audio", event.detail > 0)}>音频</button>
        </div>}
        {mode==="picture" && onEditVideo && <button type="button" className="app-button review-scissors" onClick={onEditVideo}
          aria-label={editing?"剪刀：退出剪辑":"剪刀：编辑视频"} aria-pressed={!!editing} disabled={rulerEdit?.busy} title={editing?"退出剪辑":"在时间标尺上拖选并编辑片段"}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="m8.2 8.2 12.3 12.3M8.3 15.7 20.5 3.5" />
          </svg>
          {editing?"退出剪辑":"剪刀"}
        </button>}
        {editOriginHref && !editing && <a className="review-edit-source" href={editOriginHref}>打开原片</a>}
        {!editing && <div className="review-bpm" aria-label="动效拍格">
          <button type="button" className="app-button" aria-pressed={beatGrid} onClick={()=>setBeatGrid(value=>!value)}>
            {beatGrid ? `${bpm} BPM` : "拍格"}
          </button>
          {beatGrid && <label>BPM
            <input type="number" aria-label="审片 BPM" min={MIN_BPM} max={MAX_BPM} step={1} value={bpm}
              onChange={event=>{const next=event.currentTarget.valueAsNumber; if(isMotionBpm(next)) setBpm(next);}} />
          </label>}
        </div>}
        <div className="review-zoom">
          <button
            type="button"
            aria-label="缩小时间轴"
            disabled={zoom === 1}
            onClick={() => changeZoom(Math.max(1, zoom / 2))}
          >
            −
          </button>
          <span>{zoom}×</span>
          <button
            type="button"
            aria-label="放大时间轴"
            disabled={zoom === 8}
            onClick={() => changeZoom(Math.min(8, zoom * 2))}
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
              className={`review-ruler${dragging ? " is-dragging" : ""}${editing ? " is-cutting" : ""}`}
              style={editing && zoom>1 ? {touchAction:"pan-x"} : undefined}
              ref={ruler}
              role="slider"
              tabIndex={0}
              aria-label="审片播放头"
              aria-valuemin={0}
              aria-valuemax={maxFrame}
              aria-valuenow={position}
              aria-valuetext={`${timecode(position, fps)}，第 ${position} 帧`}
              aria-disabled={rulerLocked || undefined}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0 || rulerLocked) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setDragging(true);
                const start = frameAt(event);
                if (rulerEdit) {
                  rulerEdit.pause();
                  cutDrag.current = { pointer: event.pointerId, x: event.clientX, start };
                } else onSeek(start);
              }}
              onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const end = frameAt(event);
                const drag = cutDrag.current;
                if (drag?.pointer === event.pointerId && rulerEdit && !rulerLocked) {
                  const range=rangeAt(event, drag, end);
                  if(range) rulerEdit.selectRange(range, end===range.end ? end-1 : end);
                }
                else if (!editing) onSeek(end);
              }}
              onPointerUp={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const drag = cutDrag.current;
                if (rulerEdit && !rulerLocked && drag?.pointer === event.pointerId) {
                  const end = frameAt(event);
                  const range=rangeAt(event,drag,end);
                  if (range) rulerEdit.selectRange(range,end===range.end ? end-1 : end);
                  else rulerEdit.seek(end);
                }
                event.currentTarget.releasePointerCapture(event.pointerId);
                resetDrag();
              }}
              onLostPointerCapture={resetDrag}
              onKeyDown={(event) => {
                const delta = event.shiftKey ? 10 : 1;
                const next =
                  event.key === "ArrowLeft" || event.key === "ArrowDown"
                    ? position - delta
                    : event.key === "ArrowRight" || event.key === "ArrowUp"
                      ? position + delta
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? maxFrame
                          : event.key === "PageUp"
                            ? position - fps
                            : event.key === "PageDown"
                              ? position + fps
                              : null;
                if (next !== null) {
                  event.preventDefault();
                  seekTrack(next);
                }
              }}
            >
              {!editing && editableThrough > renderedThrough ? <div className="review-edit-reserve"
                style={{ left: pct(renderedThrough) }} aria-hidden="true" /> : null}
              {shownSelection && <div className="review-edit-selection" aria-hidden="true"
                style={{ left: pct(shownSelection.start), width: pct(shownSelection.end - shownSelection.start) }} />}
              {reviewRulerTicks(total,fps,trackWidth).map(tick => (
                <span key={tick.fraction} style={{ left: pct(tick.fraction * total) }}
                  className={tick.fraction === 1 ? "is-last" : tick.fraction ? "is-inner" : undefined}>
                  {tick.label}
                </span>
              ))}
              {beatGrid && beatGridTicks(total / fps, bpm).map(tick => (
                <i key={"beat-"+tick.beat} className="review-beat-tick" data-bar={tick.bar || undefined}
                  style={{ left: pct(tick.time * fps) }} aria-hidden="true" />
              ))}
              <div
                ref={playhead}
                className="review-scrubber"
                style={{ left: pct(position) }}
                aria-hidden="true"
              />
            </div>
          </div>
          {!!rulerEdit?.total && <CutTrack edit={rulerEdit} width={trackWidth}/>}
          {(!editing || details) && (referenceDuration===undefined || displayedScenes.length>0) && <div className="review-track-row">
            <span className="review-track-label">{referenceDuration!==undefined?"片段":"场景"}</span>
            <div className="review-scene-track">
              {displayedScenes.map((scene, index) => (
                <button
                  type="button"
                  key={rulerEdit ? `${scene.id}-${index}` : scene.id}
                  style={{
                    left: pct(scene.start),
                    width: pct(scene.end - scene.start),
                  }}
                  onClick={() => seekTrack(scene.start)}
                  aria-label={`定位场景 ${scene.title}`}
                >
                  {referenceDuration!==undefined ? index+1 : scene.id}
                </button>
              ))}
            </div>
          </div>}
          {mode==="audio" ? <AudioTrackRows model={audio} fps={timeline.fps} total={total} frame={frame}
            selected={picked?.key??null} linked={linkedAudioClip} clipNotes={clipNotes} pick={onPick}/> : null}
          {(!editing || details) && mode==="picture" && batches.filter(batch => showAllBatches || batch.id === activeBatchId).map((batch) => {
            const index = batches.findIndex(item => item.id === batch.id);
            const covers = batch.covers.flatMap(cover => {
              const span = coverSpan(cover, timeline);
              return span ? [{ ...span, label: cover }] : [];
            });
            const displayed = rulerEdit ? rulerEdit.clips.filter(clip => clip.batchId === batch.id).flatMap(clip => {
              const projected = clip.base ? covers.flatMap(cover => {
                const span = project(cover, clip);
                return span ? [{ ...span, label: cover.label }] : [];
              }) : [];
              return projected.length ? projected : [{ ...clipSpan(clip), label: clip.label }];
            }) : covers;
            return (
            <div className="review-track-row" key={batch.id}>
              <button
                type="button"
                className="review-track-label"
                aria-label={editing ? `定位草稿中第 ${index + 1} 批素材` : `预览第 ${index + 1} 批`}
                disabled={editing && (rulerLocked || !displayed.length)}
                onClick={() => editing ? seekTrack(displayed[0]!.start) : onBatch(batch.id, frame)}
              >
                第 {index + 1} 批
              </button>
              <div className="review-batch-track">
                {displayed.map((span, i) => (
                    <button
                      type="button"
                      key={`${span.label}-${i}`}
                      aria-label={`第 ${index + 1} 批覆盖 ${span.label}`}
                      style={{
                        left: pct(span.start),
                        width: rulerEdit ? pct(span.end - span.start) : `${Math.max(1.5, ((span.end - span.start) / total) * 100)}%`,
                      }}
                      onClick={() => editing ? seekTrack(span.start) : onBatch(batch.id, span.start)}
                    >
                      {span.label}
                    </button>
                ))}
                <span
                  className="review-track-playhead"
                  style={{ left: pct(position) }}
                  aria-hidden="true"
                />
              </div>
            </div>
          );})}
          {(!editing || details) && (mode==="picture" || markers.length) ? <div className="review-track-row">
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
                    style={{ left: pct(position) }}
                    aria-label={`定位第 ${position} 帧${mode==="audio" ? "音频" : ""}批注 #${group.map(marker => marker.id).join("、#")}${multiple ? "，按下切换当前批注" : ""}`}
                    aria-pressed={current >= 0}
                    title={multiple ? `选择批注 #${next.id}` : undefined}
                    onClick={() => editing ? seekTrack(position) : onMarker(next.id)}
                  >
                    {multiple ? (current >= 0 ? `${current + 1}/${group.length}` : `${group.length}条`) : `#${next.id}`}
                  </button>
                );
              })}
            </div>
          </div> : null}
        </div>
      </div>
      {editControls}
      {mode === "audio" ? <div className="review-audio-controls" data-motion-enter={animateAudio || undefined} onAnimationEnd={event => { if (event.target === event.currentTarget) setAnimateAudio(false); }} role="group" aria-label="音频操作">
        {picked ? <div className="review-audio-selected" aria-label="所选声音">
          <span>{picked.label} · {timecode(picked.frame,timeline.fps)}{picked.end!==undefined ? ` → ${timecode(picked.end,timeline.fps)}` : ""}</span>
          {picked.preview_ref ? <>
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
          </> : <span className="review-audio-muted">从上方播放器听这一段混音</span>}
        </div> : null}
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
      {!editing && <div className="review-timeline-foot">
      <p className="review-timeline-help">
        {mode==="audio" ? "拖动标尺定位；同一时刻叠加的声音各占一层。点片段跳到起点。"
          : referenceDuration!==undefined ? "拖动时间轴定位，点击标记回看原片。"
          : "拖动标尺定位。方向键逐帧，Shift＋方向键移动 10 帧。色带表示批次声明的交付范围。"}
        {!editing && mode==="picture" && [...groups.values()].some(group => group.length > 1) ? " 同帧有多条批注时，点按标记可轮换。" : null}
      </p>
        {!editing && mode==="picture" && onExtend ? <button type="button" className="app-button" aria-label="增加 5 秒编辑空间"
          title="只扩展画布编辑范围，不改变当前批次"
          onClick={onExtend}>&gt;&gt;</button> : null}
      </div>}
    </div>
  );
}
