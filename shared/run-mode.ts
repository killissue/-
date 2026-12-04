import { z } from "zod";
import { unitStatusSchema } from "./design-unit";

// 双模式第一阶段（docs/reviews/双模式创作执行机制_V0.2_原稿.md §6、§10 第一阶段；路线图阶段 F）：
// 同一张执行单在调试（debug）与极速（production）两种执行策略之间切换，共享意图、版本和资源事实。
// - 检查点：安全暂停点上的状态快照（意图契约版本、未结受控修改、任务包、剧本版本、交付批次、小目标状态、锁定的设计单元版本）；
// - 切换：只能在最新检查点上、且当前状态与快照一致时进行，记录 mode_from / mode_to / checkpoint_id / 原因；
// - 两种模式都不能跳过底线标准与必要检查；模式只改变审批、检查深度、复用与记录策略。
const text = (max: number) => z.string().trim().min(1).max(max);
const at = z.iso.datetime();
const positive = z.number().int().positive();

export const runModeSchema = z.enum(["debug", "production"]);
export type RunMode = z.infer<typeof runModeSchema>;
// 执行单用途（全局入口）：创建时写死在任务包快照里，之后调试/极速怎么切都不会改它。
// work 使用工作模式策略，负责创作与交付；pretrain 使用预训练策略，
// 验收后触发一轮资源包证据搬运（见 server/src/actions/batches.ts 的 acceptRunBatch）。
export const runIntentSchema = z.enum(["work", "pretrain"]);
export type RunIntent = z.infer<typeof runIntentSchema>;
export const runPolicySchema = z.object({
  // at_checkpoints：关键检查点暂停给用户看；major_changes：低风险自动推进，只有重大变更才确认
  approval: z.enum(["at_checkpoints", "major_changes"]),
  // detailed：深入诊断、对照实验；incremental：按变更范围增量检查（底线检查始终执行）
  inspection: z.enum(["detailed", "incremental"]),
  // allow_candidate：可用未验证资源并标注风险；verified_only：默认只用已验证资源
  reuse: z.enum(["allow_candidate", "verified_only"]),
  // full：保存关键操作、参数、证据和版本；minimal：保留最小审计轨迹与结果
  recording: z.enum(["full", "minimal"]),
  // 失败后自动重试的次数上限；用完仍失败应保留现场并建议转调试
  max_auto_retries: z.number().int().min(0).max(5),
});
export type RunPolicy = z.infer<typeof runPolicySchema>;
export const DEFAULT_RUN_POLICIES: Record<RunMode, RunPolicy> = {
  debug: { approval: "at_checkpoints", inspection: "detailed", reuse: "allow_candidate", recording: "full", max_auto_retries: 0 },
  production: { approval: "major_changes", inspection: "incremental", reuse: "verified_only", recording: "minimal", max_auto_retries: 2 },
};
// 未保存用途的旧执行单沿用完整记录与逐步确认策略。
export const DEFAULT_RUN_MODE: RunMode = "debug";

export const checkpointStageSchema = z.enum(["plan", "generate", "build", "render", "review", "submit", "manual"]);
export const unitLockSchema = z.object({
  unit_id: text(200),
  system_id: text(80),
  version: z.string().max(60),
  // 当前已找不到该单元时记为 missing
  content_hash: z.string().max(80),
  status: z.union([unitStatusSchema, z.literal("missing")]),
});
export type UnitLock = z.infer<typeof unitLockSchema>;
export const runSnapshotSchema = z.object({
  // updated_at 随可调项调整变化：调整取值虽不升版本，也视为意图有变化
  intents: z.array(z.object({ id: positive, target: z.string(), version: positive, status: z.string(), updated_at: z.string() })).max(200),
  open_changes: z.array(z.object({ id: positive, status: z.string() })).max(200),
  task_pack_hash: z.string(),
  project_version: z.number().int().nonnegative(),
  batch_ids: z.array(z.string()).max(500),
  steps: z.array(z.object({ key: z.string(), status: z.string() })).max(100),
  unit_locks: z.array(unitLockSchema).max(60),
});
export type RunSnapshot = z.infer<typeof runSnapshotSchema>;
export const checkpointSchema = z.object({
  id: z.string().regex(/^cp-\d+$/),
  at,
  stage: checkpointStageSchema,
  step_key: z.string().max(64).nullable(),
  note: z.string().max(1000),
  mode: runModeSchema,
  snapshot: runSnapshotSchema,
});
export type RunCheckpoint = z.infer<typeof checkpointSchema>;
export const modeSwitchSchema = z.object({
  at,
  mode_from: runModeSchema,
  mode_to: runModeSchema,
  checkpoint_id: z.string().nullable(),
  reason: text(1000),
  by: z.enum(["user", "ai"]),
  // 切换时仍未解决的风险：未验证或已废弃的资源、待确认的修改、待确认的意图
  risks: z.array(z.string()).max(100),
});
// 尝试记录（双模式第三阶段）：小目标每次执行的成败；连续失败超过 max_auto_retries 次即升级（极速转调试、调试定位原因）。
export const runAttemptSchema = z.object({
  at,
  step_key: z.string().max(64),
  mode: runModeSchema,
  result: z.enum(["success", "fail"]),
  note: z.string().max(1000),
  evidence: z.string().max(2000).default(""),
});
export type RunAttempt = z.infer<typeof runAttemptSchema>;

