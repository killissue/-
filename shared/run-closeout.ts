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
