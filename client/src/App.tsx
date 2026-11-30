import type { SketchTimelineOpen } from "../../shared/design-sketch";
import { HumanTaskToast } from "./app/HumanTaskToast";
import type { HumanTask, HumanTaskFocus } from "../../shared/human-tasks";
import { type StudioTool } from "./review/ReviewWorkspace";
import { OverviewDashboard } from "./OverviewDashboard";
import { SettingsModule } from "./SettingsModule";
import { cachedPreferences, useApplyPreferences } from "./preferences";
import { CAPABILITIES_LABEL, EXECUTION_SECTIONS, type ExecutionSection, type ModuleKey, ModuleNavigation, PRIMARY_NAVIGATION, projectIdFromSearch, projectModuleUrl, runIdFromSearch, SectionNavigation, sectionUrl, SETTINGS_SECTIONS, type SettingsSection, workspaceLocation } from "./SectionNavigation";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { MODULES, type Suggestion } from "./app/shared";
import { LogsModule } from "./modules/LogsModule";
import { DataModule } from "./modules/DataModule";
import { LessonsModule } from "./modules/LessonsModule";
import { CapabilitiesModule } from "./modules/CapabilitiesModule";
import { ReviewsModule } from "./modules/ReviewsModule";
import { ComparisonsModule } from "./modules/ComparisonsModule";
import { ProjectsModule } from "./modules/ProjectsModule";
import { RunsModule } from "./modules/RunsModule";
import { RunReceipts } from "./modules/runs/RunReceipts";
import { PlanModule } from "./modules/PlanModule";

const DesignSpace = lazy(() => import("./DesignSpace"));
const DesignSystemsModule = lazy(() => import("./modules/DesignSystemsModule"));
const projectModules = PRIMARY_NAVIGATION[0].modules;
const projectTabsByCategory = {
  项目工作: MODULES.filter(({ key }) => key === "projects" || key === "plan"),
  共享资料: MODULES.filter(({ key }) => key === "capabilities" || key === "systems" || key === "lessons"),
};
const projectTabs = Object.values(projectTabsByCategory).flat();
const isProjectModule = (module: ModuleKey) => projectModules.some(key => key === module);

// ---------- 模块 1：创作项目与版本 ----------

// ---------- 模块 2：视觉规划与任务包（MotionHarness mograph 模型） ----------

// ---------- 模块 3：执行收据（执行单状态机 + 时刻验证收据） ----------

// ---------- Advanced batch and annotation controls ----------

// ---------- 模块 4：能力与资料 ----------

// ---------- 模块 4：评价中心 ----------

// ---------- 模块：对比工作台（V0.4 实验室半自动比较） ----------
// 一组场景（可跨项目、可重复）横向成列，每列带该场景最新评价摘要（平均分/三维/时间）；
// criterion 是建对比时定的评价标准，新评价的场景在对比中时服务端自动取它。

// ---------- 模块 5：经验沉淀 ----------

// ---------- 模块 6：数据管理（全量导出 / 导入） ----------

// ---------- 模块 7：操作日志 ----------

// ---------- 模块 0：总览（根索引 + 统一注册表） ----------
// 渲染 getIndex 的三层地图：根索引说明 → 原语分组 → 实体指针行。
// 注册表行统一口径：名称 + 一句话 + 状态徽标 + 计数 + 进入入口；只给地图不给全文，
// 细节按每组的 pointer 去对应模块取（渐进式披露）。
//
// 【单页试点 · Material Design 3（material-3）】
// 本模块是全站唯一试用 M3 的页面：令牌取自工作区库内
// design-systems/material-3/DESIGN.md 与 design-tokens.json 的基线浅色方案
// （primary #6750A4 / primaryContainer #EADDFF / secondary #625B71 /
// secondaryContainer #E8DEF8 / tertiary #7D5260 / tertiaryContainer #FFD8E4 /
// error #B3261E / surface #FEF7FF / onSurface #1D1B20 /
// onSurfaceVariant #49454F / surfaceVariant #E7E0EC / outline #79747E /
// outlineVariant #CAC4D0；圆角 shape large 16 / extraLarge 28，本页卡片取 20；
// 字阶 Headline 32/40 · Title Large 22/28 · Title Medium 16/24 ·
// Body 16/24·14/20 · Label 12/16；间距 4dp 倍数，本页走 8/16/24 节奏）。
// 字体 Roboto 优先、无则回退系统无衬线，不引外部字体文件。
// 样式全部作用域在本组件内（M3_ 前缀令牌 + 内联样式），不改共享组件、
// 不改 theme.css，其他模块保持现有深色工作台外观。数据/结构/跳转/计数仍来自 getIndex。

