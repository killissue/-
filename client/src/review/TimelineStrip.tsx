import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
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
}) {
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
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
          {batches.filter(batch => showAllBatches || batch.id === activeBatchId).map((batch) => {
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
          <div className="review-track-row">
            <span className="review-track-label">批注</span>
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
                    aria-label={`定位第 ${position} 帧批注 #${group.map(marker => marker.id).join("、#")}${multiple ? "，按下切换当前批注" : ""}`}
                    aria-pressed={current >= 0}
                    title={multiple ? `选择批注 #${next.id}` : undefined}
                    onClick={() => onMarker(next.id)}
                  >
                    {multiple ? (current >= 0 ? `${current + 1}/${group.length}` : `${group.length}条`) : `#${next.id}`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <span className="sr-only" role="status">
        {selected ? `已选第 ${selected.frame} 帧批注 #${selected.id}` : ""}
      </span>
      <div className="review-timeline-foot">
      <p className="review-timeline-help">
        拖动标尺定位。方向键逐帧，Shift＋方向键移动 10 帧。色带表示批次声明的交付范围。
        {[...groups.values()].some(group => group.length > 1) ? " 同帧有多条批注时，点按标记可轮换。" : null}
      </p>
        {onExtend ? <button type="button" className="app-button" aria-label="增加 5 秒编辑空间"
          title="只扩展画布编辑范围，不改变当前批次"
          onClick={onExtend}>&gt;&gt;</button> : null}
      </div>
    </div>
  );
}
