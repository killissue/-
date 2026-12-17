import { useSyncExternalStore } from "react";
import type { CreationTarget } from "../../runtime/creation-activity";
import "./creation-label.css";

const names: Record<CreationTarget, string> = {
  projects: "创作项目", plan: "视觉规划", design: "设计空间", sketch: "设计画布", studio: "3D 影棚",
  registry: "能力登记", resources: "设计资料库", systems: "设计系统", lessons: "经验沉淀", runs: "工作台",
};
const resources: CreationTarget[] = ["registry", "resources"];
const tools: CreationTarget[] = ["plan", "design", "studio", ...resources];
const groups: Record<string, CreationTarget[]> = {
  projectGroup: ["projects", "sketch", ...tools, "systems", "lessons"],
  capabilities: resources,
  designViews: ["design", "sketch", "studio"],
  designTool: ["design", "studio"],
  tools,
  toolsWithSketch: [...tools, "sketch"],
};

let active: CreationTarget[] = [];
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setCreationTargets(targets: CreationTarget[]) {
  active = targets;
  for (const listener of listeners) listener();
}

// Only labels with a changed snapshot render. The editor and video stay mounted.
export function CreationLabel({ target, children }: { target: string; children: string }) {
  const detail = useSyncExternalStore(subscribe, () => active
    .filter(key => target === "all" || key === target || groups[target]?.includes(key))
    .map(key => names[key]).join("、"), () => "");
  return detail ? <span className="creation-label" title={"创作动态 · " + detail}>{children}</span> : children;
}
