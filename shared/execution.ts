import { shotTechnicalPlan, technicalProbeEvidence } from "./shot-technical-plan";
import { capabilityPlanSchema, frozenCapabilityMatchSchema } from "./capability-match";
import { stageStyleTrialSchema } from "./stage-style";
import { z } from "zod";
import { runPoolSchema, runPoolsSchema } from "./design-pools";
import { motionContactsSchema, motionHandoff, motionStepKeySchema, timingKeySchema } from "./motion-handoff";
import { sketchSubmissionSchema } from "./design-sketch";

export const RECENT_RUN_PICKER_LIMIT = 5;

export const stepStatusSchema = z.enum(["pending", "running", "completed", "waiting", "failed"], {error:"小目标状态须为 pending/running/completed/waiting/failed；完成用 completed（不是 done，done 是执行单状态）。"});
export type StepStatus = z.infer<typeof stepStatusSchema>;
export const stepProgressSchema = z.object({
  done: z.number().int().nonnegative(), total: z.number().int().positive(), unit: z.string().trim().min(1).max(20),
}).refine(progress => progress.done <= progress.total, "进度不能超过总量");
export const decisionInputSchema = z.object({
  source: z.enum(["user", "ai"]),
  choice: z.string().trim().min(1).max(600),
  reason: z.string().trim().min(1).max(600),
  lesson_ids: z.array(z.number().int().positive()).max(10).default([]),
  next: z.string().trim().max(600).default(""),
  style_trial: stageStyleTrialSchema.optional(),
});
export const decisionSchema = decisionInputSchema.extend({ at: z.iso.datetime() });
export const stepPlanSchema = z.object({
  key: motionStepKeySchema,
  motion_step_key: motionStepKeySchema.optional(),
  parent_key: z.string().nullable().default(null),
  capability_plan: capabilityPlanSchema.optional(),
  technical_plan: shotTechnicalPlan.optional(),
  title: z.string().trim().min(1).max(100),
  tool: z.string().trim().min(1).max(200).default("Codex"),
});
export const stepUseInputSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  kind: z.enum(["skill", "capability"]),
});
export const stepUseSchema = stepUseInputSchema.extend({
  name: z.string().trim().min(1),
  version: z.string(),
  at: z.iso.datetime(),
  evidence: z.string().trim().min(1).max(2000).optional(),
});
export const stepUpdateSchema = z.object({
  at: z.iso.datetime(),
  status: stepStatusSchema,
  tool: z.string().max(200),
  note: z.string().max(2000),
  evidence: z.string().max(2000).default(""),
  progress: stepProgressSchema.optional(),
  contact_input_key: timingKeySchema.optional(),
});
export const resourcePushSchema = z.array(z.object({
  ref:z.string(), title:z.string(), reason:z.string(),
  summary:z.string().max(120).optional(),
  state:z.enum(["pending","used","reference","skipped","unreported"]),
})).max(3);
export const runStepSchema = stepPlanSchema.extend({
  status: stepStatusSchema.default("pending"),
  motion_contacts: motionContactsSchema.optional(),
  contact_input_key: timingKeySchema.optional(),
  note: z.string().max(2000).default(""),
  evidence: z.string().max(2000).default(""),
  progress: stepProgressSchema.optional(),
  decisions: z.array(decisionSchema).max(100).optional(),
  design_pool: runPoolSchema.optional(),
  design_pools: runPoolsSchema.optional(),
  sketch_request: sketchSubmissionSchema.optional(),
  resource_push: resourcePushSchema.optional(),
  usage: z.array(stepUseSchema).max(30).optional(),
  capability_match: frozenCapabilityMatchSchema.optional(),
  technical_probes: z.array(technicalProbeEvidence).max(3).optional(),
  capability_choices: z.array(stepUseInputSchema.shape.slug).max(30).optional(),
  updates: z.array(stepUpdateSchema).max(500).default([]),
  omitted_updates: z.number().int().nonnegative().default(0),
  started_at: z.iso.datetime().nullable().default(null),
  completed_at: z.iso.datetime().nullable().default(null),
  updated_at: z.iso.datetime().nullable().default(null),
});
export type RunStep = z.infer<typeof runStepSchema>;

