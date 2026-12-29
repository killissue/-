import {ContextPanel} from "./ContextPanel";
import { switchPanel } from "./app/panelTransition";
import { CreationLabel } from "./CreationLabel";
import { productName } from "../../shared/product-name";
import type { SketchTimelineOpen } from "../../shared/design-sketch";
import { HumanTaskToast } from "./app/HumanTaskToast";
import type { HumanTask, HumanTaskFocus } from "../../shared/human-tasks";
import { type StudioTool } from "./review/ReviewWorkspace";
import { OverviewDashboard } from "./OverviewDashboard";
import { SettingsModule } from "./SettingsModule";
import { cachedPreferences, useApplyPreferences } from "./preferences";
import { annotationIdFromSearch, CAPABILITIES_LABEL, EXECUTION_SECTIONS, type ExecutionSection, type ModuleKey, ModuleNavigation, STUDIO_NAVIGATION, ENGINE_NAVIGATION, PRIMARY_NAVIGATION, projectIdFromSearch, projectModuleUrl, runIdFromSearch, SectionNavigation, sectionUrl, SETTINGS_SECTIONS, type SettingsSection, type WorkspaceStage, workspaceLocation } from "./SectionNavigation";
import { EngineBackstage } from "./modules/EngineBackstage";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { MODULES } from "./app/shared";
import { RunsModule } from "./modules/RunsModule";
import { RunReceipts } from "./modules/runs/RunReceipts";
import "./sketch-workspace.css";
import "./workbench-shimmer.css";

const ProjectsModule = lazy(() => import("./modules/ProjectsModule").then(module => ({ default: module.ProjectsModule })));
const PlanModule = lazy(() => import("./modules/PlanModule").then(module => ({ default: module.PlanModule })));
const LogsModule = lazy(() => import("./modules/LogsModule").then(module => ({ default: module.LogsModule })));
const DataModule = lazy(() => import("./modules/DataModule").then(module => ({ default: module.DataModule })));
const LessonsModule = lazy(() => import("./modules/LessonsModule").then(module => ({ default: module.LessonsModule })));
const CapabilitiesModule = lazy(() => import("./modules/CapabilitiesModule").then(module => ({ default: module.CapabilitiesModule })));
const ReviewsModule = lazy(() => import("./modules/ReviewsModule").then(module => ({ default: module.ReviewsModule })));
const ComparisonsModule = lazy(() => import("./modules/ComparisonsModule").then(module => ({ default: module.ComparisonsModule })));
const ReviewMailboxModule = lazy(() => import("./modules/ReviewMailboxModule").then(module => ({ default: module.ReviewMailboxModule })));
const DesignSpace = lazy(() => import("./DesignSpace"));
const DesignSystemsModule = lazy(() => import("./modules/DesignSystemsModule"));
const projectModules = PRIMARY_NAVIGATION.find(item => item.key === "projects")!.modules;
const projectTabs = [
  { key: "projects", label: "项目管理" },
  { key: "writing", label: "文案编写" },
  { key: "plan", label: "视觉规划" },
] as const;
const resourceTabs = MODULES.filter(({ key }) => key === "capabilities" || key === "systems" || key === "lessons");
const isResourceModule = (value: ModuleKey) => resourceTabs.some(item => item.key === value);
const isProjectModule = (module: ModuleKey) => projectModules.some(key => key === module) || module === "design" || module === "capabilities";
const navPaths = {
  projects:"M3 19V5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z M3 10h18",
  design:"M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5 M12 12v10",
  runs:"M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M10 8l5 3-5 3Z",
  capabilities:"M3 5v14 M7 5v14 M11 5v14 M15 6l3-1 4 13-3 1Z",
};
const isEngineModule = (module: ModuleKey) => module === "engine-runs" || module === "engine-queues" || module === "engine-guides" || module === "engine-diagnostics" || module === "settings";
const currentProjectKey = "director.current-project";

function initialCurrentProject() {
  const projectId = projectIdFromSearch(window.location.search);
  if (projectId) return projectId;
  try {
    const stored = Number(localStorage.getItem(currentProjectKey));
    return Number.isSafeInteger(stored) && stored > 0 ? stored : null;
  } catch {
    return null;
  }
}

