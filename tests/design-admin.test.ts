import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type Usage = {
  runs: { run_id: number; version: string; current_version: boolean; batches: number; accepted_batches: string[] }[];
  adoption: { runs: number; projects: number; runs_with_accepted: number; acceptance_rate: number | null };
  open_cases: unknown[]; proposals: unknown[];
};

const root = resolve(import.meta.dir, "..");
let app: App;
let lib = "";
const put = (path: string, content: unknown) => {
  mkdirSync(dirname(resolve(lib, path)), { recursive: true });
  writeFileSync(resolve(lib, path), typeof content === "string" ? content : JSON.stringify(content, null, 2));
};
const usage = async () => (await app.call("getDesignUnitUsage", { system_id: "brand", id: "templates/title" })).data as Usage;

beforeAll(async () => {
  lib = testDir("design-admin");
  put("design-systems/registry.json", { schema: "director-design-system-index/v1", systems: [
    { id: "stripe", name: "Stripe", category: "金融", color: "#635bff", font: "", tokensFile: "", source: "", official: true, badge: "official" },
  ] });
  put("design-systems/core/system.json", { schema: "director-design-system/v1", id: "core", name: "核心", origin: "core", version: "0.1.0", source: {} });
  put("design-systems/brand/system.json", { schema: "director-design-system/v1", id: "brand", name: "品牌", origin: "user", version: "0.1.0", extends: ["core"], source: {}, units: ["units/templates/title"] });
  put("design-systems/brand/units/templates/title/unit.json", { schema: "director-unit/v1", id: "templates/title", kind: "template", name: "标题", version: "1.0.0",
    source: { origin: "自制", license: "自制" }, triggers: ["标题动画"] });
  app = await createApplication(root, testDir("design-admin-data"), false, { libraryDir: lib });
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

test("the catalog lists every system with origin, unit counts, editability and the projects that use it", async () => {
  const projectId = ((await app.call("createProject", { name: "标题短片", goal: "做标题动画", script: "" })).data as { id: number }).id;
  await app.call("setProjectDesignStack", { project_id: projectId, expected_version: 0, stack: { entries: [{ system_id: "stripe", role: "foundation-only" }, { system_id: "brand" }] } });
  const catalog = (await app.call("listDesignSystemCatalog", { refresh: true })).data as { systems: { id: string; origin: string; badge: string; unit_count: number; editable: boolean; used_by_projects: number[] }[] };
  expect(catalog.systems.map(item => [item.id, item.origin, item.unit_count, item.editable, item.used_by_projects])).toEqual([
    ["stripe", "vendored", 0, false, [projectId]], ["brand", "user", 1, true, [projectId]], ["core", "core", 0, true, []],
  ]);
  expect(catalog.systems[0]!.badge).toBe("official");

  const manifest = (await app.call("getUnitManifest", { system_id: "brand", id: "templates/title" })).data as { manifest: { name: string; status: string }; content_hash: string; editable: boolean };
  expect(manifest).toMatchObject({ manifest: { name: "标题", status: "candidate" }, editable: true });
  const detail = ((await app.call("getDesignUnit", { id: "templates/title", system_id: "brand" })).data as { unit: { content_hash: string } }).unit;
  expect(manifest.content_hash).toBe(detail.content_hash);
  await expect(app.call("getUnitManifest", { system_id: "brand", id: "templates/none" })).rejects.toThrow("没有单元");
});

test("usage counts runs that froze the unit, their accepted batches, and feeds the verified evidence", async () => {
  expect((await usage()).adoption).toEqual({ runs: 0, projects: 0, runs_with_accepted: 0, acceptance_rate: null });
  const projectId = ((await app.call("listProjects", {})).data as { projects: { id: number }[] }).projects[0]!.id;
  const first = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  const second = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  for (const id of [first, second]) { await app.call("claimRun", { id, claimed_by: "Codex" }); await app.call("startRun", { id }); }
  const batch = ((await app.call("addRunBatch", { run_id: first, outputs: [{ label: "成片", ref: "deliverables/title.mp4" }] })).data as { batch_id: string }).batch_id;
  await app.call("addRunBatch", { run_id: second, outputs: [{ label: "样片", ref: "deliverables/title-2.mp4" }] });
  await app.call("acceptRunBatch", { run_id: first, batch_id: batch });

  let data = await usage();
  expect(data.adoption).toEqual({ runs: 2, projects: 1, runs_with_accepted: 1, acceptance_rate: 0.5 });
  expect(data.runs.map(run => [run.run_id, run.version, run.current_version, run.batches, run.accepted_batches])).toEqual([
    [second, "1.0.0", true, 1, []], [first, "1.0.0", true, 1, [batch]],
  ]);

  const manifest = (await app.call("getUnitManifest", { system_id: "brand", id: "templates/title" })).data as { content_hash: string };
  await app.call("setUnitStatus", { system_id: "brand", id: "templates/title", expected_hash: manifest.content_hash, status: "verified", reason: "批次验收通过",
    evidence: data.runs.flatMap(run => run.accepted_batches.map(batch_id => ({ run_id: run.run_id, batch_id }))) });
  data = await usage();
  expect(data.runs.every(run => !run.current_version)).toBe(true);
  expect(((await app.call("getDesignUnit", { id: "templates/title", system_id: "brand" })).data as { unit: { status: string } }).unit.status).toBe("verified");
});