export const runStepsSchema = z.array(runStepSchema).max(100).superRefine((steps, ctx) => {
  const byKey = new Map(steps.map(step => [step.key, step]));
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  if (byKey.size !== steps.length) issue("小目标 key 不能重复");
  let running = 0;
  for (const step of steps) {
    if (step.parent_key && !byKey.has(step.parent_key)) issue(`小目标 ${step.key} 的父目标不存在`);
    const seen = new Set<string>([step.key]);
    let parent = step.parent_key;
    while (parent && byKey.has(parent)) {
      if (seen.has(parent)) { issue("目标树不能循环引用"); break; }
      seen.add(parent);
      if (seen.size > 6) { issue("目标树最多 6 层"); break; }
      parent = byKey.get(parent)!.parent_key;
    }
    const hasChildren = steps.some(child => child.parent_key === step.key);
    if (hasChildren && step.status !== "pending") issue("分组进度由子目标汇总，不能直接标记完成");
    if (step.motion_step_key) {
      const source = byKey.get(step.motion_step_key);
      if (hasChildren || !source || source.key === step.key || source.motion_step_key ||
          steps.some(child => child.parent_key === source.key))
        issue(`音效目标 ${step.key} 必须引用同一执行单内另一个不依赖动作的叶目标`);
    }
    if (step.motion_contacts && (hasChildren || step.motion_step_key)) issue("只有独立的叶目标可以回写触地帧");
    if (step.contact_input_key && !step.motion_step_key) issue("未关联动作的目标不能记录触地帧输入");
    if (!hasChildren && step.status === "running") running++;
    if (step.status === "completed" && (!step.note.trim() || !step.completed_at)) issue("完成小目标必须有结果说明和完成时间");
  }
  if (running > 1) issue("一张执行单同一时间只能突出一个正在执行的小目标");
});

export function parseRunSteps(raw: string | null | undefined): RunStep[] {
  try { return runStepsSchema.parse(JSON.parse(raw || "[]")); } catch { return []; }
}

export function effectiveStepStatus(step: RunStep, steps: RunStep[]): StepStatus {
  const handoff = step.status === "completed" ? motionHandoff(step, steps) : undefined;
  return handoff && handoff.state !== "applied" ? "pending" : step.status;
}

export function goalSummary(steps: RunStep[]) {
  const parents = new Set(steps.map(step => step.parent_key));
  const leaves = steps.filter(step => !parents.has(step.key));
  const complete = leaves.filter(step => effectiveStepStatus(step, steps) === "completed").length;
  const current = leaves.find(step => step.status === "running");
  const waiting = leaves.find(step => step.status === "waiting");
  const failed = leaves.find(step => step.status === "failed");
  return { leaves, complete, total: leaves.length, current, waiting, failed };
}

export function groupStatus(step: RunStep, steps: RunStep[]): StepStatus {
  const children = steps.filter(child => child.parent_key === step.key);
  if (!children.length) return effectiveStepStatus(step, steps);
  const states = children.map(child => groupStatus(child, steps));
  if (states.includes("running")) return "running";
  if (states.includes("failed")) return "failed";
  if (states.includes("waiting")) return "waiting";
  return states.every(status => status === "completed") ? "completed" : "pending";
}

export const workflowSchema = z.object({
  phase: z.enum(["queued", "working", "blocked", "review", "revision", "accepted", "completed"]),
  actor: z.enum(["ai", "user", "none"]),
  label: z.string(),
});

export function canCreateReviewAnnotation(runStatus: string) {
  return runStatus === "claimed" || runStatus === "running" || runStatus === "done";
}

export function canEditReviewAnnotation(runStatus: string, annotationStatus: string) {
  return canCreateReviewAnnotation(runStatus) && (runStatus !== "done" || annotationStatus === "open");
}

export function runWorkflow(status: string, steps: RunStep[], blocking: number, awaiting: number,
  delivery: { reviewed_at?: string | null } | undefined, failure = ""): z.infer<typeof workflowSchema> {
  const result = (phase: z.infer<typeof workflowSchema>["phase"], actor: z.infer<typeof workflowSchema>["actor"], label: string) => ({ phase, actor, label });
  const goals = goalSummary(steps);
  if (status === "failed") return result("blocked", "none", failure ? `执行单已失败：${failure}` : "执行单已失败");
  if (status === "done" && !awaiting) return delivery?.reviewed_at
    ? result("accepted", "none", "本批交付已验收") : result("completed", "none", "制作已完成");
  if (goals.current && status !== "done") return result("working", "ai", `正在执行：${goals.current.title}`);
  if (goals.failed && status !== "done") return result("blocked", "ai", `执行遇阻：${goals.failed.title}`);
  if (status !== "done" && goals.leaves.some(step => step.status === "pending" && step.sketch_request)) {
    return result("queued", "ai", "草图已提交，等待 AI 渲染");
  }
  if (goals.waiting && status !== "done") return result("review", "user", `等待确认：${goals.waiting.title}`);
  if (blocking && status !== "done") return result("revision", "ai", `有 ${blocking} 条批注，等 AI 修改`);
  if (awaiting) return result("review", "user", `有 ${awaiting} 条批注回应，等你确认`);
  if (status !== "pending" && goals.total > goals.complete) return result("queued", "ai", "等待 AI 开始下一目标");
  if (delivery?.reviewed_at) return result("accepted", "none", "本批交付已验收");
  if (delivery) return result("review", "user", "已交付，等你审片");
  return result("queued", "ai", goals.total ? "等待 AI 开始执行" : "等待 AI 拆分小目标");
}
