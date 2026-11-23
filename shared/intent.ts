import { z } from "zod";

// 意图内核 P0（docs/后续任务路线图.md 阶段 C；原稿 docs/reviews/AI设计判断与意图控制内核_V0.1_原稿.md §4–6）：
// - 意图契约：目的、不变量（invariants）、可调项（adjustable）、证据，以及轻量语义索引（元素 → 文件 → 参数）。
//   AI 起草；新建与修改不变量需用户确认；只改可调项的值无需确认，但逐条留痕。
// - 受控修改：target / change / preserve / allowed_files / verification；执行后逐项回报保留关系与检查，
//   "保持"与"通过"必须附证据，越界修改与未验证项交用户确认。
const text = (max: number) => z.string().trim().min(1).max(max);
const positive = z.number().int().positive();
const at = z.iso.datetime();

export const intentKeySchema = z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,59}$/, "键名以字母开头，只能包含字母、数字、点、下划线和连字符，最长 60 个字符");
export const projectPathSchema = z.string().trim().min(1).max(300).refine(
  path => !path.startsWith("/") && !path.startsWith("\\") && !/^[A-Za-z]:/.test(path) && !path.split(/[\\/]/).includes(".."),
  "只能是项目目录内的相对路径",
);

export const invariantSchema = z.object({ id: intentKeySchema, text: text(500) });
export const adjustableSchema = z.object({
  key: intentKeySchema,
  description: z.string().trim().max(300).default(""),
  value: z.string().trim().max(200).default(""),
});
export const intentIndexInputSchema = z.object({
  files: z.array(z.object({ role: text(40), path: projectPathSchema })).max(30).default([]),
  controls: z.array(intentKeySchema).max(60).default([]),
  dependencies: z.array(text(120)).max(30).default([]),
  // 场景时刻地址，如 hook.lineIn+6；把意图挂到时间轴上的具体位置
  addresses: z.array(text(200)).max(30).default([]),
});
export const intentIndexSchema = intentIndexInputSchema.extend({
  // 文件 → 登记时的 SHA-256；读取时与当前文件比较，判断索引是否过期
  file_hashes: z.record(z.string(), z.string()),
  verified_at: at.nullable(),
});
export const intentStatusSchema = z.enum(["proposed", "confirmed", "superseded", "rejected"]);
export const intentHistorySchema = z.object({
  at,
  kind: z.enum(["drafted", "confirmed", "rejected", "superseded", "adjusted", "index_updated"]),
  note: z.string().max(1000),
  changes: z.record(z.string(), z.object({ from: z.string(), to: z.string() })).default({}),
});

export const intentRecordSchema = z.object({
  id: positive,
  project_id: positive,
  target: text(120),
  version: positive,
  status: intentStatusSchema,
  purpose: text(1000),
  invariants: z.array(invariantSchema).max(30),
  adjustable: z.array(adjustableSchema).max(60),
  evidence: z.array(text(200)).max(20),
  index: intentIndexSchema,
  supersedes_id: positive.nullable(),
  history: z.array(intentHistorySchema).max(500),
  created_at: at,
  updated_at: at,
  confirmed_at: at.nullable(),
}).superRefine((record, ctx) => {
  const dup = (items: string[]) => items.find((item, index) => items.indexOf(item) !== index);
  const invariant = dup(record.invariants.map(item => item.id));
  if (invariant) ctx.addIssue({ code: "custom", path: ["invariants"], message: `不变量 id「${invariant}」重复` });
  const adjustable = dup(record.adjustable.map(item => item.key));
  if (adjustable) ctx.addIssue({ code: "custom", path: ["adjustable"], message: `可调项「${adjustable}」重复` });
  const clash = record.adjustable.find(item => record.invariants.some(inv => inv.id === item.key));
  if (clash) ctx.addIssue({ code: "custom", path: ["adjustable"], message: `「${clash.key}」不能同时是不变量和可调项` });
});
export type IntentRecord = z.infer<typeof intentRecordSchema>;

