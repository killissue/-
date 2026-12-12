import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { resolveTextAssistSkills } from "../runtime/text-assist-skills";
import { parseDirectorArgs } from "../scripts/director-args.mjs";

const root = resolve(import.meta.dir, "..");
const blank = { style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] };
const frontmatter = "---\nname: scoped-skill\ndescription: Test the paced disclosure.\n---\nOnly change timing.\n";
const focusSecret = "只用于另一个镜头的设计细节";
type AnyRecord = Record<string, any>;
async function demo() {
  const workspace = testDir("focus-release");
  const working = resolve(workspace, "library");
  const put = (name: string, body: unknown) => {
    const file = resolve(working, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body));
  };
  put("design-systems/registry.json", { schema: "director-design-system-index/v1", systems: [] });
  put("design-systems/core/system.json", { schema: "director-design-system/v1", id: "core", name: "核心", origin: "core", version: "1.0.0", source: {} });
  mkdirSync(resolve(working, "试跑证据"), { recursive: true });
  copyFileSync(resolve(root, "tests/fixtures/review-sample.webm"), resolve(working, "试跑证据/original.webm"));
  copyFileSync(resolve(root, "tests/fixtures/review-sample.webm"), resolve(working, "试跑证据/alias.webm"));
  if (process.env.DIRECTOR_SKILL_RETEST_FIXTURE) copyFileSync(process.env.DIRECTOR_SKILL_RETEST_FIXTURE, resolve(working, "试跑证据/second.webm"));
  else put("试跑证据/second.webm", "distinct fixture bytes"); // file identity gate, no renderer dependency
  const app = await createApplication(root, resolve(working, "data"), false, { libraryDir: working });
  const call = async (action: string, args: unknown) => (await app.call(action, args)).data as AnyRecord;
  const project = (await call("createProject", { name: "验证", goal: "不注入大段上下文", script: "非当前镜头的完整剧本" })).id;
  await call("upsertScene", { ...blank, project_id: project, slug: "intro", title: "原镜头", dur_frames: 90, intent: "保留画幅", keep: "画幅" });
  await call("upsertScene", { ...blank, project_id: project, slug: "other", title: "新镜头", dur_frames: 60, intent: focusSecret });
  const register = (slug: string) => call("upsertCapability", { slug, name: slug, kind: "skill", version: "1.0.0", description: "不自动注入",
    interfaces: [], repo_url: "", license: "", attribution: "", inputs: "", outputs: "", checks: [], triggers: [], status: "registered-manual", notes: "" });
  await register("scoped-skill");
  await register("noise-skill");
  async function makeRun(scene: string, file: string, use = false, approve = true) {
    const run = (await call("createRun", { project_id: project })).id;
    await call("claimRun", { id: run, claimed_by: "fixture" }); await call("startRun", { id: run });
    if (use) {
      await call("planRunSteps", { run_id: run, steps: [{ key: "test", title: "复测候选 Skill" }] });
      await call("updateRunStep", { run_id: run, key: "test", status: "running", note: "测试镜头" });
      await call("updateRunStep", { run_id: run, key: "test", status: "completed", note: "跑过候选",
        usage: [{ slug: "scoped-skill", kind: "skill" }] });
    }
    const batch = (await call("addRunBatch", { run_id: run, covers: [scene], outputs: [{ label: file, ref: "viz3d-run/" + file }] })).batch_id;
    if (approve) await call("acceptRunBatch", { run_id: run, batch_id: batch });
    return { run_id: run, batch_id: batch };
  }
  return { app, call, project, makeRun, put, workspace };
}

