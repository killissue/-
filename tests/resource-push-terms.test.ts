import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { terms } from "../server/src/actions/lib/resource-push/terms";
import { retrievalTerms } from "../shared/retrieval-keywords.mjs";
import { searchResources } from "../runtime/ai-search.mjs";
import { findDesignResources } from "../shared/design-resources.mjs";
import { searchLessonResources, type LessonResource } from "../shared/lesson-search";
import { retrieveCatalogCandidates } from "../runtime/resource-retriever";
import { searchFilmTypes } from "../runtime/ai-search.mjs";
import { FILM_TYPES } from "../shared/film-types";

const root = resolve(import.meta.dir, "..");
const catalog = JSON.parse(readFileSync(resolve(root, "library/guides/design-assets/catalog.json"), "utf8")) as {
  resources: Array<{ id: string; title: string; kind: string; source: string; keywords?: string[]; summary?: string }>;
};
const verticalIds = ["code-animation-m32", "code-animation-l1", "code-animation-v15", "geo-kit-map-animations", "flat-science-animation", "code-animation-m12"];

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

test("竖屏站位 tokenizes into 竖屏 and 站位 for shared retrieval and resource-push", () => {
  expect(retrievalTerms("竖屏站位")).toEqual(expect.arrayContaining(["竖屏", "站位"]));
  expect(retrievalTerms("竖屏站位")).not.toEqual(["竖屏站位"]);
  const pushed = terms("竖屏站位");
  expect(pushed.has("竖屏")).toBe(true);
  expect(pushed.has("站位")).toBe(true);
});

test("catalog title self-recall stays complete after Intl.Segmenter tokenization", () => {
  expect(catalog.resources.length).toBeGreaterThanOrEqual(365);
  const missed: string[] = [];
  for (const asset of catalog.resources) {
    const titleTerms = terms(asset.title);
    const haystack = terms([asset.title, asset.id, ...(asset.keywords ?? [])].join(" "));
    if (![...haystack].some(term => titleTerms.has(term))) missed.push(asset.id);
  }
  expect(missed).toEqual([]);
});

test("director and catalog search return vertical-framing resources for 竖屏站位", () => {
  const directorHits = searchResources(catalog.resources, "竖屏站位", 12);
  expect(directorHits.total).toBeGreaterThan(0);
  expect(directorHits.results.some(item => verticalIds.includes(item.id) || /竖屏/.test(item.label))).toBe(true);

  const libraryHits = findDesignResources(catalog.resources as Parameters<typeof findDesignResources>[0], "竖屏站位");
  expect(libraryHits.some(item => verticalIds.includes(item.id))).toBe(true);

  const progressive = retrieveCatalogCandidates(catalog.resources, { query: "竖屏站位", stage: "visual", limit: 12 }, { root, library: resolve(root, "library") });
  expect(progressive.some(item => verticalIds.includes(item.id) || /竖屏/.test(item.title))).toBe(true);

  expect(searchFilmTypes(FILM_TYPES, "竖屏站位", 8).results.some(item => item.id === "social")).toBe(true);
});

test("lesson search recalls 竖屏 and 站位 records from the compound query 竖屏站位", () => {
  const lessons: LessonResource[] = [
    { id: 1, status: "verified", rule: "竖屏专用 光色安排", why: "竖屏布局", check_text: "9:16", triggers: ["竖屏"], fail_reason: "", source_project: "", updated_at: "2026-12-01T00:00:00.000Z" },
    { id: 2, status: "verified", rule: "角色站位与家具接触", why: "站位", check_text: "接触", triggers: ["站位"], fail_reason: "", source_project: "", updated_at: "2026-12-01T00:00:00.000Z" },
    { id: 3, status: "verified", rule: "无关配色", why: "", check_text: "", triggers: [], fail_reason: "", source_project: "", updated_at: "2026-12-01T00:00:00.000Z" },
  ];
  const result = searchLessonResources(lessons, { query: "竖屏站位" });
  expect(result.query_terms).toEqual(expect.arrayContaining(["竖屏", "站位"]));
  expect(result.lessons.map(item => item.id).sort()).toEqual([1, 2]);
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

test("resource-push recalls vertical-framing catalog items for a 竖屏站位 goal", async () => {
  await withApp("push-vertical-staging", async call => {
    const project = await call("createProject", { name: "竖屏站位", goal: "竖屏站位", script: "竖屏站位先算横向视场" });
    const run = await call("createRun", { project_id: project.id, scene_skip_reason: "仅测试推荐" });
    const pushed = refs(run.resource_push);
    expect(pushed.some(ref => verticalIds.some(id => ref === "resource:" + id) || /竖屏/.test(ref))).toBe(true);
  });
});