export function App() {
  const [module, setModule] = useState<ModuleKey>(() => workspaceLocation(window.location.search, cachedPreferences().start_page).module);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(() => workspaceLocation(window.location.search).settings);
  const [executionSection, setExecutionSection] = useState<ExecutionSection>(() => workspaceLocation(window.location.search).execution);
  const preferences = useApplyPreferences();
  const main = useRef<HTMLElement>(null);
  const toolDialog = useRef<HTMLDialogElement>(null);
  const [studioTool, setStudioTool] = useState<StudioTool | null>(null);
  const [studioProjectId, setStudioProjectId] = useState<number | null>(null);
  const [studioRunId, setStudioRunId] = useState<number>();
  const [mobileMenu, setMobileMenu] = useState(false);
  const initialPage = useRef(new URLSearchParams(window.location.search).has("module"));
  const [openProjectId, setOpenProjectId] = useState<number | null>(() => projectIdFromSearch(window.location.search));
  // 顶栏子选项（ModuleNavigation）右侧操作区的挂载容器：创作项目/能力与资料/经验沉淀
  // 这些子模块各自把自己的“新建/登记”按钮通过 createPortal 挂进这个 DOM 节点，和
  // 下方分栏文字同一行、横向对齐，不需要把每个子模块的内部表单状态提升到这里。
  const [headerActionsEl, setHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const [planFocus, setPlanFocus] = useState<{ anchor: string; nonce: number } | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(() => runIdFromSearch(window.location.search));
  const [humanFocus, setHumanFocus] = useState<HumanTaskFocus | null>(null);
  const [runsFocus, setRunsFocus] = useState<{ runId: number; nonce: number } | null>(() => { const id = runIdFromSearch(window.location.search); return id ? { runId: id, nonce: Date.now() } : null; });
  const [reviewPrefill, setReviewPrefill] = useState<{
    project_id: number;
    scene_label: string;
    nonce: number;
  } | null>(null);
  const [studioTimelineOpen, setStudioTimelineOpen] = useState<SketchTimelineOpen>();
  const [studioInitialFrame, setStudioInitialFrame] = useState<number | undefined>(undefined);
  // 记录“点导演台进总览”之前停留的模块：已经在总览页面时再点一次导演台，
  // 回到这个模块，而不是清空画面或显示空白；不是从logo进来的普通导航不会动它。
  const [lastModuleBeforeOverview, setLastModuleBeforeOverview] = useState<ModuleKey | null>(null);
  const seededRef = useRef(false);
  const selectRun = useCallback((id: number | null, replace = false) => {
    if (id !== selectedRunId) setHumanFocus(null);
    setSelectedRunId(id);
    const url = new URL(window.location.href);
    if (module !== "runs" && module !== "overview") return;
    if (id) url.searchParams.set("run", String(id)); else url.searchParams.delete("run");
    if (url.search !== window.location.search) window.history[replace ? "replaceState" : "pushState"](null, "", url);
  }, [module, selectedRunId]);

  useEffect(() => { if (preferences.data && !initialPage.current) { initialPage.current = true; setModule(preferences.preferences.start_page); } }, [preferences.data, preferences.preferences.start_page]);

  useEffect(() => {
    const url = new URL(window.location.href); url.searchParams.set("module", module);
    const section = module === "settings" ? settingsSection : module === "runs" ? executionSection : "";
    if (section && section !== "general" && section !== "review") url.searchParams.set("section", section); else url.searchParams.delete("section");
    if ((module === "runs" || module === "overview") && selectedRunId) url.searchParams.set("run", String(selectedRunId)); else url.searchParams.delete("run");
    if (isProjectModule(module)) {
      if (openProjectId) url.searchParams.set("project", String(openProjectId));
      else url.searchParams.delete("project");
    } else {
      url.searchParams.delete("project");
    }
    window.history.replaceState(null, "", url);
    const title = module === "settings" && settingsSection !== "general" ? SETTINGS_SECTIONS.find((item) => item.key === settingsSection)?.label
      : module === "runs" && executionSection !== "review" ? EXECUTION_SECTIONS.find((item) => item.key === executionSection)?.label : MODULES.find((item) => item.key === module)?.label;
    document.title = `${title ?? "总览"} · 导演台`;
  }, [module, settingsSection, executionSection, selectedRunId, openProjectId]);

  useEffect(() => {
    const onPopState = () => {
      setHumanFocus(null);
      const search = window.location.search;
      const location = workspaceLocation(search, cachedPreferences().start_page);
      const runId = runIdFromSearch(search);
      setModule(location.module);
      setSettingsSection(location.settings);
      setExecutionSection(location.execution);
      setSelectedRunId(runId);
      setRunsFocus(runId ? { runId, nonce: Date.now() } : null);
      if (isProjectModule(location.module)) setOpenProjectId(projectIdFromSearch(search));
      setPlanFocus(null);
      setStudioProjectId(null);
      setReviewPrefill(null);
      setStudioInitialFrame(undefined); setStudioTimelineOpen(undefined);
      setStudioTool(location.module === "runs" && location.execution !== "review" ? location.execution : null);
      setLastModuleBeforeOverview(null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const openSettings = (section: SettingsSection) => { setHumanFocus(null); const next = sectionUrl("settings", section); if (`${window.location.search}` !== next) window.history.pushState(null, "", next); setSettingsSection(section); setModule("settings"); };
  const openExecution = (section: ExecutionSection, runId = selectedRunId) => { setHumanFocus(null); const next = sectionUrl("runs", section, runId); if (`${window.location.search}` !== next) window.history.pushState(null, "", next); setExecutionSection(section); setSelectedRunId(runId); setModule("runs"); };

  useEffect(() => {
    if (seededRef.current) return;
    seededRef.current = true;
    void api.seedPresets({}).catch(() => undefined);
  }, []);

  const openProjectModule = (key: ModuleKey, id: number | null) => {
    setHumanFocus(null);
    const next = projectModuleUrl(key, id);
    if (`${window.location.search}${window.location.hash}` !== next) window.history.pushState(null, "", next);
    setOpenProjectId(id);
    setModule(key);
  };
  const openPlan = (id: number, anchor?: string) => {
    setPlanFocus(anchor ? { anchor, nonce: Date.now() } : null);
    openProjectModule("plan", id);
  };

  // 下一步建议一键跳转：plan 带锚点（scenes/taskpack/recipes3d），reviews/runs 直达模块
  const handleSuggest = (projectId: number, s: Suggestion) => {
    if (s.target_module === "plan") {
      openPlan(projectId, s.target_anchor || "scenes");
    } else if (s.target_module === "reviews") {
      openStudioTool("evaluation", projectId);
    } else if (s.target_anchor === "receipts") {
      openStudioTool("receipts", projectId);
    } else {
      // runs：anchor 为 run-<id> 时定位到对应执行单卡片
      const m = /^run-(\d+)$/.exec(s.target_anchor || "");
      const id = m ? Number(m[1]) : null;
      if (id) setRunsFocus({ runId: id, nonce: Date.now() });
      openExecution("review", id);
    }
  };

  const toolTitles: Record<StudioTool, string> = { plan: "视觉规划", design: "设计空间", sketch: "设计画布", evaluation: "评价与复盘", compare: "方案对比", capabilities: CAPABILITIES_LABEL, settings: "工作台设置", receipts: "验证收据" };
  const openStudioTool = (tool: StudioTool, projectId?: number, initialFrame?: number, runId?: number, timelineOpen?: SketchTimelineOpen) => {
    setStudioProjectId(projectId ?? null);
    setStudioRunId(runId);
    setReviewPrefill(tool === "evaluation" && projectId ? { project_id: projectId, scene_label: "", nonce: Date.now() } : null);
    setStudioTimelineOpen(tool === "sketch" ? timelineOpen : undefined);
    setStudioInitialFrame(tool === "sketch" ? initialFrame : undefined);
    setStudioTool(tool);
  };
  const closeStudioTool = () => { setStudioTool(null); setStudioInitialFrame(undefined); setStudioTimelineOpen(undefined); if (executionSection !== "review") setExecutionSection("review"); };
  useEffect(() => {
    setStudioTool(module === "runs" && executionSection !== "review" ? executionSection : null);
  }, [module, executionSection]);
  useEffect(() => {
    const dialog = toolDialog.current;
    if (studioTool && dialog && !dialog.open) dialog.showModal();
    if (!studioTool && dialog?.open) dialog.close();
  }, [studioTool]);
  const progressHref = `?module=overview${selectedRunId ? `&run=${selectedRunId}` : ""}`;
  const navigateModule = (key: ModuleKey) => {
    setHumanFocus(null);
    if (key === "runs") openExecution("review");
    else if (key === "settings") openSettings("general");
    else if (isProjectModule(key)) {
      setPlanFocus(null);
      openProjectModule(key, openProjectId);
    }
    else { const next = key === "overview" ? progressHref : `?module=${key}`; if (location.search !== next) history.pushState(null, "", next); setModule(key); }
    setMobileMenu(false);
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  };

  const openHumanTask = (task: HumanTask) => {
    setMobileMenu(false);
    if (task.kind === "step") {
      const next = `?module=overview&run=${task.run_id}`;
      if (location.search !== next) history.pushState(null, "", next);
      setSelectedRunId(task.run_id);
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
      <a className="skip-link" href="#app-main">跳到内容</a>
      <div className={`app-shell is-workbench ${module === "runs" ? "is-studio" : ""}`}>
        {/* 左侧导航（手机上转为顶部换行网格，不横滑） */}
        <nav
          aria-label="导演台模块"
          className="app-navigation"
        >
          <div className="app-brand">
            <a
              className="app-brand-link font-display font-black tracking-wide"
              href={progressHref}
              aria-label="导演台 · AI 执行进度"
              aria-current={module === "overview" ? "page" : undefined}
              title="AI 执行进度"
              onClick={event => {
                if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                if (module === "overview" && lastModuleBeforeOverview) {
                  // 已经在总览页面：再次点击“导演台”回到进入总览之前停留的那个工作台界面
                  navigateModule(lastModuleBeforeOverview);
                  setLastModuleBeforeOverview(null);
                } else {
                  if (module !== "overview") setLastModuleBeforeOverview(module);
                  navigateModule("overview");
                }
              }}
            >
              导演台
            </a>
            <p className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>CODEX · LOCAL</p>
            <button type="button" className="app-menu-toggle" aria-expanded={mobileMenu} aria-controls="app-module-menu" onClick={() => setMobileMenu((value) => !value)}>{mobileMenu ? "收起导航" : "导航"}</button>
          </div>
          <div id="app-module-menu" className="app-nav-links" data-open={mobileMenu}>
            {PRIMARY_NAVIGATION.map((m) => {
              const active = m.modules.some(key => key === module);
              return (
                <button
                  key={m.key}
                  type="button"
                  data-nav={m.key}
                  aria-current={active ? "page" : undefined}
                  onClick={() => { navigateModule(m.key); requestAnimationFrame(() => main.current?.focus()); }}
                  className="app-nav-item"
                >
                  <span className="app-nav-label">
                    {m.label}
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

        <main ref={main} id="app-main" tabIndex={-1} className="app-content" data-workspace-actions={module === "projects" ? "" : undefined}>
          {isProjectModule(module) ? <ModuleNavigation label="项目子选项" items={projectTabs} active={module} projectId={openProjectId} onSelect={navigateModule}
            actionsRef={setHeaderActionsEl}
          /> : null}
          {module === "overview" ? (
            <OverviewDashboard humanFocus={humanFocus} runId={selectedRunId} onSelectRun={selectRun} onNavigate={navigateModule} onProject={(id) => openProjectModule("projects", id)} onRun={(id) => { setRunsFocus({runId:id,nonce:Date.now()}); openExecution("review", id); }} />
          ) : null}
          {module === "projects" ? (
            <ProjectsModule
              openId={openProjectId}
              setOpenId={setOpenProjectId}
              headerActions={headerActionsEl}
              onOpenDesign={id => openStudioTool("sketch", id)}
              onOpenPlan={openPlan}
              onSuggest={handleSuggest}
            />
          ) : null}
          {module === "plan" ? (
            <PlanModule
              projectId={openProjectId}
              setProjectId={(id, replace) => { if (replace) setOpenProjectId(id); else openPlan(id); }}
              focus={planFocus}
            />
          ) : null}
          {module === "runs" || module === "overview" ? <div className="execution-page workbench-review-view" data-active={module === "runs"} inert={module !== "runs"} aria-hidden={module !== "runs"}>
            <h1 className="sr-only">执行与审片工作台</h1>
            <RunsModule humanFocus={humanFocus} focus={runsFocus} embedded runId={selectedRunId} onSelectRun={selectRun} visible={module === "runs"} onTool={openStudioTool} />
          </div> : null}
          {module === "capabilities" ? <CapabilitiesModule openResources={["design", "openmotion"].includes(new URLSearchParams(window.location.search).get("resource") ?? "")} /> : null}
          {module === "design" ? <Suspense fallback={<p role="status">正在打开设计空间…</p>}><DesignSpace /></Suspense> : null}
          {module === "systems" ? <Suspense fallback={<p role="status">正在打开设计系统…</p>}><DesignSystemsModule /></Suspense> : null}
        {module === "lessons" ? <LessonsModule headerActions={headerActionsEl} /> : null}
          {module === "settings" ? <div className="settings-page">
            <header className="page-heading"><span className="page-eyebrow">PREFERENCES</span><h1>设置</h1><p>工作台偏好、数据管理与运行记录。</p></header>
            <SectionNavigation module="settings" label="设置子选项" items={SETTINGS_SECTIONS} active={settingsSection} onSelect={openSettings} />
            {settingsSection === "general" ? <SettingsModule embedded onData={() => openSettings("data")} onLogs={() => openSettings("logs")} /> : settingsSection === "data" ? <DataModule /> : <LogsModule />}
          </div> : null}
        </main>
        <dialog className="studio-tool-dialog" ref={toolDialog} aria-labelledby="studio-tool-title" onClose={closeStudioTool}>
          <header><div><span>WORKSPACE TOOL</span><h2 id="studio-tool-title">{studioTool ? toolTitles[studioTool] : "工作台工具"}</h2></div><form method="dialog"><button type="submit" autoFocus>{module === "projects" ? "返回项目 ×" : "返回审片 ×"}</button></form></header>
          <div className="studio-tool-content">
            {studioTool === "plan" ? <PlanModule projectId={studioProjectId} setProjectId={setStudioProjectId} /> : null}
            {studioTool === "design" || studioTool === "sketch" ? <Suspense fallback={<p role="status">正在打开{toolTitles[studioTool]}…</p>}>
              <DesignSpace projectId={studioProjectId} runId={studioRunId} startInSketch={studioTool === "sketch"} initialFrame={studioTool === "sketch" ? studioInitialFrame : undefined} timelineOpen={studioTimelineOpen} />
            </Suspense> : null}
            {studioTool === "evaluation" ? <ReviewsModule prefill={reviewPrefill} /> : null}
            {studioTool === "compare" ? <ComparisonsModule projectId={studioProjectId} onWriteReview={(projectId, sceneLabel) => { setReviewPrefill({ project_id: projectId, scene_label: sceneLabel, nonce: Date.now() }); setStudioTool("evaluation"); }} /> : null}
            {studioTool === "capabilities" ? <CapabilitiesModule /> : null}
            {studioTool === "settings" ? <SettingsModule embedded reviewOnly /> : null}
            {studioTool === "receipts" && studioProjectId ? <RunReceipts projectId={studioProjectId} /> : null}
          </div>
        </dialog>
      </div>
      <HumanTaskToast onOpen={openHumanTask} />
    </div>
  );
}
