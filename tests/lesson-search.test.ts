import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { LESSON_SEARCH_FIELDS, lessonQueryTerms, searchLessonResources, type LessonResource } from "../shared/lesson-search";

const root = resolve(import.meta.dir, "..");
const resource = (id: number, patch: Partial<LessonResource> = {}): LessonResource => ({ id, status: "candidate", rule: `规则 ${id}`, why: "原因", check_text: "检查", triggers: [], fail_reason: "", source_project: "来源", updated_at: "2026-11-17T00:00:00.000Z", ...patch });

test("lesson resource search covers every field, segments Chinese phrases and matches English tokens case-insensitively", () => {
  const byField = LESSON_SEARCH_FIELDS.map((field, index) => resource(index + 1, field === "triggers" ? { triggers: [`marker${index}`] } : { [field]: `marker${index}` }));
  for (const [index, field] of LESSON_SEARCH_FIELDS.entries()) {
    const result = searchLessonResources(byField, { query: `MARKER${index}` });
    expect(result.lessons.map(lesson => lesson.id)).toEqual([index + 1]);
    expect(result.lessons[0]!.matched_fields).toEqual([field]);
    expect(result.lessons[0]!.matched_terms).toEqual([`marker${index}`]);
  }
  const chinese = [resource(8, { rule: "视频导出需要保护旧文件", why: "避免覆盖已有视频", triggers: ["Remotion", "导出"] }), resource(9, { rule: "色彩对比", why: "明暗配色" })];
  const result = searchLessonResources(chinese, { query: "如何避免覆盖旧视频的文件" });
  expect(result.lessons.map(lesson => lesson.id)).toEqual([8]);
  expect(result.query_terms).toContain("覆盖");
  expect(result.query_terms).not.toContain("如何");
  expect(result.query_terms).not.toContain("的");
  expect(searchLessonResources(chinese, { query: "remotion" }).lessons[0]!.id).toBe(8);
  expect(searchLessonResources([resource(1, { rule: "detail fail" })], { query: "AI" }).total).toBe(0);
  expect(lessonQueryTerms("Remotion REMOTION")).toEqual(["remotion"]);
});

test("ranking, all-status counts and offset pages are deterministic without unrelated fallback", () => {
  const resources = [resource(2, { rule: "guard", status: "verified" }), resource(5, { rule: "guard", status: "failed", fail_reason: "fixture" }), resource(9, { rule: "other", why: "guard" })];
  const first = searchLessonResources(resources, { query: "guard", limit: 1 });
  expect(first.lessons.map(lesson => lesson.id)).toEqual([5]);
  expect(first.lessons[0]!.score).toBe(28);
  expect(first).toMatchObject({ total: 3, has_more: true, next_offset: 1, counts: { candidate: 1, verified: 1, failed: 1 }, counts_scope: "query_matches_before_status_filter" });
  expect(searchLessonResources(resources, { query: "guard", limit: 1, offset: 1 }).lessons.map(lesson => lesson.id)).toEqual([2]);
  expect(searchLessonResources(resources, { query: "guard", limit: 1, offset: 2 })).toMatchObject({ has_more: false, next_offset: null });
  expect(searchLessonResources([...resources].reverse(), { query: "guard" }).lessons.map(lesson => lesson.id)).toEqual([5, 2, 9]);
  const filtered = searchLessonResources(resources, { query: "guard", status: "candidate" });
  expect(filtered.total).toBe(1);
  expect(filtered.counts).toEqual(first.counts);
  expect(searchLessonResources(resources, { query: "" }).lessons.map(lesson => lesson.id)).toEqual([9, 5, 2]);
  for (const query of ["unrelatedmarker", "如何的了", "???"]) {
    const empty = searchLessonResources(resources, { query });
    expect(empty).toMatchObject({ matching: "keywords", total: 0, has_more: false, next_offset: null, lessons: [] });
  }
  expect(searchLessonResources(resources, { query: "如何的了" }).matching_note).toContain("有效关键词");
  expect(searchLessonResources(resources, { query: "", offset: 10 })).toMatchObject({ total: 3, lessons: [], next_offset: null });
});

test("continuous single Han segments form query words without matching unrelated file or component characters", () => {
  const terms = lessonQueryTerms("如何选择插件");
  expect(terms).toContain("插件");
  expect(terms).not.toContain("插");
  expect(terms).not.toContain("件");
  const files = [resource(7, { rule: "文件按批次保存" }), resource(8, { rule: "零件标记保留" })];
  const all = [...files, resource(9, { rule: "按任务选择插件" })];
  expect(searchLessonResources(all, { query: "如何选择插件" }).lessons.map(lesson => lesson.id)).toEqual([9]);
  expect(searchLessonResources(files, { query: "如何选择插件" }).total).toBe(0);
  expect(lessonQueryTerms("件")).toEqual(["件"]);
  expect(searchLessonResources(files, { query: "件" }).lessons.map(lesson => lesson.id)).toEqual([8, 7]);
  expect(lessonQueryTerms("Remotion v2 H264 插件")).toEqual(["remotion", "v2", "h264", "插件"]);
});

test("compact excerpts expose truncation, nearby matching text and a full-detail pointer without changing source records", () => {
  const lessons = [resource(3, { rule: "长规则".repeat(80), why: `${"背景".repeat(200)}定位关键词${"结束".repeat(200)}`, source_project: "来源".repeat(100) })];
  const before = JSON.stringify(lessons);
  const result = searchLessonResources(lessons, { query: "定位关键词" });
  const item = result.lessons[0]!;
  expect(Array.from(item.rule).length).toBeLessThanOrEqual(160);
  expect(Array.from(item.source_project).length).toBeLessThanOrEqual(120);
  expect(Array.from(item.excerpt).length).toBeLessThanOrEqual(240);
  expect(item.excerpt).toContain("定位关键词");
  expect(item.truncated).toBe(true);
  expect(item.read_more).toEqual({ action: "getLesson", args: { id: 3 } });
  expect(item).not.toHaveProperty("why");
  expect(JSON.stringify(lessons)).toBe(before);
});

