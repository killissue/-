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
    description: "逆向审计/颜色校准：轻量调用只填 reference_palette（参考实测色板）和 actual_palette（生成实测色板），返回 scope=palette、palette_pass 与 ΔE/覆盖率；无需构造 DNA。完整审计改填 dna 与 actual_palette，不得同时填 dna 和 reference_palette。仅完整 DNA 审计可令 pass=true（完整闭环）；轻量结果不认证 DNA。修正后可按同一范围复量。",
    request: z.strictObject({
      dna: styleDnaSchema.optional().describe("完整 DNA 审计专用；与 reference_palette 二选一。"),
      reference_palette: z.array(dnaPaletteEntrySchema).min(1).max(16).optional().describe("轻量颜色校准专用：参考实测色板，与 dna 二选一。"),
      actual_palette: z.array(dnaPaletteEntrySchema).min(1).max(16).describe("生成结果实测色板，不自行测量像素。"),
      thresholds: z.strictObject({
        mean_delta_e: z.number().min(0).max(100).optional(),
        max_delta_e: z.number().min(0).max(100).optional(),
        coverage_drift: z.number().min(0).max(1).optional(),
      }).optional(),
    }).superRefine((args, ctx) => {
      if ((args.dna === undefined) === (args.reference_palette === undefined))
        ctx.addIssue({code:"custom", path:["reference_palette"], message:"dna 与 reference_palette 必须且只能填写一个；轻量校准只填 reference_palette 与 actual_palette。"});
    }).meta({oneOf:[{required:["dna"]},{required:["reference_palette"]}]}),
    response: z.object({
      scope: z.enum(["palette", "full"]),
      palette_pass: z.boolean(),
      pass: z.boolean(),
      mean_delta_e: z.number(), max_delta_e: z.number(), coverage_drift: z.number(),
      dna_missing: z.array(z.string()),
      gaps: z.array(gapSchema),
      review_checks: z.array(z.object({ check: z.string(), result: z.enum(["pass", "fail"]), note: z.string() })),
      next_step: z.string(),
    }),
    async handler(_ctx, args) {
      const thresholds = { ...COLOR_THRESHOLDS, ...args.thresholds };
      const reference = args.dna?.tokens.palette ?? args.reference_palette!;
      const scope = args.dna ? "full" as const : "palette" as const;
      const color = verifyPalette(reference, args.actual_palette, thresholds);
      const dna_missing = args.dna ? auditDnaCompleteness(args.dna) : ["仅提交实测色板，未审计完整 DNA"];
      const paletteIssues = scope === "palette" ? (Object.entries({reference_palette: reference, actual_palette: args.actual_palette})
        .flatMap(([field, palette]) => {
          const sum = palette.reduce((total,e)=>total+e.coverage,0);
          return sum < .9 || sum > 1.05 ? [`${field} 覆盖率合计 ${sum.toFixed(3)}，应接近 1`] : [];
        })) : [];
      const palette_pass = color.pass && !paletteIssues.length;
      const gaps: z.output<typeof gapSchema>[] = [];
      for (const e of color.entries) {
        if (e.delta_e !== null && e.delta_e > thresholds.max_delta_e)
          gaps.push({ kind: "color", detail: `${e.role} 参考 ${e.spec_hex} 生成 ${e.nearest_hex} ΔE=${e.delta_e.toFixed(1)}`,
            correction: `把该角色色值改回实测 ${e.spec_hex}（目测会漂移，不许估）` });
        if (Math.abs(e.spec_coverage - e.actual_coverage) > 0.15)
          gaps.push({ kind: "coverage", detail: `${e.role} ${e.spec_hex} 覆盖率 参考 ${(e.spec_coverage * 100).toFixed(1)}% 生成 ${(e.actual_coverage * 100).toFixed(1)}%`,
            correction: "调整该色在画面中的面积占比向参考靠拢（背景/主体比例先行）" });
      }
      for (const issue of paletteIssues) gaps.push({kind:"coverage",detail:issue,correction:"重新测量完整画面的色板覆盖率，不补造缺失像素。"});
      if (scope === "full") for (const m of dna_missing) gaps.push({ kind: "dna", detail: m, correction: "补齐 DNA 字段后重新登记 style 单元" });
      for (const c of args.dna?.conflicts ?? [])
        gaps.push({ kind: "conflict", detail: `${c.field}：主导 ${c.dominant} / 变体 ${c.variant}`,
          correction: "生成按主导模式，变体只在明确意图时用并留记录" });
      const pass = scope === "full" && palette_pass && dna_missing.length === 0;
      const review_checks = [
        { check: scope === "palette" ? "颜色校准 · 仅色板 ΔE" : "逆向审计 · 色值 ΔE", result: palette_pass ? "pass" as const : "fail" as const,
          note: `${scope === "palette" ? "仅核对调用方提交的实测色板，未取样验证来源；" : ""}mean ΔE=${color.mean_delta_e.toFixed(2)} max ΔE=${color.max_delta_e.toFixed(2)} 覆盖漂移=${color.coverage_drift.toFixed(3)}（阈值 ${thresholds.mean_delta_e}/${thresholds.max_delta_e}/${thresholds.coverage_drift}）${paletteIssues.length ? "；"+paletteIssues.join("；") : ""}` },
        ...(scope === "full" ? [{ check: "逆向审计 · DNA 完整度", result: dna_missing.length ? "fail" as const : "pass" as const,
          note: dna_missing.length ? dna_missing.join("；") : "三维+motion 全填，palette 实测" }] : []),
      ];
      return { scope, palette_pass, pass, mean_delta_e: color.mean_delta_e, max_delta_e: color.max_delta_e,
        coverage_drift: color.coverage_drift, dna_missing, gaps, review_checks,
        next_step: scope === "palette" ? (palette_pass ? "色板校准通过，仅颜色量差已核对；完整 DNA 未审计，不代表成片验收。" : "按色板 gaps 修正，再次轻量调用复量；完整 DNA 未审计。")
          : pass ? "闭环收敛：review_checks 进批次/审查池，DNA 登记 style 单元 candidate，成片验收后升 verified"
          : "按 gaps 逐条修正生成结果，再次调用 auditReverseStyle 复量" };
    },
  }),
};
