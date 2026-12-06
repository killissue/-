// Shared geometry for scene-guide and transition handles. Tracking is immediate,
// and edge scroll is measured in pixels per millisecond, not per display frame.
export function positionSceneDragGhost(ghost: HTMLElement | null, x: number, y: number) {
  if (!ghost) return;
  const margin = 8;
  const width = ghost.offsetWidth;
  const height = ghost.offsetHeight;
  const left = Math.max(margin, Math.min(x + 12, window.innerWidth - width - margin));
  const top = y + 14 + height <= window.innerHeight - margin ? y + 14 : Math.max(margin, y - height - 12);
  ghost.style.transform = `translate(${left}px, ${top}px)`;
}

export function scrollSceneDrag(area: HTMLElement | null, y: number, elapsed: number) {
  const panel = area?.closest<HTMLElement>(".studio-tool-content");
  const viewport = panel?.getBoundingClientRect();
  const scroller = panel ?? document.scrollingElement;
  if (!scroller) return false;
  const top = Math.max(0, viewport?.top ?? 0);
  const bottom = Math.min(window.innerHeight, viewport?.bottom ?? window.innerHeight);
  const edge = Math.min(64, (bottom - top) / 4);
  if (edge <= 0) return false;
  const pressure = y < top + edge ? (y - top - edge) / edge : Math.max(0, (y - bottom + edge) / edge);
  if (!pressure) return false;
  const before = scroller.scrollTop;
  scroller.scrollTop += Math.max(-1, Math.min(1, pressure)) * Math.min(32, Math.max(0, elapsed)) * .85;
  return scroller.scrollTop !== before;
}
