import { apiFetch } from "../control-auth";
import type { ConditioningPacket, MediaProviderCapability } from "../../../shared/media-providers";
import { DEFAULT_VIDEO_PROVIDER, degradeConditioningPacket } from "../../../shared/media-providers";
import type { StoryStage } from "../../../shared/story-stage";
import { isLocalModelFile } from "../../../shared/design-resources.mjs";

export type PrivateAsset = { id: string; name: string; resource_id: string };

export function localOnlyAssets(stage: StoryStage): PrivateAsset[] {
  return stage.objects.flatMap(object => {
    if (object.kind !== "model" || !object.model || !isLocalModelFile(object.model.ref)) return [];
    return [{ id: object.id, name: object.name, resource_id: object.model.resource_id }];
  });
}

export function cameraSummaryFromStage(stage: StoryStage) {
  const fov = stage.camera.fov;
  const focal = Math.round((18 / Math.tan((fov * Math.PI) / 360)) * 10) / 10;
  const moves = stage.camera.keys.length > 1 ? "已编排机位运动" : "固定机位";
  return {
    focal_length_mm: Math.min(400, Math.max(1, focal)),
    camera_move: moves,
    subject_framing: stage.camera.keys.length ? "按当前镜头取景" : "中景",
  };
}

export function matchConditioningMode(provider: MediaProviderCapability, packet: Pick<ConditioningPacket, "assets" | "camera_summary" | "pass" | "source" | "schema_version" | "packet_sha256">) {
  const degraded = degradeConditioningPacket(packet as ConditioningPacket, provider.supported_conditioning);
  if (degraded.packet.assets.guide_video)
    return { mode: "clay_guide_video" as const, label: "白模引导视频", notes: degraded.notes };
  if (degraded.packet.assets.start_frame || degraded.packet.assets.end_frame)
    return { mode: "start_end_frames" as const, label: "起止帧", notes: degraded.notes };
  return { mode: "prompt_fallback" as const, label: "提示词回退（含镜头摘要）", notes: degraded.notes };
}

export async function uploadConditioningFrames(projectId: number, files: { name: string; data_url: string }[]) {
  const response = await apiFetch("/api/story-stage-conditioning-assets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ project_id: projectId, files }),
  });
  const payload = await response.json() as { ok: boolean; data?: { assets: ConditioningPacket["assets"]["start_frame"][] }; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "白模静帧上传失败");
  return payload.data.assets;
}

export async function writeClayPacket(input: {
  project_id: number;
  stage_revision: number;
  start_sec: number;
  end_sec: number;
  contains_local_only: boolean;
  shot_id?: string;
  start_frame?: ConditioningPacket["assets"]["start_frame"];
  end_frame?: ConditioningPacket["assets"]["end_frame"];
  camera_summary?: ConditioningPacket["camera_summary"];
}) {
  const response = await apiFetch("/api/story-stage-conditioning", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, pass: "clay" }),
  });
  const payload = await response.json() as { ok: boolean; data?: { packet: ConditioningPacket; packet_path: string }; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "条件包写入失败");
  return payload.data;
}

export async function submitMediaJob(input: {
  project_id: number;
  allow_local_only_upload?: boolean;
  force_reroll?: boolean;
  seed?: number;
}) {
  const response = await apiFetch("/api/media-jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await response.json() as {
    ok: boolean;
    data?: { cache_hit: boolean; packet_sha256: string; degraded: boolean; notes: string[]; result: unknown };
    error?: string;
  };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "外部视频任务失败");
  return payload.data;
}

export async function readVideoProvider() {
  const response = await apiFetch("/api/video-provider");
  const payload = await response.json() as { ok: boolean; data?: { configured: boolean; provider: MediaProviderCapability }; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "无法读取外部视频模型");
  return payload.data;
}

export async function readConditioningPacket(projectId: number) {
  const response = await apiFetch("/api/story-stage-conditioning?project=" + projectId);
  const payload = await response.json() as { ok: boolean; data?: { packet: ConditioningPacket | null; preview_base?: string }; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "无法读取白模条件包");
  return payload.data;
}

export { DEFAULT_VIDEO_PROVIDER };

export async function downscalePng(dataUrl: string, maxEdge = 1280): Promise<string> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const edge = Math.max(image.width, image.height);
  if (edge <= maxEdge) return dataUrl;
  const scale = maxEdge / edge;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) return dataUrl;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
