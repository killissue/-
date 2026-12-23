import { modelProfile,recommendations } from "./review-learning";
import { z } from "zod";
import { poolActivationSchema } from "./design-pools";

const note = z.string().trim().min(1).max(450);
const ref = z.string().regex(/^[a-z][a-zA-Z0-9:_-]{0,119}$/);
const sourceIds = z.array(ref).max(120);
const effect = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),
  kind: z.enum(["permanent-contact", "subject-action", "other"]),
  outcome: note,
  treatment: z.enum(["realistic", "stylized"]).optional(),
  cause: note.optional(),
  region: note.optional(),
  preserve: note.optional(),
  check: note.optional(),
});
export const shotJudgment = z.strictObject({
  viewer_result: note,
  motion_intent: z.enum(["subject-action", "intentional-still", "camera-only"]).optional(),
  approach: note,
  effects: z.array(effect).min(1).max(12).refine(xs => new Set(xs.map(x => x.key)).size === xs.length,"效果 key 不能重复"),
  covered_sources: sourceIds.refine(xs => new Set(xs).size === xs.length,"来源不可重复").default([]),
}).describe("AI 给制作人员的简短方案摘要，不是模型的私有推理过程。先独立写判断，再看补漏建议。");

const source = z.strictObject({
  id: ref, kind: z.enum(["keep", "avoid", "graph"]), description: z.string().min(1).max(1500),
});
const finding = z.strictObject({
  id: ref, category: z.literal("predicted_risk"),
  kind: z.enum(["unaddressed-source", "missing-cause", "missing-region", "missing-preservation", "missing-check", "missing-subject-action"]),
  basis: z.string().min(1).max(1500),
  suggestion: note,
});
const disposition = z.strictObject({ id: ref, decision: z.enum(["incorporate","keep-original"]), reason: note });
export const shotJudgmentReview = z.strictObject({
  run_id: z.number().int().positive(), scene_id: z.string().min(1).max(160),
  review_checks:recommendations.optional(),model:modelProfile.optional(),
  pool: z.literal("review"), stage: z.literal("preflight"),
  standards: poolActivationSchema,
  snapshot: z.string().regex(/^[a-f0-9]{64}$/),
  sources: z.array(source), original: shotJudgment, findings: z.array(finding),
  captured_at: z.iso.datetime(),
  revision: z.strictObject({
    proposal: shotJudgment, remaining: z.array(finding), dispositions: z.array(disposition).max(160), at: z.iso.datetime(),
  }).optional(),
});
export const shotJudgmentReviewRequest = z.discriminatedUnion("phase", [
  z.strictObject({phase:z.literal("capture"),model:modelProfile.optional(), run_id:z.number().int().positive(), scene_id:z.string().min(1).max(160), proposal:shotJudgment}),
  z.strictObject({phase:z.literal("revise"), run_id:z.number().int().positive(), scene_id:z.string().min(1).max(160), proposal:shotJudgment,
    dispositions:z.array(disposition).max(160), snapshot:z.string().regex(/^[a-f0-9]{64}$/)}),
]);
export type ShotJudgment = z.output<typeof shotJudgment>;
export type ShotJudgmentReview = z.output<typeof shotJudgmentReview>;

export function findShotJudgmentGaps(proposal: ShotJudgment, sources: ShotJudgmentReview["sources"]): ShotJudgmentReview["findings"] {
  const known = new Set(sources.map(item=>item.id));
  if (proposal.covered_sources.some(id=>!known.has(id))) throw Error("方案引用了不属于本镜头的冻结要求");
  const findings: ShotJudgmentReview["findings"] = sources.filter(item=>!proposal.covered_sources.includes(item.id))
    .map(item=>({id:item.id,category:"predicted_risk",kind:"unaddressed-source",basis:item.description,
      suggestion:"写清本方案如何落实这条冻结要求；不需要换工具。"}));
  if (proposal.motion_intent === "subject-action" && !proposal.effects.some(item => item.kind === "subject-action")) findings.push({
    id:"gap:subject-action", category:"predicted_risk", kind:"missing-subject-action", basis:proposal.viewer_result,
    suggestion:"写清主体、道具或世界状态实际怎样变化；运镜、全图缩放与装饰粒子不能替代剧情动作。若本镜有意静止，请说明并保留原案。",
  });
  for (const item of proposal.effects) {
    if (item.kind === "subject-action") {
      const push=(part: string,kind: ShotJudgmentReview["findings"][number]["kind"],suggestion: string) => findings.push({
        id:`gap:${item.key}:${part}`,category:"predicted_risk",kind,basis:item.outcome,suggestion,
      });
      if (!item.region) push("region","missing-region","指出实际独立运动的主体部位、物件或图形关系，以及从起态到终态的变化。");
      if (!item.cause) push("cause","missing-cause","指出动作的时间次序与触发关系；无需为抽象动画虚构物理因果。");
      if (!item.check) push("check","missing-check","选取具体前、中、后画面，确认主体内部变化而非只有画面整体移动；有意静止的段落不必增加动作。");
      continue;
    }
    if (item.kind !== "permanent-contact" || item.treatment === "stylized") continue;
    const push=(part: string,kind: ShotJudgmentReview["findings"][number]["kind"],suggestion: string) => findings.push({
      id:`gap:${item.key}:${part}`,category:"predicted_risk",kind,basis:item.outcome,suggestion,
    });
    if (!item.cause) push("cause","missing-cause","指出造成永久变形的接触对象、落点或时刻。");
    if (!item.region) push("region","missing-region","如果追求写实，说明受力后的局部变化及材料移动方向；也可保留有意的夸张变形。");
    if (!item.preserve) push("preserve","missing-preservation","指出远离接触处哪些尺寸或外形要保留。");
    if (!item.check) push("check","missing-check","指定同机位的接触前与卸力后画面，核对压痕和未受力处。");
  }
  return findings;
}
