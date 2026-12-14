import { useRef, useState, type PointerEvent } from "react";
import { maxReviewStrokePoints, type ReviewGeometry, type ReviewPoint } from "../../../shared/review-geometry";

export type AnnotationMode = "point" | ReviewGeometry["kind"];
export type AnnotationMark = ReviewPoint & { geometry?: ReviewGeometry };

const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const minMarkPixels = 5;

function pointerPoint(event: { clientX: number; clientY: number }, bounds: DOMRect): ReviewPoint {
  return { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) };
}

function toMark(mode: AnnotationMode, points: ReviewPoint[], bounds: DOMRect): AnnotationMark | null {
  const start = points[0];
  const end = points.at(-1);
  if (!start || !end) return null;
  if (mode === "point") return start;
  if (mode === "rectangle") {
    if (Math.abs(end.x - start.x) * bounds.width < minMarkPixels ||
        Math.abs(end.y - start.y) * bounds.height < minMarkPixels) return null;
    const left = Math.min(start.x, end.x), top = Math.min(start.y, end.y);
    const right = Math.max(start.x, end.x), bottom = Math.max(start.y, end.y);
    return { x: left, y: top, geometry: { kind: "rectangle", left, top, right, bottom } };
  }
  const moved = points.some(point => Math.hypot((point.x - start.x) * bounds.width, (point.y - start.y) * bounds.height) >= minMarkPixels);
  return moved ? { ...start, geometry: { kind: "stroke", points } } : null;
}

type MediaSize = { width: number; height: number };
const svgPoints = (points: ReviewPoint[]) => points.map(point => `${point.x},${point.y}`).join(" ");

function strokeArrow(points: ReviewPoint[]) {
  const tip = points.at(-1)!;
  let dx = 0, dy = 0, distance = 0;
  // Ignore tiny changes right at release when choosing the final direction.
  for (let index = points.length - 2; index >= 0; index--) {
    const point = points[index]!;
    const x = tip.x - point.x, y = tip.y - point.y;
    const length = Math.hypot(x, y);
    if (length > distance) { dx = x; dy = y; distance = length; }
    if (length >= 10) break;
  }
  if (!distance) return null;
  const length = Math.min(13, distance * 0.85);
  const width = length * 0.46;
  const x = dx / distance, y = dy / distance;
  const baseX = tip.x - x * length, baseY = tip.y - y * length;
  return svgPoints([tip, { x: baseX - y * width, y: baseY + x * width }, { x: baseX + y * width, y: baseY - x * width }]);
}

export function AnnotationOutline({ geometry, size, state = "saved" }: {
  geometry: ReviewGeometry;
  size: MediaSize;
  state?: "saved" | "selected" | "draft" | "resolved";
}) {
  const w = Math.max(1, size.width), h = Math.max(1, size.height);
  const points = geometry.kind === "stroke" ? geometry.points.map(point => ({ x: point.x * w, y: point.y * h })) : [];
  const arrow = points.length ? strokeArrow(points) : null;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="review-mark-outline"
      data-geometry={geometry.kind} data-state={state} aria-hidden="true" focusable="false">
      {geometry.kind === "stroke" ? (
        <>
          <polyline points={svgPoints(points)} vectorEffect="non-scaling-stroke" />
          {arrow ? <polygon className="review-mark-arrow" points={arrow} /> : null}
        </>
      ) : (
        <rect x={geometry.left * w} y={geometry.top * h}
          width={(geometry.right - geometry.left) * w} height={(geometry.bottom - geometry.top) * h}
          vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
}

export const markInstructions: Record<AnnotationMode, string> = {
  point: "点击画面标记位置，或用方向键移动十字，再按回车。",
  stroke: "在画面上拖动划线，箭头指向终点。也可点选两点，或用方向键和回车确定起点和终点。",
  rectangle: "从选区的一角拖到对角。也可点选两个角，或用方向键移动十字、回车确认两角。",
};

const surfaceLabels: Record<AnnotationMode, string> = {
  point: "在画面标记位置，方向键移动，回车确认",
  stroke: "在画面划线",
  rectangle: "在画面框选",
};

export function AnnotationSurface({ mode, size, descriptionId, onMark }: {
  mode: AnnotationMode;
  size: MediaSize;
  descriptionId?: string;
  onMark: (mark: AnnotationMark) => void;
}) {
  const [crosshair, setCrosshair] = useState<ReviewPoint>({ x: 0.5, y: 0.5 });
  const [first, setFirst] = useState<ReviewPoint | null>(null);
  const [preview, setPreview] = useState<ReviewGeometry | null>(null);
  const surface = useRef<HTMLButtonElement>(null);
  const gesture = useRef<{ pointer: number; points: ReviewPoint[] } | null>(null);

  const move = (event: PointerEvent<HTMLButtonElement>, finish = false) => {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return null;
    const bounds = event.currentTarget.getBoundingClientRect();
    const point = pointerPoint(event, bounds);
    const previous = active.points.at(-1)!;
    if (mode === "rectangle") {
      active.points = [active.points[0]!, point];
    } else if (finish || Math.hypot((point.x - previous.x) * bounds.width, (point.y - previous.y) * bounds.height) >= 3) {
      if (active.points.length >= maxReviewStrokePoints) {
        active.points = active.points.filter((_, index, all) => index % 2 === 0 || index === all.length - 1);
      }
      if (previous.x !== point.x || previous.y !== point.y) active.points.push(point);
    }
    const mark = toMark(mode, [...active.points], bounds);
    if (!finish) setPreview(mark?.geometry ?? null);
    return mark;
  };

  const cancelGesture = (event: PointerEvent<HTMLButtonElement>) => {
    if (gesture.current?.pointer !== event.pointerId) return;
    gesture.current = null;
    setPreview(null);
  };

  const outline = preview ?? (first && surface.current
    ? toMark(mode, [first, crosshair], surface.current.getBoundingClientRect())?.geometry : null);
  return (
    <button type="button" ref={surface} className="review-hit-surface" data-mode={mode}
      aria-label={surfaceLabels[mode]} aria-describedby={descriptionId}
      onPointerDown={event => {
        if (mode === "point" || !event.isPrimary || event.button !== 0) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        gesture.current = { pointer: event.pointerId, points: [pointerPoint(event, bounds)] };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => { move(event); }}
      onPointerUp={event => {
        if (gesture.current?.pointer !== event.pointerId) return;
        const mark = move(event, true);
        cancelGesture(event);
        if (mark) onMark(mark);
      }}
      onPointerCancel={cancelGesture}
      onLostPointerCapture={cancelGesture}
      onClick={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const point = event.detail === 0 ? crosshair : pointerPoint(event, bounds);
        if (mode === "point") {
          onMark(point);
        } else if (!first) {
          setCrosshair(point);
          setFirst(point);
        } else {
          const mark = toMark(mode, [first, point], bounds);
          if (mark) onMark(mark);
        }
      }}
      onKeyDown={event => {
        const direction = arrows[event.key];
        if (!direction) return;
        event.preventDefault();
        const step = event.shiftKey ? 0.1 : 0.01;
        setCrosshair(point => ({
          x: clamp(point.x + direction[0] * step),
          y: clamp(point.y + direction[1] * step),
        }));
      }}
    >
      {outline ? <AnnotationOutline geometry={outline} size={size} state="draft" /> : null}
      <span className="review-crosshair" aria-hidden="true" style={{ left: `${crosshair.x * 100}%`, top: `${crosshair.y * 100}%` }}>＋</span>
    </button>
  );
}
