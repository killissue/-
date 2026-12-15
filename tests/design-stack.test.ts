import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type Resolved = {
  resolution: { layers: { system_id: string }[]; primary_system_id: string; legacy_design_system_id: string; fingerprint: string; warnings: string[];
    conflicts: { kind: string; unit_id: string; winner: string | null; loser: string | null }[]; unit_counts: Record<string, number>;
    tokens: { overridden: { name: string; winner: string; losers: string[]; value: string }[]; pinned: { name: string; system_id: string; value: string }[] } };
  selected_units: { id: string; system_id: string; version: string }[];
};

const root = resolve(import.meta.dir, "..");
let app: App;
let restored: App | undefined;
let lib = "";
let projectId = 0;
const put = (path: string, content: unknown) => {
  mkdirSync(dirname(resolve(lib, path)), { recursive: true });
  writeFileSync(resolve(lib, path), typeof content === "string" ? content : JSON.stringify(content, null, 2));
};
const unit = (id: string, kind: string, version: string, triggers: string[], conflicts: string[] = []) => ({
  schema: "director-unit/v1", id, kind, name: id, version, source: { origin: "自制", license: "自制" }, triggers, relations: { uses: [], conflicts, supersedes: [] },
});
const vendored = (id: string) => ({ id, name: id, category: "", color: "", font: "", tokensFile: "design-tokens.json", source: "", official: false, badge: "" });
// 能力表单元（tools/capability.*）也属于 core，可能按触发词命中；这里只看测试资料库里的单元
const own = <T extends { id: string }>(items: T[]) => items.filter(item => !item.id.startsWith("tools/"));
const preview = async (stack: unknown) => (await app.call("previewDesignStack", { project_id: projectId, stack })).data as Resolved;
const layered = { entries: [{ system_id: "carbon", role: "foundation-only" }, { system_id: "primer", role: "foundation-only" }, { system_id: "brand" }] };

beforeAll(async () => {
  lib = testDir("design-stack");
  put("design-systems/registry.json", { schema: "director-design-system-index/v1", systems: [vendored("carbon"), vendored("primer")] });
  put("design-systems/carbon/DESIGN.md", "# Carbon\n");
  put("design-systems/carbon/design-tokens.json", { tokens: [{ name: "--bg", value: "#ff385c" }, { name: "--radius", value: "12px" }] });
  put("design-systems/primer/DESIGN.md", "# Primer\n");
  put("design-systems/primer/design-tokens.json", { tokens: [{ name: "--bg", value: "#ffffff" }, { name: "--fg", value: "#0a2540" }] });
  put("design-systems/core/system.json", { schema: "director-design-system/v1", id: "core", name: "核心", origin: "core", version: "0.1.0", source: {},
    units: ["units/algorithms/beat", "units/templates/title-a"] });
  put("design-systems/core/units/algorithms/beat/unit.json", unit("algorithms/beat", "algorithm", "1.0.0", ["节拍"]));
  put("design-systems/core/units/templates/title-a/unit.json", unit("templates/title-a", "template", "1.0.0", ["标题"]));
  put("design-systems/brand/system.json", { schema: "director-design-system/v1", id: "brand", name: "品牌动效", origin: "user", version: "0.1.0", extends: ["core"], source: {},
    units: ["units/algorithms/beat", "units/templates/title-b"] });
  put("design-systems/brand/units/algorithms/beat/unit.json", unit("algorithms/beat", "algorithm", "2.0.0", ["节拍"]));
  put("design-systems/brand/units/templates/title-b/unit.json", unit("templates/title-b", "template", "1.0.0", ["标题"], ["templates/title-a"]));
  app = await createApplication(root, testDir("design-stack-data"), false, { libraryDir: lib });
  projectId = ((await app.call("createProject", { name: "卡点短片", goal: "节拍卡点的标题动画", script: "" })).data as { id: number }).id;
});
afterAll(() => {
  restored?.reader.raw.close(); restored?.raw.close();
  app.reader.raw.close(); app.raw.close();
});

