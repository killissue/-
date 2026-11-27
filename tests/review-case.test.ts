import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { openHistoricalFixture } from "./fixtures/historical-backup";

type App = Awaited<ReturnType<typeof createApplication>>;
type Case = { id: number; status: string; verdict: string; updated_at: string; run_ids: number[]; batch_ids: string[];
  project_id: number | null; task_pack_hashes: Record<string, string>; annotation_ids: number[]; experiments: unknown[];
  resolution: { decision: string; by: string } | null };

const root = resolve(import.meta.dir, "..");
let app: App;
let restored: App | undefined;
const anchor = { frame: 30, x: 0.25, y: 0.75, output_ref: "viz3d-run/trial/render-hero4.png", media_time: null };
const annotate = async (kind: "problem" | "keep", text: string) => ((await app.call("createAnnotation", {
  project_id: 2, run_id: 2, batch_id: "batch-3", output_label: "正式渲染静帧 render-hero4.png（1280×720，t=1.0s）",
  address: "comp.hero", kind, text, anchor,
})).data as { id: number }).id;
const read = async (id: number, on: App = app) => ((await on.call("getReviewCase", { id })).data as { case: Case }).case;
const executionCleared = { layer: "execution", description: "按冻结任务包与 67js 约定执行", confidence: "ruled_out",
  supporting_evidence: ["执行单 #2 小目标全部完成，回执齐全"] };
const toolLikely = { layer: "tool", description: "正式渲染几何分段不足", capability_slug: "viz3d", confidence: "likely",
  supporting_evidence: ["提高分段的小样锯齿消失"] };
const experiment = { variable: "球体与圆柱分段", held_constant: ["内容", "种子", "67js 版本", "评价口径"],
  result: "锯齿明显减少", basis: "同帧对照截图", outcome: "supports" };

beforeAll(async () => { app = await openHistoricalFixture(root, mkdtempSync(resolve(root, "work/review-case-"))); });
afterAll(() => { app.raw.close(); restored?.raw.close(); });

test("a defect case links annotations, runs, batches and frozen task packs and follows the confirmation flow", async () => {
  const problem = await annotate("problem", "球体边缘有锯齿");
  await expect(app.call("openReviewCase", { kind: "defect", title: "空案件" })).rejects.toThrow("至少需要一项证据");
  await expect(app.call("openReviewCase", { kind: "defect", title: "无效批注", annotation_ids: [999999] })).rejects.toThrow("批注不存在");
  await expect(app.call("openReviewCase", { kind: "defect", title: "批次不符", annotation_ids: [problem], batch_ids: ["batch-404"] })).rejects.toThrow("批次不属于");

  const { id } = (await app.call("openReviewCase", { kind: "defect", title: "边缘锯齿", fingerprint: "edge_aliasing",
    annotation_ids: [problem], observations: [{ ref: anchor.output_ref, location: "frame 30", text: "球体轮廓阶梯状" }] })).data as { id: number };
  let record = await read(id);
  expect(record).toMatchObject({ status: "open", verdict: "undetermined", project_id: 2, run_ids: [2], batch_ids: ["batch-3"], annotation_ids: [problem] });
  expect(record.task_pack_hashes["2"]).toMatch(/^[0-9a-f]{64}$/);
  await expect(app.call("openReviewCase", { kind: "defect", title: "重复", fingerprint: "edge_aliasing", annotation_ids: [problem] })).rejects.toThrow(`未结案件 #${id}`);

  await expect(app.call("recordReviewFinding", { id, expected_updated_at: "2000-01-01T00:00:00.000Z", note: "旧版本" })).rejects.toThrow("已被更新");
  await expect(app.call("recordReviewFinding", { id, expected_updated_at: record.updated_at, candidate_causes: [toolLikely], verdict: "verified" })).rejects.toThrow("执行层已排除");
  await expect(app.call("recordReviewFinding", { id, expected_updated_at: record.updated_at, experiments: [{ ...experiment, comparison_id: 999999 }] })).rejects.toThrow("方案对比不存在");
  await expect(app.call("resolveReviewCase", { id, expected_updated_at: record.updated_at, decision: "confirm", note: "还没提交" })).rejects.toThrow("待确认");

  const written = (await app.call("recordReviewFinding", { id, expected_updated_at: record.updated_at,
    candidate_causes: [executionCleared, toolLikely], experiments: [experiment], verdict: "verified", submit_for_approval: true })).data as { status: string; updated_at: string };
  expect(written.status).toBe("awaiting_approval");
  record = await read(id);
  expect(record.experiments).toHaveLength(1);

  const resolved = (await app.call("resolveReviewCase", { id, expected_updated_at: record.updated_at, decision: "confirm", note: "同意修订 67js 默认分段" })).data as { status: string; updated_at: string };
  expect(resolved.status).toBe("confirmed");
  await expect(app.call("recordReviewFinding", { id, expected_updated_at: resolved.updated_at, note: "确认后补充" })).rejects.toThrow("已确认");
  await expect(app.call("resolveReviewCase", { id, expected_updated_at: resolved.updated_at, decision: "reject", note: "改主意" })).rejects.toThrow("只能结案");
  const closed = (await app.call("resolveReviewCase", { id, expected_updated_at: resolved.updated_at, decision: "close", note: "修订已发布" })).data as { status: string };
  expect(closed.status).toBe("closed");
  expect((await read(id)).resolution).toMatchObject({ decision: "close", by: "user" });
  expect((app.raw.query("SELECT count(*) AS n FROM op_logs WHERE module = 'reviewcase' AND result = 'success'").get() as { n: number }).n).toBeGreaterThanOrEqual(4);
});

