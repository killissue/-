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
] as const;
export type ModuleKey = (typeof PRIMARY_MODULES)[number]["key"];
export const PRIMARY_NAVIGATION = [
  { key: "overview", label: "今天", modules: ["overview"], sub: "写想法 · 审片批注 · 行/不行" },
  { key: "projects", label: "项目", modules: ["projects", "plan", "design", "capabilities", "systems", "lessons"], sub: "创作与资料" },
  { key: "runs", label: "工作台", modules: ["runs", "mailbox"], sub: "预览与标注" },
  { key: "settings", label: "设置", modules: ["settings"], sub: "偏好与维护" },
] as const;

export function projectModuleUrl(module: ModuleKey, projectId: number | null) {
  const params = new URLSearchParams({ module });
  if (projectId) params.set("project", String(projectId));
  return `?${params}`;
}

// actionsRef：顶栏右侧操作区的容器挂载点。不直接接收渲染好的按钮（ReactNode），而是
// 把这个 DOM 容器的引用递给调用方；各个子模块（创作项目 / 能力与资料 / 经验沉淀……）
// 自己把各自的“新建/登记”按钮通过 createPortal 挂进这个容器，这样每个子模块可以继续
// 管理自己的表单状态，不需要把内部状态逐层提升到 App.tsx。容器本身始终渲染（即使当前
// 子模块没有按钮要挂，也只是个空 div，不占视觉空间）。
export function ModuleNavigation({ items, active, projectId, onSelect, label, actionsRef }: {
  items: readonly { key: ModuleKey; label: string }[];
  active: ModuleKey;
  projectId: number | null;
  onSelect: (key: ModuleKey) => void;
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
    // Move only the selected background. Never fly across rows or shift click targets.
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
      {items.map(item => <a key={item.key} data-tab={item.key} href={projectModuleUrl(item.key, projectId)}
        aria-current={item.key === active ? "page" : undefined} onClick={event => {
          if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onSelect(item.key);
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

export function workspaceLocation(
  search: string,
  fallback: ModuleKey = "overview",
) {
  const params = new URLSearchParams(search);
  const key = params.get("module");
  const section = params.get("section");
  const module: ModuleKey =
    key === "data" || key === "logs"
      ? "settings"
      : key === "reviews" || key === "compare"
        ? "runs"
        : PRIMARY_MODULES.some((item) => item.key === key)
          ? (key as ModuleKey)
          : fallback;
  const settings: SettingsSection =
    key === "data" || key === "logs"
      ? key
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
  return { module, settings, execution };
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