test("a stack merges layers bottom to top, reports overrides, exclusive conflicts and token overrides, and honours pins", async () => {
  const merged = await preview(layered);
  expect(merged.resolution.layers.map(layer => layer.system_id)).toEqual(["core", "carbon", "primer", "brand"]);
  expect([merged.resolution.primary_system_id, merged.resolution.legacy_design_system_id]).toEqual(["primer", "primer"]);
  expect(merged.resolution.conflicts).toEqual([
    expect.objectContaining({ kind: "override", unit_id: "algorithms/beat", winner: "brand", loser: "core" }),
    expect.objectContaining({ kind: "exclusive", unit_id: "templates/title-a", winner: "brand/templates/title-b", loser: "core/templates/title-a" }),
  ]);
  expect(merged.resolution.warnings.some(item => item.includes("互斥冲突"))).toBe(true);
  expect(merged.resolution.tokens.overridden).toEqual([{ name: "--bg", winner: "primer", losers: ["carbon"], value: "#ffffff" }]);
  expect(own(merged.selected_units).map(item => [item.id, item.system_id, item.version])).toEqual([["algorithms/beat", "brand", "2.0.0"], ["templates/title-b", "brand", "1.0.0"]]);

  const pinned = await preview({ ...layered, pins: { units: { "templates/title-a": "core" }, tokens: { "--bg": "carbon" } } });
  expect(own(pinned.selected_units).map(item => item.id)).toEqual(["algorithms/beat", "templates/title-a"]);
  expect(pinned.resolution.conflicts.find(item => item.kind === "exclusive")).toMatchObject({ unit_id: "templates/title-b", winner: "core/templates/title-a" });
  expect(pinned.resolution.tokens.pinned).toEqual([{ name: "--bg", system_id: "carbon", value: "#ff385c" }]);
  expect(pinned.resolution.fingerprint).not.toBe(merged.resolution.fingerprint);

  const bare = await preview({ entries: [{ system_id: "brand", role: "units-only" }], include_core: false });
  expect(bare.resolution.layers.map(layer => layer.system_id)).toEqual(["brand"]);
  expect(bare.resolution.primary_system_id).toBe("");
  expect(bare.resolution.warnings.some(item => item.includes("已关闭 core"))).toBe(true);
  await expect(preview({ entries: [{ system_id: "missing" }] })).rejects.toThrow("不存在");
  await expect(preview({ entries: [{ system_id: "brand" }, { system_id: "brand" }] })).rejects.toThrow("参数校验拒绝");
});

test("saving a stack freezes its resolution into new runs, and unit changes show up as drift and in the run check", async () => {
  const initial = (await app.call("getProjectDesignStack", { project_id: projectId })).data as { stored: boolean; version: number };
  expect(initial).toMatchObject({ stored: false, version: 0 });
  const saved = (await app.call("setProjectDesignStack", { project_id: projectId, expected_version: 0, stack: layered })).data as { version: number; design_system_id: string; conflict_count: number };
  expect(saved).toMatchObject({ version: 1, design_system_id: "primer", conflict_count: 2 });
  await expect(app.call("setProjectDesignStack", { project_id: projectId, expected_version: 0, stack: layered })).rejects.toThrow("已被修改");
  expect(app.raw.query("SELECT design_system_id AS id FROM projects WHERE id = ?").get(projectId)).toEqual({ id: "primer" });

  const runId = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  const pack = JSON.parse((app.raw.query("SELECT task_pack_json AS json FROM runs WHERE id = ?").get(runId) as { json: string }).json);
  expect(pack.designStack).toMatchObject({ version: 1, primary_system_id: "primer" });
  expect(own(pack.designStack.selected_units as { id: string }[]).map(item => item.id)).toEqual(["algorithms/beat", "templates/title-b"]);
  const drift = async () => ((await app.call("listRuns", { project_id: projectId })).data as { runs: { id: number; drift: string }[] }).runs.find(run => run.id === runId)!.drift;
  expect(await drift()).toBe("same");
  expect((await app.call("checkRunDesignStack", { run_id: runId })).data).toEqual({ frozen: true, fingerprint_same: true, project_stack_changed: false, units: [], layers: [] });

  const current = ((await app.call("getDesignUnit", { id: "algorithms/beat", system_id: "brand" })).data as { unit: { content_hash: string } }).unit;
  await app.call("updateUnit", { system_id: "brand", expected_hash: current.content_hash, reason: "变速节拍",
    unit: { id: "algorithms/beat", kind: "algorithm", name: "algorithms/beat", version: "2.1.0", source: { origin: "自制", license: "自制" }, triggers: ["节拍"] } });
  expect(await drift()).toBe("drifted");
  const check = (await app.call("checkRunDesignStack", { run_id: runId })).data as { fingerprint_same: boolean; units: unknown[]; layers: unknown[] };
  expect(check.fingerprint_same).toBe(false);
  expect(check.units).toEqual([{ unit_id: "algorithms/beat", system_id: "brand", kind: "changed", frozen_version: "2.0.0", current_version: "2.1.0", case_ids: [] }]);
  expect(check.layers).toEqual([]);
});