function annotationFocusFromSearch(search: string): HumanTaskFocus | null {
  const annotationId = annotationIdFromSearch(search);
  const runId = runIdFromSearch(search);
  if (!annotationId || !runId || workspaceLocation(search).module !== "runs") return null;
  return { nonce: Date.now(), task: {
    id: "annotation:" + annotationId, kind: "annotation", annotation_id: annotationId,
    run_id: runId, run_title: "", title: "定位批注", at: new Date().toISOString(),
  } };
}

// ---------- 模块 1：创作项目与版本 ----------

// ---------- 模块 2：视觉规划与任务包 ----------

// ---------- 模块 3：执行收据（执行单状态机 + 画面时刻验证记录） ----------

// ---------- Advanced batch and annotation controls ----------

// ---------- 模块 4：能力与资料 ----------

// ---------- 模块 4：评价中心 ----------

// ---------- 模块：对比工作台（V0.4 实验室半自动比较） ----------
// 一组场景（可跨项目、可重复）横向成列，每列带该场景最新评价摘要（平均分/三维/时间）；
// criterion 是建对比时定的评价标准，新评价的场景在对比中时服务端自动取它。

// ---------- 模块 5：经验沉淀 ----------

// ---------- 模块 6：数据管理（导出项目数据备份 / 从备份覆盖项目数据） ----------

// ---------- 模块 7：操作日志 ----------

// ---------- 模块 0：总览（根索引 + 统一注册表） ----------
// 渲染 getIndex 的三层地图：根索引说明 → 原语分组 → 实体指针行。
// 注册表行统一口径：名称 + 一句话 + 状态徽标 + 计数 + 进入入口；只给地图不给全文，
// 细节按每组的 pointer 去对应模块取（渐进式披露）。
//
const shimmerPreferenceKey = "forma.workbench-shimmer";

