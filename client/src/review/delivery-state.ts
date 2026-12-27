import {batchCloseout,matchesBatchCloseout} from "../../../shared/run-closeout";
import type {api,ApiResponse} from "../api";

type Run=ApiResponse<typeof api,"listRuns">["runs"][number];
type Batch=Run["batches"][number];

export const closeoutMismatch="结单产物与批次不一致";

// UI guidance only. acceptRunBatch checks current server state and media evidence.
export function acceptanceBlocker(run:Run,batch:Batch){
  if(run.batches.at(-1)?.id!==batch.id)return "历史批次，请切换至最新交付";
  if(run.status==="done"&&!matchesBatchCloseout(batch,run.outputs))return closeoutMismatch;
  if(batch.reviewed_at)return "本批已验收";
  if(run.addressed_annotation_count)return "请确认批注回应";
  if(run.blocking_annotation_count)return "等待 AI 处理批注";
  if(run.status==="failed")return "执行单已失败";
  if(run.status!=="done"&&run.steps.some(s=>s.status!=="completed"&&!run.steps.some(child=>child.parent_key===s.key)))return "仍有目标未完成";
  const checks=batchCloseout(batch,run.check_scope==="run"?run.checks:[]);
  if(checks.failed.length||run.check_results.some(c=>c.result==="fail"))return "检查未通过，请查看明细";
  if(checks.missing.length)return "等待补齐 "+checks.missing.length+" 项必验依据";
  if(!["review","completed"].includes(run.workflow?.phase??""))return "尚未进入验收阶段";
  return null;
}

export function deliveryOutputs<T>(batches:readonly {outputs:T[]}[],final:T[]){
  return batches.at(-1)?.outputs??final;
}
