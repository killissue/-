import { test, expect } from "bun:test";
import { measurePalette, verifyPalette, deltaE, parseHex, type Rgb } from "../shared/color-measurement";
import { styleDnaSchema, auditDnaCompleteness } from "../shared/style-dna";
import { styleReverseActions } from "../server/src/actions/style-reverse";

const px = (hex: string, n: number): Rgb[] => Array.from({ length: n }, () => parseHex(hex));
test("known palette measured exactly, drift fails ΔE gate", () => {
  const pixels = [...px("#f5efe2", 5000), ...px("#23304a", 3000), ...px("#e30613", 1500), ...px("#ff90e8", 500)];
  const palette = measurePalette(pixels);
  expect(palette.map(e => e.hex)).toEqual(["#f5efe2", "#23304a", "#e30613", "#ff90e8"]);
  expect(palette[0]).toMatchObject({ coverage: 0.5, role: "background" });
  expect(verifyPalette(palette, palette).pass).toBe(true);
  const drifted = measurePalette([...px("#ffffff", 5000), ...px("#23304a", 3000), ...px("#e30613", 1500), ...px("#ec4899", 500)]);
  const v = verifyPalette(palette, drifted);
  expect(v.pass).toBe(false);
  expect(v.max_delta_e).toBeGreaterThan(29);
  expect(deltaE(parseHex("#ff90e8"), parseHex("#ec4899"))).toBeCloseTo(29.43, 1);
});
const dna = styleDnaSchema.parse({
  tokens: { palette: [{ hex: "#f5efe2", coverage: 0.5, role: "background" }, { hex: "#23304a", coverage: 0.5, role: "text" }],
    palette_measured: true, typography: "粗黑体大标题", spacing: "字距 1.0 倍字宽", shape: "直角", elevation: "投影遮挡" },
  qualitative: { mood: "明亮", visual_language: "纸面拼贴", composition: "居中标题", imagery: "纸纹", interaction_feel: "风吹" },
  effects: { overview: "投影渐变", techniques: ["投影遮挡", "逐字深度差"], composite_notes: "前字影压后字面" },
  motion: { rhythm: "吹入-重叠-弹开", measure_targets: ["重叠峰值间距 0.611@1.07s"] },
  conflicts: [], source: { origin: "zanwei/design-dna 机制借鉴", license: "MIT" },
});
test("dna completeness + audit loop pass/fail with corrections", async () => {
  expect(auditDnaCompleteness(dna)).toEqual([]);
  const ok = await styleReverseActions.auditReverseStyle.handler({} as never,
    { dna, actual_palette: dna.tokens.palette });
  expect(ok.pass).toBe(true);
  const bad = await styleReverseActions.auditReverseStyle.handler({} as never,
    { dna, actual_palette: [{ hex: "#ffffff", coverage: 0.5, role: "background" }, { hex: "#ec4899", coverage: 0.5, role: "text" }] });
  expect(bad.pass).toBe(false);
  expect(bad.gaps.length).toBeGreaterThan(0);
  expect(bad.review_checks[0]!.result).toBe("fail");
});
