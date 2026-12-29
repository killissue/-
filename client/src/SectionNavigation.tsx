import { useLayoutEffect, useRef } from "react";
import { CreationLabel } from "./CreationLabel";

export const CAPABILITIES_LABEL = "能力与资料";

export const PRIMARY_MODULES = [
  { key: "overview", label: "总览", sub: "项目与待办" },
  { key: "projects", label: "创作项目", sub: "文案与版本" },
  { key: "plan", label: "视觉规划", sub: "地址 · 图层 · 标记 → 任务包" },
  { key: "design", label: "设计空间", sub: "段落 · 候选 · 确认" },
  { key: "runs", label: "执行与审片", sub: "审片 · 复盘 · 方案对比" },
  { key: "mailbox", label: "批注信箱", sub: "各项目的审片和文案批注" },
  { key: "capabilities", label: CAPABILITIES_LABEL, sub: "工具、Skill 与设计资料" },
  { key: "systems", label: "设计系统", sub: "系统 · 单元 · 版本 · 证据" },
  { key: "lessons", label: "经验沉淀", sub: "候选 / 已验证 / 失败" },
  { key: "settings", label: "设置", sub: "常规 · 数据 · 日志" },
  { key: "engine-runs", label: "执行单", sub: "AI 执行进度" },
  { key: "engine-queues", label: "Agent 队列", sub: "待领取与进行中" },
  { key: "engine-guides", label: "指引与资料推送", sub: "指南与资源推送" },
  { key: "engine-diagnostics", label: "诊断", sub: "日志与运行状态" },
] as const;
export type ModuleKey = (typeof PRIMARY_MODULES)[number]["key"];
export type WorkspaceStage = "studio" | "engine";

export const PRIMARY_NAVIGATION = [
  { key: "overview", label: "今天", modules: ["overview"], sub: "写想法 · 审片批注 · 行/不行" },
  { key: "projects", label: "项目", modules: ["projects", "plan", "design", "capabilities", "systems", "lessons"], sub: "创作与资料" },
  { key: "runs", label: "工作台", modules: ["runs", "mailbox"], sub: "预览与标注" },
  { key: "settings", label: "设置", modules: ["settings"], sub: "偏好与维护" },
] as const;

export const STUDIO_NAVIGATION = [
  { key: "projects", label: "创作项目", modules: ["projects", "plan"] as ModuleKey[], sub: "文案与规划" },
  { key: "design", label: "剧情影棚", modules: ["design"] as ModuleKey[], sub: "三维摆场与机位" },
  { key: "runs", label: "审片批注", modules: ["runs", "mailbox"] as ModuleKey[], sub: "预览与标注" },
  { key: "capabilities", label: "资源资料", modules: ["capabilities", "systems", "lessons"] as ModuleKey[], sub: "素材与收藏" },
] as const;

export const ENGINE_NAVIGATION = [
  { key: "engine-runs", label: "执行单", modules: ["engine-runs"] as ModuleKey[], sub: "制作任务与进度" },
  { key: "engine-queues", label: "Agent 队列", modules: ["engine-queues"] as ModuleKey[], sub: "待领取与进行中" },
  { key: "engine-guides", label: "指引与资料推送", modules: ["engine-guides"] as ModuleKey[], sub: "指南匹配与推送" },
  { key: "engine-diagnostics", label: "诊断", modules: ["engine-diagnostics"] as ModuleKey[], sub: "日志与健康状态" },
  { key: "settings", label: "设置", modules: ["settings"] as ModuleKey[], sub: "偏好与维护" },
] as const;

const ENGINE_MODULES = new Set<ModuleKey>(["engine-runs", "engine-queues", "engine-guides", "engine-diagnostics", "settings"]);

export function stageForModule(module: ModuleKey, search = ""): WorkspaceStage {
  const stage = new URLSearchParams(search).get("stage");
  if (stage === "engine" || stage === "studio") return stage;
  return ENGINE_MODULES.has(module) ? "engine" : "studio";
}

export function navigationForStage(stage: WorkspaceStage) {
  return stage === "engine" ? ENGINE_NAVIGATION : STUDIO_NAVIGATION;
}

export function projectModuleUrl(module: ModuleKey, projectId: number | null) {
  const params = new URLSearchParams({ module });
  if (projectId) params.set("project", String(projectId));
  if (module === "design") params.set("designView", "story");
  return `?${params}`;
}

