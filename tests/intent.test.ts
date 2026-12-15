import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { createApplication } from "../runtime/application";

type App = Awaited<ReturnType<typeof createApplication>>;
type Intent = { id: number; version: number; status: string; updated_at: string; invariants: { id: string }[];
  adjustable: { key: string; value: string }[]; history: { kind: string; changes: Record<string, { from: string; to: string }> }[];
  index: { file_hashes: Record<string, string> } };
type Change = { id: number; status: string; preserve: string[]; allowed_files: string[]; updated_at: string };

const root = resolve(import.meta.dir, "..");
let app: App;
let restored: App | undefined;
let projectId = 0;
let runId = 0;
let dir = "";
let css = "";
let motion = "";

const read = async (id: number, on: App = app) =>
  (await on.call("getIntentContract", { id })).data as { contract: Intent; index_state: { stale: string[]; missing: string[] } };

beforeAll(async () => {
  app = await createApplication(root, testDir("intent"), false);
  projectId = ((await app.call("createProject", { name: "陶瓷按钮", goal: "阻尼感的按压反馈", script: "按下后颜色从中心扩散" })).data as { id: number }).id;
  runId = ((await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number }).id;
  const full = testDir("intent-files");
  dir = relative(root, full).replaceAll("\\", "/");
  css = `${dir}/button.css`;
  motion = `${dir}/button-motion.ts`;
  writeFileSync(resolve(root, css), ".button { transition: background 240ms; }\n");
  writeFileSync(resolve(root, motion), "export const colorDelay = 120;\n");
});
afterAll(() => {
  restored?.reader.raw.close(); restored?.raw.close();
  app.reader.raw.close(); app.raw.close();
});

const draft = {
  target: "ceramic-button",
  purpose: "表现具有阻尼感的陶瓷按钮",
  invariants: [{ id: "colorLagsPress", text: "颜色变化滞后于按压位移" }, { id: "spreadFromCenter", text: "颜色从中心向外传播" }],
  adjustable: [{ key: "colorDelay", description: "颜色延迟（毫秒）", value: "120" }, { key: "pressDepth", value: "4px" }],
  evidence: ["interactive-preview", "timeline-capture"],
};

test("an intent contract is drafted by AI, confirmed by the user, adjusted freely and revised only through a new version", async () => {
  await expect(app.call("draftIntentContract", { ...draft, project_id: 999999 })).rejects.toThrow("不存在");
  await expect(app.call("draftIntentContract", { ...draft, project_id: projectId, index: { files: [{ role: "style", path: `${dir}/missing.css` }] } })).rejects.toThrow("索引文件不存在");
  await expect(app.call("draftIntentContract", { ...draft, project_id: projectId, index: { files: [{ role: "style", path: "../outside.css" }] } })).rejects.toThrow();

  const { id } = (await app.call("draftIntentContract", { ...draft, project_id: projectId,
    index: { files: [{ role: "style", path: css }, { role: "motion", path: motion }], controls: ["colorDelay", "pressDepth"] } })).data as { id: number };
  await expect(app.call("draftIntentContract", { ...draft, project_id: projectId })).rejects.toThrow(`待确认的草稿 #${id}`);
  let { contract } = await read(id);
  expect(contract).toMatchObject({ status: "proposed", version: 1 });
  await expect(app.call("planChange", { intent_id: id, target: "ceramic-button", change: { colorDelay: "increase" }, verification: ["build"] })).rejects.toThrow("需要已确认的契约");

  const confirmed = (await app.call("confirmIntentContract", { id, expected_updated_at: contract.updated_at, decision: "confirm" })).data as { updated_at: string };
  await expect(app.call("draftIntentContract", { ...draft, project_id: projectId })).rejects.toThrow("supersedes_id");

  await expect(app.call("adjustIntentContract", { id, expected_updated_at: confirmed.updated_at, values: { colorLagsPress: "x" } })).rejects.toThrow("是不变量");
  await expect(app.call("adjustIntentContract", { id, expected_updated_at: confirmed.updated_at, values: { unknown: "x" } })).rejects.toThrow("不是这份契约的可调项");
  const adjusted = (await app.call("adjustIntentContract", { id, expected_updated_at: confirmed.updated_at, values: { colorDelay: "180" }, note: "用户觉得太快" })).data as { changed: string[] };
  expect(adjusted.changed).toEqual(["colorDelay"]);
  ({ contract } = await read(id));
  expect(contract.status).toBe("confirmed");
  expect(contract.adjustable.find(item => item.key === "colorDelay")?.value).toBe("180");
  expect(contract.history.at(-1)).toMatchObject({ kind: "adjusted", changes: { colorDelay: { from: "120", to: "180" } } });

  const revised = (await app.call("draftIntentContract", { ...draft, project_id: projectId, supersedes_id: id,
    invariants: [...draft.invariants, { id: "noLayoutShift", text: "按压不引起布局位移" }], adjustable: contract.adjustable,
    index: { files: [{ role: "style", path: css }, { role: "motion", path: motion }], controls: ["colorDelay", "pressDepth"] } })).data as { id: number; version: number };
  expect(revised.version).toBe(2);
  const draft2 = (await read(revised.id)).contract;
  await app.call("confirmIntentContract", { id: revised.id, expected_updated_at: draft2.updated_at, decision: "confirm" });
  expect((await read(id)).contract.status).toBe("superseded");
  expect((await read(revised.id)).contract).toMatchObject({ status: "confirmed", version: 2 });
  const listed = (await app.call("listIntentContracts", { project_id: projectId, status: "confirmed" })).data as { contracts: { id: number }[] };
  expect(listed.contracts.map(item => item.id)).toEqual([revised.id]);
});

