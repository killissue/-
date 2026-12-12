import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { removeTestDirectory } from "./fixtures/remove-test-directory";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root = resolve(import.meta.dir, "..");
async function fresh() {
  mkdirSync(resolve(root, "work"), { recursive: true });
  const dir = testDir("picker-ranking");
  const app = await createApplication(root, dir, false);
  return { call: async <T = any>(name: string, args: Record<string, unknown> = {}) => (await app.call(name, args)).data as T,
    close: async () => { app.reader.raw.close(); app.raw.close(); await removeTestDirectory(dir); } };
}
test("scene guide changes validate ownership, preserve other guides, and count only new attachments", async () => {
  const app = await fresh();
  try {
    const { id: project_id } = await app.call("createProject", { name: "挂载测试", goal: "", script: "" });
    const { id: foreign } = await app.call("createProject", { name: "其它项目", goal: "", script: "" });
    const [first, second] = (await app.call("listGuides", { query: "" })).guides as { id: string }[];
    if (!first || !second) throw new Error("missing guide fixtures");
    const { id: scene_id } = await app.call("upsertScene", { project_id, title: "保留的标题", slug: "intro", intent: "已保存的构图",
      dur_frames: 60, style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] });
    const attach = (guide_id: string, project = project_id) => app.call("attachSceneGuide", { scene_id, project_id: project, guide_id });
    await expect(attach(first.id, foreign)).rejects.toThrow("不属于当前项目");
    await expect(attach("absent/guide")).rejects.toThrow("不在目录");
    await Promise.all([attach(first.id), attach(second.id), attach(first.id)]);
    const [scene] = (await app.call("listScenes", { project_id })).scenes;
    expect(scene.intent).toBe("已保存的构图");
    expect(scene.guides.map((guide: { id: string }) => guide.id).sort()).toEqual([first.id, second.id].sort());
    const stats = (await app.call("getLibraryFavorites")).picker_stats.guide;
    expect(stats[first.id].uses).toBe(1);
    expect(stats[second.id].uses).toBe(1);
    const detach = (project = project_id) => app.call("detachSceneGuide", { scene_id, project_id: project, guide_id: first.id });
    await expect(detach(foreign)).rejects.toThrow("不属于当前项目");
    await Promise.all([detach(), detach()]);
    const [updated] = (await app.call("listScenes", { project_id })).scenes;
    expect(updated.intent).toBe(scene.intent);
    expect(updated.guides.map((guide: { id: string }) => guide.id)).toEqual([second.id]);
    expect((await app.call("getLibraryFavorites")).picker_stats.guide).toEqual(stats);
  } finally { await app.close(); }
});

