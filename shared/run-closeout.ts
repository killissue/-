// 结单可改展示名称、略去辅助证据，但不能换批次或漏掉该批视频。
// 与 scripts/lib/video-output.mjs 的 isVideoOutput 保持一致，浏览器无需引入 Node 依赖。
export function matchesBatchCloseout(
  batch: { outputs: readonly { ref: string }[] },
  finalOutputs: readonly { ref: string }[],
) {
  if (!finalOutputs.length) return false;
  const registered = new Set(batch.outputs.map(output => output.ref));
  const delivered = new Set(finalOutputs.map(output => output.ref));
  for (const ref of delivered) if (!ref.trim() || !registered.has(ref)) return false;
  for (const ref of registered) {
    if (/\.(mp4|webm|mov|m4v|mkv|avi|ogv)$/i.test(ref) && !delivered.has(ref)) return false;
  }
  return true;
}

// Use a single batch, never a previous passing batch or an inferred pass.
export function batchCloseout(batch: {
  outputs: { label: string; ref: string }[];
  checks?: { check: string; result: "pass" | "fail" | "manual"; note: string; evidence?: string }[];
} | undefined, required: string[]) {
  const outputs = batch?.outputs ?? [];
  const check_results = required.flatMap(check => {
    const item = batch?.checks?.find(entry => entry.check === check);
    if (!item || item.result === "manual" || !item.evidence?.trim()) return [];
    return [{ check, result: item.result, note: item.note }];
  });
  return {
    outputs, check_results,
    missing: required.filter(check => !check_results.some(result => result.check === check)),
    failed: (batch?.checks ?? []).filter(check => check.result === "fail").map(check => check.check),
  };
}

// Frozen when creating the run. Existing tasks keep separate completion and review.
export function requireReviewedBatch(required: boolean, batch?: { id: string; reviewed_at?: string }) {
  if (!required || batch?.reviewed_at) return;
  throw new Error(batch
    ? `本单须由用户先验收最新批次 ${batch.id}，请等待审片确认后再结单`
    : "本单须先调用 addRunBatch 登记交付批次，并由用户验收后再结单");
}

export function isLateReview(finishedAt?: string | null, reviewedAt?: string | null) {
  return !!finishedAt && !!reviewedAt && Date.parse(reviewedAt) > Date.parse(finishedAt);
}
