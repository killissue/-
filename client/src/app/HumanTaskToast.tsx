import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { HumanTask } from "../../../shared/human-tasks";
import "./human-task-toast.css";

const stayMs = 5000;
const exitMs = 200;
const labels: Record<HumanTask["kind"], string> = {
  step: "待你操作", batch: "待你审片", annotation: "待你确认", intent: "待你审批", proposal: "待你确认",
};

export function HumanTaskToast({ onOpen }: { onOpen: (task: HumanTask) => void }) {
  // The local client's existing SSE invalidates this query along with other run views.
  const { data } = useQuery({ queryKey: ["runs", "human-tasks"], queryFn: () => api.listHumanTasks({}) });
  const previous = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<HumanTask[]>([]);
  const [suspended, setSuspended] = useState(() => document.hidden || !!document.querySelector("dialog:modal"));
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [exiting, setExiting] = useState<string | null>(null);
  const task = queue[0];
  const id = task?.id;
  const paused = hovered === id || focused === id;
  const clock = useRef({ id: "", remaining: stayMs });

  useEffect(() => {
    if (!data) return;
    const next = new Map(data.tasks.map(task => [task.id, task]));
    const seen = previous.current;
    previous.current = new Set(next.keys());
    // Existing tasks stay in their source panels; opening/reloading the app does not replay them.
    if (!seen) return;
    setQueue(items => {
      const retained = items.flatMap(item => next.get(item.id) ?? []);
      const queued = new Set(retained.map(item => item.id));
      return retained.concat(data.tasks.filter(item => !seen.has(item.id) && !queued.has(item.id)));
    });
  }, [data]);

  useEffect(() => {
    const update = () => setSuspended(document.hidden || !!document.querySelector("dialog:modal"));
    const observer = new MutationObserver(records => {
      if (records.some(record => record.target instanceof HTMLDialogElement ||
        [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element && (node.matches("dialog[open]") || !!node.querySelector("dialog[open]"))))) update();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    document.addEventListener("visibilitychange", update);
    update();
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", update); };
  }, []);

  useEffect(() => {
    if (!id || suspended || paused || exiting === id) return;
    if (clock.current.id !== id) clock.current = { id, remaining: stayMs };
    const current = clock.current;
    const started = performance.now();
    const timer = window.setTimeout(() => setExiting(id), current.remaining);
    return () => { window.clearTimeout(timer); current.remaining = Math.max(0, current.remaining - (performance.now() - started)); };
  }, [id, suspended, paused, exiting]);

  useEffect(() => {
    if (!id || exiting !== id) return;
    const timer = window.setTimeout(() => setQueue(items => items.filter(item => item.id !== id)),
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : exitMs);
    return () => window.clearTimeout(timer);
  }, [id, exiting]);

  const visible = task && !suspended;
  return <>
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {visible && exiting !== id ? `${labels[task.kind]}：${task.title}，${task.run_title}` : ""}
    </div>
    {visible ? <aside key={id} className="human-toast" aria-label="人工待办提示"
      data-exiting={exiting === id} data-kind={task.kind} aria-hidden={exiting === id || undefined} inert={exiting === id}
      onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(task.id); }}
      onPointerLeave={() => setHovered(null)}
      onFocus={() => setFocused(task.id)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(null); }}>
      <span className="human-toast-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 8v5m0 3h.01M5.5 19h13l2-2V7l-2-2h-13l-2 2v10z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
      <button type="button" className="human-toast-open" onClick={() => {
        setQueue(items => items.filter(item => item.id !== task.id));
        onOpen(task);
      }}>
        <span className="human-toast-label">{labels[task.kind]}</span>
        <strong>{task.title}</strong>
        <span className="human-toast-detail">{task.detail || task.run_title}</span>
        <span className="human-toast-link">查看任务 <span aria-hidden="true">↗</span></span>
      </button>
      <button type="button" className="human-toast-close" aria-label="关闭提示" onClick={() => setExiting(task.id)}>×</button>
    </aside> : null}
  </>;
}