test("guide ranking preserves filtering; saved scene and text uses count exactly once; backups retain stars and counts", async () => {
  const a = await fresh(), b = await fresh();
  try {
    const { id: project_id } = await a.call("createProject", { name: "Guide fixture", goal: "", script: "晶体生长。测试选段。" });
    const stats = async () => (await a.call("getLibraryFavorites")).picker_stats.guide;
    const list = async (query = "") => (await a.call("listGuides", { query })).guides as { id: string }[];
    const [first, second, third] = (await list()).slice(0, 3).map(g => g.id);
    if (!first || !second || !third) throw new Error("missing guide fixtures");
    const star = (item: string, favorite: boolean) => a.call("setLibraryFavorite", { kind: "guide", id: item, favorite });
    await star(third, true);
    expect((await list())[0]?.id).toBe(third);
    expect((await list("zzxxnomatcheszz"))).toBeEmpty();
    expect((await stats())[third]).toEqual({ favorite: true, uses: 0 });
    await expect(star("missing/guide", true)).rejects.toThrow("不存在");
    const base = { project_id, title: "场景", slug: "scene-1", intent: "测试", dur_frames: 30, style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] };
    const { id: scene } = await a.call("upsertScene", { ...base, guide_ids: [second, second] });
    await a.call("upsertScene", { ...base, id: scene, guide_ids: [second] });
    expect((await stats())[second]?.uses).toBe(1);
    expect((await list()).slice(0, 2).map(g => g.id)).toEqual([third, second]);
    const version = (await a.call("getProject", { id: project_id })).versions[0];
    const ref = (guides: string[]) => ({ guide_ids: guides, skill_slugs: [], design_resource_ids: [] });
    const range = { version_id: version.id, start: 0, end: 4 };
    const { id: note_id } = await a.call("createTextReviewNote", { project_id, range, references: ref([second]) });
    const update = (expected_revision: number, guides: string[]) => a.call("updateTextReviewNote", {
      project_id, note_id, expected_revision, operation: { kind: "set_references", references: ref(guides) },
    });
    await update(1, [second, first]);
    await update(2, [first]);
    await expect(update(2, [third])).rejects.toThrow("已有新版");
    expect((await stats())[second]?.uses).toBe(2);
    expect((await stats())[first]?.uses).toBe(1);
    expect((await stats())[third]?.uses).toBe(0);
    await a.call("saveVersion", { project_id, script: "光从哪里来。", change_reason: "测试", expected_version_id: version.id,
      selection_references: { start: 0, end: 4, references: ref([second]) } });
    expect((await stats())[second]?.uses).toBe(3);
    await star(second, true);
    expect((await list()).slice(0, 2).map(g => g.id)).toEqual([second, third]);
    const text = "animation css performance";
    const before = (await a.call("recommendGuides", { text, exclude_ids: [], scope: "web" })).recommendations;
    expect(before.length).toBeGreaterThan(0);
    const guide = before.at(-1).id;
    await star(guide, true);
    const recs = (await a.call("recommendGuides", { text, exclude_ids: [], scope: "web" })).recommendations;
    expect(recs.findIndex((g: { id: string }) => g.id === guide)).toBeLessThan(before.length - 1);
    expect((await a.call("recommendGuides", { text, exclude_ids: [guide], scope: "web" })).recommendations.some((g: { id: string }) => g.id === guide)).toBe(false);
    const { json } = await a.call("exportAll", { include_logs: false });
    await b.call("importAll", { json });
    expect((await b.call("getLibraryFavorites")).picker_stats.guide).toEqual(await stats());
  } finally { await Promise.all([a.close(), b.close()]); }
});

test("palette selection counts only changes and keeps favorites scoped to the project", async () => {
  const a = await fresh(), copy = await fresh();
  try {
    const { id: p } = await a.call("createProject", { name: "Palette fixture", goal: "", script: "" });
    const { id: q } = await a.call("createProject", { name: "Other", goal: "", script: "" });
    const palette = async (project_id: number, name: string) =>
      (await a.call("importColorScheme", { project_id, scheme: { version: 1, name, colors: { fg: "#010203" } } })).id;
    const x = await palette(p, "清晨"), y = await palette(p, "夜幕"), z = await palette(p, "黄昏"), foreign = await palette(q, "外部");
    const list = async () => (await a.call("listColorSchemes", { project_id: p })).schemes.map((s: { id: number }) => s.id);
    const star = (id: number, favorite: boolean) => a.call("setLibraryFavorite", { kind: "palette", id, project_id: p, favorite });
    const use = (id: number | null) => a.call("selectColorScheme", { project_id: p, id });
    const stats = async () => (await a.call("getLibraryFavorites")).picker_stats.palette;
    expect(await list()).toEqual([x, y, z]);
    expect(await stats()).toEqual({});
    await star(z, true);
    expect(await list()).toEqual([z, x, y]);
    await use(y); await use(y); await use(null); await use(y);
    expect(await list()).toEqual([z, y, x]);
    await expect(star(foreign, true)).rejects.toThrow("不属于");
    await expect(use(foreign)).rejects.toThrow("不属于");
    expect(await stats()).toEqual({ [z]: { favorite: true, uses: 0 }, [y]: { favorite: false, uses: 2 } });
    await star(y, true);
    expect(await list()).toEqual([y, z, x]);
    const backup = await a.call("exportAll", { include_logs: false });
    await copy.call("importAll", { json: backup.json });
    expect((await copy.call("getLibraryFavorites")).picker_stats.palette).toEqual(await stats());
    await a.call("deleteColorScheme", { id: z });
    expect(Object.hasOwn(await stats(), z)).toBe(false);
    await a.call("deleteProject", { id: p });
    expect(await stats()).toEqual({});
  } finally { await Promise.all([a.close(), copy.close()]); }
});
