// Frozen on creation. Keep V1 semantics for existing run snapshots.
// The original skill is now guidance for the native protocol, never a catalog tool.
const v1 = Object.freeze({
  skill: "the-master-prompt", version: 1,
  intent: "核对最新要求与冻结目标，明确要保留的条件。",
  sample: "先复用已有成果，选最小片段做单变量对照，再决定是否扩大。",
  verify: "按本批证据核对要求，分开报告实测和人工偏好。",
  retest: "定位失败原因，只改相关部分，复测后再继续。",
});
export const masterPolicy = Object.freeze({
  skill: v1.skill, version: 2,
  intent: "核对最新明确要求、冻结目标与相关原始批注；列出必须保留的条件、变动和未确认推断。不要擅自改稿。",
  sample: "核对已验证成果、选用资源和失败记录；比较原样保留、删去冗余、局部替换。选最小完整片段，只改一个因素，保留可回退的对照；核对接触、切点、声音和遮挡后才扩大。",
  verify: "绑定当前批次的真实产物与每项检查证据，不沿用旧成片结论。技术合格与审美选择分开；风格盲选换题、随机换序，允许平局或两版都拒绝。自动分数不是人工选择。",
  retest: "定位上游原因，保留失败与修改前对照；只修相关部分。达到重试上限先停，实际复测后记录成功与证据，不能靠改步骤状态解除。",
  closed: "汇报保留了什么、改了什么、证据在哪、未验证什么；复核人工验收状态。重大架构改动比较重复数据、未使用路径及额外依赖，不设删减比例。",
});

export function hasMasterReview(pack) {
  return pack?.master_review?.skill === v1.skill && [1,2].includes(pack.master_review.version);
}

// No stage text or unselected resource is copied into a generic handoff.
export function masterReview(pack, batch, scene, status, escalated = false) {
  if (!hasMasterReview(pack)) return {};
  const policy = pack.master_review.version === 1 ? v1 : masterPolicy;
  const checks = Array.isArray(batch?.checks) ? batch.checks : [];
  const required = Array.isArray(pack.checks) ? pack.checks : [];
  const failed = checks.filter(c => c.result === "fail").map(c => c.check);
  // In V2 a contradictory failure is still pending; blank evidence is not evidence.
  const pending = required.filter(name => !checks.some(c => c.check === name && c.result === "pass" &&
    (policy.version === 1 ? c.evidence : typeof c.evidence === "string" && c.evidence.trim())) ||
    (policy.version === 2 && failed.includes(name)));
  const goal = [scene?.why, pack.project?.goal].find(v => typeof v === "string" && v.trim())?.trim() ?? "";
  const units = pack.designStack?.selected_units;
  const reusable = Array.isArray(units) ? units.filter(u => u?.status === "verified" && u.production_ready === true).length : 0;
  const phase = escalated || failed.length || status === "failed" ? "retest" : status === "done" ? "closed"
    : !goal ? "intent" : !batch ? "sample" : "verify";
  const next = phase === "closed" && policy.version === 1 ? "核对最终证据与人工验收状态。"
    : pack.master_review[phase] ?? policy[phase];
  return { master_review: {
    skill: policy.skill, version: policy.version, goal: goal.slice(0, 220),
    phase, next, reusable, batch_id: batch?.id ?? null,
    pending: pending.slice(0, 3), pending_count: pending.length, failed: failed.slice(0, 3),
    ...(pack.fixed_region && {fixed_region: pack.fixed_region}),
  } };
}
