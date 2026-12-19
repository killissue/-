import { z } from "zod";

// Only these identifiers and authored questions may cross a project boundary.
export const dimensions = {
  intent:"方向一致性", attention:"注意力完整性", physics:"物理反馈", continuity:"时序连续性",
  visual:"视觉表现", cause:"因果关联", sync:"声画与文案", balance:"整体协调",
};
export const identifiers = ["direction","surroundings","impact","residue","continuity","materials","heat","causality","sync","focus"] as const;
export const detectorId = z.enum(identifiers);
export type Detector = z.infer<typeof detectorId>;
export const modelProfile = z.string().trim().max(64).regex(/^[\p{L}\p{N}._:/+@ -]*$/u);
export const verdict = z.enum(["helped","covered","irrelevant"]);
export const labels = {helped:"确有遗漏",covered:"原本已满足",irrelevant:"不适用"} as const;
export const scope = z.enum(["impact","heat","voice","writing","movement","general"]);
export const trainingRow = z.strictObject({
  project:z.number().int().positive(), node:z.string().regex(/^[a-z][a-z0-9-]{0,45}$/),
  role:z.enum(["director","art","motion","sound","review"]), model:modelProfile,
  detector:detectorId, topic:scope, revision:z.number().int().positive(),
  before:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  outcome:z.union([verdict,z.literal("pending")]),
}).refine(x=>x.outcome!=="pending" || !!x.before);
export type Sample=z.infer<typeof trainingRow>;
export const check = z.strictObject({
  id:detectorId, dimension:z.string(), question:z.string(),
});
export const recommendations=z.array(check).max(3);
export const metrics=z.strictObject({
  id:detectorId, confirmed:z.number(), matched:z.number(), discounted:z.number(), annotations:z.number(),
});
export const recheck=check.extend({
  target:z.string(),revision:z.number(),model:modelProfile,ready:z.boolean(),
});

export const names:Record<Detector,string>={
  direction:"方向偏移",surroundings:"环境与次要细节",impact:"受力区域",residue:"卸力后的痕迹",
  continuity:"状态连续性",materials:"材质与光影",heat:"环境受光",causality:"事件反馈",
  sync:"声画与文案",focus:"主次关系",
};
