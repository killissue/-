import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiRequest } from "./api";
import type { Scene } from "./app/shared";
import type { TransitionPickerResource, TransitionResource } from "../../shared/script-transitions";
import { positionSceneDragGhost, scrollSceneDrag } from "./modules/plan/scene-drag";
import "./script-transitions.css";

type Operation = ApiRequest<typeof api, "changeSceneTransition">["operation"];
type Slot = { from_scene_id: number; to_scene_id: number };
type Drag = { pointer: number; x: number; y: number; startX: number; startY: number; moving: boolean; time: number; painted?: boolean };
const defaultResource = "dissolve";
const duration = (resource: TransitionResource) => resource.duration_ms ? `${resource.duration_ms} 毫秒` : "瞬切";
const sample = { version: 1, id: "soft-dip", name: "轻柔入黑", duration_ms: 500, instruction: "前场景渐隐至黑，随后淡入后场景。" };
const sameSlot = (a: Slot | null, b: Slot) => a?.from_scene_id === b.from_scene_id && a.to_scene_id === b.to_scene_id;

export function useSceneTransitions(projectId: number, scenes: Scene[]) {
  const client = useQueryClient();
  const area = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const ghost = useRef<HTMLSpanElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pickerId = useId();
  const [armed, setArmed] = useState(false);
  const [editing, setEditing] = useState<Slot | null>(null);
  const [hover, setHover] = useState<Slot | null>(null);
  const [dragging, setDragging] = useState(false);
  const held = useRef<Drag | null>(null);
  const scrollFrame = useRef(0);
  const skipClick = useRef(false);
  const [source, setSource] = useState("");
  const [notice, setNotice] = useState("");
  const catalog = useQuery({ queryKey: ["scene-transitions", projectId],
    queryFn: () => api.listSceneTransitions({ project_id: projectId }) });
  const { placements = [], resources = [] } = catalog.data ?? {};
  const selected = editing && placements.find(item => sameSlot(editing, item));
  const editingPlacement = Boolean(selected);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (editingPlacement && !element.open) {
      element.showModal();
      element.querySelector<HTMLButtonElement>('[aria-pressed="true"].app-button')?.focus();
    } else if (!editingPlacement && element.open) {
      element.close();
    }
  }, [editingPlacement]);
  const hasEmptyGap = scenes.some((from, index) => {
    const to = scenes[index + 1];
    return to && !placements.some(item => item.from_scene_id === from.id && item.to_scene_id === to.id);
  });
  const refresh = () => client.invalidateQueries({ queryKey: ["scene-transitions"] });

  useEffect(() => {
    let frame = 0;
    function revealFromLink() {
      if (window.location.hash !== "#plan-transitions") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => handle.current?.scrollIntoView({ block: "nearest" }));
    }
    revealFromLink();
    window.addEventListener("hashchange", revealFromLink);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame.current);
      window.removeEventListener("hashchange", revealFromLink);
    };
  }, [scenes.length]);

  const change = useMutation({
    mutationFn: ({operation}: { operation: Operation; animateDrop?: boolean }) =>
      api.changeSceneTransition({ project_id: projectId, operation }),
    onError: error => {
      if (error.message.includes("请刷新")) {
        void refresh();
        void client.invalidateQueries({ queryKey: ["scenes", projectId] });
      }
    },
    onSuccess: async (_, { operation }) => {
      await refresh();
      setArmed(false);
      setEditing(null);
      setNotice(operation.kind === "place" ? "已保存场景间转场" : "已移除场景间转场");
    },
  });
  const addResource = useMutation({
    mutationFn: () => {
      if (source.length > 8192) throw new Error("转场 JSON 过长");
      let resource;
      try { resource = JSON.parse(source); } catch { throw new Error("无法读取 JSON，请检查格式"); }
      return api.importScriptTransition({ resource });
    },
    onSuccess: async () => { setSource(""); setNotice("已导入转场资源"); await refresh(); },
  });
  const favorite = useMutation({
    mutationFn: (resource: TransitionPickerResource) => api.setScriptTransitionFavorite({ id: resource.id, favorite: !resource.favorite }),
    onSuccess: refresh,
  });

  function place(slot: Slot, resourceId: string, expectedRevision: string | null, animateDrop = false) {
    if (change.isPending || !catalog.isSuccess) return;
    setNotice("");
    change.mutate({ operation: { kind: "place", ...slot, resource_id: resourceId, expected_revision: expectedRevision }, animateDrop });
  }

  function slotAt(x: number, y: number): Slot | null {
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-scene-transition-slot][data-empty="true"]');
    if (!target || !area.current?.contains(target)) return null;
    return { from_scene_id: Number(target.dataset.from), to_scene_id: Number(target.dataset.to) };
  }

  function showHover(x: number, y: number) {
    positionSceneDragGhost(ghost.current, x, y);
    const next = slotAt(x, y);
    setHover(current => current && next && sameSlot(current, next) ? current : next);
  }

  function scrollWhileDragging(time: number) {
    const drag = held.current;
    if (!drag?.moving) return;
    const scrolled = scrollSceneDrag(area.current, drag.y, time - drag.time);
    if (scrolled || !drag.painted) {
      showHover(drag.x, drag.y);
      drag.painted = Boolean(ghost.current?.offsetWidth);
    }
    drag.time = time;
    scrollFrame.current = requestAnimationFrame(scrollWhileDragging);
  }

  function stopDrag(pointer?: number) {
    if (pointer !== undefined && held.current?.pointer !== pointer) return;
    cancelAnimationFrame(scrollFrame.current);
    held.current = null;
    setDragging(false);
    setHover(null);
  }

  function cancelSelection() {
    if (held.current?.moving) skipClick.current = true;
    stopDrag();
    setArmed(false);
    setEditing(null);
  }

  const error = change.error ?? addResource.error ?? favorite.error;
  const hint = scenes.length < 2 ? "至少需要两个场景才能添加转场。"
    : !catalog.isSuccess ? "正在读取场景转场…"
    : !hasEmptyGap ? "点场景之间的转场可调整样式。"
    : armed ? "选择两张场景卡之间的空位，按 Esc 可取消。"
    : "";
  const statusText = notice || (catalog.isError ? "未能读取场景转场。" : hint);
  const control = <>
    <button type="button" id="plan-transitions" ref={handle} className="scene-transition-handle"
      aria-pressed={armed} aria-describedby={statusText ? `${pickerId}-hint` : undefined} data-dragging={dragging}
      title={hint || "添加转场"} disabled={!hasEmptyGap || !catalog.isSuccess || change.isPending}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || held.current) return;
        skipClick.current = false;
        held.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY,
          startX: event.clientX, startY: event.clientY, moving: false, time: 0 };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const drag = held.current;
        if (!drag || drag.pointer !== event.pointerId) return;
        drag.x = event.clientX;
        drag.y = event.clientY;
        if (!drag.moving) {
          if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 7) return;
          drag.moving = true;
          drag.time = performance.now();
          setDragging(true);
          setArmed(false);
          setNotice("");
          scrollFrame.current = requestAnimationFrame(scrollWhileDragging);
        }
        showHover(drag.x, drag.y);
      }}
      onPointerUp={event => {
        const drag = held.current;
        if (!drag || drag.pointer !== event.pointerId) return;
        stopDrag(event.pointerId);
        if (!drag.moving && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 7) return;
        skipClick.current = true;
        const slot = slotAt(event.clientX, event.clientY);
        if (slot) place(slot, defaultResource, null, true);
      }}
      onPointerCancel={event => stopDrag(event.pointerId)}
      onLostPointerCapture={event => stopDrag(event.pointerId)}
      onClick={event => {
        if (skipClick.current && event.detail > 0) { skipClick.current = false; return; }
        setNotice("");
        setEditing(null);
        setArmed(!armed);
        if (!armed && event.detail === 0) requestAnimationFrame(() => {
          area.current?.querySelector<HTMLButtonElement>("[data-empty=true] button")?.focus();
        });
      }}>
      <span className="scene-transition-grip" aria-hidden="true" />转场
    </button>
    <span ref={ghost} className="scene-transition-ghost" aria-hidden="true" hidden={!dragging}>转场</span>
  </>;
  const feedback = <>
    {statusText && <p className="scene-card-hint" id={`${pickerId}-hint`} role="status">{statusText}
      {catalog.isError && <button type="button" className="app-button" onClick={() => void catalog.refetch()}>重试</button>}
    </p>}
    {error && !selected && <p role="alert">{error.message}</p>}
  </>;

  function gap(from: Scene, to: Scene) {
    const slot = { from_scene_id: from.id, to_scene_id: to.id };
    const placed = placements.find(item => sameSlot(item, slot));
    const label = `${from.title} → ${to.title}`;
    const drop = change.variables?.operation;
    const justDropped = change.isSuccess && change.variables.animateDrop && drop?.kind === "place" && sameSlot(drop, slot);
    return <div className="script-transition-gap" data-scene-transition-slot="" data-from={from.id} data-to={to.id}
      data-empty={!placed} data-active={!placed && (armed || dragging)} data-target={sameSlot(hover, slot)}>
      {placed ? <button type="button" className="script-transition-pill" data-placed="true" data-motion-drop={justDropped || undefined} aria-haspopup="dialog"
        aria-expanded={sameSlot(editing, slot)} aria-label={`${label}：${placed.resource.name}`}
        title={`${label} · ${placed.resource.name} · ${duration(placed.resource)}，点击更改转场类型`}
        onClick={() => { setArmed(false); setEditing(slot); }}>
        <span>{placed.resource.name}</span>
      </button> : armed ? <button type="button" className="script-transition-pill" disabled={change.isPending}
        aria-label={`${label}：放置转场`} onClick={() => place(slot, defaultResource, null)}>＋</button>
      : dragging ? <span aria-hidden="true">＋</span> : null}
    </div>;
  }

  const typeDialog = <dialog ref={dialog} className="scene-transition-settings"
    aria-labelledby={`${pickerId}-title`} onClose={() => setEditing(null)}>
    {selected && editing && <>
      <header className="scene-transition-heading">
        <h3 id={`${pickerId}-title`}>转场类型</h3>
        <button type="button" className="app-button" onClick={() => dialog.current?.close()}>关闭</button>
      </header>
      <p>{scenes.find(scene => scene.id === editing.from_scene_id)?.title} → {scenes.find(scene => scene.id === editing.to_scene_id)?.title}</p>
      <p>当前类型 · {selected.resource.name} · {duration(selected.resource)}</p>
      <ul className="script-transition-list">{resources.map(resource => <li key={resource.id}>
        <button type="button" className="app-button" disabled={change.isPending} aria-pressed={resource.id === selected.resource.id}
          title={resource.instruction} onClick={() => place(editing, resource.id, selected.revision)}>
          {resource.name} <small>{duration(resource)} · {resource.uses} 次</small>
          {resource.id === selected.resource.id && <span aria-hidden="true"> ✓</span>}
        </button>
        <button type="button" className="script-transition-favorite" disabled={favorite.isPending} aria-pressed={resource.favorite}
          aria-label={`${resource.favorite ? "取消收藏" : "收藏"}${resource.name}`} onClick={() => favorite.mutate(resource)}>{resource.favorite ? "★" : "☆"}</button>
      </li>)}</ul>
      <details className="script-transition-import"><summary>导入转场 JSON</summary>
        <label>转场 JSON<textarea rows={5} value={source} onChange={event => setSource(event.currentTarget.value)} /></label>
        <div className="script-transition-row">
          <button className="app-button" type="button" onClick={() => setSource(JSON.stringify(sample, null, 2))}>载入示例</button>
          <button className="app-button" type="button" disabled={!source.trim() || addResource.isPending} onClick={() => addResource.mutate()}>导入转场</button>
        </div>
      </details>
      <button type="button" className="app-button" disabled={change.isPending}
        onClick={() => change.mutate({ operation: { kind: "remove", ...editing, expected_revision: selected.revision } })}>移除转场</button>
      {error && <p role="alert">{error.message}</p>}
    </>}
  </dialog>;
  return { area, control, feedback, gap, typeDialog, cancelSelection };
}
