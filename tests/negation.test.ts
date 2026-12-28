import { describe, expect, test } from "bun:test";
import { extractNegatedTerms, stripNegated } from "../server/src/actions/lib/negation";

describe("negation filter", () => {
  test("strips Chinese negation phrases including 不出现/零/不含/避免", () => {
    const out = stripNegated("12秒液态流动纯动效，不出现文字，零旁白，避免木偶感");
    expect(out).toContain("液态流动纯动效");
    expect(out).not.toContain("文字");
    expect(out).not.toContain("旁白");
    expect(out).not.toContain("木偶感");
  });

  test("preserves positive clauses after adversative markers", () => {
    const out1 = stripNegated("不要文字，但保留字幕");
    expect(out1).not.toContain("文字");
    expect(out1).toContain("保留字幕");

    const out2 = stripNegated("不要旁白但使用音效");
    expect(out2).not.toContain("旁白");
    expect(out2).toContain("使用音效");

    const out3 = stripNegated("no narration, but keep upbeat music");
    expect(out3.toLowerCase()).not.toContain("narration");
    expect(out3.toLowerCase()).toContain("upbeat music");
  });

  test("protects non-negation Chinese compounds like 无缝/无论/无限/不断", () => {
    const out = stripNegated("无缝衔接的无限循环液态背景，不断变化，无论何种分辨率都清晰");
    expect(out).toContain("无缝");
    expect(out).toContain("无限");
    expect(out).toContain("不断");
    expect(out).toContain("无论");
  });

  test("strips English negation phrases", () => {
    const out = stripNegated("Fluid WebGL shader animation without text or subtitles, no voiceover, avoid 3d");
    expect(out).toContain("Fluid WebGL shader animation");
    expect(out.toLowerCase()).not.toContain("text");
    expect(out.toLowerCase()).not.toContain("subtitles");
    expect(out.toLowerCase()).not.toContain("voiceover");
    expect(out.toLowerCase()).not.toContain("3d");
  });

  test("extracts negated terms cleanly for keyword demotion", () => {
    const negated = extractNegatedTerms("辛普森卡通短片，不出现文字，不要3D建模");
    const joined = negated.join(" ");
    expect(joined).toContain("文字");
    expect(joined).toContain("3D建模");
    expect(joined).not.toContain("辛普森");
  });
});
