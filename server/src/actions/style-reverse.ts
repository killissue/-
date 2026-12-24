// 逆向审计环（polish loop，借鉴 zanwei/design-dna，MIT）：
// 逆向登记 DNA → 生成 → 对原参考量差（色值 ΔE + DNA 完整度）→ 给修正清单 → 复量。
// 本动作做量差与修正清单，产出可直接进批次 checks / 审查池的 review_checks；
// 修正后再次调用即复量，pass 为真才算闭环收敛。
import { defineAction, z } from "../../../runtime/actions";
import { verifyPalette, COLOR_THRESHOLDS } from "../../../shared/color-measurement";
import { styleDnaSchema, auditDnaCompleteness, dnaPaletteEntrySchema } from "../../../shared/style-dna";

const gapSchema = z.object({
  kind: z.enum(["color", "coverage", "dna", "conflict"]),
  detail: z.string(), correction: z.string(),
});
export const styleReverseActions = {
  auditReverseStyle: defineAction({
    description: "逆向审计环：拿登记的风格 DNA（参考实测 palette）对生成结果的实测 palette 量差，给 ΔE/覆盖率漂移、DNA 完整度缺项、冲突提示与逐条修正清单，产出可进批次 checks 的 review_checks。修正后再次调用复量，pass=true 为闭环收敛。量尺/校准/逆向审计入口。",
    request: z.strictObject({
      dna: styleDnaSchema,
      actual_palette: z.array(dnaPaletteEntrySchema).min(1).max(16),
      thresholds: z.strictObject({
        mean_delta_e: z.number().min(0).max(100).optional(),
        max_delta_e: z.number().min(0).max(100).optional(),
        coverage_drift: z.number().min(0).max(1).optional(),
      }).optional(),
    }),
    response: z.object({
      pass: z.boolean(),
      mean_delta_e: z.number(), max_delta_e: z.number(), coverage_drift: z.number(),
      dna_missing: z.array(z.string()),
      gaps: z.array(gapSchema),
      review_checks: z.array(z.object({ check: z.string(), result: z.enum(["pass", "fail"]), note: z.string() })),
      next_step: z.string(),
    }),
    async handler(_ctx, args) {
      const thresholds = { ...COLOR_THRESHOLDS, ...args.thresholds };
      const color = verifyPalette(args.dna.tokens.palette, args.actual_palette, thresholds);
      const dna_missing = auditDnaCompleteness(args.dna);
      const gaps: z.output<typeof gapSchema>[] = [];
      for (const e of color.entries) {
        if (e.delta_e !== null && e.delta_e > thresholds.max_delta_e)
          gaps.push({ kind: "color", detail: `${e.role} 参考 ${e.spec_hex} 生成 ${e.nearest_hex} ΔE=${e.delta_e.toFixed(1)}`,
            correction: `把该角色色值改回实测 ${e.spec_hex}（目测会漂移，不许估）` });
        if (Math.abs(e.spec_coverage - e.actual_coverage) > 0.15)
          gaps.push({ kind: "coverage", detail: `${e.role} ${e.spec_hex} 覆盖率 参考 ${(e.spec_coverage * 100).toFixed(1)}% 生成 ${(e.actual_coverage * 100).toFixed(1)}%`,
            correction: "调整该色在画面中的面积占比向参考靠拢（背景/主体比例先行）" });
      }
      for (const m of dna_missing) gaps.push({ kind: "dna", detail: m, correction: "补齐 DNA 字段后重新登记 style 单元" });
      for (const c of args.dna.conflicts)
        gaps.push({ kind: "conflict", detail: `${c.field}：主导 ${c.dominant} / 变体 ${c.variant}`,
          correction: "生成按主导模式，变体只在明确意图时用并留记录" });
      const pass = color.pass && dna_missing.length === 0;
      const review_checks = [
        { check: "逆向审计 · 色值 ΔE", result: color.pass ? "pass" as const : "fail" as const,
          note: `mean ΔE=${color.mean_delta_e.toFixed(2)} max ΔE=${color.max_delta_e.toFixed(2)} 覆盖漂移=${color.coverage_drift.toFixed(3)}（阈值 ${thresholds.mean_delta_e}/${thresholds.max_delta_e}/${thresholds.coverage_drift}）` },
        { check: "逆向审计 · DNA 完整度", result: dna_missing.length ? "fail" as const : "pass" as const,
          note: dna_missing.length ? dna_missing.join("；") : "三维+motion 全填，palette 实测" },
      ];
      return { pass, mean_delta_e: color.mean_delta_e, max_delta_e: color.max_delta_e,
        coverage_drift: color.coverage_drift, dna_missing, gaps, review_checks,
        next_step: pass ? "闭环收敛：review_checks 进批次/审查池，DNA 登记 style 单元 candidate，成片验收后升 verified"
          : "按 gaps 逐条修正生成结果，再次调用 auditReverseStyle 复量" };
    },
  }),
};
