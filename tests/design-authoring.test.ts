import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type System = { id: string; origin: string; version: string; chain: string[]; manifest_hash: string; unit_ids: string[]; forked_from: { id: string } | null; editable: boolean };
type Unit = { id: string; status: string; version: string; content_hash: string; body: Record<string, unknown> };

const root = resolve(import.meta.dir, "..");
let app: App;
let lib = "";
const put = (path: string, content: string) => { mkdirSync(dirname(resolve(lib, path)), { recursive: true }); writeFileSync(resolve(lib, path), content); };
const system = async (id: string) => (await app.call("getDesignSystem", { id, refresh: true })).data as System;
const unit = async (id: string, system_id: string) => ((await app.call("getDesignUnit", { id, system_id })).data as { unit: Unit }).unit;
const b64 = (text: string) => Buffer.from(text).toString("base64");
const draft = {
  id: "algorithms/beat-grid", kind: "algorithm", name: "节拍网格", version: "1.0.0", description: "把节拍对齐到帧网格",
  source: { origin: "自制", license: "自制", url: "", attribution: "" }, io: { input: "schemas/in.json" }, checks: ["网格单调递增"],
};

beforeAll(async () => {
  lib = testDir("design-authoring");
  put("design-systems/registry.json", JSON.stringify({ schema: "director-design-system-index/v1", systems: [
    { id: "stripe", name: "Stripe", category: "", color: "", font: "", tokensFile: "", source: "", official: false, badge: "" },
  ] }));
  put("design-systems/core/system.json", JSON.stringify({ schema: "director-design-system/v1", id: "core", name: "核心", origin: "core", version: "0.1.0", source: {} }, null, 2));
  app = await createApplication(root, testDir("design-authoring-data"), false, { libraryDir: lib });
});
afterAll(() => { app.reader.raw.close(); app.raw.close(); });

test("user and fork design systems can be created, edited and protected from cycles; vendored systems stay read-only", async () => {
  await app.call("createDesignSystem", { id: "my-motion", name: "我的动效" });
  expect(await system("my-motion")).toMatchObject({ origin: "user", version: "0.1.0", chain: ["core", "my-motion"], editable: true });
  await expect(app.call("createDesignSystem", { id: "my-motion", name: "重复" })).rejects.toThrow("已被使用");
  await expect(app.call("createDesignSystem", { id: "orphan", name: "孤儿", extends: ["missing"] })).rejects.toThrow("不存在");

  await app.call("forkDesignSystem", { source_id: "stripe", id: "stripe-motion", name: "Stripe 动效版" });
  expect(await system("stripe-motion")).toMatchObject({ origin: "fork", forked_from: { id: "stripe" }, chain: ["core", "stripe", "stripe-motion"] });
  const vendored = await system("stripe");
  expect(vendored.editable).toBe(false);
  await expect(app.call("updateDesignSystem", { id: "stripe", expected_hash: vendored.manifest_hash, patch: { name: "x" } })).rejects.toThrow("只读");

  const mine = await system("my-motion");
  await expect(app.call("updateDesignSystem", { id: "my-motion", expected_hash: "stale", patch: { name: "x" } })).rejects.toThrow("已被修改");
  await expect(app.call("updateDesignSystem", { id: "my-motion", expected_hash: mine.manifest_hash, patch: { version: "0.0.9" } })).rejects.toThrow("应高于");
  await app.call("updateDesignSystem", { id: "my-motion", expected_hash: mine.manifest_hash, patch: { name: "我的动效 2", version: "0.2.0", extends: ["core", "stripe"] } });
  expect(await system("my-motion")).toMatchObject({ version: "0.2.0", chain: ["core", "stripe", "my-motion"] });

  const core = await system("core");
  const before = readFileSync(resolve(lib, "design-systems/core/system.json"), "utf8");
  await expect(app.call("updateDesignSystem", { id: "core", expected_hash: core.manifest_hash, patch: { extends: ["my-motion"] } })).rejects.toThrow("循环");
  expect(readFileSync(resolve(lib, "design-systems/core/system.json"), "utf8")).toBe(before);
});

test("units are taken in with licence and files, rolled back on scan problems and listed as candidates", async () => {
  await expect(app.call("intakeUnit", { system_id: "my-motion", unit: { ...draft, source: { origin: "某网站", license: "" } } })).rejects.toThrow("许可");
  await expect(app.call("intakeUnit", { system_id: "stripe", unit: draft, files: [] })).rejects.toThrow("只读");
  await expect(app.call("intakeUnit", { system_id: "my-motion", unit: draft, files: [{ path: "../escape.json", data_base64: b64("{}") }] })).rejects.toThrow("越出");
  await expect(app.call("intakeUnit", { system_id: "my-motion", unit: draft })).rejects.toThrow("已恢复");
  expect(existsSync(resolve(lib, "design-systems/my-motion/units/algorithms/beat-grid"))).toBe(false);
  expect((await system("my-motion")).unit_ids).toEqual([]);

  const created = (await app.call("intakeUnit", { system_id: "my-motion", unit: draft, files: [{ path: "schemas/in.json", data_base64: b64('{"type":"object"}') }], reason: "从调试成果提取" })).data as { status: string; issues: string[] };
  expect(created).toMatchObject({ status: "candidate", issues: [] });
  expect((await system("my-motion")).unit_ids).toEqual(["algorithms/beat-grid"]);
  const listed = (await app.call("listDesignUnits", { system_id: "my-motion" })).data as { units: { id: string; status: string }[] };
  expect(listed.units).toEqual([expect.objectContaining({ id: "algorithms/beat-grid", status: "candidate" })]);
  expect((await unit("algorithms/beat-grid", "my-motion")).body["status_history"]).toEqual([expect.objectContaining({ kind: "intake", to: "candidate", reason: "从调试成果提取" })]);
  await expect(app.call("intakeUnit", { system_id: "my-motion", unit: draft, files: [{ path: "schemas/in.json", data_base64: b64("{}") }] })).rejects.toThrow("已有单元");
});

