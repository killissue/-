import { flushSync } from "react-dom";
import "./panel-transition.css";

type Direction = "left" | "right" | "up" | "down";
let stopMotion: (() => void) | undefined;

// Only snapshot the departing panel. Keep the live navigation, editor and video interactive.
export function switchPanel(container: HTMLElement | null, direction: Direction, update: () => void) {
  stopMotion?.();
  const panel = () => container?.querySelector<HTMLElement>(
    ":scope > :not(.module-view-navigation-row, .page-heading, .workspace-section-nav, .capability-view-bar, #capability-diagnostics, [hidden], [aria-hidden=true])",
  );
  const old = panel();
  if (!old || !container || !document.startViewTransition ||
      !matchMedia("(prefers-reduced-motion: no-preference)").matches || document.hidden) {
    update();
    return;
  }

  const root = document.documentElement;
  let entrance: Animation | undefined;
  let observer: MutationObserver | undefined;
  let timer: number | undefined;
  let stopped = false;
  function stopWaiting() {
    window.clearTimeout(timer);
    observer?.disconnect();
    observer = undefined;
  }
  function cleanup() {
    stopWaiting();
    if (stopMotion !== stop) return;
    stopMotion = undefined;
    delete root.dataset.panelMotion;
    delete root.dataset.panelPending;
    window.removeEventListener("popstate", stop);
  }
  function stop() {
    stopped = true;
    transition.skipTransition();
    entrance?.cancel();
    cleanup();
  }
  root.dataset.panelMotion = direction;
  old.style.viewTransitionName = "forma-leaving";
  const transition = document.startViewTransition(() => {
    old.style.removeProperty("view-transition-name");
    if (stopped) return;
    flushSync(update);

    const enter = () => {
      const next = panel();
      if (!next || next.matches('p[role="status"]')) return false;
      const offset = { left: "-48px 0", right: "48px 0", up: "0 -32px", down: "0 32px" };
      const animation = next.animate([
        { opacity: 0, translate: offset[direction], easing: "cubic-bezier(.22,.55,.32,1)" },
        { opacity: 1, translate: "0 0" },
      ], { duration: 280, delay: observer ? 0 : 72, fill: "backwards" });
      entrance = animation;
      stopWaiting();
      animation.onfinish = animation.oncancel = cleanup;
      return true;
    };
    // A lazy panel can replace the short-lived Suspense label after the snapshot.
    if (!enter()) {
      root.dataset.panelPending = "";
      observer = new MutationObserver(enter);
      observer.observe(container, { childList: true });
      timer = window.setTimeout(cleanup, 1200);
    }
  });
  stopMotion = stop;
  window.addEventListener("popstate", stop);
  void transition.ready.catch(() => {}); // Interrupted snapshots still run the update.
  void transition.finished.catch(cleanup);
}
