// 动作契约快照：拆分 server/src/actions.ts 期间锁定对外接口。
// 比较动作名单，以及每个动作的描述、请求 JSON Schema、响应 JSON Schema 的哈希。
// 首次运行（快照不存在）时生成 tests/fixtures/action-contract.json。
// 有意改动接口后，用 UPDATE_ACTION_CONTRACT=1 bun test tests/action-contract.test.ts 更新快照。
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describeActions } from "../runtime/action-catalog";
import { Actions } from "../server/src/actions";

const snapshotPath = resolve(import.meta.dir, "fixtures/action-contract.json");
const additionsPath = resolve(import.meta.dir, "fixtures/action-contract-additions.json");
// 用户同意新增的动作：允许出现在当前名单里、但还不在快照中；已有动作仍必须逐字一致。
const approvedAdditions: string[] = existsSync(additionsPath) ? (JSON.parse(readFileSync(additionsPath, "utf8")) as { approved: string[] }).approved : [];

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
  expect(changed).toEqual([]);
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
