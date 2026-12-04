import { useLayoutEffect, useState } from "react";

export function useSceneGapLayout(sceneIds: string) {
  const [grid, gridRef] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!grid) return;
    const cards = grid.querySelectorAll<HTMLDetailsElement>(":scope > details.plan-scene-card");
    const slots = grid.querySelectorAll<HTMLElement>(":scope > [data-scene-transition-slot]");
    if (!slots.length) return;

    const positionSlots = () => {
      const bounds = Array.from(cards, card => ({
        left: card.offsetLeft, top: card.offsetTop,
        right: card.offsetLeft + card.offsetWidth, bottom: card.offsetTop + card.offsetHeight,
      }));
      const rowGap = parseFloat(getComputedStyle(grid).rowGap) || 0;
      slots.forEach((slot, index) => {
        const from = bounds[index];
        const to = bounds[index + 1];
        if (!from || !to) return;
        const sameRow = from.top === to.top;
        const x = sameRow ? (from.right + to.left) / 2 : (to.left + to.right) / 2;
        // The previous card can be shorter than its grid row. Measure back from the next row.
        const y = sameRow ? (from.top + Math.min(from.bottom, to.bottom)) / 2 : to.top - rowGap / 2;
        slot.dataset.axis = sameRow ? "vertical" : "horizontal";
        slot.style.left = `${x}px`;
        slot.style.top = `${y}px`;
      });
    };

    positionSlots();
    const observer = new ResizeObserver(positionSlots);
    observer.observe(grid);
    cards.forEach(card => observer.observe(card));
    grid.addEventListener("toggle", positionSlots, true);
    return () => {
      observer.disconnect();
      grid.removeEventListener("toggle", positionSlots, true);
    };
  }, [grid, sceneIds]);

  return gridRef;
}