test("status moves to verified only with an accepted batch, production readiness needs verified, and edits demote", async () => {
  const projectId = ((await app.call("createProject", { name: "节拍", goal: "卡点", script: "" })).data as { id: number }).id;
  const runId = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  await app.call("claimRun", { id: runId, claimed_by: "Codex" });
  await app.call("startRun", { id: runId });
  const batch = ((await app.call("addRunBatch", { run_id: runId, outputs: [{ label: "成片", ref: "deliverables/beat.mp4" }] })).data as { batch_id: string }).batch_id;
  const evidence = [{ run_id: runId, batch_id: batch }];
  const ready = { applies_when: ["音乐卡点短片"], dependencies: ["librosa 0.10"], reproduce: "bun test tests/beat.test.ts", acceptance: ["节拍误差小于 1 帧"], rollback: "退回 1.0.0" };

  let current = await unit("algorithms/beat-grid", "my-motion");
  const base = { system_id: "my-motion", id: "algorithms/beat-grid", reason: "批次验收通过" };
  await expect(app.call("setUnitStatus", { ...base, expected_hash: current.content_hash, status: "verified" })).rejects.toThrow("需要至少一个");
  await expect(app.call("setUnitStatus", { ...base, expected_hash: current.content_hash, status: "verified", evidence })).rejects.toThrow("尚未经用户验收");
  await expect(app.call("setUnitStatus", { ...base, expected_hash: current.content_hash, status: "candidate", production_ready: ready })).rejects.toThrow("只有已验证");
  await app.call("acceptRunBatch", { run_id: runId, batch_id: batch });
  await expect(app.call("setUnitStatus", { ...base, expected_hash: "stale", status: "verified", evidence })).rejects.toThrow("已被修改");
  await app.call("setUnitStatus", { ...base, expected_hash: current.content_hash, status: "verified", evidence });
  current = await unit("algorithms/beat-grid", "my-motion");
  expect(current.status).toBe("verified");
  const marked = (await app.call("setUnitStatus", { ...base, expected_hash: current.content_hash, status: "verified", reason: "适用条件写齐", production_ready: ready })).data as { production_ready: boolean };
  expect(marked.production_ready).toBe(true);
  current = await unit("algorithms/beat-grid", "my-motion");
  expect(current.body["production_ready"]).toMatchObject(ready);

  await expect(app.call("updateUnit", { system_id: "my-motion", expected_hash: current.content_hash, unit: draft, reason: "改描述" })).rejects.toThrow("应高于");
  const updated = (await app.call("updateUnit", { system_id: "my-motion", expected_hash: current.content_hash, reason: "改描述",
    unit: { ...draft, version: "1.1.0", description: "节拍对齐到帧网格，支持变速" } })).data as { status: string; version: string };
  expect(updated).toMatchObject({ status: "candidate", version: "1.1.0" });
  current = await unit("algorithms/beat-grid", "my-motion");
  expect(current.body["production_ready"]).toBeUndefined();
  expect((current.body["status_history"] as { kind: string }[]).map(item => item.kind)).toEqual(["intake", "status", "production_ready", "updated"]);

  await app.call("setUnitStatus", { ...base, expected_hash: current.content_hash, status: "deprecated", reason: "被新算法替代" });
  expect((await unit("algorithms/beat-grid", "my-motion")).status).toBe("deprecated");
});

test("units and systems are removed only when nothing depends on them, and every change is logged", async () => {
  await app.call("createDesignSystem", { id: "child", name: "子系统", extends: ["my-motion"] });
  await expect(app.call("deleteDesignSystem", { id: "my-motion", expected_hash: (await system("my-motion")).manifest_hash })).rejects.toThrow("被 child 继承");
  await expect(app.call("deleteDesignSystem", { id: "core", expected_hash: (await system("core")).manifest_hash })).rejects.toThrow("不能删除");
  const current = await unit("algorithms/beat-grid", "my-motion");
  await app.call("removeUnit", { system_id: "my-motion", id: "algorithms/beat-grid", expected_hash: current.content_hash });
  expect(existsSync(resolve(lib, "design-systems/my-motion/units/algorithms/beat-grid"))).toBe(false);
  expect((await system("my-motion")).unit_ids).toEqual([]);
  await app.call("deleteDesignSystem", { id: "child", expected_hash: (await system("child")).manifest_hash });
  expect(existsSync(resolve(lib, "design-systems/child"))).toBe(false);
  await expect(app.call("getDesignSystem", { id: "child" })).rejects.toThrow("不存在");

  const logs = app.raw.query("SELECT action, result FROM op_logs WHERE module = 'designsystem'").all() as { action: string; result: string }[];
  expect(logs.filter(log => log.result === "success").length).toBeGreaterThanOrEqual(11);
  expect(logs.some(log => log.result === "rejected")).toBe(true);
});
