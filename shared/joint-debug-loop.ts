import { z } from "zod";

export const jointLoopSpec = {
  version: "public-sign-contour/1", maxRounds: 3, nominal: 14.7,
  fault: 9, increment: 2, noGainLimit: 2,
} as const;
export const jointLoopRunId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const jointLoopId = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
export const jointLoopCommand = z.discriminatedUnion("action", [
  z.object({action:z.literal("start"),run_id:jointLoopRunId,baseline:z.enum(["nominal","fault"])}).strict(),
  z.object({action:z.literal("stop"),run_id:jointLoopRunId,id:jointLoopId}).strict(),
]);
export type JointMetrics = {
  samples:number; missed:number; contactDrift:number; poseChanged:number; outsideReference:number;
};
export type JointRound = {round:number;width:number;metrics:JointMetrics; kept:boolean; elapsedMs:number; image:string};
export type JointStop = "goal"|"budget"|"regressed"|"no-gain"|"stopped"|"mode-changed"|"unverified";
export type JointLoopReport = {
  id:string;runId:number;startedAt:string;finishedAt?:string;state:"running"|"finished";
  fixture:string;sourceHash:string;browser?:string;rounds:JointRound[];bestRound:number|null;stop?:JointStop;error?:string;
};
export const jointStopLabels:Record<JointStop,string>={
  goal:"达到检查标准",budget:"试验轮数用完",regressed:"触发保护，保留上一版",
  "no-gain":"连续两轮无改善","stopped":"已手动停止","mode-changed":"执行模式或基准已变化","unverified":"没有足够可核对的证据",
};

/** A narrow adapter may only supply observed metrics; it cannot override the decision. */
export function jointDecision(metrics:JointMetrics,best:JointMetrics|null) {
  if(!Number.isSafeInteger(metrics.samples)||metrics.samples<=0||
    ![metrics.missed,metrics.poseChanged,metrics.outsideReference].every(x=>Number.isSafeInteger(x)&&x>=0)||
    metrics.missed>metrics.samples||!Number.isFinite(metrics.contactDrift)||metrics.contactDrift<0||
    (best&&best.samples!==metrics.samples)) return "unverified" as const;
  if(metrics.poseChanged||metrics.outsideReference||metrics.contactDrift>.01||(best&&metrics.missed>best.missed))
    return "regressed" as const;
  if(metrics.missed===0) return "goal" as const;
  return !best||metrics.missed<best.missed ? "improved" as const : "unchanged" as const;
}
