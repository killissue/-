import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { favoriteFirst } from "../shared/library-ranking.mjs";

const root = resolve(import.meta.dir, "..");
test("favorite ranking keeps usage order and stable ties within both groups", () => {
  const records = [
    { id: "a", count: 10 }, { id: "b", count: 1 }, { id: "c", count: 2 },
    { id: "d", count: 3 }, { id: "e", count: 2 },
  ];
  const favorite = new Set(["b", "c", "e"]);
  expect(favoriteFirst(records, item => favorite.has(item.id), (a, b) => b.count - a.count).map(item => item.id))
    .toEqual(["c", "e", "b", "a", "d"]);
  expect(records.map(item => item.id)).toEqual(["a", "b", "c", "d", "e"]);
});

test("library favorites persist, follow capability edits and do not count as usage or choices", async () => {
  const lib = testDir("favorite-library");
  const dir = testDir("favorite-data");
  mkdirSync(resolve(lib, "guides/design-assets"), { recursive: true });
  writeFileSync(resolve(lib, "guides/design-assets/catalog.json"), JSON.stringify({ resources: [{ id: "cap-look", title: "设计示例" }] }));
  const start = () => createApplication(root, dir, false, { libraryDir: lib });
  let app = await start();
  try {
    const call = async (name: string, args: unknown = {}) => (await app.call(name, args)).data;
    const favorites = () => call("getLibraryFavorites");
    const set = (kind: string, id: string | number, favorite = true) => call("setLibraryFavorite", { kind, id, favorite });
    expect(await favorites()).toEqual({ resource_ids: [], capability_ids: [], picker_stats: {guide:{},palette:{}} });
    const base = { status: "registered-manual", description: "", version: "1", repo_url: "", license: "", attribution: "", interfaces: [], inputs: "", outputs: "", checks: [], triggers: [], notes: "" };
    const common = await call("upsertCapability", { ...base, slug: "common", name: "常用", kind: "skill", triggers: ["匹配"] }) as { id: number };
    const skill = await call("upsertCapability", { ...base, slug: "preferred", name: "收藏 Skill", kind: "skill-pack" }) as { id: number };
    const project = await call("createProject", { name: "收藏测试", goal: "测试", script: "" }) as { id: number };
    const run = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id }) as { id: number };
    await call("planRunSteps", { run_id: run.id, steps: [{ key: "check", title: "匹配能力" }] });
    await expect(set("resource", "not-in-catalog")).rejects.toThrow("不存在");
    await expect(set("capability", 999999)).rejects.toThrow("已移除");
    await Promise.all([set("resource", "cap-look"), set("capability", skill.id), set("resource", "cap-look")]);
    expect(await favorites()).toEqual({ resource_ids: ["cap-look"], capability_ids: [skill.id], picker_stats: {guide:{},palette:{}} });

    await call("upsertCapability", { ...base, id: skill.id, slug: "preferred-renamed", name: "收藏 Skill", kind: "skill-pack" });
    const catalogue = async (query = "") => (await call("listCapabilities", { query }) as { capabilities: { id: number }[] }).capabilities.map(row => row.id);
    expect((await catalogue()).slice(0, 2)).toEqual([skill.id, common.id]);
    expect(await catalogue("常用")).toEqual([common.id]);
    const { options } = await call("getRunStepCapabilities", { run_id: run.id, key: "check" }) as {
      options: { slug: string; chosen: boolean; used: boolean; matched: string[] }[];
    };
    expect(options[0]).toMatchObject({ slug: "preferred-renamed", chosen: false, used: false, matched: [] });
    expect(await call("getDesignResourceUsage")).toEqual({ counts: {} });
    expect(await call("getCapabilityUsage")).toMatchObject({ rows: expect.arrayContaining([{ slug: "preferred-renamed", finished: 0, successful: 0, failed: 0, goals: 0 }]) });

    await call("resetPreferences");
    app.reader.raw.close();
    app.raw.close();
    app = await start();
    expect(await favorites()).toEqual({ resource_ids: ["cap-look"], capability_ids: [skill.id], picker_stats: {guide:{},palette:{}} });
    expect(await set("resource", "cap-look", false)).toEqual({ resource_ids: [], capability_ids: [skill.id], picker_stats: {guide:{},palette:{}} });
    expect(await set("capability", skill.id, false)).toEqual({ resource_ids: [], capability_ids: [], picker_stats: {guide:{},palette:{}} });
    expect((await catalogue()).slice(0, 2)).toEqual([common.id, skill.id]);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});
