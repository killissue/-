import type { z } from "zod";
import { styleStageNames, type stageStyleTrialSchema } from "../../../../shared/stage-style";
import type { RunBatch } from "./run";

export function buildStageStyleDraft(trial: z.output<typeof stageStyleTrialSchema>, batches: RunBatch[],
  scenes: Set<string>, runId: number, projectId: number, reason: string) {
  if (!scenes.has(trial.scene_id) || !scenes.has(trial.transfer_scene_id)) throw new Error("试验镜头须属于冻结执行单");
  const batchById = new Map(batches.map(batch => [batch.id,batch]));
  const before = batchById.get(trial.baseline_batch_id);
  const after = batchById.get(trial.accepted_batch_id);
  const transfer = batchById.get(trial.transfer_batch_id);
  if (!before?.covers.includes(trial.scene_id) || !after?.covers.includes(trial.scene_id)
    || !transfer?.covers.includes(trial.transfer_scene_id)) throw new Error("对照批次未明确覆盖相应镜头");
  if ([after,transfer].some(batch => !batch.reviewed_at || batch.checks?.some(item => item.result === "fail")))
    throw new Error("候选和迁移批次都须已有验收，不能用 Loop 分数代替");
  const sets = [before, after, transfer].map(batch => new Set(batch.outputs.map(item => item.ref)));
  if (sets.some((set,i) => ![...set].some(ref => sets.every((other,j) => i === j || !other.has(ref))))) {
    throw new Error("各批次至少需一项独立产物，不得拿同一产物充当迁移证据");
  }
  return { stage:trial.stage, lesson:{
    rule:trial.rule, check_text:trial.check, status:"candidate" as const, triggers:[],
    why:`${reason}。来源：执行单 #${runId}；${trial.scene_id}（${before.id} → ${after.id}），${trial.transfer_scene_id}（${transfer.id}）。`,
    source_project:`项目 #${projectId} · ${styleStageNames[trial.stage]}`, style_stage:trial.stage,
  }};
}
