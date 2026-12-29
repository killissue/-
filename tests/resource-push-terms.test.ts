import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { terms } from "../server/src/actions/lib/resource-push/terms";

const crossWordNoise = ["共小", "人黄", "昏正", "面挥"];

test("compound Chinese goals split into words, not cross-word bigrams", () => {
  const got = terms("公共小人黄昏正面挥手");
  for (const word of ["公共", "小人", "黄昏", "正面", "挥手"]) expect(got.has(word)).toBe(true);
  for (const noise of crossWordNoise) expect(got.has(noise)).toBe(false);
  const day = terms("公共小人的一天");
  expect(day.has("公共")).toBe(true);
  expect(day.has("小人")).toBe(true);
  expect(day.has("一天")).toBe(true);
  for (const noise of ["共小", "人的", "的一"]) expect(day.has(noise)).toBe(false);
});

test("domain generic words stay out of scoring, including fragments between them", () => {
  const got = terms("动画风格镜头");
  for (const word of ["动画", "风格", "镜头", "画风", "格镜", "动效", "视觉"]) expect(got.has(word)).toBe(false);
  const kept = terms("日式动画");
  expect(kept.has("动画")).toBe(false);
  expect(kept.has("日式")).toBe(true);
});

test("single-character snow exception is preserved", () => {
  expect(terms("雪").has("雪")).toBe(true);
  expect(terms("下雪的夜晚").has("雪")).toBe(true);
  expect(terms("雪人").has("雪")).toBe(true);
  expect(terms("黄昏").has("雪")).toBe(false);
});

test("compounds that segmentation splits next to one character still match themselves", () => {
  const art = terms("字符画");
  expect(art.has("字符")).toBe(true);
  expect([...art].some(term => term !== "字符")).toBe(true);
  const coffee = terms("冰咖啡");
  expect(coffee.has("咖啡")).toBe(true);
  expect(coffee.has("冰咖")).toBe(true);
  const puppet = terms("皮影戏");
  expect(puppet.has("皮影戏")).toBe(true);
  expect(puppet.has("皮影")).toBe(true);
  expect(puppet.has("影戏")).toBe(true);
});

const objectGraph = {
  nodes: [
    { id: "puppet", label: "皮影戏", kind: "object" },
    { id: "girl", label: "女孩", kind: "object" },
    { id: "beat", label: "钟琴音效在清晨响起然后慢慢停下", kind: "beat" },
  ],
  edges: [{ id: "look", kind: "looks_at", from: "girl", to: "puppet" }],
};

async function withApp(name: string, run: (call: (action: string, args: unknown) => Promise<any>) => Promise<void>) {
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, testDir(name), false, { libraryDir: join(root, "library") });
  const call = async (action: string, args: unknown) => (await app.call(action, args)).data as any;
  try { await run(call); }
  finally { app.reader.raw.close(); app.raw.close(); }
}

async function saveGraph(call: (action: string, args: unknown) => Promise<any>, project_id: number, nodes: typeof objectGraph.nodes) {
  const design = await call("getDesignSpace", { project_id });
  await call("applyDesignSpace", {
    project_id, expected_revision: design.revision, actor: "ai",
    operation: { kind: "script_relation_graph", graph: { nodes, edges: objectGraph.edges, script_version: design.script_version } },
  });
}

const refs = (push: { ref: string }[] | undefined) => (push ?? []).map(item => item.ref);

test("projects without a relation graph keep the same resource push", async () => {
  await withApp("push-graph-absent", async call => {
    const project = await call("createProject", { name: "无图谱", goal: "清晨散步", script: "女孩坐在长椅上" });
    const run = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试推荐" });
    expect(refs(run.resource_push)).toEqual([]);
    const graph = await call("getScriptRelationGraph", { project_id: project.id });
    expect(graph.status).toBe("absent");
  });
});

test("object node labels enrich general recall and beat nodes are ignored", async () => {
  await withApp("push-graph-object", async call => {
    const project = await call("createProject", { name: "对象词", goal: "清晨散步", script: "女孩坐在长椅上" });
    const before = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试推荐" });
    expect(refs(before.resource_push).some(ref => ref === "resource:code-animation-l24")).toBe(false);

    await saveGraph(call, project.id, objectGraph.nodes);
    const after = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试推荐" });
    expect(refs(after.resource_push)).toContain("resource:code-animation-l24");
    expect(refs(after.resource_push).some(ref => ref.includes("bell"))).toBe(false);
  });
});

test("beat-only graph does not change recall", async () => {
  await withApp("push-graph-beat", async call => {
    const project = await call("createProject", { name: "节拍词", goal: "清晨散步", script: "女孩坐在长椅上" });
    const design = await call("getDesignSpace", { project_id: project.id });
    await call("applyDesignSpace", {
      project_id: project.id, expected_revision: design.revision, actor: "ai",
      operation: { kind: "script_relation_graph", graph: {
        nodes: [
          { id: "girl", label: "女孩", kind: "object" },
          { id: "beat", label: "皮影戏开场", kind: "beat" },
          { id: "beat2", label: "女孩坐下", kind: "beat" },
        ],
        edges: [{ id: "order", kind: "before", from: "beat", to: "beat2" }],
        script_version: design.script_version,
      } },
    });
    const run = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试推荐" });
    expect(refs(run.resource_push)).not.toContain("resource:code-animation-l24");
  });
});

test("graph object terms survive a goal longer than 1500 characters", async () => {
  await withApp("push-graph-long", async call => {
    const goal = "清晨散步。" + "无关铺垫文字".repeat(400);
    expect(goal.length).toBeGreaterThan(1500);
    const project = await call("createProject", { name: "长目标", goal, script: "女孩坐在长椅上" });
    const before = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试推荐" });
    expect(refs(before.resource_push)).not.toContain("resource:code-animation-l24");
    await saveGraph(call, project.id, objectGraph.nodes);
    const after = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试推荐" });
    expect(refs(after.resource_push)).toContain("resource:code-animation-l24");
  });
});