test("search/get actions are read-only across every status, preserve frozen task packs and reject invalid parameters with audit logs", async () => {
  const app = await createApplication(root, testDir("lesson-search-tests"), false);
  try {
    const ids: number[] = [];
    for (const status of ["candidate", "verified", "failed"] as const) ids.push(((await app.call("upsertLesson", { rule: `资源 ${status}`, why: "Remotion rendering", check_text: "检查产物", triggers: ["Remotion"], status, fail_reason: status === "failed" ? "避免覆盖" : "", source_project: "检索验收" })).data as { id: number }).id);
    const project = (await app.call("createProject", { name: "frozen resource test", goal: "", script: "" })).data as { id: number };
    const run = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id })).data as { id: number };
    const before = app.raw.query("SELECT * FROM lessons ORDER BY id").all();
    const pack = app.raw.query("SELECT task_pack_json FROM runs WHERE id=?").get(run.id);
    const logs = () => (app.raw.query("SELECT count(*) AS n FROM op_logs").get() as { n: number }).n;
    const beforeLogs = logs();
    const search = (await app.call("searchLessons", { query: "remotion" })).data as { lessons: { id: number; status: string }[]; total: number; limit: number; counts: Record<string, number> };
    expect(search.total).toBe(3);
    expect(search.limit).toBe(8);
    expect(search.lessons.map(lesson => lesson.status).sort()).toEqual(["candidate", "failed", "verified"]);
    expect(search.counts).toEqual({ candidate: 1, verified: 1, failed: 1 });
    for (const id of ids) expect((await app.call("getLesson", { id })).data).toMatchObject({ lesson: { id, why: "Remotion rendering", check_text: "检查产物", source_project: "检索验收" } });
    expect((await app.call("searchLessons", {})).data).toMatchObject({ total: 3, matching: "directory" });
    expect((await app.call("listLessons", { status: "candidate" })).data).toMatchObject({ lessons: [{ status: "candidate" }] });
    expect(app.raw.query("SELECT * FROM lessons ORDER BY id").all()).toEqual(before);
    expect(app.raw.query("SELECT task_pack_json FROM runs WHERE id=?").get(run.id)).toEqual(pack);
    expect(logs()).toBe(beforeLogs);
    await expect(app.call("getLesson", { id: ids.at(-1)! + 1000 })).rejects.toThrow("不存在");
    for (const args of [{ query: "x".repeat(501) }, { query: 1 }, { limit: 0 }, { limit: 51 }, { offset: -1 }, { status: "all" }, null]) {
      const count = logs();
      await expect(app.call("searchLessons", args)).rejects.toThrow();
      expect(logs()).toBe(count + 1);
    }
    const count = logs();
    await expect(app.call("getLesson", { id: 0 })).rejects.toThrow();
    expect(logs()).toBe(count + 1);
    expect(app.raw.query("SELECT * FROM lessons ORDER BY id").all()).toEqual(before);
  } finally { app.raw.close(); }
});

test("task packs recall targeted lessons from the project goal and audiovisual plans", async () => {
  const app = await createApplication(root, testDir("lesson-task-pack"), false);
  try {
    const args = { name: "讲解片", goal: "准备普通话配音", script: "" };
    const { id: projectId } = (await app.call("createProject", args)).data as { id: number };
    const { id: runId } = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number };
    const storedPack = (id: number) => app.raw.query("SELECT task_pack_json FROM runs WHERE id=?").get(id) as { task_pack_json: string };
    const frozen = storedPack(runId).task_pack_json;
    const newLesson = async (phrase: string, status: "failed" | "verified" | "candidate") => {
      const { id } = (await app.call("upsertLesson", {
        rule: phrase, why: "验收样例", check_text: "检查试片", status, triggers: [phrase],
        fail_reason: status === "failed" ? "原方法导致返工" : "",
      })).data as { id: number };
      return id;
    };
    const failedVoice = await newLesson("普通话配音", "failed");
    const freshPack = async () => JSON.parse(((await app.call("buildTaskPack", { project_id: projectId })).data as { json: string }).json);
    expect((await freshPack()).knownFailures).toEqual([expect.objectContaining({ id: failedVoice, matchedBy: ["普通话配音"] })]);

    const failedMusic = await newLesson("背景音乐", "failed");
    const verifiedPalette = await newLesson("颜色分工", "verified");
    await newLesson("普通话配音", "candidate");
    await newLesson("全景航拍", "failed");
    await app.call("upsertScene", {
      project_id: projectId, title: "解释原理", slug: "intro", dur_frames: 60,
      intent: "解释操作与结果之间的关系", style: "节点明确颜色分工", sound: "加入独立的背景音乐",
      camera: "", motion: "", material: "", keep: "", avoid: "", layers: [], marks: [], cues: [],
    });
    const expected = {
      knownFailures: [
        expect.objectContaining({ id: failedVoice, matchedBy: ["普通话配音"] }),
        expect.objectContaining({ id: failedMusic, matchedBy: ["背景音乐"] }),
      ],
      lessons: [expect.objectContaining({ id: verifiedPalette, matchedBy: ["颜色分工"] })],
    };
    expect(await freshPack()).toMatchObject(expected);
    const { id: nextRunId } = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: projectId })).data as { id: number };
    expect(JSON.parse(storedPack(nextRunId).task_pack_json)).toMatchObject(expected);
    expect(storedPack(runId).task_pack_json).toBe(frozen);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});