test("focused handoff reads one anchored annotation and only its explicit Skill, source and scene", async () => {
  const { app, call, project, makeRun } = await demo();
  try {
    const a = await makeRun("intro", "original.webm", false, false);
    const annotation = (await call("createAnnotation", { run_id: a.run_id, project_id: project, batch_id: a.batch_id,
      output_label: "original.webm", address: "intro", kind: "change", text: "只提前文字", skill_id: "scoped-skill",
      anchor: { frame: 45, x: .3, y: .4, output_ref: "viz3d-run/original.webm", media_time: 1.5 } })).id;
    await call("addRunBatch", { run_id: a.run_id, covers: ["other"], outputs: [{ label: "后来的", ref: "viz3d-run/second.webm" }] });
    const focus = await call("getRunFocus", { run_id: a.run_id, annotation_id: annotation });
    expect(focus.scene).toMatchObject({ id: "intro", first_frame: 0, end_frame: 90, fps: 30, constraints: ["保留：画幅"] });
    expect(focus.source).toMatchObject({ batch_id: a.batch_id, status: "ready", output: { ref: "viz3d-run/original.webm" } });
    expect(focus.skill.slug).toBe("scoped-skill");
    expect(focus.annotation).toMatchObject({ id: annotation, req_version: 1, text: "只提前文字" });
    expect(JSON.stringify(focus)).not.toContain(focusSecret);
    expect(JSON.stringify(focus)).not.toContain("noise-skill");
    expect(JSON.stringify(focus)).not.toContain("非当前镜头的完整剧本");
    const other = await call("getRunFocus", { run_id: a.run_id, scene_id: "other" });
    expect(other.scene.first_frame).toBe(90);
    expect(other.skill).toBeNull();
    const requested = await call("getRunFocus", { run_id: a.run_id, scene_id: "other", skill_slug: "missing-skill" });
    expect(requested.missing).toContain("指定 Skill 未登记或不是 Skill");
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("candidate Skill is not distributable until accepted on a different source and scene using the exact tested version", async () => {
  const { app, call, project, makeRun, put, workspace } = await demo();
  try {
    const original = await makeRun("intro", "original.webm");
    const proposed = await call("proposeCapability", { run_id: original.run_id, system_id: "core",
      unit: { id: "skills/scoped-skill", kind: "skill", name: "交接测试", version: "1.0.0", description: "复用镜头超前披露的节奏",
        source: { origin: "测试", license: "自制" }, triggers: ["保留画幅"], io: { input: "SKILL.md" } },
      files: [{ path: "SKILL.md", data_base64: Buffer.from(frontmatter).toString("base64") }],
      purpose: "逐步披露", applies_when: ["镜头交接"], evidence: { batch_ids: [original.batch_id] } });
    const resolveProposal = { id: proposed.id, expected_updated_at: proposed.updated_at, decision: "accept", note: "记录" };
    await expect(call("resolveCapabilityProposal", { ...resolveProposal, promote_verified: true })).rejects.toThrow("先入库为候选");
    const candidate = (await call("resolveCapabilityProposal", resolveProposal)).unit;
    const ref = { system_id: "core", id: candidate.id, expected_hash: candidate.content_hash };
    const benefits = [{ dimension: "quality", comparison: "换一个镜头复测后仍能保留画幅和交接的节奏。" }];
    await expect(call("promoteReusableUnit", { ...ref, benefits })).rejects.toThrow("生产就绪");
    await expect(call("exportVerifiedSkill", ref)).rejects.toThrow("不可分发");
    await expect(call("setUnitStatus", { ...ref, status: "verified", reason: "复测", evidence: [original] })).rejects.toThrow("独立复测");
    const withoutPin = await call("previewDesignStack", { project_id: project, stack: { include_core: true } });
    expect(withoutPin.selected_units).toEqual([]);
    await call("setProjectDesignStack", { project_id: project, expected_version: 0,
      stack: { include_core: true, entries: [], pins: { units: { "skills/scoped-skill": "core" } } } });
    const reuse = await makeRun("other", "alias.webm", true);
    const pinned = JSON.parse((await call("listRuns", { run_id: reuse.run_id })).runs[0].task_pack_json);
    expect(pinned.designStack.selected_units).toEqual([expect.objectContaining({ id: "skills/scoped-skill", matched_by: ["手动钉选"] })]);
    const sameScene = await makeRun("intro", "second.webm", true);
    const notUsed = await makeRun("other", "second.webm", false);
    for (const attempt of [reuse, sameScene, notUsed]) {
      await expect(call("setUnitStatus", { ...ref, status: "verified", reason: "复测", evidence: [original, attempt] })).rejects.toThrow("另一");
    }
    const retest = await makeRun("other", "second.webm", true);
    const ready = { applies_when: ["镜头交接"], dependencies: [], reproduce: "在新镜头套用手稿的要求", acceptance: ["只调整节奏"], rollback: "取消挂载" };
    const verified = await call("setUnitStatus", { ...ref, status: "verified", reason: "两个镜头经核对", evidence: [original, retest], production_ready: ready });
    const promote = { ...ref, expected_hash: verified.content_hash, benefits };
    const added = await call("promoteReusableUnit", promote);
    expect(await call("promoteReusableUnit", promote)).toEqual(added);
    const catalog = (await call("listCapabilities", {})).capabilities;
    expect(catalog.filter((item: AnyRecord) => item.slug === added.slug)).toEqual([expect.objectContaining({ kind: "builtin-skill", notes: expect.stringContaining("质量提升") })]);
    expect(await resolveTextAssistSkills([added.slug], catalog, resolve(workspace, "installed"), workspace))
      .toMatchObject([{ source: "builtin", guidance: expect.stringContaining("Only change timing.") }]);
    const archive = await call("exportVerifiedSkill", { ...ref, expected_hash: verified.content_hash });
    expect(archive.filename).toBe("scoped-skill-1.0.0.tar.gz");
    const files = await new Bun.Archive(Buffer.from(archive.archive_base64, "base64")).files();
    expect([...files.keys()]).toEqual(["scoped-skill/SKILL.md"]);
    expect(await files.get("scoped-skill/SKILL.md")?.text()).toBe(frontmatter);
    put("design-systems/core/units/skills/scoped-skill/SKILL.md", frontmatter + "Unchecked changes.\n");
    expect(await resolveTextAssistSkills([added.slug], catalog, resolve(workspace, "installed"), workspace)).toBeNull();
    await expect(call("exportVerifiedSkill", { ...ref, expected_hash: verified.content_hash })).rejects.toThrow("已变更");
    const latest = await call("getUnitManifest", { system_id: "core", id: candidate.id });
    await expect(call("exportVerifiedSkill", { ...ref, expected_hash: latest.content_hash })).rejects.toThrow("内容已改变");
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("the compact CLI accepts one anchor and one explicit Skill, never a mixed scope", () => {
  expect(parseDirectorArgs(["context","--run","2","--annotation","4","--skill","scoped-skill"]))
    .toMatchObject({ runId: 2, annotationId: 4, skillSlug: "scoped-skill" });
  expect(() => parseDirectorArgs(["context","--run","2","--scene","intro","--annotation","4"])).toThrow();
  expect(() => parseDirectorArgs(["context","--run","2","--full","--skill","scoped-skill"])).toThrow();
});