// 某个小目标从最近一次成功之后的连续失败次数、剩余自动重试次数、是否该升级。
export function attemptState(attempts: RunAttempt[], stepKey: string, maxRetries: number) {
  let failures = 0;
  for (const attempt of attempts) {
    if (attempt.step_key !== stepKey) continue;
    failures = attempt.result === "fail" ? failures + 1 : 0;
  }
  return { consecutive_failures: failures, retries_left: Math.max(0, maxRetries + 1 - failures), escalate: failures > maxRetries };
}

// 推翻记录：惯性标准、可例外的底线、收尾检查在本执行单里有理由不照做时留下的记录（工程硬约束不能推翻）。
export const standardOverrideSchema = z.object({
  at,
  unit_id: text(200),
  system_id: text(80),
  class: z.string().max(40),
  step_key: z.string().max(64).nullable(),
  reason: text(1000),
  by: z.enum(["user", "ai"]),
});
export type StandardOverride = z.infer<typeof standardOverrideSchema>;

export const runModeRecordSchema = z.object({
  run_id: positive,
  project_id: positive,
  mode: runModeSchema,
  policy: runPolicySchema,
  checkpoints: z.array(checkpointSchema).max(200),
  switches: z.array(modeSwitchSchema).max(200),
  attempts: z.array(runAttemptSchema).max(500).default([]),
  overrides: z.array(standardOverrideSchema).max(200).default([]),
  // 预训练模式验收后的证据搬运标记：记录哪些交付批次已经处理过，防止同一份证据被重复搬运。
  pretrain_processed_batches: z.array(z.string()).max(200).default([]),
  created_at: at,
  updated_at: at,
});
export type RunModeRecord = z.infer<typeof runModeRecordSchema>;

export const runModeLabels = { debug: "试制与复测", production: "正式制作" } as const;
export const runIntentLabels = { work: runModeLabels.production, pretrain: runModeLabels.debug } as const;
export const checkpointStageLabels = {
  plan: "规划", generate: "生成", build: "构建", render: "渲染", review: "审查", submit: "提交前", manual: "手动",
} as const;

// 两份快照的差异，逐项给出中文说明；空数组表示一致。
export function snapshotDrift(saved: RunSnapshot, current: RunSnapshot): string[] {
  const out: string[] = [];
  const key = (items: { id: number; version?: number; status: string; updated_at?: string }[]) =>
    items.map(item => `${item.id}@${item.version ?? ""}:${item.status}:${item.updated_at ?? ""}`).join(",");
  if (key(saved.intents) !== key(current.intents)) out.push("意图契约已修订、确认或调整");
  if (key(saved.open_changes) !== key(current.open_changes)) out.push("未结的受控修改已变化");
  if (saved.task_pack_hash !== current.task_pack_hash) out.push("任务包快照已变化");
  if (saved.project_version !== current.project_version) out.push(`剧本版本已从 v${saved.project_version} 变为 v${current.project_version}`);
  if (saved.batch_ids.join(",") !== current.batch_ids.join(",")) out.push("交付批次已变化");
  if (saved.steps.map(step => `${step.key}:${step.status}`).join(",") !== current.steps.map(step => `${step.key}:${step.status}`).join(",")) out.push("小目标状态已变化");
  const units = new Map(current.unit_locks.map(unit => [`${unit.system_id}/${unit.unit_id}`, unit]));
  for (const lock of saved.unit_locks) {
    const now = units.get(`${lock.system_id}/${lock.unit_id}`);
    if (!now || now.status === "missing") out.push(`设计单元 ${lock.unit_id} 已找不到`);
    else if (now.content_hash !== lock.content_hash) out.push(`设计单元 ${lock.unit_id} 的内容已变化（${lock.version} → ${now.version}）`);
    else if (now.status !== lock.status) out.push(`设计单元 ${lock.unit_id} 的状态已从 ${lock.status} 变为 ${now.status}`);
  }
  return out;
}
