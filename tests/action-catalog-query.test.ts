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

test("canvas action sub-schemas keep the common request compact and disclose complete nested fields on demand",async()=>{
 const {Actions,actionGroups}=await import("../server/src/actions/index");
 const path=cli("--name","applyDesignSpace","--schema","sketch_draw");
 assert.equal(path,"/api/actions?schema=1&part=sketch_draw&name=applyDesignSpace");
 const result=readActionCatalog(Actions,actionGroups,new URLSearchParams(path.split("?")[1])) as any;
 assert.ok(Buffer.byteLength(JSON.stringify(result))<8000);
 assert.equal(result.actions[0].example.operation.step.phase,"stroke");
 assert.ok(result.actions[0].field_schemas.some((v:string)=>v.endsWith("sketch_draw.shape")));
 const whole=readActionCatalog(Actions,actionGroups,new URLSearchParams("schema=1&name=operateCreativeDraft&part=put_sketch")) as any;
 assert.ok(Buffer.byteLength(JSON.stringify(whole))<8000);
 const workspace=readActionCatalog(Actions,actionGroups,new URLSearchParams("schema=1&name=operateCreativeDraft&part=put_sketch.workspace")) as any;
 assert.ok(workspace.actions[0].request.properties.others.items.properties.paper);
 assert.ok(whole.actions[0].field_schemas.some((v:string)=>v.endsWith("put_sketch.group_layouts")));
 for(const part of ["sketch_draw.stroke","sketch_draw.shape","sketch_draw.changes","sketch_draw.script"]){
  const r=readActionCatalog(Actions,actionGroups,new URLSearchParams("schema=1&name=applyDesignSpace&part="+part)) as any;
  assert.ok(Buffer.byteLength(JSON.stringify(r))<8000,part);
  assert.ok(r.actions[0].request);
 }
});

test("single-action lookup folds oversized schemas and --schema full returns the complete contract", async () => {
  const { Actions, actionGroups } = await import("../server/src/actions/index");
  assert.equal(cli("--name", "applyDesignSpace", "--schema", "full"),
    "/api/actions?schema=1&part=full&name=applyDesignSpace");
  const readReal = (query: string) =>
    readActionCatalog(Actions, actionGroups, new URLSearchParams(query)) as any;

  const folded = readReal("schema=1&name=applyDesignSpace");
  assert.ok(Buffer.byteLength(JSON.stringify(folded)) < 4096);
  assert.equal(folded.actions[0].schema_folded, true);
  assert.ok(folded.actions[0].schema_bytes > 100_000);
  assert.deepEqual(folded.actions[0].request.fields,
    ["project_id", "expected_revision", "actor", "operation"]);
  assert.ok(folded.actions[0].request.variants.operation.includes("sketch_draw"));
  assert.ok(folded.actions[0].response.fields.includes("scenes"));
  assert.match(folded.actions[0].note, /--schema full/);

  // 请求小、响应大的动作只折响应，请求契约原样保留。
  const focus = readReal("schema=1&name=getRunFocus");
  assert.ok(focus.actions[0].request.properties.run_id);
  assert.equal(focus.actions[0].response.folded, true);
  assert.ok(focus.actions[0].response.fields.includes("run_id"));
  assert.ok(Buffer.byteLength(JSON.stringify(focus)) < 4096);

  // full 与折叠前逐字节一致；每个动作的默认单查都不再超过约 9.5KB。
  for (const name of ["applyDesignSpace", "getRunFocus", "listAnnotations"]) {
    assert.deepEqual(readReal(`schema=1&name=${name}&part=full`).actions,
      describeActions(Actions, true, name));
  }
  for (const name of Object.keys(Actions)) {
    const bytes = Buffer.byteLength(JSON.stringify(readReal(`schema=1&name=${name}`)));
    assert.ok(bytes < 10_000, `${name} default schema is ${bytes} bytes`);
  }
});
