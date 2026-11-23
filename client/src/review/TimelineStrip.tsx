import { useState, type PointerEvent } from "react";
import { coverSpan, timecode, type Batch, type Timeline } from "./model";

export function TimelineStrip({
  timeline,
  batches,
  frame,
  onSeek,
  onBatch,
  markers,
  onMarker,
  activeBatchId,
  showAllBatches = true,
}: {
  timeline: Timeline;
  batches: Batch[];
  frame: number;
  onSeek: (frame: number) => void;
  onBatch: (id: string, frame: number) => void;
  markers: { id: number; frame: number; status: string }[];
  onMarker: (id: number) => void;
  activeBatchId?: string;
  showAllBatches?: boolean;
}) {
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const total = Math.max(1, timeline.total);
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
  const groups = [...new Set(markers.map((marker) => marker.frame))].map(
    (position) => ({
      frame: position,
      markers: markers.filter((marker) => marker.frame === position),
    }),
  );
  return (
    <div className="review-timeline">
      <div className="review-timeline-heading">
        <h4>时间轴</h4>
        <span>
          {timeline.fps} fps · {timeline.total} 帧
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
      <div className="review-timeline-scroll">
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
              aria-valuemax={Math.max(0, timeline.total - 1)}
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
                  event.key === "ArrowLeft"
                    ? frame - delta
                    : event.key === "ArrowRight"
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
              {groups.map((group) => (
                <button
                  type="button"
                  className="review-time-marker"
                  key={group.frame}
                  style={{ left: `${(group.frame / total) * 100}%` }}
                  aria-label={`定位第 ${group.frame} 帧批注 #${group.markers.map((marker) => marker.id).join("、#")}`}
                  onClick={() => onMarker(group.markers[0]!.id)}
                >
                  {group.markers.length > 1
                    ? `${group.markers.length}条`
                    : `#${group.markers[0]!.id}`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className="review-timeline-help">
        拖动标尺定位；方向键逐帧，Shift＋方向键移动 10
        帧。色带表示批次声明的交付范围。
      </p>
    </div>
  );
}