export function App() {
  const [shimmer, setShimmer] = useState(() => {
    try { return window.localStorage.getItem(shimmerPreferenceKey) !== "off"; }
    catch { return true; }
  });
  function changeShimmer(enabled: boolean) {
    setShimmer(enabled);
    try { window.localStorage.setItem(shimmerPreferenceKey, enabled ? "on" : "off"); }
    catch { /* Apply for this session even when storage is unavailable. */ }
  }
  const [module, setModule] = useState<ModuleKey>(() => workspaceLocation(window.location.search, cachedPreferences().start_page).module);
  const [stage, setStage] = useState<WorkspaceStage>(() => workspaceLocation(window.location.search, cachedPreferences().start_page).stage);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(() => workspaceLocation(window.location.search).settings);
  const [executionSection, setExecutionSection] = useState<ExecutionSection>(() => workspaceLocation(window.location.search).execution);
  const preferences = useApplyPreferences();
  const main = useRef<HTMLElement>(null);
  const toolDialog = useRef<HTMLDialogElement>(null);
  const workbench = useRef<HTMLDivElement>(null);
  const returnCard = useRef<HTMLButtonElement>(null);
  const canvasWorkspace = useRef<HTMLElement>(null);
  const canvasOrigin = useRef<HTMLElement | null>(null);
  const canvasReturning = useRef(false);
  const [studioTool, setStudioTool] = useState<StudioTool | null>(null);
  const [canvasFromDesign, setCanvasFromDesign] = useState(false);
  const [studioProjectId, setStudioProjectId] = useState<number | null>(null);
  const [studioRunId, setStudioRunId] = useState<number>();
  const [mobileMenu, setMobileMenu] = useState<"pointer" | "instant" | null>(null);
  const initialPage = useRef(["module", "view", "stage"].some(key => new URLSearchParams(window.location.search).has(key)));
  const [openProjectId, setOpenProjectId] = useState<number | null>(() => projectIdFromSearch(window.location.search));
  const [currentProjectId, setCurrentProjectId] = useState(initialCurrentProject);
  // 顶栏子选项（ModuleNavigation）右侧操作区的挂载容器：创作项目/能力与资料/经验沉淀
  // 这些子模块各自把自己的“新建/登记”按钮通过 createPortal 挂进这个 DOM 节点，和
  // 下方分栏文字同一行、横向对齐，不需要把每个子模块的内部表单状态提升到这里。
  const [headerActionsEl, setHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const [planFocus, setPlanFocus] = useState<{ anchor: string; nonce: number } | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(() => runIdFromSearch(window.location.search));
  const [humanFocus, setHumanFocus] = useState<HumanTaskFocus | null>(() => annotationFocusFromSearch(window.location.search));
  const [runsFocus, setRunsFocus] = useState<{ runId: number; nonce: number } | null>(() => { const id = runIdFromSearch(window.location.search); return id ? { runId: id, nonce: Date.now() } : null; });
  const [reviewPrefill, setReviewPrefill] = useState<{
    project_id: number;
    scene_label: string;
    moment?: string;
    nonce: number;
  } | null>(null);
  const [studioTimelineOpen, setStudioTimelineOpen] = useState<SketchTimelineOpen>();
  const [studioInitialFrame, setStudioInitialFrame] = useState<number | undefined>(undefined);
  // 记录“点 Forma 进总览”之前停留的模块：已经在总览页面时再点一次 Forma，
  // 回到这个模块，而不是清空画面或显示空白；不是从logo进来的普通导航不会动它。
  const inOverview = module === "overview" || isEngineModule(module);
  const isRunView = module === "runs" || module === "overview";
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.listProjects({}), enabled: isRunView || inOverview || isProjectModule(module) });
  const linkedRunId = runsFocus?.runId === selectedRunId ? selectedRunId : null;
  const linkedRun = useQuery({
    queryKey: ["runs", "by-id", linkedRunId],
    queryFn: linkedRunId === null ? skipToken : () => api.listRuns({ run_id: linkedRunId }),
    enabled: isRunView,
  });
  const linkedProjectId = linkedRun.data?.runs[0]?.project_id;
  const projectList = projects.data?.projects;
  const writingId = openProjectId ?? projectList?.find(p=>p.id===currentProjectId && p.project_mode!=="reverse")?.id
    ?? projectList?.find(p=>p.project_mode!=="reverse")?.id ?? null;
  const resolvingRunProject = linkedRunId !== null && linkedRun.isPending;
  const resolvingProject = resolvingRunProject || (!linkedProjectId && projects.isPending);
  const executionProjectId = resolvingRunProject ? null : linkedProjectId ?? (
    projectList?.some(project => project.id === currentProjectId) ? currentProjectId : projectList?.[0]?.id ?? null
  );

  useEffect(() => {
    if (!isRunView || !executionProjectId) return;
    setCurrentProjectId(executionProjectId);
    if (linkedProjectId) setOpenProjectId(linkedProjectId);
  }, [isRunView, executionProjectId, linkedProjectId]);

  useEffect(() => {
    if (!currentProjectId) return;
    try { localStorage.setItem(currentProjectKey, String(currentProjectId)); } catch { /* URL and session state still work. */ }
  }, [currentProjectId]);

  const openProject = useCallback((id: number | null) => {
    setOpenProjectId(id);
    if (!id || id === currentProjectId) return;
    setCurrentProjectId(id);
    setSelectedRunId(null);
    setRunsFocus(null);
  }, [currentProjectId]);

  const selectRun = useCallback((id: number | null, replace = false) => {
    if (id !== selectedRunId) setHumanFocus(null);
    setSelectedRunId(id);
    const url = new URL(window.location.href);
    if (module !== "runs" && module !== "overview") return;
    if (id) url.searchParams.set("run", String(id)); else url.searchParams.delete("run");
    if (id !== selectedRunId) {
      url.searchParams.delete("annotation");
      url.searchParams.delete("compareSource");
    }
    if (url.search !== window.location.search) window.history[replace ? "replaceState" : "pushState"](null, "", url);
  }, [module, selectedRunId]);

  useEffect(() => { if (preferences.data && !initialPage.current) { initialPage.current = true; setModule(preferences.preferences.start_page); } }, [preferences.data, preferences.preferences.start_page]);

  useEffect(() => {
    const url = new URL(window.location.href); url.searchParams.set("module", module);
    if (stage === "engine") url.searchParams.set("stage", "engine"); else url.searchParams.delete("stage");
    url.searchParams.delete("view");
    const section = module === "settings" || module === "engine-diagnostics" ? settingsSection : module === "runs" ? executionSection : "";
    if (section && section !== "general" && section !== "review") url.searchParams.set("section", section); else url.searchParams.delete("section");
    if ((module === "runs" || module === "overview") && selectedRunId) url.searchParams.set("run", String(selectedRunId)); else url.searchParams.delete("run");
    if (isProjectModule(module)) {
      if (openProjectId) url.searchParams.set("project", String(openProjectId));
      else url.searchParams.delete("project");
    } else if (isEngineModule(module) && currentProjectId) {
      url.searchParams.set("project", String(currentProjectId));
    } else if (isRunView && executionProjectId) {
      url.searchParams.set("project", String(executionProjectId));
    } else {
      url.searchParams.delete("project");
    }
    window.history.replaceState(null, "", url);
    const title = module === "settings" && settingsSection !== "general" ? SETTINGS_SECTIONS.find((item) => item.key === settingsSection)?.label
      : module === "runs" && executionSection !== "review" ? EXECUTION_SECTIONS.find((item) => item.key === executionSection)?.label : MODULES.find((item) => item.key === module)?.label;
    document.title = `${title ?? "总览"} · ${productName}`;
  }, [module, stage, settingsSection, executionSection, selectedRunId, openProjectId, isRunView, executionProjectId, currentProjectId]);

  useEffect(() => {
    const onPopState = () => {
      const search = window.location.search;
      setHumanFocus(annotationFocusFromSearch(search));
      const location = workspaceLocation(search, cachedPreferences().start_page);
      const runId = runIdFromSearch(search);
      setModule(location.module);
      setStage(location.stage);
      setSettingsSection(location.settings);
      setExecutionSection(location.execution);
      setSelectedRunId(runId);
      setRunsFocus(runId ? { runId, nonce: Date.now() } : null);
      const projectId = projectIdFromSearch(search);
      if (isProjectModule(location.module)) setOpenProjectId(projectId);
      if (projectId) setCurrentProjectId(projectId);
      setPlanFocus(null);
      setStudioProjectId(null);
      setReviewPrefill(null);
      setStudioInitialFrame(undefined); setStudioTimelineOpen(undefined);
      setStudioTool(location.module === "runs" && location.execution !== "review" ? location.execution : null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const openSettings = (section: SettingsSection) => { setHumanFocus(null); setStage("engine"); const next = sectionUrl("settings", section); if (`${window.location.search}` !== next) window.history.pushState(null, "", next); setSettingsSection(section); setModule("settings"); };
  const openExecution = (section: ExecutionSection, runId = selectedRunId) => { setHumanFocus(null); const next = sectionUrl("runs", section, runId); if (`${window.location.search}` !== next) window.history.pushState(null, "", next); setExecutionSection(section); setSelectedRunId(runId); setModule("runs"); };
  const selectExecutionProject = (id: number) => {
    if (id === executionProjectId) return;
    const next = new URLSearchParams({ module: "runs", project: String(id) });
    window.history.pushState(null, "", `?${next}`);
    setHumanFocus(null);
    setRunsFocus(null);
    setSelectedRunId(null);
    setOpenProjectId(id);
    setCurrentProjectId(id);
  };

  const openProjectModule = (key: ModuleKey, id: number | null) => {
    setHumanFocus(null);
    const next = projectModuleUrl(key, id);
    if (`${window.location.search}${window.location.hash}` !== next) window.history.pushState(null, "", next);
    openProject(id);
    setModule(key);
  };
  const openPlan = (id: number, anchor?: string) => {
    setPlanFocus(anchor ? { anchor, nonce: Date.now() } : null);
    openProjectModule("plan", id);
  };

  const toolTitles: Record<StudioTool, string> = { plan: projectList?.some(p=>p.id===studioProjectId && p.project_mode==="reverse")?"片段与任务":"视觉规划", design: "设计空间", sketch: "设计画布", evaluation: "评价与复盘", compare: "方案对比", capabilities: CAPABILITIES_LABEL, settings: "工作台设置", receipts: "画面时刻验证记录" };
  const openStudioTool = (tool: StudioTool, projectId?: number, initialFrame?: number, runId?: number, timelineOpen?: SketchTimelineOpen, reviewAt?: { scene_label: string; moment: string }) => {
    if (tool === "sketch") {
      canvasOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setCanvasFromDesign(studioTool === "design");
    }
    setStudioProjectId(projectId ?? null);
    setStudioRunId(runId);
    setReviewPrefill(tool === "evaluation" && projectId ? { project_id: projectId, scene_label: "", ...reviewAt, nonce: Date.now() } : null);
    setStudioTimelineOpen(tool === "sketch" ? timelineOpen : undefined);
    setStudioInitialFrame(tool === "sketch" ? initialFrame : undefined);
    setStudioTool(tool);
  };
  const closeStudioTool = () => { setStudioTool(null); setStudioInitialFrame(undefined); setStudioTimelineOpen(undefined); if (executionSection !== "review") setExecutionSection("review"); };
  useEffect(() => {
    setStudioTool(module === "runs" && executionSection !== "review" ? executionSection : null);
  }, [module, executionSection]);
  const canvasOpen = studioTool === "sketch";
  const dialogTool = canvasOpen ? (canvasFromDesign ? "design" : null) : studioTool;
  const returnToWorkbench = () => {
    canvasReturning.current = !canvasFromDesign;
    if (canvasFromDesign) {
      setStudioTool("design");
      setStudioTimelineOpen(undefined);
      setStudioInitialFrame(undefined);
    } else closeStudioTool();
  };
  useEffect(() => {
    if (!canvasOpen) return;
    const escape = (event:KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      returnToWorkbench();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [canvasOpen, canvasFromDesign, executionSection]);
  useLayoutEffect(() => {
    const dialog = toolDialog.current;
    if (!dialog) return;
    if (!dialogTool) { if (dialog.open) dialog.close(); return; }
    if (dialog.open && dialog.matches(":modal") === canvasOpen) dialog.close();
    if (!dialog.open) canvasOpen ? dialog.show() : dialog.showModal();
  }, [dialogTool, canvasOpen]);
  useLayoutEffect(() => {
    if (!canvasOpen || !workbench.current || !returnCard.current) return;
    const shell = workbench.current, card = returnCard.current;
    const root = document.documentElement;
    const point = { x: window.scrollX, y: window.scrollY };
    let resizeAnimation: Animation | undefined;
    function layout(animate: boolean) {
      resizeAnimation?.cancel();
      shell.style.transform = "none";
      const box = shell.getBoundingClientRect();
      const y = Math.min(Math.max(0, -box.top), Math.max(0, box.height - 1));
      const w = Math.max(1, box.width), h = Math.min(box.height - y, window.innerHeight);
      const scale = Math.min(card.offsetWidth / w, (card.offsetHeight - 30) / h);
      const tile = card.getBoundingClientRect();
      const transform = 'translate(' + (tile.left - box.left + (tile.width - w * scale) / 2) + 'px,' +
        (tile.top - box.top - y * scale) + 'px) scale(' + scale + ')';
      shell.style.clipPath = 'inset(' + y + 'px 0 ' + Math.max(0, box.height - y - h) + 'px 0 round 10px)';
      shell.style.transform = transform;
      if (animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        resizeAnimation = shell.animate([{transform:"none", opacity:.65},{transform, opacity:1}],{
          duration:330,easing:"cubic-bezier(.22,.72,.23,1)",
        });
      }
    }
    const resize = () => layout(false);
    root.classList.add("sketch-screen-open");
    layout(true);
    canvasWorkspace.current?.focus({ preventScroll:true });
    window.addEventListener("resize", resize);
    return () => {
      resizeAnimation?.cancel();
      window.removeEventListener("resize", resize);
      root.classList.remove("sketch-screen-open");
      const start = shell.style.transform;
      shell.style.removeProperty("transform");
      shell.style.removeProperty("clip-path");
      window.scrollTo({left:point.x, top:point.y, behavior:"instant"});
      if (canvasReturning.current && start && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        shell.animate([{transformOrigin:"0 0",transform:start,opacity:.65},{transformOrigin:"0 0",transform:"none",opacity:1}],
          {duration:240,easing:"cubic-bezier(.22,.72,.23,1)"});
      }
      canvasReturning.current = false;
      requestAnimationFrame(() => {
        const origin = canvasOrigin.current;
        (origin?.isConnected && !origin.closest("dialog:not([open])") ? origin : main.current)?.focus({preventScroll:true});
      });
    };
  }, [canvasOpen]);
  const progressHref = `?module=overview${selectedRunId ? `&run=${selectedRunId}` : ""}`;
  const navigateModule = (key: ModuleKey) => {
    if (key === module) { selectModule(key); return; }
    const order = (value: ModuleKey) => PRIMARY_NAVIGATION.findIndex(item => item.modules.some(m => m === value));
    const tab = (value: ModuleKey) => (isResourceModule(value) ? resourceTabs : projectTabs).findIndex(item => item.key === value);
    const direction = isProjectModule(module) && isProjectModule(key)
      ? (tab(key) > tab(module) ? "right" : "left")
      : (order(key) > order(module) ? "down" : "up");
    switchPanel(main.current, direction, () => selectModule(key));
  };
  const selectModule = (key: ModuleKey) => {
    setHumanFocus(null);
    setStage(isEngineModule(key) ? "engine" : "studio");
    if (key === "runs") openExecution("review");
    else if (key === "settings") openSettings("general");
    else if (key === "design") {
      const next = projectModuleUrl("design", openProjectId ?? currentProjectId);
      if (`${window.location.search}` !== next) history.pushState(null, "", next);
      setModule("design");
    }
    else if (isProjectModule(key)) {
      setPlanFocus(null);
      openProjectModule(key, openProjectId ?? writingId);
    }
    else { const next = key === "overview" ? progressHref : `?module=${key}${isEngineModule(key) ? "&stage=engine" : ""}`; if (location.search !== next) history.pushState(null, "", next); setModule(key); }
    setMobileMenu(null);
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  };
  const openHumanTask = (task: HumanTask) => {
    setMobileMenu(null);
    if (task.kind === "step") {
      const next = `?module=overview&run=${task.run_id}`;
      if (location.search !== next) history.pushState(null, "", next);
      setSelectedRunId(task.run_id);
      setRunsFocus({ runId: task.run_id, nonce: Date.now() });
      setModule("overview");
    } else {
      setRunsFocus({ runId: task.run_id, nonce: Date.now() });
      openExecution("review", task.run_id);
    }
    setHumanFocus({ task, nonce: Date.now() });
    if (task.kind !== "step") requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  };

  return (
    <div className="app-root min-h-screen" style={{ background: "var(--bg)", color: "var(--text)" }}>
      <a className="skip-link" href="#app-main" hidden={canvasOpen}>跳到内容</a>
      <div ref={workbench} inert={canvasOpen} data-workbench-shimmer={shimmer ? "on" : undefined} data-canvas-preview={canvasOpen || undefined} className={`app-shell is-workbench ${module === "runs" ? "is-studio" : ""}`}>
        {/* 左侧导航（手机上转为顶部换行网格，不横滑） */}
        <nav
          aria-label={productName+" 模块"}
          className="app-navigation"
        >
          <div className="app-brand">
            <a
              className="app-brand-link font-display font-black tracking-wide"
              href={progressHref}
              aria-label={productName+" · 项目总览"}
              aria-current={inOverview ? "page" : undefined}
              title="项目总览"
              onClick={event => {
                if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                if (module !== "overview") navigateModule("overview");
                else {setMobileMenu(null);window.scrollTo({top:0});}
              }}
            >
              {productName}
            </a>
            <button type="button" className="app-menu-toggle" aria-expanded={mobileMenu !== null} aria-controls="app-module-menu" onClick={event => {
              const source = event.detail > 0 ? "pointer" : "instant";
              setMobileMenu(value => value === null ? source : null);
            }}>{mobileMenu ? "收起导航" : <CreationLabel target="all">导航</CreationLabel>}</button>
          </div>
          <div id="app-module-menu" className="app-nav-links" data-open={mobileMenu !== null} data-motion={mobileMenu ?? undefined}>
            {STUDIO_NAVIGATION.map((m) => {
              const active = m.modules.some(key => key === module);
              return (
                <button
                  key={m.key}
                  type="button"
                  data-nav={m.key}
                  aria-current={active ? "page" : undefined}
                  onClick={() => { if(m.key==="projects"){setMobileMenu(null);setStage("studio");openProjectModule("projects",null);}else navigateModule(m.key); }}
                  className="app-nav-item"
                >
                  <svg className="nav-symbol" aria-hidden="true" viewBox="0 0 24 24" width="21" height="21"
                    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
                    <path d={navPaths[m.key]} />
                  </svg>
                  <span className="app-nav-label">
                    <CreationLabel target={m.key === "projects" ? "projectGroup" : m.key === "runs" ? "runs" : m.key}>{m.label}</CreationLabel>
                  </span>
                  <span
                    className="app-nav-description"
                    style={{ color: "var(--dim)" }}
                  >
                    {m.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        <main ref={main} id="app-main" tabIndex={-1} className="app-content" data-overview={inOverview || undefined}>
          {inOverview && <nav className="overview-nav" aria-label="项目总览">
            {[{key:"overview",label:"今天",sub:"项目与待办"} as const,...ENGINE_NAVIGATION].map(item=>
              <button type="button" key={item.key} data-view={item.key} title={item.sub}
                aria-current={module===item.key?"page":undefined}
                onClick={()=>{if(module!==item.key)navigateModule(item.key);}}>
                {item.label}
              </button>)}
          </nav>}
          {isProjectModule(module) && module !== "design" ? <ModuleNavigation
            label={isResourceModule(module) ? "资源子选项" : "项目子选项"}
            items={isResourceModule(module) ? resourceTabs : projectTabs} active={module==="projects"&&openProjectId?"writing":module}
            projectId={openProjectId ?? writingId} writingId={writingId} onSelect={key=>{
              if(key==="projects"||key==="writing")openProjectModule("projects",key==="writing"?writingId:null);
              else navigateModule(key);
            }}
            actionsRef={setHeaderActionsEl}
          /> : null}
          {module === "overview" ? (
            <OverviewDashboard humanFocus={humanFocus} projectId={executionProjectId} resolvingProject={resolvingProject} runId={selectedRunId} onSelectRun={selectRun} onNavigate={navigateModule} onProject={(id) => openProjectModule("projects", id)} onRun={(id,batchId) => { setRunsFocus({runId:id,nonce:Date.now()}); openExecution("review", id); if(batchId)setHumanFocus({nonce:Date.now(),task:{id:"today:"+id+":"+batchId,kind:"batch",run_id:id,run_title:"",title:"审片",batch_id:batchId,at:new Date().toISOString()}}); }} />
          ) : null}
          <Suspense fallback={<p role="status">正在打开项目…</p>}>
            {module === "projects" ? (
              <ProjectsModule
                openId={openProjectId}
                setOpenId={id=>openProjectModule("projects",id)}
                headerActions={headerActionsEl}
                onOpenDesign={id => openStudioTool("sketch", id)}
                onReference={id=>{
                  openProject(id);
                  setRunsFocus(null);
                  openExecution("review",null);
                }}
              />
            ) : null}
            {module === "plan" ? (
              <PlanModule
                projectId={openProjectId}
                setProjectId={(id, replace) => { if (replace) openProject(id); else openPlan(id); }}
                focus={planFocus}
              />
            ) : null}
          </Suspense>
          {module === "runs" || module === "overview" ? <div className="execution-page workbench-review-view" data-active={module === "runs"} inert={module !== "runs"} aria-hidden={module !== "runs"}>
            <h1 className="sr-only">执行与审片工作台</h1>
            <RunsModule humanFocus={humanFocus} focus={runsFocus} embedded projectId={executionProjectId} projects={projectList ?? []} loadingProject={resolvingProject} projectError={projects.isError || (linkedRunId !== null && linkedRun.isError)} onSelectProject={selectExecutionProject} runId={selectedRunId} onSelectRun={selectRun} visible={module === "runs"} onTool={openStudioTool} />
          </div> : null}
          <Suspense fallback={<p role="status">正在打开…</p>}>
            {module === "mailbox" ? <ReviewMailboxModule /> : null}
            {module === "capabilities" ? <CapabilitiesModule openResources={["design", "openmotion"].includes(new URLSearchParams(window.location.search).get("resource") ?? "")} /> : null}
            {module === "lessons" ? <LessonsModule headerActions={headerActionsEl} /> : null}
          </Suspense>
          {module === "design" ? <Suspense fallback={<p role="status">正在打开设计空间…</p>}><DesignSpace onOpenSketch={id=>openStudioTool("sketch", id)} /></Suspense> : null}
          {module === "systems" ? <Suspense fallback={<p role="status">正在打开设计系统…</p>}><DesignSystemsModule project={projectList?.find(p => p.id === (openProjectId ?? currentProjectId) && p.project_mode !== "reverse")} /></Suspense> : null}
          {module === "engine-runs" ? <EngineBackstage view="runs" projectId={currentProjectId} /> : null}
          {module === "engine-queues" ? <EngineBackstage view="queues" projectId={currentProjectId} /> : null}
          {module === "engine-guides" ? <EngineBackstage view="guides" projectId={currentProjectId} /> : null}
          {module === "engine-diagnostics" ? <EngineBackstage view="diagnostics" projectId={currentProjectId} /> : null}
          {module === "settings" ? <div className="settings-page">
            <header className="page-heading"><h1>设置</h1></header>
            <SectionNavigation module="settings" label="设置子选项" items={SETTINGS_SECTIONS} active={settingsSection} onSelect={next => {
              if (next === settingsSection) return;
              const index = (key: SettingsSection) => SETTINGS_SECTIONS.findIndex(item => item.key === key);
              switchPanel(main.current?.querySelector(".settings-page") ?? null,
                index(next) > index(settingsSection) ? "right" : "left", () => openSettings(next));
            }} />
            {settingsSection === "general" ? <SettingsModule embedded shimmer={shimmer} onShimmerChange={changeShimmer} onData={() => openSettings("data")} onLogs={() => openSettings("logs")} /> : (
              <Suspense fallback={<p role="status">正在打开…</p>}>
                {settingsSection === "data" ? <DataModule /> : <LogsModule />}
              </Suspense>
            )}
          </div> : null}
        </main>
        {!canvasOpen&&isProjectModule(module)&&openProjectId?<ContextPanel key={module+openProjectId} project={openProjectId} initial={module==="projects"?"script":"visual"}/>:null}
        {!canvasOpen&&isRunView&&executionProjectId?<ContextPanel key={executionProjectId+":"+selectedRunId} project={executionProjectId} run={selectedRunId??undefined} initial="review"/>:null}
        <dialog className="studio-tool-dialog" data-sketch-underlay={canvasOpen || undefined} data-stable-content={dialogTool !== null && ["design", "evaluation", "compare", "capabilities"].includes(dialogTool) || undefined} ref={toolDialog} aria-labelledby="studio-tool-title" onClose={() => { if (!canvasOpen && !toolDialog.current?.open) closeStudioTool(); }}>
          <header><div><h2 id="studio-tool-title">{dialogTool ? toolTitles[dialogTool] : "工作台工具"}</h2></div><form method="dialog"><button type="submit" autoFocus>{module === "projects" ? "返回项目 ×" : "返回审片 ×"}</button></form></header>
          <div className="studio-tool-content">
            {dialogTool === "design" ? <Suspense fallback={<StudioToolLoading label={toolTitles[dialogTool]} />}>
              <DesignSpace projectId={studioProjectId} runId={studioRunId} onOpenSketch={id=>openStudioTool("sketch", id, undefined, studioRunId)} />
            </Suspense> : null}
            <Suspense fallback={<StudioToolLoading label={dialogTool ? toolTitles[dialogTool] : "工具"} />}>
              {dialogTool === "plan" ? <PlanModule projectId={studioProjectId} setProjectId={setStudioProjectId} /> : null}
              {dialogTool === "evaluation" ? <ReviewsModule prefill={reviewPrefill} /> : null}
              {dialogTool === "compare" ? <ComparisonsModule projectId={studioProjectId} onWriteReview={(projectId, sceneLabel) => { setReviewPrefill({ project_id: projectId, scene_label: sceneLabel, nonce: Date.now() }); setStudioTool("evaluation"); }} /> : null}
              {dialogTool === "capabilities" ? <CapabilitiesModule /> : null}
            </Suspense>
            {dialogTool === "settings" ? <SettingsModule embedded reviewOnly /> : null}
            {dialogTool === "receipts" && studioProjectId ? <RunReceipts projectId={studioProjectId} /> : null}
          </div>
        </dialog>
      </div>
      {canvasOpen ? <section className="sketch-workspace" ref={canvasWorkspace} aria-labelledby="sketch-workspace-title" tabIndex={-1}>
        {studioProjectId?<ContextPanel key={studioProjectId} project={studioProjectId} initial="visual"/>:null}
        <header className="sketch-workspace-heading"><span className="sketch-workspace-brand">{productName}</span><h1 id="sketch-workspace-title">设计画布</h1></header>
        <Suspense fallback={<StudioToolLoading label="设计画布" />}>
          <DesignSpace projectId={studioProjectId} runId={studioRunId} startInSketch fullscreen initialFrame={studioInitialFrame} timelineOpen={studioTimelineOpen} />
        </Suspense>
      </section> : null}
      {canvasOpen ? <button ref={returnCard} type="button" className="sketch-workspace-return" onClick={returnToWorkbench}
        aria-label="返回工作台" title="返回工作台（Esc）">
        <span aria-hidden="true">↶</span> 返回工作台
      </button> : <HumanTaskToast onOpen={openHumanTask} />}
    </div>
  );
}

function StudioToolLoading({ label }: { label: string }) {
  return <div className="studio-tool-loading" role="status">
    <p>正在打开{label}…</p>
    <div aria-hidden="true"><span /><span /><span /></div>
  </div>;
}
