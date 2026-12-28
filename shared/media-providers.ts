import { z } from "zod";

export const conditioningPassSchema = z.enum(["clay", "beauty", "wire", "depth"]);
export type ConditioningPass = z.infer<typeof conditioningPassSchema>;

export const conditioningAssetRefSchema = z.strictObject({
  rel_path: z.string().min(1).max(240).refine(
    path => !path.startsWith("/") && !path.includes("\\") && !path.includes(":")
      && path.split("/").every(part => part && part !== "." && part !== ".."),
    "条件素材路径必须落在项目产物目录内",
  ),
  mime: z.string().min(1).max(80),
  bytes: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  duration_sec: z.number().positive().max(10).optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export type AssetRef = z.infer<typeof conditioningAssetRefSchema>;

export const cameraSummarySchema = z.strictObject({
  focal_length_mm: z.number().positive().max(400).optional(),
  camera_move: z.string().trim().max(200).optional(),
  subject_framing: z.string().trim().max(200).optional(),
});
export type CameraSummary = z.infer<typeof cameraSummarySchema>;

export const conditioningPacketSchema = z.strictObject({
  schema_version: z.literal("conditioning-packet@1"),
  source: z.strictObject({
    kind: z.literal("story_stage"),
    stage_revision: z.number().int().nonnegative(),
    shot_id: z.string().trim().min(1).max(160).optional(),
    start_sec: z.number().nonnegative(),
    end_sec: z.number().positive(),
    contains_local_only: z.boolean(),
  }),
  pass: conditioningPassSchema,
  assets: z.strictObject({
    start_frame: conditioningAssetRefSchema.optional(),
    end_frame: conditioningAssetRefSchema.optional(),
    reference_images: z.array(conditioningAssetRefSchema).max(8).optional(),
    guide_video: conditioningAssetRefSchema.optional(),
  }),
  camera_summary: cameraSummarySchema.optional(),
  packet_sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).superRefine((packet, ctx) => {
  if (packet.source.end_sec < packet.source.start_sec) {
    ctx.addIssue({ code: "custom", path: ["source", "end_sec"], message: "结束秒数不能早于开始秒数" });
  }
});
export type ConditioningPacket = z.infer<typeof conditioningPacketSchema>;

export const conditioningCapabilitySchema = z.enum([
  "guide_video", "start_frame", "end_frame", "reference_images", "camera_summary",
]);
export type ConditioningCapability = z.infer<typeof conditioningCapabilitySchema>;

export const mediaProviderCapabilitySchema = z.strictObject({
  id: z.string().min(1).max(80),
  supported_conditioning: z.array(conditioningCapabilitySchema).min(1),
  max_duration_sec: z.number().positive().max(30).default(10),
});
export type MediaProviderCapability = z.infer<typeof mediaProviderCapabilitySchema>;

export function packetDigestInput(packet: Pick<ConditioningPacket, "assets" | "pass" | "source">) {
  const hashes = [
    packet.assets.start_frame?.sha256,
    packet.assets.end_frame?.sha256,
    ...(packet.assets.reference_images ?? []).map(item => item.sha256),
    packet.assets.guide_video?.sha256,
  ].filter((value): value is string => Boolean(value)).sort();
  return JSON.stringify({
    assets: hashes,
    pass: packet.pass,
    start_sec: packet.source.start_sec,
    end_sec: packet.source.end_sec,
  });
}

export function degradeConditioningPacket(
  packet: ConditioningPacket,
  supported: readonly ConditioningCapability[],
): { packet: ConditioningPacket; degraded: boolean; notes: string[] } {
  const allow = new Set(supported);
  const notes: string[] = [];
  const assets = { ...packet.assets };
  if (assets.guide_video && !allow.has("guide_video")) {
    delete assets.guide_video;
    notes.push("提供方不支持 guide_video，已降级为起止帧与镜头摘要");
    if (!assets.start_frame && packet.assets.start_frame) assets.start_frame = packet.assets.start_frame;
    if (!assets.end_frame && packet.assets.end_frame) assets.end_frame = packet.assets.end_frame;
  }
  if (assets.reference_images && !allow.has("reference_images")) {
    delete assets.reference_images;
    notes.push("提供方不支持 reference_images，已省略参考图");
  }
  if (assets.start_frame && !allow.has("start_frame")) {
    delete assets.start_frame;
    notes.push("提供方不支持 start_frame");
  }
  if (assets.end_frame && !allow.has("end_frame")) {
    delete assets.end_frame;
    notes.push("提供方不支持 end_frame");
  }
  const camera_summary = allow.has("camera_summary") || notes.length
    ? packet.camera_summary
    : packet.camera_summary;
  return {
    packet: { ...packet, assets, ...(camera_summary ? { camera_summary } : {}) },
    degraded: notes.length > 0,
    notes,
  };
}

export const DEFAULT_VIDEO_PROVIDER: MediaProviderCapability = {
  id: "external-video",
  supported_conditioning: ["start_frame", "end_frame", "camera_summary"],
  max_duration_sec: 10,
};