type ProjectTab = ModuleKey | "writing";
export function ModuleNavigation({ items, active, projectId, writingId, onSelect, label, actionsRef }: {
  items: readonly { key: ProjectTab; label: string }[];
  active: ProjectTab;
  projectId: number | null;
  writingId: number | null;
  onSelect: (key: ProjectTab) => void;
  label: string;
  actionsRef?: (el: HTMLDivElement | null) => void;
}) {
  const tabs = useRef<HTMLElement>(null);
  const previous = useRef(active);
  useLayoutEffect(() => {
    const strip = tabs.current;
    const from = previous.current;
    previous.current = active;
    if (!strip || from === active) return;
    const oldTab = strip.querySelector<HTMLElement>(`[data-tab="${from}"]`);
    const next = strip.querySelector<HTMLElement>('[aria-current="page"]');
    if (!oldTab || !next || !window.matchMedia("(prefers-reduced-motion: no-preference)").matches ||
        oldTab.offsetTop !== next.offsetTop || !next.offsetWidth) {
      strip.removeAttribute("data-glide");
      return;
    }
    strip.style.setProperty("--tab-distance", (oldTab.offsetLeft - next.offsetLeft) + "px");
    strip.style.setProperty("--tab-ratio", String(oldTab.offsetWidth / next.offsetWidth));
    strip.setAttribute("data-glide", "");
  }, [active]);
  return <div className="module-view-navigation-row">
    <nav ref={tabs} className="module-view-navigation" aria-label={label}>
      {items.map(item => <a key={item.key} data-tab={item.key} href={item.key==="writing" ? projectModuleUrl("projects",writingId) : projectModuleUrl(item.key,item.key==="projects"?null:projectId)}
        aria-disabled={item.key==="writing"&&!writingId || undefined}
        title={item.key==="writing"&&!writingId?"请先在项目管理中新建项目":undefined}
        aria-current={item.key === active ? "page" : undefined} onClick={event => {
          if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          if(item.key!=="writing"||writingId)onSelect(item.key);
        }}><CreationLabel target={item.key}>{item.label}</CreationLabel></a>)}
    </nav>
    <div className="module-view-navigation-actions" ref={actionsRef} />
  </div>;
}
export const SETTINGS_SECTIONS = [
  { key: "general", label: "常规设置" },
  { key: "data", label: "数据管理" },
  { key: "logs", label: "日志" },
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["key"];
export const EXECUTION_SECTIONS = [
  { key: "review", label: "审片与批注" },
  { key: "evaluation", label: "评价与复盘" },
  { key: "compare", label: "方案对比" },
] as const;
export type ExecutionSection = (typeof EXECUTION_SECTIONS)[number]["key"];

const VIEW_ALIASES: Record<string, ModuleKey> = {
  today: "overview",
  projects: "projects",
  story: "design",
  review: "runs",
  assets: "capabilities",
  runs: "engine-runs",
  queues: "engine-queues",
  guides: "engine-guides",
  diagnostics: "engine-diagnostics",
  settings: "settings",
};

export function workspaceLocation(
  search: string,
  fallback: ModuleKey = "overview",
) {
  const params = new URLSearchParams(search);
  const key = params.get("module");
  const section = params.get("section");
  const view = params.get("view");
  const stageParam = params.get("stage");
  const aliased = view && VIEW_ALIASES[view]
    ? (stageParam === "studio" && view === "runs" ? "runs" : VIEW_ALIASES[view])
    : undefined;
  const module: ModuleKey =
    key === "data" || key === "logs"
      ? "settings"
      : key === "reviews" || key === "compare"
        ? "runs"
        : PRIMARY_MODULES.some((item) => item.key === key)
          ? (key as ModuleKey)
          : aliased
            ? aliased
            : fallback;
  const settings: SettingsSection =
    key === "data" || key === "logs" || module === "engine-diagnostics"
      ? (key === "data" ? "data" : "logs")
      : SETTINGS_SECTIONS.some((item) => item.key === section)
        ? (section as SettingsSection)
        : "general";
  const execution: ExecutionSection =
    key === "reviews"
      ? "evaluation"
      : key === "compare"
        ? "compare"
        : EXECUTION_SECTIONS.some((item) => item.key === section)
          ? (section as ExecutionSection)
          : "review";
  const stage = stageForModule(module, search);
  return { module, settings, execution, stage };
}

function objectIdFromSearch(search: string, key: string): number | null {
  const id = Number(new URLSearchParams(search).get(key));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export const runIdFromSearch = (search: string) => objectIdFromSearch(search, "run");
export const annotationIdFromSearch = (search: string) => objectIdFromSearch(search, "annotation");
export const projectIdFromSearch = (search: string) => objectIdFromSearch(search, "project");

export function sectionUrl(module: "settings" | "runs", section: string, runId?: number | null) {
  const params = new URLSearchParams({ module });
  if (module === "runs" && runId) params.set("run", String(runId));
  if (section !== "general" && section !== "review")
    params.set("section", section);
  return `?${params}`;
}

export function SectionNavigation<T extends string>({
  module,
  items,
  active,
  onSelect,
  label,
}: {
  module: "settings" | "runs";
  items: readonly { key: T; label: string }[];
  active: T;
  onSelect: (key: T) => void;
  label: string;
}) {
  return (
    <nav className="workspace-section-nav" aria-label={label}>
      {items.map((item) => (
        <a
          key={item.key}
          href={sectionUrl(module, item.key)}
          aria-current={active === item.key ? "page" : undefined}
          onClick={(event) => {
            if (
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            event.preventDefault();
            onSelect(item.key);
          }}
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}
