import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type Unit = { id: string; status: string; version: string; content_hash: string; body: Record<string, unknown> };
type Selected = { id: string; system_id: string; version: string; status: string; content_hash: string };

const root = resolve(import.meta.dir, "..");
let app: App;
let restored: App | undefined;
let lib = "";
const put = (path: string, content: unknown) => {
  mkdirSync(dirname(resolve(lib, path)), { recursive: true });
  writeFileSync(resolve(lib, path), typeof content === "string" ? content : JSON.stringify(content, null, 2));
};
const b64 = (text: string) => Buffer.from(text).toString("base64");
const unit = async () => ((await app.call("getDesignUnit", { id: "templates/ceramic-press", system_id: "brand" })).data as { unit: Unit }).unit;
const versions = async () => (await app.call("listUnitVersions", { system_id: "brand", id: "templates/ceramic-press" })).data as
  { current: { version: string; status: string; content_hash: string }; archived: { version: string; status: string; content_hash: string; reason: string }[] };
const draft = {
  id: "templates/ceramic-press", kind: "template", name: "陶瓷按压反馈", version: "1.0.0", description: "颜色滞后于位移的按压反馈",
  source: { origin: "导演台调试", license: "自制" }, triggers: ["陶瓷按钮"], io: { input: "params.json" },
};

