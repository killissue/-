// 风格 DNA：三维全填无空字段、冲突标注（借鉴 zanwei/design-dna schema，MIT），
// 并补台内独有的 motion 时间维度（量尺目标时序）。登记进 style 单元 body.dna。
import { z } from "zod";
const label = (max: number) => z.string().trim().min(1).max(max);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i, "色值须为 #rrggbb（实测值，不许目测）");
export const dnaPaletteEntrySchema = z.strictObject({
  hex, coverage: z.number().min(0).max(1),
  role: z.enum(["background", "text", "accent", "unassigned"]),
});
export const styleDnaSchema = z.strictObject({
  // 维度一 tokens：可测量的量，色值必须来自实测 palette
  tokens: z.strictObject({
    palette: z.array(dnaPaletteEntrySchema).min(1).max(16),
    palette_measured: z.boolean(),
    typography: label(400), spacing: label(300), shape: label(300), elevation: label(300),
  }),
  // 维度二 定性风格：感受层
  qualitative: z.strictObject({
    mood: label(300), visual_language: label(400), composition: label(400),
    imagery: label(300), interaction_feel: label(300),
  }),
  // 维度三 视觉效果：CSS 之外的渲染
  effects: z.strictObject({
    overview: label(400), techniques: z.array(label(120)).min(1).max(16),
    composite_notes: label(400),
  }),
  // 台内补的时间维度：节奏与量尺目标时序（design-dna 无此维）
  motion: z.strictObject({
    rhythm: label(300),
    measure_targets: z.array(label(200)).min(1).max(12),
  }),
  // 多参考冲突：主导模式 + 变体，不许藏
  conflicts: z.array(z.strictObject({ field: label(80), dominant: label(200), variant: label(200) })).max(12).default([]),
  source: z.strictObject({ origin: label(200), license: label(120) }),
});
export type StyleDna = z.output<typeof styleDnaSchema>;
// 完整度审计：返回缺项清单（空=全填）。schema 已拒空串，此处查语义缺项。
export function auditDnaCompleteness(dna: StyleDna): string[] {
  const missing: string[] = [];
  if (!dna.tokens.palette_measured) missing.push("tokens.palette 未实测（目测色值会漂移 ΔE 10+）");
  const cov = dna.tokens.palette.reduce((s, e) => s + e.coverage, 0);
  if (cov < 0.9 || cov > 1.05) missing.push(`tokens.palette 覆盖率合计 ${cov.toFixed(3)}，应接近 1`);
  if (!dna.tokens.palette.some(e => e.role === "background")) missing.push("tokens.palette 缺 background 角色");
  if (!dna.motion.measure_targets.some(t => /\d/.test(t))) missing.push("motion.measure_targets 缺带数值的时序目标");
  return missing;
}
