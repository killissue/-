export type RouteTrack = "lightweight" | "full-studio";

const keyFor = (projectId: number) => "forma.route-track." + projectId;

export function readRouteTrack(projectId: number | null | undefined): RouteTrack {
  if (!projectId) return "full-studio";
  try {
    const value = sessionStorage.getItem(keyFor(projectId));
    return value === "lightweight" ? "lightweight" : "full-studio";
  } catch {
    return "full-studio";
  }
}

export function writeRouteTrack(projectId: number, track: RouteTrack) {
  try { sessionStorage.setItem(keyFor(projectId), track); } catch { /* Session-only preference. */ }
}

export const ROUTE_TRACK_COPY = {
  lightweight: {
    title: "轻量快速通道",
    detail: "先写想法、规划和审片。不需要三维逐镜控制时，跳过多阶段重审。",
  },
  "full-studio": {
    title: "完整影棚 / 逐镜控制",
    detail: "进入剧情影棚摆场、锁机位，再按镜头审片和回跳微调。",
  },
} as const;
