import { useSyncExternalStore } from "react";
import type { CreationTarget } from "../../runtime/creation-activity";
import "./creation-label.css";

const names = {
  projects: "创作项目", plan: "视觉规划", design: "设计空间", sketch: "设计画布", story: "剧情影棚",
  registry: "能力登记", resources: "设计资料库", systems: "设计系统", lessons: "经验沉淀", runs: "工作台",
} as const;
type UiTarget = keyof typeof names;
const resources: UiTarget[] = ["registry", "resources"];
const tools: UiTarget[] = ["plan", "design", "story", ...resources];
const groups: Record<string, UiTarget[]> = {
  projectGroup: ["projects", "sketch", ...tools, "systems", "lessons"],
  capabilities: resources,
  designViews: ["design", "sketch", "story"],
  designTool: ["design", "story"],
  tools,
  toolsWithSketch: [...tools, "sketch"],
};

let active: UiTarget[] = [];
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setCreationTargets(targets: CreationTarget[]) {
  const uiTargets: string[] = targets.map((key: string) => key === "studio" ? "story" : key);
  active = [...new Set(uiTargets.filter((key): key is UiTarget => Object.hasOwn(names, key)))];
  for (const listener of listeners) listener();
}

// Only labels with a changed snapshot render. The editor and video stay mounted.
export function CreationLabel({ target, children }: { target: string; children: string }) {
  const detail = useSyncExternalStore(subscribe, () => active
    .filter(key => target === "all" || key === target || groups[target]?.includes(key))
    .map(key => names[key]).join("、"), () => "");
  return detail ? <span className="creation-label" title={"创作动态 · " + detail}>{children}</span> : children;
}
