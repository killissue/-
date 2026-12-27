import { z } from "zod";
// 动作契约快照：拆分 server/src/actions.ts 期间锁定对外接口。
// 比较动作名单，以及每个动作的描述、请求 JSON Schema、响应 JSON Schema 的哈希。
// 首次运行（快照不存在）时生成 tests/fixtures/action-contract.json。
// 有意改动接口后，用 UPDATE_ACTION_CONTRACT=1 bun test ./tests/action-contract.test.ts 更新快照。
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describeActions } from "../runtime/action-catalog";
import { Actions } from "../server/src/actions";
import { actionGroups, actionLayers, layerLabels } from "../server/src/actions/index";
import { BusinessError, classifyError, PARAM_LOG_META } from "../server/src/actions/lib/audit";

const snapshotPath = resolve(import.meta.dir, "fixtures/action-contract.json");
const additionsPath = resolve(import.meta.dir, "fixtures/action-contract-additions.json");
// 用户同意新增的动作：允许出现在当前名单里、但还不在快照中；已有动作仍必须逐字一致。
const additionsFile = existsSync(additionsPath) ? (JSON.parse(readFileSync(additionsPath, "utf8")) as { approved: string[]; changed?: string[] }) : { approved: [] };
const approvedAdditions: string[] = additionsFile.approved;
// 用户同意修改接口的已有动作（描述或请求/响应结构有意变化）；重新生成快照后清空。
const approvedChanges: string[] = additionsFile.changed ?? [];

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value) ?? "").digest("hex").slice(0, 16);
}

function currentContract() {
  const entries = describeActions(Actions, true);
  const names = entries.map(e => String(e["name"])).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const byName = new Map(entries.map(e => [String(e["name"]), e]));
  const actions: Record<string, { description: string; request: string; response: string }> = {};
  for (const name of names) {
    const e = byName.get(name)!;
    actions[name] = { description: hash(e["description"]), request: hash(e["request"]), response: hash(e["response"]) };
  }
  return { format: "director-action-contract@1", count: names.length, names, actions };
}

test("action names and request/response contracts match the recorded snapshot", () => {
  const current = currentContract();
  if (process.env["UPDATE_ACTION_CONTRACT"] === "1" || !existsSync(snapshotPath)) {
    writeFileSync(snapshotPath, JSON.stringify({ ...current, recorded_at: new Date().toISOString() }, null, 2) + "\n");
    console.warn(`[action-contract] 已写入快照：${current.count} 个动作 → ${snapshotPath}`);
    return;
  }
  const recorded = JSON.parse(readFileSync(snapshotPath, "utf8")) as ReturnType<typeof currentContract>;
  const added = current.names.filter(n => !recorded.names.includes(n) && !approvedAdditions.includes(n));
  const removed = recorded.names.filter(n => !current.names.includes(n));
  const approvedMissing = approvedAdditions.filter(n => !recorded.names.includes(n) && !current.names.includes(n));
  expect({ added, removed, approvedMissing }).toEqual({ added: [], removed: [], approvedMissing: [] });
  const changed = recorded.names.filter(n => JSON.stringify(current.actions[n]) !== JSON.stringify(recorded.actions[n]));
  const unexpected = changed.filter(n => !approvedChanges.includes(n));
  // 名单里写了但实际没变的动作也报出来，避免名单变成永久豁免
  const unchangedApproved = approvedChanges.filter(n => !changed.includes(n));
  expect({ unexpected, unchangedApproved }).toEqual({ unexpected: [], unchangedApproved: [] });
});

test("every action key is unique and non-empty across merged modules", () => {
  const names = Object.keys(Actions);
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name.length).toBeGreaterThan(0);
});

test("action key order matches the recorded insertion order", () => {
  const orderPath = resolve(import.meta.dir, "fixtures/action-order.json");
  const recordedOrder: string[] = JSON.parse(readFileSync(orderPath, "utf8"));
  const expected = [...recordedOrder, ...approvedAdditions.filter(n => !recordedOrder.includes(n))];
  const actual = Object.keys(Actions);
  expect(actual).toEqual(expected);
});

// 参数层拒绝日志只对登记在 PARAM_LOG_META 的动作生效；漏登记会静默失去参数审计。
// 下列动作目前未登记（exportLogs / clearLogs 按既有口径不入日志，其余为历史遗留，补登记后从名单删除）。
// 新增动作必须登记，或有意加入此名单。
const UNLOGGED_ACTIONS = new Set(["recordLciEvents", "getLciDiagnostics", "getMusicAnalysis", "getDesignScriptComparison", "getDesignSpace", "listDesignSources", "listDesignRevisions", "getDesignCandidateContext", "getDesignContracts", "listCollections", "getCollection", "getCollectionMotion", "probeCollectionMotion", "analyzeCollectionMotion", "collectReviewMedia", "collectSketchShapes", "updateCollection", "removeCollection", "getProjectVersion", "queueSketchRender", "getSketchRenderRequest", "listSketchRenders", "getRunBrief", "activateRunPool", "recordRunPoolResult", "getRunRevisionPlan", "exportLogs", "clearLogs"]);

test("every action is registered for parameter rejection logging unless explicitly exempted", () => {
  const names = Object.keys(Actions);
  const missing = names.filter(name => !PARAM_LOG_META[name] && !UNLOGGED_ACTIONS.has(name));
  const stale = [...UNLOGGED_ACTIONS].filter(name => !names.includes(name) || PARAM_LOG_META[name]);
  const unknown = Object.keys(PARAM_LOG_META).filter(name => !names.includes(name));
  expect({ missing, stale, unknown }).toEqual({ missing: [], stale: [], unknown: [] });
});

test("the group list and the merged action table describe the same actions", () => {
  const names=Object.values(actionGroups).flatMap(group=>Object.keys(group));
  expect(names.sort()).toEqual(Object.keys(Actions).sort());
  expect(Object.keys(actionLayers)).toEqual(Object.keys(actionGroups));
  expect(Object.keys(layerLabels).sort()).toEqual([...new Set(Object.values(actionLayers))].sort());
  for(const group of Object.values(actionGroups)){
    for(const [name,definition] of Object.entries(group)){
      const registered=(Actions as Record<string,typeof definition>)[name]!;
      // Parameter logging wraps the original validator in a union.
      const request=registered.request;
      const strict=PARAM_LOG_META[name] && request instanceof z.ZodUnion ? request.options[0] : request;
      expect(strict).toBe(definition.request);
      expect(registered.response).toBe(definition.response);
    }
  }
});

test("business errors are classified as rejected regardless of message language", () => {
  expect(classifyError(new BusinessError("case is closed"))).toBe("rejected");
  expect(classifyError(new Error("ENOENT: no such file"))).toBe("failed");
  expect(classifyError(new Error("案件已结案"))).toBe("rejected");
});
