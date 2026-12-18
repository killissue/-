import { test } from "bun:test";
import assert from "node:assert/strict";
import { z, type ActionsModule } from "../runtime/actions";
import { describeActions, readActionCatalog } from "../runtime/action-catalog";
import { actionCatalogPath, parseDirectorArgs } from "../scripts/director-args.mjs";

const action = { description: "公开说明", request: z.object({ internal: z.string() }),
  publicRequest: z.object({ id: z.number() }), response: z.string(), handler: () => "" };
const actions = { first: action, other: action, last: action };
const groups = { projects: { last: action, first: action }, runs: { other: action } };
function read(query: string, table: ActionsModule = actions) {
  return readActionCatalog(table, groups, new URLSearchParams(query));
}
function cli(...args: string[]) {
  const options = parseDirectorArgs(["actions", ...args]);
  assert.ok(options);
  return actionCatalogPath(options);
}

test("actions defaults to summaries and keeps the old HTTP contract and explicit schema path", () => {
  assert.equal(cli(), "/api/actions");
  assert.equal(cli("--schema"), "/api/actions?schema=1");
  assert.equal(cli("--name", "first"), "/api/actions?schema=1&name=first");
  assert.deepEqual(read(""), { actions: describeActions(actions) });
  assert.deepEqual(read("schema=1"), { actions: describeActions(actions, true) });
  assert.deepEqual(read("name=first"), { actions: [{ name: "first", description: "公开说明" }] });
  assert.deepEqual(read("schema=1&name=first"), { actions: [{
    name: "first", description: "公开说明",
    request: z.toJSONSchema(action.publicRequest, { io: "input" }), response: z.toJSONSchema(action.response),
  }] });
});

test("group discovery and paging follow the public registry order and skip off-page schema work", () => {
  assert.equal(cli("--groups"), "/api/actions?groups=1");
  assert.deepEqual(read("groups=1"), { groups: [{ name: "projects", count: 2 }, { name: "runs", count: 1 }] });
  const url = cli("--group", "projects", "--schema", "--limit", "1", "--offset", "0");
  assert.equal(url, "/api/actions?schema=1&group=projects&limit=1&offset=0");
  const skipped = { ...action, get response(): never { throw new Error("unexpected schema read"); } };
  assert.deepEqual(read(url.split("?")[1]!, { ...actions, other: skipped, last: skipped }), {
    group: "projects", total: 2, offset: 0, nextOffset: 1, actions: describeActions(actions, true, "first"),
  });
  assert.deepEqual(read("group=projects&offset=1"), {
    group: "projects", total: 2, offset: 1, nextOffset: null, actions: describeActions(actions, false, "last"),
  });
  assert.deepEqual(read("limit=5&offset=3"), { total: 3, offset: 3, nextOffset: null, actions: [] });
});

test("invalid group, pagination and mixed single-action requests fail explicitly", () => {
  for (const query of ["group=constructor", "group=__proto__", "name=toString", "limit=0", "limit=101",
    "offset=-1", "offset=1.1", "offset=9007199254740992", "group=runs&group=projects", "groups&schema", "name=first&limit=1"])
    assert.throws(() => read(query));
  for (const args of [["--limit", "0"], ["--offset", "-1"], ["--schema", "--schema"], ["--group"],
    ["--groups", "--schema"], ["--name", "first", "--group", "projects"]])
    assert.throws(() => cli(...args));
});
