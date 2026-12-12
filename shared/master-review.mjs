// Versioned at creation, never inferred from the current catalog for historical runs.
export const masterPolicy = Object.freeze({
  skill: "the-master-prompt", version: 1,
  intent: "核对最新要求与冻结目标，明确要保留的条件。",
  sample: "先复用已有成果，选最小片段做单变量对照，再决定是否扩大。",
  verify: "按本批证据核对要求，分开报告实测和人工偏好。",
  retest: "定位失败原因，只改相关部分，复测后再继续。",
});

export function hasMasterReview(pack) {
  return pack?.master_review?.skill === masterPolicy.skill && pack.master_review.version === masterPolicy.version;
}

// No stage text or unselected resource is copied into a generic handoff.
export function masterReview(pack, batch, scene, status, escalated = false) {
  if (!hasMasterReview(pack)) return {};
  const checks = Array.isArray(batch?.checks) ? batch.checks : [];
  const required = Array.isArray(pack.checks) ? pack.checks : [];
  const pending = required.filter(name => !checks.some(c => c.check === name && c.result === "pass" && c.evidence));
  const failed = checks.filter(c => c.result === "fail").map(c => c.check);
  const goal = [scene?.why, pack.project?.goal].find(v => typeof v === "string" && v.trim())?.trim() ?? "";
  const units = pack.designStack?.selected_units;
  const reusable = Array.isArray(units) ? units.filter(u => u?.status === "verified" && u.production_ready === true).length : 0;
  const phase = escalated || failed.length || status === "failed" ? "retest" : status === "done" ? "closed"
    : !goal ? "intent" : !batch ? "sample" : "verify";
  const next = phase === "closed" ? "核对最终证据与人工验收状态。" : pack.master_review[phase] ?? masterPolicy[phase];
  return { master_review: {
    skill: masterPolicy.skill, version: masterPolicy.version, goal: goal.slice(0, 220),
    phase, next, reusable, batch_id: batch?.id ?? null,
    pending: pending.slice(0, 3), pending_count: pending.length, failed: failed.slice(0, 3),
    ...(pack.fixed_region && {fixed_region: pack.fixed_region}),
  } };
}