test("a controlled change may only touch adjustable items, keeps every invariant and needs evidence for each kept relation", async () => {
  const intent = ((await app.call("listIntentContracts", { project_id: projectId, status: "confirmed" })).data as { contracts: { id: number }[] }).contracts[0]!.id;
  await expect(app.call("planChange", { intent_id: intent, target: "ceramic-button", change: { colorLagsPress: "drop" }, verification: ["build"] })).rejects.toThrow("是不变量");
  await expect(app.call("planChange", { intent_id: intent, target: "ceramic-button", change: { springStrength: "up" }, verification: ["build"] })).rejects.toThrow("不在意图契约");
  await expect(app.call("planChange", { intent_id: intent, target: "other", change: { colorDelay: "up" }, verification: ["build"] })).rejects.toThrow("目标");

  const plan = (await app.call("planChange", { run_id: runId, intent_id: intent, target: "ceramic-button", change: { colorDelay: "increase" },
    preserve: ["springMotion"], verification: ["build", "interaction-test"] })).data as Change;
  expect(plan.preserve).toEqual(["colorLagsPress", "spreadFromCenter", "noLayoutShift", "springMotion"]);
  expect(plan.allowed_files).toEqual([css, motion]);

  const kept = (item: string) => ({ item, status: "kept", evidence: `timeline frame 12–40：${item}` });
  const passed = (check: string) => ({ check, result: "pass", evidence: `${check} 退出码 0` });
  const base = { id: plan.id, expected_updated_at: plan.updated_at, files_changed: [motion], summary: "颜色延迟 180 → 260ms",
    preserve_results: plan.preserve.map(kept), verification_results: ["build", "interaction-test"].map(passed) };
  await expect(app.call("recordChangeResult", { ...base, preserve_results: plan.preserve.slice(1).map(kept) })).rejects.toThrow("保留项未回报");
  await expect(app.call("recordChangeResult", { ...base, preserve_results: plan.preserve.map(item => ({ item, status: "kept" })) })).rejects.toThrow("没有运行或渲染证据");
  await expect(app.call("recordChangeResult", { ...base, files_changed: [motion, `${dir}/layout.css`] })).rejects.toThrow("允许范围外");

  const broken = (await app.call("recordChangeResult", { ...base,
    preserve_results: plan.preserve.map(item => item === "springMotion" ? { item, status: "broken", evidence: "回弹提前结束" } : kept(item)) })).data as { status: string; reasons: string[] };
  expect(broken.status).toBe("failed");
  expect(broken.reasons.join()).toContain("springMotion");

  const second = (await app.call("planChange", { run_id: runId, intent_id: intent, target: "ceramic-button", change: { colorDelay: "increase" }, verification: ["build"] })).data as Change;
  writeFileSync(resolve(root, motion), "export const colorDelay = 260;\n");
  expect((await read(intent)).index_state.stale).toEqual([motion]);
  const expanded = (await app.call("recordChangeResult", { id: second.id, expected_updated_at: second.updated_at, files_changed: [motion, `${dir}/layout.css`],
    scope_expansion: { files: [`${dir}/layout.css`], reason: "需要给按钮容器加 will-change" }, summary: "颜色延迟 260ms",
    preserve_results: second.preserve.map(kept), verification_results: [passed("build")] })).data as { status: string; updated_at: string; reasons: string[] };
  expect(expanded.status).toBe("needs_approval");
  expect(expanded.reasons.join()).toContain("越界修改");
  expect((await read(intent)).index_state.stale).toEqual([motion]);
  await expect(app.call("resolveChangeRequest", { id: second.id, expected_updated_at: expanded.updated_at, decision: "cancel", note: "取消" })).rejects.toThrow("尚未回报");
  const approved = (await app.call("resolveChangeRequest", { id: second.id, expected_updated_at: expanded.updated_at, decision: "approve", note: "同意越界" })).data as { status: string };
  expect(approved.status).toBe("verified");
  const after = await read(intent);
  expect(after.index_state.stale).toEqual([]);
  expect(after.contract.history.at(-1)?.kind).toBe("index_updated");

  const changes = (await app.call("listChangeRequests", { run_id: runId })).data as { changes: { id: number; status: string }[] };
  expect(changes.changes.map(item => item.status).sort()).toEqual(["failed", "verified"]);
});

test("intent contracts and change requests survive export and import", async () => {
  const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
  restored = await createApplication(root, testDir("intent-restored"), false);
  await restored.call("importAll", { json: exported.json });
  const ids = ((await app.call("listIntentContracts", {})).data as { contracts: { id: number }[] }).contracts.map(item => item.id);
  const target = restored;
  for (const id of ids) expect((await read(id, target)).contract).toEqual((await read(id)).contract);
  expect((await target.call("listChangeRequests", {})).data).toEqual((await app.call("listChangeRequests", {})).data);
});
