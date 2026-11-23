import { z } from "zod";
import { systemIdSchema, unitManifestBaseSchema } from "./design-unit";

// 能力沉淀（双模式第四阶段，docs/reviews/双模式创作执行机制_V0.2_原稿.md §4.2）：
// AI 从调试成果提出"提取为组件 / 模板 / 特征规则 / Skill / 参考案例"的建议，附用途、适用边界、依赖、示例、
// 验证证据、已知缺陷；用户确认后才吸纳为设计单元（状态 candidate），有已验收批次时可同时升为 verified。
const text = (max: number) => z.string().trim().min(1).max(max);
const positive = z.number().int().positive();
const at = z.iso.datetime();

export const proposalUnitSchema = unitManifestBaseSchema.omit({ schema: true, status: true, production_ready: true, status_history: true });
export const proposalFileSchema = z.object({ path: z.string().trim().min(1).max(300), data_base64: z.string().max(15_000_000) });
export const proposalEvidenceSchema = z.object({
  batch_ids: z.array(z.string().min(1).max(160)).max(20).default([]),
  change_ids: z.array(positive).max(20).default([]),
});
export const capabilityProposalSchema = z.object({
  id: positive,
  project_id: positive,
  run_id: positive,
  system_id: systemIdSchema,
  unit: proposalUnitSchema,
  files: z.array(proposalFileSchema).max(40),
  purpose: text(1000),
  applies_when: z.array(text(200)).min(1).max(20),
  dependencies: z.array(text(200)).max(40),
  example: z.string().trim().max(2000),
  known_defects: z.array(text(300)).max(20),
  evidence: proposalEvidenceSchema,
  status: z.enum(["proposed", "accepted", "rejected"]),
  resolution: z.object({
    decision: z.enum(["accept", "reject"]),
    note: text(1000),
    by: z.literal("user"),
    at,
    unit: z.object({ system_id: z.string(), id: z.string(), version: z.string(), status: z.string(), content_hash: z.string() }).nullable(),
  }).nullable(),
  created_at: at,
  updated_at: at,
});
export type CapabilityProposal = z.infer<typeof capabilityProposalSchema>;
