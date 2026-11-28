import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { reviewTextLocally } from "../server/src/text-assist";
import { resolveTextAssistSkills } from "../runtime/text-assist-skills";
import { textAssistLimits, textAssistRequestSchema, type TextAssistRequest } from "../shared/text-assist";
import { appendCreativeNote, creativeContext, creativeContextSchema, localCreativeOptions } from "../shared/creative-suggestions";

const request: TextAssistRequest = {
  mode: "rewrite", selected: "我们可以看到，铁门挡住了她的去路。\n她突然感到害怕。",
  before: "她跑出楼梯间。", after: "这时，窗外传来敲门声。", style: "storytelling",
};

test("本地规则依据选段给出诊断，改写只去掉有把握的铺垫", () => {
  const result = reviewTextLocally(request);
  expect(result).toMatchObject({ source: "local", rewrite: "铁门挡住了她的去路。\n她突然感到害怕。" });
  expect(result.findings.map(item => item.quote)).toContain("突然感到");
  expect(result.findings.at(-1)?.suggestion).toContain("下一步动作");
  expect(result.changes).toHaveLength(1);
  expect(reviewTextLocally({ ...request, mode: "diagnose" })).toMatchObject({ rewrite: null, changes: [] });
});

test("候选稿保留引语及事实，无安全修改时只提供诊断", () => {
  const result = reviewTextLocally({ ...request, selected: '她说：“我们可以看到，门没有打开。”' });
  expect(result.rewrite).toBeNull();
  expect(result.changes).toEqual([]);
  expect(result.findings).toHaveLength(1);
});

test("文稿处理拒绝空选段和过长的选段或上下文", () => {
  expect(textAssistRequestSchema.safeParse(request).success).toBe(true);
  expect(textAssistRequestSchema.safeParse({ ...request, selected: "  \n " }).success).toBe(false);
  expect(textAssistRequestSchema.safeParse({ ...request, selected: "稿".repeat(textAssistLimits.selection + 1) }).success).toBe(false);
  expect(textAssistRequestSchema.safeParse({ ...request, after: "稿".repeat(textAssistLimits.context + 1) }).success).toBe(false);
  expect(textAssistRequestSchema.safeParse({ ...request, skill_slugs: ["one", "one"] }).success).toBe(false);
  expect(textAssistRequestSchema.safeParse({ ...request, skill_slugs: Array.from({ length: textAssistLimits.skills + 1 }, (_, n) => `${n}`) }).success).toBe(false);
});

test("文稿 Skill 只从已登记类型引用，本机指南与登记说明来源可区分", async () => {
  const root = mkdtempSync(resolve(import.meta.dir, "../work/text-assist-skills-"));
  const skills = resolve(root, "skills");
  const local = resolve(skills, "oral-style");
  mkdirSync(local, { recursive: true });
  writeFileSync(resolve(local, "SKILL.md"), "先用一个可观察的动作开场。");
  writeFileSync(resolve(root, "SKILL.md"), "此文件位于 Skill 根目录以外。");
  const base = { name: "检查语气", description: "口播写作", checks: ["检查句子能否读顺"], interfaces: [{ face: "skill", note: "断句建议" }] };
  const catalog = [{ ...base, slug: "oral-style", kind: "SKILL" }, { ...base, slug: "voice-pack", kind: "skill-pack" },
    { ...base, slug: "renderer", kind: "cli" }, { ...base, slug: "..", kind: "skill" }];
  expect(await resolveTextAssistSkills(["voice-pack", "oral-style"], catalog, skills)).toMatchObject([
    { slug: "voice-pack", source: "registry", guidance: "断句建议" },
    { slug: "oral-style", source: "installed", guidance: "先用一个可观察的动作开场。" },
  ]);
  expect(await resolveTextAssistSkills(["renderer"], catalog, skills)).toBeNull();
  expect(await resolveTextAssistSkills(["missing"], catalog, skills)).toBeNull();
  expect(await resolveTextAssistSkills([".."], catalog, skills)).toMatchObject([{ source: "registry", guidance: "断句建议" }]);
});

test("创作建议随选段、设计段落和审片时刻变化，采纳时保留已有草稿", () => {
  expect(localCreativeOptions(creativeContext("text", "文稿", "铁门挡住了去路。第二句。"))[0]?.text).toContain("「铁门挡住了去路」");
  expect(localCreativeOptions(creativeContext("design", "铁门前", "她停住了"))[0]?.text).toContain("「铁门前」");
  expect(localCreativeOptions(creativeContext("review", "样片 · 00:01:24", "按时间定位"))[1]?.text).toContain("00:01:24");
  expect(appendCreativeNote("已有要求", "新建议")).toBe("已有要求\n\n新建议");
  expect(appendCreativeNote("已有要求\n\n新建议", "新建议")).toBe("已有要求\n\n新建议");
  expect(creativeContextSchema.safeParse(creativeContext("design", "场景甲", "稿".repeat(2000))).success).toBe(true);
  expect(creativeContextSchema.safeParse({ kind: "design", title: "场景", context: "稿".repeat(2000) }).success).toBe(false);
});
