import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { resolveTextAssistSkills, type TextAssistCatalogEntry } from "../runtime/text-assist-skills";

const root = resolve(import.meta.dir, "..");
const slug = "rewrite-video-draft";

test("初稿情绪 Skill 在旧数据上登记一次，只在选用后加载仓库正文", async () => {
  const dir = testDir("draft-skill");
  writeFileSync(resolve(dir, "initialized.json"), "{}");
  const oldSkillRoot = resolve(dir, "user-skills");
  mkdirSync(resolve(oldSkillRoot, slug), { recursive: true });
  writeFileSync(resolve(oldSkillRoot, slug, "SKILL.md"), "试跑旧版文案技能");
  let app = await createApplication(root, dir);
  const close = () => { app.reader.raw.close(); app.raw.close(); };
  const lookup = async () => ((await app.call("listCapabilities", { query: slug })).data as {
    capabilities: (TextAssistCatalogEntry & { id: number; status: string })[];
  }).capabilities;
  try {
    const catalog = await lookup();
    expect(catalog).toHaveLength(1);
    expect(catalog[0]).toMatchObject({ slug, kind: "skill", status: "registered-manual" });
    expect(await resolveTextAssistSkills([], catalog, oldSkillRoot, root)).toEqual([]);
    const [skill] = (await resolveTextAssistSkills([slug], catalog, oldSkillRoot, root))!;
    expect(skill).toMatchObject({ slug, source: "installed" });
    expect(skill!.guidance).toContain("观众感受变化");
    expect(skill!.guidance).toContain("选了「诊断」不返回改稿");
    expect(skill!.guidance).not.toContain("试跑旧版");
    const id = catalog[0]!.id;
    await app.call("upsertCapability", { ...catalog[0], id, name: "我自订的文案 Skill" });
    const marker = resolve(dir, "capability-rewrite-video-draft-v1.json");
    close();
    rmSync(marker);
    app = await createApplication(root, dir);
    expect(await lookup()).toMatchObject([{ id, name: "我自订的文案 Skill" }]);
    await app.call("deleteCapability", { id });
    close();
    app = await createApplication(root, dir);
    expect(await lookup()).toEqual([]);
    expect(await resolveTextAssistSkills([slug], [], oldSkillRoot, root)).toBeNull();
  } finally {
    // The development runner removes this fixture after Bun exits and releases Windows file handles.
    close();
  }
});

test("科普文稿按需加载完整正文，可选为初稿技能且不自动设为默认", async () => {
  const dir = testDir("science-draft");
  const science = "write-science-narration";
  const app = await createApplication(root, dir);
  try {
    const { capabilities } = (await app.call("listCapabilities", {})).data as { capabilities: TextAssistCatalogEntry[] };
    expect(capabilities.filter(item => item.slug === science)).toMatchObject([{ name: "科普视频文稿", kind: "skill" }]);
    const preferences = async () => (await app.call("getPreferences", {})).data;
    expect(await preferences()).toMatchObject({ preferences: { default_rewrite_skill: null } });
    await app.call("updatePreferences", { patch: { default_rewrite_skill: science } });
    expect(await preferences()).toMatchObject({ preferences: { default_rewrite_skill: science } });
    const skills = await resolveTextAssistSkills([science], capabilities, resolve(dir, "user-skills"), root);
    const guidance = readFileSync(resolve(root, ".agents/skills", science, "SKILL.md"), "utf8").trim();
    expect(guidance).toContain("只要诊断就不返回改稿");
    expect(skills).toMatchObject([{ slug: science, source: "installed", guidance }]);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});