test("a production-ready resource can be promoted after acceptance and appears with its pinned source", async () => {
  const get = async (action: string, args: unknown) => (await app.call(action, args)).data as any;
  const system_id = "reuse-lab";
  const project = (await get("createProject", { name: "资源升格验证", goal: "提高按钮交互可读性", script: "" })).id;
  const run = (await get("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project })).id;
  await get("claimRun", { id: run, claimed_by: "Codex" });
  await get("startRun", { id: run });
  const { batch_id } = await get("addRunBatch", { run_id: run, outputs: [{ label: "对照", ref: "deliverables/button-reuse.mp4" }] });
  await get("acceptRunBatch", { run_id: run, batch_id });
  const id = "templates/ceramic-reuse";
  const created = await get("intakeUnit", { system_id, reason: "保留按钮输入与参数", unit: { ...draft, id },
    files: [{ path: "params.json", data_base64: b64('{"colorDelay":180}') }] });
  const request = { system_id, id, expected_hash: created.content_hash,
    benefits: [{ dimension: "interaction", comparison: "相对瞬间变色，按下和释放状态在复测里都更容易分辨。" }] };
  await expect(get("promoteReusableUnit", request)).rejects.toThrow("生产就绪");
  const marked = await get("setUnitStatus", { system_id, id, expected_hash: created.content_hash, status: "verified",
    reason: "按键对照已验收", evidence: [{ run_id: run, batch_id }], production_ready: {
      applies_when: ["需要明确的按下反馈"], dependencies: [], reproduce: "套用参数后播放按下和释放",
      acceptance: ["每次按压只给一次明确反馈"], rollback: "恢复旧的按压参数",
    } });
  await expect(get("promoteReusableUnit", request)).rejects.toThrow("版本已变化");
  const added = await get("promoteReusableUnit", { ...request, expected_hash: marked.content_hash });
  expect((await get("listCapabilities", { query: added.slug })).capabilities[0]).toMatchObject({ kind: "builtin-resource", notes: expect.stringContaining("交互体验提升") });
  const pack = JSON.parse((await get("buildTaskPack", { project_id: project })).json);
  expect(pack.capabilities.find((item: { id: string }) => item.id === added.slug)).toMatchObject({
    use: "manual", reusable_unit: { path: "library/design-systems/reuse-lab/units/templates/ceramic-reuse/unit.json",
      content_hash: marked.content_hash, version: "1.0.0" },
  });
  expect(pack.checks).not.toContain("陶瓷按压反馈: 每次按压只给一次明确反馈");
  await get("setUnitStatus", { system_id, id, expected_hash: marked.content_hash, status: "candidate", reason: "重新检查反馈" });
  const refreshed = JSON.parse((await get("buildTaskPack", { project_id: project })).json);
  expect(refreshed.capabilities.some((item: { id: string }) => item.id === added.slug)).toBe(false);
});
const proposal = (run_id: number, extra: Record<string, unknown> = {}) => ({
  run_id, system_id: "brand", unit: draft, files: [{ path: "params.json", data_base64: b64('{"colorDelay":180}') }],
  purpose: "复用阻尼感的按压反馈", applies_when: ["交互按钮", "需要颜色滞后反馈"], dependencies: ["React 19"], example: "陶瓷按钮演示",
  known_defects: ["移动端未测"], ...extra,
});

beforeAll(async () => {
  lib = testDir("capability-intake");
  put("design-systems/registry.json", { schema: "director-design-system-index/v1", systems: [
    { id: "stripe", name: "Stripe", category: "", color: "", font: "", tokensFile: "", source: "", official: false, badge: "" },
  ] });
  put("design-systems/core/system.json", { schema: "director-design-system/v1", id: "core", name: "核心", origin: "core", version: "0.1.0", source: {} });
  put("design-systems/brand/system.json", { schema: "director-design-system/v1", id: "brand", name: "品牌动效", origin: "user", version: "0.1.0", extends: ["core"], source: {} });
  put("design-systems/reuse-lab/system.json", { schema: "director-design-system/v1", id: "reuse-lab", name: "资源复用验证", origin: "user", version: "0.1.0", source: {} });
  app = await createApplication(root, testDir("capability-intake-data"), false, { libraryDir: lib });
});
afterAll(() => {
  restored?.reader.raw.close(); restored?.raw.close();
  app.reader.raw.close(); app.raw.close();
});

test("a debug result is proposed with evidence, confirmed by the user, and reused with a frozen version in a second task", async () => {
  const projectId = ((await app.call("createProject", { name: "陶瓷按钮", goal: "陶瓷按钮的阻尼反馈", script: "" })).data as { id: number }).id;
  await app.call("updatePreferences", { patch: { default_run_intent: "pretrain" } });
  const runId = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  await app.call("resetPreferences", {});
  await app.call("claimRun", { id: runId, claimed_by: "Codex" });
  await app.call("startRun", { id: runId });
  const file = relative(root, resolve(testDir("capability-intake-files"), "button.ts")).replaceAll("\\", "/");
  writeFileSync(resolve(root, file), "export const colorDelay = 120;\n");
  const change = (await app.call("planChange", { run_id: runId, target: "ceramic-button", change: { colorDelay: "180" }, allowed_files: [file], verification: ["build"] })).data as { id: number; updated_at: string };
  await app.call("recordChangeResult", { id: change.id, expected_updated_at: change.updated_at, files_changed: [], preserve_results: [],
    verification_results: [{ check: "build", result: "pass", evidence: "构建通过" }], summary: "颜色延迟 180" });
  const batch = ((await app.call("addRunBatch", { run_id: runId, outputs: [{ label: "演示", ref: "deliverables/button.mp4" }] })).data as { batch_id: string }).batch_id;
  const planned = (await app.call("planChange", { run_id: runId, target: "ceramic-button", change: { pressDepth: "6" }, allowed_files: [file], verification: ["build"] })).data as { id: number };

  await expect(app.call("proposeCapability", proposal(runId, { evidence: {} }))).rejects.toThrow("至少一项证据");
  await expect(app.call("proposeCapability", proposal(runId, { evidence: { change_ids: [planned.id] } }))).rejects.toThrow("只有已通过的修改");
  await expect(app.call("proposeCapability", proposal(runId, { system_id: "stripe", evidence: { batch_ids: [batch] } }))).rejects.toThrow("只读");
  await expect(app.call("proposeCapability", proposal(runId, { unit: { ...draft, source: { origin: "某处", license: "" } }, evidence: { batch_ids: [batch] } }))).rejects.toThrow("许可");
  await expect(app.call("proposeCapability", proposal(runId, { evidence: { batch_ids: ["nope"] } }))).rejects.toThrow("没有批次");

  const proposed = (await app.call("proposeCapability", proposal(runId, { evidence: { batch_ids: [batch], change_ids: [change.id] } }))).data as { id: number; updated_at: string };
  await expect(app.call("proposeCapability", proposal(runId, { evidence: { batch_ids: [batch] } }))).rejects.toThrow("待确认的建议");
  expect(((await app.call("getDesignSystem", { id: "brand", refresh: true })).data as { unit_ids: string[] }).unit_ids).toEqual([]);
  await expect(app.call("resolveCapabilityProposal", { id: proposed.id, expected_updated_at: proposed.updated_at, decision: "accept", note: "入库", promote_verified: true })).rejects.toThrow("还没经用户验收");

  await app.call("acceptRunBatch", { run_id: runId, batch_id: batch });
  const accepted = (await app.call("resolveCapabilityProposal", { id: proposed.id, expected_updated_at: proposed.updated_at, decision: "accept", note: "效果确认", promote_verified: true })).data as
    { status: string; unit: { version: string; status: string } };
  expect(accepted).toMatchObject({ status: "accepted", unit: { version: "1.0.0", status: "verified" } });
  const stored = await unit();
  expect(stored.body["provenance"]).toMatchObject({ proposal_id: proposed.id, run_id: runId, batch_ids: [batch], change_ids: [change.id], known_defects: ["移动端未测"] });
  expect((stored.body["status_history"] as { kind: string }[]).map(item => item.kind)).toEqual(["intake", "status"]);
  const list = (await app.call("listCapabilityProposals", { run_id: runId })).data as { proposals: { status: string; accepted_unit: { status: string } | null }[] };
  expect(list.proposals).toEqual([expect.objectContaining({ status: "accepted", accepted_unit: expect.objectContaining({ status: "verified" }) })]);

  // 第二个任务：项目栈引用 brand，按触发词命中该单元，冻结 1.0.0；极速模式可用
  const second = ((await app.call("createProject", { name: "第二个按钮", goal: "做一个陶瓷按钮", script: "" })).data as { id: number }).id;
  await app.call("setProjectDesignStack", { project_id: second, expected_version: 0, stack: { entries: [{ system_id: "brand" }] } });
  const reuseRun = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: second })).data as { id: number }).id;
  const pack = JSON.parse((app.raw.query("SELECT task_pack_json AS json FROM runs WHERE id = ?").get(reuseRun) as { json: string }).json);
  const frozen = (pack.designStack.selected_units as Selected[]).find(item => item.id === "templates/ceramic-press")!;
  expect(frozen).toMatchObject({ system_id: "brand", version: "1.0.0", status: "verified", content_hash: stored.content_hash });
  const plan = (await app.call("getRunExecutionPlan", { run_id: reuseRun })).data as { mode: string; units: { usable: { id: string }[] } };
  expect(plan.mode).toBe("production");
  expect(plan.units.usable.map(item => item.id)).toContain("templates/ceramic-press");

  // 新版本、指定旧版本引用、回退
  await app.call("updateUnit", { system_id: "brand", expected_hash: stored.content_hash, reason: "加大按压深度",
    unit: { ...draft, version: "1.1.0", body: { provenance: stored.body["provenance"] } }, files: [{ path: "params.json", data_base64: b64('{"colorDelay":180,"pressDepth":6}') }] });
  let history = await versions();
  expect(history.current).toMatchObject({ version: "1.1.0", status: "candidate" });
  expect(history.archived).toEqual([expect.objectContaining({ version: "1.0.0", status: "verified", content_hash: stored.content_hash, reason: "加大按压深度" })]);
  await expect(app.call("updateUnit", { system_id: "brand", expected_hash: history.current.content_hash, reason: "重复", unit: { ...draft, version: "1.0.5" } })).rejects.toThrow("应高于");

  const pinned = (await app.call("previewDesignStack", { project_id: second, stack: { entries: [{ system_id: "brand" }], pins: { versions: { "templates/ceramic-press": "1.0.0" } } } })).data as
    { selected_units: Selected[]; resolution: { conflicts: { kind: string; reason: string }[] } };
  expect(pinned.selected_units.find(item => item.id === "templates/ceramic-press")).toMatchObject({ version: "1.0.0", status: "verified", content_hash: stored.content_hash });
  expect(pinned.resolution.conflicts.some(item => item.kind === "pin" && item.reason.includes("1.0.0"))).toBe(true);
  const missing = (await app.call("previewDesignStack", { project_id: second, stack: { entries: [{ system_id: "brand" }], pins: { versions: { "templates/ceramic-press": "0.9.0" } } } })).data as { resolution: { warnings: string[] } };
  expect(missing.resolution.warnings.some(item => item.includes("没有历史版本 0.9.0"))).toBe(true);

  await expect(app.call("rollbackUnit", { system_id: "brand", id: "templates/ceramic-press", expected_hash: history.current.content_hash, version: "0.9.0", reason: "x" })).rejects.toThrow("没有历史版本");
  const rolled = (await app.call("rollbackUnit", { system_id: "brand", id: "templates/ceramic-press", expected_hash: history.current.content_hash, version: "1.0.0", reason: "新版本在移动端抖动" })).data as
    { version: string; status: string; archived_version: string };
  expect(rolled).toMatchObject({ version: "1.0.0", status: "verified", archived_version: "1.1.0" });
  history = await versions();
  expect(history.archived.map(item => item.version)).toEqual(["1.1.0", "1.0.0"]);
  const back = await unit();
  expect((back.body["status_history"] as { kind: string }[]).map(item => item.kind)).toEqual(["intake", "status", "updated", "rollback"]);
  expect(back.body["provenance"]).toMatchObject({ proposal_id: proposed.id });
});

