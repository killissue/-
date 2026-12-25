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

// 与 CLI /actions 相同的应用入口，含参数审核包装与响应 schema；不直接调用 handler。
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { describeActions } from "../runtime/action-catalog";
import { resolve } from "node:path";

test("DU-019: measured palettes alone calibrate without inventing full DNA", async () => {
  const app = await createApplication(resolve(import.meta.dir, ".."), testDir("style-calibration-light"), false);
  try {
    const schema = describeActions(app.actions, true, "auditReverseStyle")[0]!.request as {required: string[];properties: Record<string,unknown>;oneOf:{required:string[]}[]};
    expect(schema.required).toEqual(["actual_palette"]);
    expect(schema.properties.reference_palette).toBeDefined();
    expect(schema.oneOf).toEqual([{required:["dna"]},{required:["reference_palette"]}]);

    const reference_palette = measurePalette([...px("#f5efe2", 600), ...px("#23304a", 400)]);
    const actual_palette = measurePalette([...px("#f5efe2", 600), ...px("#23304a", 400)]);
    const call = async (input: unknown) => (await app.call("auditReverseStyle",input)).data as Awaited<ReturnType<typeof styleReverseActions.auditReverseStyle.handler>>;
    const same = await call({reference_palette,actual_palette});
    expect(same).toMatchObject({scope:"palette",palette_pass:true,pass:false,mean_delta_e:0,max_delta_e:0,coverage_drift:0});
    expect(same.gaps).toEqual([]);
    expect(same.review_checks).toEqual([
      expect.objectContaining({check:"颜色校准 · 仅色板 ΔE",result:"pass"}),
    ]);
    const drifted = await call({reference_palette,actual_palette:measurePalette([...px("#ffffff",600),...px("#ec4899",400)])});
    expect(drifted).toMatchObject({scope:"palette",palette_pass:false,pass:false});
    expect(drifted.gaps.some(g=>g.kind==="color")).toBe(true);
    // 只有零覆盖率不能绕过色差/覆盖判定。
    const fake = await call({reference_palette:[{hex:"#f5efe2",coverage:0,role:"background"}],actual_palette:[{hex:"#f5efe2",coverage:0,role:"background"}]});
    expect(fake.palette_pass).toBe(false);
    expect(fake.gaps.some(g=>g.detail.includes("覆盖率合计"))).toBe(true);
    expect((await call({dna,actual_palette:dna.tokens.palette}))).toMatchObject({scope:"full",palette_pass:true,pass:true});
    expect((await call({dna:{...dna,tokens:{...dna.tokens,palette_measured:false}},actual_palette:dna.tokens.palette}))).toMatchObject({scope:"full",pass:false});
    // 不能把不完整 DNA 静默降级为轻量审计，也不能同时交两份参考。
    await expect(call({dna:{tokens:{palette:reference_palette}},actual_palette})).rejects.toThrow("dna.tokens.typography");
    await expect(call({dna,reference_palette,actual_palette})).rejects.toThrow("dna 与 reference_palette 必须且只能填写一个");
    await expect(call({actual_palette})).rejects.toThrow("dna 与 reference_palette 必须且只能填写一个");
    await expect(call({reference_palette:[{hex:"#abc",coverage:1,role:"background"}],actual_palette})).rejects.toThrow("reference_palette");
  } finally {
    app.reader.raw.close();app.raw.close();
  }
});
