import { z } from "zod";

export const sceneResourceRoles = {
  typography: "文字排版",
  graphics: "图表与二维画面",
  motion: "动效",
  spatial: "三维与镜头",
  character: "人物",
  effects: "特效与材质",
  sound: "声音",
  visual: "视觉素材",
} as const;

export const sceneResourceRole = z.enum(["typography", "graphics", "motion", "spatial", "character", "effects", "sound", "visual"]);
export type SceneResourceRole = z.infer<typeof sceneResourceRole>;

export const designAssetComponent = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  title: z.string().trim().min(1).max(120),
  role: sceneResourceRole,
  keywords: z.array(z.string().trim().min(1).max(60)).max(24),
  file: z.string().trim().min(1).max(180),
});

export const sceneResourceSchema = z.object({
  key: z.string().min(1).max(360),
  unit_id: z.string(),
  system_id: z.string(),
  version: z.string(),
  content_hash: z.string(),
  title: z.string(),
  kind: z.enum(["skill", "capability", "asset"]),
  role: sceneResourceRole,
  status: z.enum(["verified", "connected", "candidate"]),
  scope: z.enum(["unit", "package", "component"]),
  component: designAssetComponent.optional(),
  ref: z.string(),
  source: z.string(),
  thumbnail: z.string().optional(),
  guide: z.string().optional(),
  reason: z.array(z.string()).max(5),
});

export const sceneResourceSelection = sceneResourceSchema.extend({
  selection: z.enum(["auto", "locked", "reference"]),
});
export const sceneResourcePlan = z.object({
  scene_id: z.number().int().positive(),
  basis: z.string(),
  selected: z.array(sceneResourceSelection),
  candidates: z.array(sceneResourceSchema),
  dismissed: z.array(sceneResourceSchema.pick({ key: true, title: true })),
});

export type SceneResource = z.infer<typeof sceneResourceSchema>;
export type SceneResourcePlan = z.infer<typeof sceneResourcePlan>;

// Preview builds could save a project motion choice without a workflow.
// Accept these old backup rows but never promote them to a workflow or a guide.
export const projectResourceWorkflow = z.object({
  project_id: z.number().int().positive(),
  resource: sceneResourceSchema.optional(),
  motion: z.object({
    mode: z.enum(["press-play", "light", "off"]).optional(),
    bpm: z.number().min(10).max(400).optional(),
  }).optional(),
}).refine(item => item.resource || item.motion, "缺少项目资源设置");

export const frozenResourceWorkflowSummary = sceneResourceSchema.pick({
  title: true, scope: true, version: true, ref: true, guide: true, source: true, content_hash: true,
});
