import { testDir } from "../scripts/lib/test-work.mjs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { openHistoricalFixture } from "./fixtures/historical-backup";

type App = Awaited<ReturnType<typeof createApplication>>;
type Cause = { unit_id: string | null; system_id: string | null; unit_version: string | null; unit_content_hash: string | null };
type Case = { id: number; status: string; updated_at: string; candidate_causes: Cause[];
  proposal: { unit_id: string; target_version: string; target_content_hash: string } | null };
type Unit = { content_hash: string; open_case_ids: number[]; review_warnings: { case_id: number }[] };

const root = resolve(import.meta.dir, "..");
let app: App;
let restored: App | undefined;
let slug = "";
let unitId = "";
const anchor = { frame: 30, x: 0.25, y: 0.75, output_ref: "viz3d-run/trial/render-hero4.png", media_time: null };
const annotate = async (kind: "problem" | "keep", text: string) => ((await app.call("createAnnotation", {
  project_id: 2, run_id: 2, batch_id: "batch-3", output_label: "正式渲染静帧 render-hero4.png（1280×720，t=1.0s）",
  address: "comp.hero", kind, text, anchor,
})).data as { id: number }).id;
const read = async (id: number, on: App = app) =>
  (await on.call("getReviewCase", { id })).data as { case: Case; proposal_state: { stale: boolean; reason: string } | null };
const unit = async () => ((await app.call("getDesignUnit", { id: unitId, system_id: "core" })).data as { unit: Unit }).unit;

beforeAll(async () => {
  app = await openHistoricalFixture(root, testDir("review-v2"));
  slug = "review-fixture-renderer";
  await app.call("upsertCapability", { slug, name: "验收用几何工具", description: "测试用渲染单元", version: "1.0",
    repo_url: "", license: "", attribution: "", kind: "tool", interfaces: [], inputs: "", outputs: "",
    checks: [], triggers: [], status: "registered-manual", notes: "" });
  unitId = `tools/capability.${slug.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "")}`;
});
afterAll(() => {
  restored?.reader.raw.close(); restored?.raw.close();
  app.reader.raw.close(); app.raw.close();
});

test("annotation tags classify problems without changing the annotation and summarize repeats", async () => {
  const a = await annotate("problem", "球体边缘锯齿");
  const b = await annotate("problem", "圆柱边缘锯齿");
  await expect(app.call("setAnnotationTags", { annotation_id: 999999, tags: ["edge_aliasing"] })).rejects.toThrow("不存在");
  await expect(app.call("setAnnotationTags", { annotation_id: a, tags: ["Edge Aliasing"] })).rejects.toThrow("参数校验拒绝");
  const set = (await app.call("setAnnotationTags", { annotation_id: a, tags: ["edge_aliasing", "geometry", "edge_aliasing"] })).data as { tags: string[] };
  expect(set.tags).toEqual(["edge_aliasing", "geometry"]);
  await app.call("setAnnotationTags", { annotation_id: b, tags: ["edge_aliasing"] });
  type Listed = { annotations: { annotation_id: number; run_id: number }[]; summary: { tag: string; annotation_count: number; run_count: number }[] };
  const listed = (await app.call("listAnnotationTags", { tag: "edge_aliasing" })).data as Listed;
  expect(listed.annotations.map(item => item.annotation_id)).toEqual([a, b]);
  expect(listed.summary.find(item => item.tag === "edge_aliasing")).toEqual({ tag: "edge_aliasing", annotation_count: 2, run_count: 1 });
  await app.call("setAnnotationTags", { annotation_id: b, tags: [] });
  expect(((await app.call("listAnnotationTags", { tag: "edge_aliasing" })).data as Listed).annotations.map(item => item.annotation_id)).toEqual([a]);
  const annotation = ((await app.call("listAnnotations", { run_id: 2 })).data as { annotations: { id: number; text: string }[] }).annotations.find(item => item.id === a)!;
  expect(annotation.text).toBe("球体边缘锯齿");
});