test("a strength case needs a keep annotation and a supporting experiment before it can be confirmed", async () => {
  const profile = { goal: "按压反馈自然", conditions: "短促交互动效", means: "颜色滞后与阴影联动", failure_bounds: "长时间悬停不适用", evidence: "对照小样" };
  const problem = await annotate("problem", "对照用问题批注");
  const weak = ((await app.call("openReviewCase", { kind: "strength", title: "缺少用户认可", annotation_ids: [problem] })).data as { id: number }).id;
  let record = await read(weak);
  await expect(app.call("recordReviewFinding", { id: weak, expected_updated_at: record.updated_at, submit_for_approval: true })).rejects.toThrow("五元描述");
  await app.call("recordReviewFinding", { id: weak, expected_updated_at: record.updated_at, strength_profile: profile, experiments: [experiment], submit_for_approval: true });
  record = await read(weak);
  await expect(app.call("resolveReviewCase", { id: weak, expected_updated_at: record.updated_at, decision: "confirm", note: "确认" })).rejects.toThrow("keep");

  const keep = await annotate("keep", "陶瓷按钮的按压质感很好");
  const strong = ((await app.call("openReviewCase", { kind: "strength", title: "陶瓷按钮按压反馈", annotation_ids: [keep] })).data as { id: number }).id;
  record = await read(strong);
  await app.call("recordReviewFinding", { id: strong, expected_updated_at: record.updated_at, strength_profile: profile, submit_for_approval: true });
  record = await read(strong);
  await expect(app.call("resolveReviewCase", { id: strong, expected_updated_at: record.updated_at, decision: "confirm", note: "确认" })).rejects.toThrow("对照实验");
  await app.call("resolveReviewCase", { id: strong, expected_updated_at: record.updated_at, decision: "reject", note: "先驳回，补实验后另立" });
  expect((await read(strong)).status).toBe("rejected");

  const listed = (await app.call("listReviewCases", { kind: "strength" })).data as { total: number; cases: { id: number; status: string }[] };
  expect(listed.cases.map(item => item.id).sort()).toEqual([weak, strong].sort());
  expect(((await app.call("listReviewCases", { status: "closed" })).data as { total: number }).total).toBe(1);
});

test("review cases survive export and import with their evidence chain", async () => {
  const before = ((await app.call("listReviewCases", {})).data as { cases: { id: number }[] }).cases;
  const exported = (await app.call("exportAll", { include_logs: false })).data as { json: string };
  restored = await createApplication(root, mkdtempSync(resolve(root, "work/review-case-restored-")), false);
  await restored.call("importAll", { json: exported.json });
  const target = restored;
  for (const item of before) expect(await read(item.id, target)).toEqual(await read(item.id));
});
