import { z } from "zod";
import { capabilityChoice } from "./capability-match";
import { referenceEvidenceSchema, referenceObservationsSchema } from "./reference-measurement";
import { motionStepKeySchema } from "./motion-handoff";

const key = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const edge = z.string().regex(/^[a-z0-9_-]{1,80}$/i);
const note = z.string().trim().min(1).max(300);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.number().int().positive();
const frame = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const mediaRef = z.string().trim().min(1).max(500).regex(/\.(mp4|webm)$/i);

export const shotGraphRef = z.strictObject({
  revision: id,
  digest: sha,
  edges: z.array(z.strictObject({ id: edge, needs: z.array(key).min(1).max(12) })).min(1).max(96),
});

export const shotTechnicalPlan = z.strictObject({
  script_version: id,
  graph: shotGraphRef.optional(),
  decisions: z.array(z.strictObject({
    need: key, route: z.enum(["registered", "self-built", "blocked", "omit"]),
    approach: note,
  })).min(1).max(12),
  probe: z.strictObject({
    start_frame: frame, end_frame: frame,
    needs: z.array(key).min(1).max(12),
    question: note, fallback: note.optional(), review_required: z.literal(true).optional(),
  }).optional().describe("只有需要先验证的高风险结果才设试拍。镜头内相对帧号，[起帧, 结束帧)，不超过 3 秒。"),
});

export const technicalProbeReview = z.strictObject({result:z.enum(["pass","fail"]),observation:note});
const technicalProbeBase = z.strictObject({
  key: motionStepKeySchema,
  ref: mediaRef,
  review:technicalProbeReview.optional(),
}).describe("镜头技术试拍使用本地交付视频，不占用正式交付或审片批次。");
export const technicalProbeInput=technicalProbeBase.extend({reference_observations:referenceObservationsSchema.optional()});
export const technicalProbeEvidence = technicalProbeBase.extend({
  reference_evidence:referenceEvidenceSchema.optional(),
  scene_id: z.string().min(1).max(160),
  start_frame: frame, end_frame: frame,
  fps: id, digest: sha, at: z.iso.datetime(),
});

export const shotTechnicalView = z.object({
  key: motionStepKeySchema,
  plan: shotTechnicalPlan,
  bindings: z.array(z.object({
    need: key,
    route: z.enum(["registered", "self-built", "blocked", "omit"]),
    integration: z.enum(["wired", "registered-manual"]).optional(),
    readiness: z.enum(["needs-input", "waiting-upstream", "check-local", "check-install"]).optional(),
    choice: capabilityChoice.optional(),
    provider_use_reported: z.boolean().describe("同一目标的提供方版本级回报，不证明某个具体需求已调用该路线。"),
    batch_evidence: z.object({ batch_id: z.string(), ref: z.string() }).optional(),
  })),
  probe: technicalProbeEvidence.optional(),
});