export const changeStatusSchema = z.enum(["planned", "needs_approval", "verified", "failed", "cancelled"]);
export const preserveResultSchema = z.object({
  item: text(120),
  status: z.enum(["kept", "broken", "unverified"]),
  evidence: z.string().trim().max(1000).default(""),
});
export const verificationResultSchema = z.object({
  check: text(120),
  result: z.enum(["pass", "fail", "skipped"]),
  evidence: z.string().trim().max(1000).default(""),
});
export const changeResultSchema = z.object({
  files_changed: z.array(projectPathSchema).max(60),
  preserve_results: z.array(preserveResultSchema).max(60),
  verification_results: z.array(verificationResultSchema).max(30),
  scope_expansion: z.object({ files: z.array(projectPathSchema).min(1).max(30), reason: text(1000) }).nullable(),
  summary: text(1000),
  at,
});
export const changeRecordSchema = z.object({
  id: positive,
  project_id: positive,
  run_id: positive.nullable(),
  intent_id: positive.nullable(),
  intent_version: positive.nullable(),
  target: text(120),
  change: z.record(intentKeySchema, text(300)),
  preserve: z.array(text(120)).max(60),
  allowed_files: z.array(projectPathSchema).max(30),
  verification: z.array(text(120)).min(1).max(30),
  annotation_ids: z.array(positive).max(50),
  reason: z.string().trim().max(1000),
  status: changeStatusSchema,
  result: changeResultSchema.nullable(),
  // 结果交确认的原因：越界修改、未验证保留项、跳过的检查
  approval_reasons: z.array(z.string()).max(60),
  approval: z.object({ decision: z.enum(["approve", "reject"]), note: text(1000), by: z.literal("user"), at }).nullable(),
  created_at: at,
  updated_at: at,
});
export type ChangeRecord = z.infer<typeof changeRecordSchema>;
export type ChangeResult = z.infer<typeof changeResultSchema>;

// 根据回报的结果判定受控修改的状态。保留项、检查须逐项回报；"保持""通过"必须附证据。
export function judgeChangeResult(record: Pick<ChangeRecord, "preserve" | "verification" | "allowed_files">, result: Omit<ChangeResult, "at">):
  { status: "verified" | "needs_approval" | "failed"; reasons: string[] } {
  const problems: string[] = [];
  const preserveItems = result.preserve_results.map(item => item.item);
  const missingPreserve = record.preserve.filter(item => !preserveItems.includes(item));
  const extraPreserve = preserveItems.filter(item => !record.preserve.includes(item));
  if (missingPreserve.length) problems.push(`保留项未回报：${missingPreserve.join("、")}`);
  if (extraPreserve.length) problems.push(`回报了计划外的保留项：${extraPreserve.join("、")}`);
  const checks = result.verification_results.map(item => item.check);
  const missingChecks = record.verification.filter(item => !checks.includes(item));
  const extraChecks = checks.filter(item => !record.verification.includes(item));
  if (missingChecks.length) problems.push(`检查未回报：${missingChecks.join("、")}`);
  if (extraChecks.length) problems.push(`回报了计划外的检查：${extraChecks.join("、")}`);
  const noEvidence = [
    ...result.preserve_results.filter(item => item.status === "kept" && !item.evidence).map(item => `保留项「${item.item}」`),
    ...result.verification_results.filter(item => item.result === "pass" && !item.evidence).map(item => `检查「${item.check}」`),
  ];
  if (noEvidence.length) problems.push(`没有运行或渲染证据，不能判为保持或通过：${noEvidence.join("、")}`);
  const outside = result.files_changed.filter(file => !record.allowed_files.includes(file));
  const declared = result.scope_expansion?.files ?? [];
  const undeclared = outside.filter(file => !declared.includes(file));
  if (undeclared.length) problems.push(`修改了允许范围外的文件且未说明越界原因：${undeclared.join("、")}`);
  if (problems.length) throw new Error(problems.join("；"));

  if (result.preserve_results.some(item => item.status === "broken") || result.verification_results.some(item => item.result === "fail")) {
    const broken = result.preserve_results.filter(item => item.status === "broken").map(item => `保留项「${item.item}」被破坏`);
    const failed = result.verification_results.filter(item => item.result === "fail").map(item => `检查「${item.check}」未通过`);
    return { status: "failed", reasons: [...broken, ...failed] };
  }
  const reasons = [
    ...(outside.length ? [`越界修改：${outside.join("、")}（${result.scope_expansion?.reason ?? ""}）`] : []),
    ...result.preserve_results.filter(item => item.status === "unverified").map(item => `保留项「${item.item}」未验证`),
    ...result.verification_results.filter(item => item.result === "skipped").map(item => `检查「${item.check}」跳过`),
  ];
  return { status: reasons.length ? "needs_approval" : "verified", reasons };
}