test("rejected proposals are kept, and proposals survive export and import", async () => {
  const projectId = ((await app.call("createProject", { name: "驳回", goal: "", script: "" })).data as { id: number }).id;
  const runId = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  await app.call("claimRun", { id: runId, claimed_by: "Codex" });
  await app.call("startRun", { id: runId });
  const batch = ((await app.call("addRunBatch", { run_id: runId, outputs: [{ label: "样片", ref: "deliverables/a.mp4" }] })).data as { batch_id: string }).batch_id;
  const proposed = (await app.call("proposeCapability", proposal(runId, { unit: { ...draft, id: "templates/other" }, files: [], evidence: { batch_ids: [batch] } }))).data as { id: number; updated_at: string };
  await app.call("resolveCapabilityProposal", { id: proposed.id, expected_updated_at: proposed.updated_at, decision: "reject", note: "太特殊，不复用" });
  await expect(app.call("resolveCapabilityProposal", { id: proposed.id, expected_updated_at: proposed.updated_at, decision: "accept", note: "改主意" })).rejects.toThrow();
  const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
  restored = await createApplication(root, testDir("capability-intake-restored"), false, { libraryDir: lib });
  await restored.call("importAll", { json: exported.json });
  expect((await restored.call("listCapabilityProposals", {})).data).toEqual((await app.call("listCapabilityProposals", {})).data);
  const logs = app.raw.query("SELECT action FROM op_logs WHERE module = 'intake' AND result = 'success'").all() as { action: string }[];
  expect(logs.length).toBeGreaterThanOrEqual(4);
});