test("design systems in use cannot be deleted, and legacy single-select preserves the saved stack", async () => {
  const brand = (await app.call("getDesignSystem", { id: "brand" })).data as { manifest_hash: string };
  await expect(app.call("deleteDesignSystem", { id: "brand", expected_hash: brand.manifest_hash })).rejects.toThrow("设计系统栈");
  await app.call("setProjectDesignSystem", { id: projectId, design_system_id: "primer" });
  await expect(app.call("setProjectDesignSystem", { id: projectId, design_system_id: "carbon" })).rejects.toThrow("已启用设计系统栈");
  expect((await app.call("getProjectDesignStack", { project_id: projectId })).data).toMatchObject({ stored: true, version: 1 });
  await app.call("setProjectDesignStack", { project_id: projectId, expected_version: 1, stack: null });
  await app.call("setProjectDesignSystem", { id: projectId, design_system_id: "carbon" });
  const reset = (await app.call("getProjectDesignStack", { project_id: projectId })).data as { stored: boolean; stack: { entries: { system_id: string }[] } };
  expect(reset.stored).toBe(false);
  expect(reset.stack.entries.map(entry => entry.system_id)).toEqual(["carbon"]);
  const runId = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  expect((await app.call("checkRunDesignStack", { run_id: runId })).data).toMatchObject({ frozen: false });
});

test("project design stacks survive export and import", async () => {
  await app.call("setProjectDesignStack", { project_id: projectId, expected_version: 0, stack: { ...layered, pins: { units: {}, tokens: { "--bg": "carbon" } } } });
  const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
  restored = await createApplication(root, testDir("design-stack-restored"), false, { libraryDir: lib });
  await restored.call("importAll", { json: exported.json });
  const read = async (on: App) => {
    const data = (await on.call("getProjectDesignStack", { project_id: projectId })).data as { stored: boolean; version: number; stack: unknown; resolution: { fingerprint: string } };
    return [data.stored, data.version, data.stack, data.resolution.fingerprint];
  };
  expect(await read(restored)).toEqual(await read(app));
});

test("retired Material 3 references are omitted from live projects and stacks without rewriting frozen runs", async () => {
  const stale = (await app.call("createProject", { name: "旧项目", goal: "", script: "" })).data as { id: number };
  const pid = stale.id;
  await expect(app.call("setProjectDesignSystem", { id: pid, design_system_id: "material-3" })).rejects.toThrow("没有 id");
  app.raw.query("UPDATE projects SET design_system_id = 'material-3' WHERE id = ?").run(pid);
  const project = (await app.call("getProject", { id: pid })).data as { project: { design_system_id: string } };
  expect(project.project.design_system_id).toBe("");
  expect((await app.call("getProjectDesignStack", { project_id: pid })).data).toMatchObject({ stored: false, stack: { entries: [] } });
  const run = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: pid })).data as { id: number };
  const frozen = JSON.stringify({ designSystem: { id: "material-3" } });
  app.raw.query("UPDATE runs SET task_pack_json = ? WHERE id = ?").run(frozen, run.id);

  const now = new Date().toISOString();
  const entries = [{ system_id: "material-3" }, { system_id: "carbon" }, { system_id: "old-brand" }];
  put("design-systems/old-brand/system.json", { schema: "director-design-system/v1", id: "old-brand", name: "旧品牌", origin: "fork", version: "1.0.0", source: {},
    extends: ["material-3", "carbon"], forked_from: { id: "material-3" } });
  // Refresh the isolated on-disk library after adding the old derived manifest.
  await app.call("listDesignUnits", { refresh: true });
  const stack = { entries, include_core: true, pins: { units: { "templates/title-a": "core" }, tokens: { "--fg": "material-3", "--bg": "carbon" } } };
  app.raw.query("INSERT INTO project_design_stacks (project_id,version,updated_at,record_json) VALUES (?, ?, ?, ?)").run(
    pid, 1, now, JSON.stringify({ project_id: pid, version: 1, updated_at: now, stack }));
  const view = (await app.call("getProjectDesignStack", { project_id: pid })).data as Resolved & { version: number; stack: unknown };
  expect(view.version).toBe(1);
  expect(view.stack).toMatchObject({ entries: entries.slice(1), pins: { tokens: { "--bg": "carbon" } } });
  expect(view.resolution.layers.map(x => x.system_id)).toEqual(["core", "carbon", "old-brand"]);
  const current = JSON.parse(((await app.call("buildTaskPack", { project_id: pid })).data as { json: string }).json);
  expect(JSON.stringify(current)).not.toContain("material-3");
  expect(app.raw.query("SELECT task_pack_json AS json FROM runs WHERE id = ?").get(run.id)).toEqual({ json: frozen });
});
