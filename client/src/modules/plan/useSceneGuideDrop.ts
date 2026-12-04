import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import type { Guide, Scene } from "../../app/shared";

type GuideChoice = Pick<Guide, "id" | "title">;
type Point = { x: number; y: number };
type Gesture = {
  pointerId: number;
  guide: GuideChoice;
  start: Point;
  point: Point;
  moved: boolean;
};

export function useSceneGuideDrop(area: RefObject<HTMLDivElement | null>, scenes: Scene[], attach: (scene: number, guide: string) => void) {
  const [dragged, setDragged] = useState<GuideChoice | null>(null);
  const [chosen, setChosen] = useState<GuideChoice | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const source = useRef<HTMLButtonElement | null>(null);
  const ghost = useRef<HTMLSpanElement>(null);
  const frame = useRef(0);
  const ignorePointerClick = useRef(false);
  const activeGuide = dragged ?? chosen;

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const accepts = (scene: Scene, guide: GuideChoice) => !scene.guides.some(item => item.id === guide.id);

  function targetAt(point: Point, guide: GuideChoice) {
    const target = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>("[data-guide-scene]");
    if (!target || !area.current?.contains(target)) return undefined;
    return scenes.find(scene => scene.id === Number(target.dataset.guideScene) && accepts(scene, guide));
  }

  function updatePosition(drag: Gesture) {
    const { x, y } = drag.point;
    if (ghost.current) ghost.current.style.transform = `translate(${x + 12}px, ${y + 14}px)`;
    setHover(targetAt(drag.point, drag.guide)?.id ?? null);
  }

  function scrollAtEdge() {
    const drag = gesture.current;
    if (!drag?.moved) return;
    const panel = area.current?.closest(".studio-tool-content");
    const scroller = panel ?? document.scrollingElement;
    const bounds = panel?.getBoundingClientRect();
    const top = bounds?.top ?? 0;
    const bottom = bounds?.bottom ?? window.innerHeight;
    const edge = Math.min(66, (bottom - top) / 4);
    const y = drag.point.y;
    const speed = y < top + edge ? (y - top - edge) / edge : Math.max(0, (y - bottom + edge) / edge);
    if (scroller && speed) {
      const before = scroller.scrollTop;
      scroller.scrollTop += Math.max(-1, Math.min(1, speed)) * 15;
      if (scroller.scrollTop !== before) updatePosition(drag);
    }
    frame.current = requestAnimationFrame(scrollAtEdge);
  }

  function stopGesture() {
    cancelAnimationFrame(frame.current);
    gesture.current = null;
    setDragged(null);
    setHover(null);
  }

  function cancel(restoreFocus = false) {
    if (gesture.current?.moved) ignorePointerClick.current = true;
    if (restoreFocus) source.current?.focus({ preventScroll: true });
    stopGesture();
    setChosen(null);
  }

  function chooseScene(scene: Scene, event: MouseEvent<HTMLElement>) {
    if (!chosen) return;
    event.preventDefault();
    if (!accepts(scene, chosen)) return;
    attach(scene.id, chosen.id);
    setChosen(null);
  }

  function handle(guide: GuideChoice) {
    function start(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || !event.isPrimary || gesture.current) return;
      ignorePointerClick.current = false;
      source.current = event.currentTarget;
      const point = { x: event.clientX, y: event.clientY };
      gesture.current = { pointerId: event.pointerId, guide, start: point, point, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    function move(event: PointerEvent<HTMLButtonElement>) {
      const drag = gesture.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      drag.point = { x: event.clientX, y: event.clientY };
      if (!drag.moved) {
        if (Math.hypot(drag.point.x - drag.start.x, drag.point.y - drag.start.y) < 7) return;
        drag.moved = true;
        setChosen(null);
        setDragged(guide);
        frame.current = requestAnimationFrame(scrollAtEdge);
      }
      updatePosition(drag);
    }
    function end(event: PointerEvent<HTMLButtonElement>) {
      const drag = gesture.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      stopGesture();
      if (!drag.moved && Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < 7) return;
      ignorePointerClick.current = true;
      const scene = targetAt({ x: event.clientX, y: event.clientY }, guide);
      if (scene) attach(scene.id, guide.id);
    }
    function abandon(event: PointerEvent<HTMLButtonElement>) {
      if (gesture.current?.pointerId === event.pointerId) stopGesture();
    }
    function click(event: MouseEvent<HTMLButtonElement>) {
      if (ignorePointerClick.current && event.detail > 0) {
        ignorePointerClick.current = false;
        return;
      }
      source.current = event.currentTarget;
      if (chosen?.id === guide.id) { setChosen(null); return; }
      setChosen(guide);
      if (event.detail === 0) requestAnimationFrame(() => {
        area.current?.querySelector<HTMLElement>('[data-guide-drop="ready"] > summary')?.focus();
      });
    }
    return { onPointerDown: start, onPointerMove: move, onPointerUp: end, onPointerCancel: abandon, onLostPointerCapture: abandon, onClick: click,
      "aria-pressed": chosen?.id === guide.id };
  }

  function cardState(scene: Scene) {
    if (!activeGuide) return undefined;
    if (!accepts(scene, activeGuide)) return "attached";
    return hover === scene.id ? "hover" : "ready";
  }

  return { handle, cardState, chooseScene, cancel, dragged, chosen, activeGuide, ghost };
}
