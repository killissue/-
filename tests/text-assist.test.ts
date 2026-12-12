import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateFirstDraft, reviewText, reviewTextLocally } from "../server/src/text-assist";
import { resolveTextAssistSkills } from "../runtime/text-assist-skills";
import { textAssistLimits, textAssistRequestSchema, textAssistSkillOrder, withRewriteSkill, type TextAssistRequest } from "../shared/text-assist";
import type { TextNote } from "../shared/text-review";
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

test("整稿、段落和更窄选段依次取用，其他段落与重复技能不混入", () => {
  const script = "第一段。\n\n第二段先看现在，最后看过去。";
  const paragraph = script.indexOf("第二段");
  const start = script.indexOf("现在");
  const note = (id: number, slug: string, left: number, right: number): TextNote => {
    const anchor = { version_id: 7, version_no: 1, start: left, end: right, quote: script.slice(left, right), before: "", after: "" };
    return { id, revision: 1, text: "", author: "测试", at: new Date(0).toISOString(), resolved: false, replies: [],
      original: anchor, anchor, location: { status: "anchored", start: left, end: right },
      references: { skills: [{ slug, name: slug }], design_resources: [] } };
  };
  const scope = textAssistSkillOrder(script, 7, { start, end: start + 2 }, ["default"], [
    note(1, "local", start, start + 2), note(2, "wrong", 0, paragraph - 2), note(3, "paragraph", paragraph, script.length),
    note(4, "whole", 0, script.length), note(5, "default", start, start + 2),
  ]);
  expect(scope).toEqual({ manuscript: ["default", "whole"], excerpt: ["paragraph", "local"] });
});

test("先完成整稿约束，再请求选段改写，整稿失败时跳过在线局部处理", async () => {
  const input = { ...request, manuscript: request.before + request.selected + request.after, skill_slugs: ["whole"], selection_skill_slugs: ["local"] };
  const skills = ["whole", "local"].map(slug => ({ slug, name: slug, source: "registry" as const, guidance: slug, description: "", checks: [] }));
  const prompts: string[] = [];
  const result = await reviewText(input, new AbortController().signal, skills, async (prompt, schema) => {
    prompts.push(prompt);
    return { result: schema.parse(prompts.length === 1 ? { constraints: ["保留叙事先后"] } : { findings: [], rewrite: "铁门横在她面前。", changes: [] }) };
  });
  expect(prompts).toHaveLength(2);
  expect(prompts[0]).toContain("整稿处理阶段");
  expect(prompts[0]).not.toContain('"slug":"local"');
  expect(prompts[1]).toContain("保留叙事先后");
  expect(prompts[1]).toContain('"local_skills":[{"slug":"local"');
  expect(result.rewrite).toBe("铁门横在她面前。");
  let attempts = 0;
  const fallback = await reviewText(input, new AbortController().signal, skills, async () => { attempts++; return {}; });
  expect(attempts).toBe(1);
  expect(fallback.source).toBe("local");
});

test("文稿 Skill 只从已登记类型引用，本机指南与登记说明来源可区分", async () => {
  const root = testDir("text-assist-skills");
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

test("the rewrite default adds only a scoped Skill and never duplicates manual or attached Skills", () => {
  const explicit = { manuscript:["structure"], excerpt:["voice"] };
  expect(withRewriteSkill(explicit, "hook")).toEqual({ manuscript:["structure"], excerpt:["hook","voice"] });
  expect(withRewriteSkill(explicit, "structure")).toBe(explicit);
  expect(withRewriteSkill(explicit, "voice")).toBe(explicit);
  expect(withRewriteSkill(explicit, undefined)).toBe(explicit);
  expect(withRewriteSkill({manuscript:[],excerpt:[]}, "hook")).toEqual({manuscript:[],excerpt:["hook"]});
});

test("v1 generation uses the configured guidance in the first model call and never fabricates a local fallback", async () => {
  const brief = { title:"第一场雪", goal:"写一条短片旁白。", style:"storytelling" as const };
  const skill = { slug:"draft-method", name:"初稿方法", source:"registry" as const, description:"先写具体动作",
    guidance:"提示：开头安排一个可以观察的动作。", checks:[] };
  const prompts: string[] = [];
  const output = await generateFirstDraft(brief, new AbortController().signal, skill, async (prompt, schema) => {
    prompts.push(prompt);
    return { result: schema.parse({ script:"她拉开窗帘，看见地上的第一层雪。" }) };
  });
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain("当前没有原文");
  expect(prompts[0]).toContain(skill.guidance);
  expect(output).toEqual({ script:"她拉开窗帘，看见地上的第一层雪。",
    skill_reference:{ slug:skill.slug, name:skill.name, source:skill.source } });
  const skipped = await generateFirstDraft(brief, new AbortController().signal, undefined, async (prompt, schema) => {
    expect(prompt).not.toContain("writing_skill");
    return { result: schema.parse({ script:"雪从天光里落下。" }) };
  });
  expect(skipped.skill_reference).toBeUndefined();
  const offline = await generateFirstDraft(brief, new AbortController().signal, skill, async () => ({ notice: "模型不可用" }));
  expect(offline).toEqual({ script:null, notice:"模型不可用" });
});