test("revision proposals bind the unit version and content hash and expire when the unit changes before confirmation", async () => {
  const problem = await annotate("problem", "工具渲染分段不足");
  const execution = { layer: "execution", description: "按冻结任务包执行", confidence: "ruled_out", supporting_evidence: ["回执齐全"] };
  const suspect = { layer: "tool", description: "默认分段不足", unit_id: unitId, confidence: "likely", supporting_evidence: ["小样对照"] };
  const proposal = { unit_id: unitId, change: "提高默认几何分段", not_changed: "材质与灯光", side_effects: "渲染耗时增加", rollback: "恢复旧默认值", acceptance: "同帧锯齿消失" };
  const open = async (title: string) => ((await app.call("openReviewCase", { kind: "defect", title, annotation_ids: [problem] })).data as { id: number }).id;

  const first = await open("分段不足 A");
  let record = (await read(first)).case;
  await expect(app.call("recordReviewFinding", { id: first, expected_updated_at: record.updated_at, candidate_causes: [{ ...suspect, unit_id: "tools/no-such" }] })).rejects.toThrow("不存在");
  await expect(app.call("proposeUnitRevision", { id: first, expected_updated_at: record.updated_at, proposal })).rejects.toThrow("未定位");
  await app.call("recordReviewFinding", { id: first, expected_updated_at: record.updated_at, candidate_causes: [execution, suspect], verdict: "verified" });
  record = (await read(first)).case;
  const before = await unit();
  const bound = record.candidate_causes.find(cause => cause.unit_id === unitId)!;
  expect(bound).toMatchObject({ system_id: "core", unit_content_hash: before.content_hash });
  expect(bound.unit_version).toBeTruthy();
  expect(before.open_case_ids).toContain(first);
  expect(before.review_warnings.map(item => item.case_id)).toContain(first);
  const underReview = (await app.call("listDesignUnits", { under_review: true, limit: 200 })).data as { units: { id: string }[] };
  expect(underReview.units.map(item => item.id)).toContain(unitId);

  await expect(app.call("proposeUnitRevision", { id: first, expected_updated_at: record.updated_at, proposal: { ...proposal, unit_id: "algorithms/music-beats" } })).rejects.toThrow("候选归因");
  const proposed = (await app.call("proposeUnitRevision", { id: first, expected_updated_at: record.updated_at, proposal })).data as { status: string; updated_at: string; target_content_hash: string };
  expect(proposed).toMatchObject({ status: "awaiting_approval", target_content_hash: before.content_hash });
  expect((await read(first)).proposal_state).toMatchObject({ stale: false });
  await app.call("resolveReviewCase", { id: first, expected_updated_at: proposed.updated_at, decision: "confirm", note: "同意修订" });
  expect((await unit()).open_case_ids).not.toContain(first);

  const second = await open("分段不足 B");
  record = (await read(second)).case;
  await app.call("recordReviewFinding", { id: second, expected_updated_at: record.updated_at, candidate_causes: [execution, suspect], verdict: "suspected" });
  record = (await read(second)).case;
  let latest = (await app.call("proposeUnitRevision", { id: second, expected_updated_at: record.updated_at, proposal })).data as { updated_at: string };
  app.raw.query("UPDATE capabilities SET description = description || '（已修订）' WHERE slug = ?").run(slug);
  const state = (await read(second)).proposal_state!;
  expect(state.stale).toBe(true);
  expect(state.reason).toContain("内容已变化");
  await expect(app.call("resolveReviewCase", { id: second, expected_updated_at: latest.updated_at, decision: "confirm", note: "确认" })).rejects.toThrow("已失效");
  latest = (await app.call("proposeUnitRevision", { id: second, expected_updated_at: latest.updated_at, proposal, note: "按修订后的能力重新评估" })).data as { updated_at: string };
  expect((await read(second)).proposal_state).toMatchObject({ stale: false });
  const confirmed = (await app.call("resolveReviewCase", { id: second, expected_updated_at: latest.updated_at, decision: "confirm", note: "确认" })).data as { status: string };
  expect(confirmed.status).toBe("confirmed");
});

test("proposals and annotation tags survive export and import", async () => {
  const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
  restored = await createApplication(root, testDir("review-v2-restored"), false);
  const target = restored;
  await target.call("importAll", { json: exported.json });
  const cases = ((await app.call("listReviewCases", {})).data as { cases: { id: number }[] }).cases;
  expect(cases.length).toBeGreaterThan(0);
  for (const item of cases) expect((await read(item.id, target)).case).toEqual((await read(item.id)).case);
  expect((await target.call("listAnnotationTags", {})).data).toEqual((await app.call("listAnnotationTags", {})).data);
});
