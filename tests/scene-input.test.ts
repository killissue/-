import { test } from "bun:test";
import assert from "node:assert/strict";
import { type Ctx, z } from "../runtime/actions";
import { withParamRejectLog } from "../server/src/actions/lib/audit";
import { sceneAddresses, sceneInput } from "../server/src/actions/lib/scene";
import { sceneActions } from "../server/src/actions/scenes";

test("upsertScene 公开参数使用 intent，任务包地址保留 why", () => {
  const action = sceneActions.upsertScene;
  assert.match(action.description, /intent/);
  const schema = z.toJSONSchema(action.publicRequest ?? action.request, { io: "input" });
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(sceneInput.parse({ project_id: 1, intent: "看清落点" }), { project_id: 1, intent: "看清落点" });
  assert.ok(sceneAddresses("intro", []).includes("intro.why"));
});

test("upsertScene 接受前端差量更新，保留显式清空和嵌套默认值", () => {
  const patch = { project_id: 1, id: 2, sound: "", marks: [{ name: "hit", frame: 8, note: "" }] };
  assert.deepEqual(sceneInput.parse(patch), {
    ...patch, marks: [{ ...patch.marks[0], prompt: "", skillId: "" }],
  });
});

test("upsertScene 拒绝 why 和拼错的字段，错误点名但不包含提交内容", async () => {
  const action = withParamRejectLog("upsertScene", sceneActions.upsertScene);
  const logs: { result: string; detail: string }[] = [];
  const ctx = {
    db: () => ({
      insert: () => ({ values: (row: typeof logs[number]) => logs.push(row) }),
      select: () => ({ from: () => ({ orderBy: () => [], where: () => ({ limit: () => [] }) }) }),
    }),
  } as unknown as Ctx;
  const invalid = [
    { project_id: 1, why: "保密内容" },
    { project_id: 1, id: 2, intent: "保密内容", why: "冲突内容" },
    { project_id: 1, id: 2, titlle: "保密内容", dur: 30 },
  ];
  for (const input of invalid) {
    const args = action.request.parse(input);
    await assert.rejects(async () => action.handler(ctx, args), "why" in input ? /why.*intent/ : /titlle.*dur/);
  }
  assert.equal(logs.length, invalid.length);
  for (const row of logs) {
    assert.equal(row.result, "rejected");
    assert.doesNotMatch(row.detail, /保密内容|冲突内容/);
  }
});
