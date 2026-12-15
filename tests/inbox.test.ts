import { testDir } from "../scripts/lib/test-work.mjs";
import { test, expect } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { readReviewMailbox } from "../server/src/review-mailbox";
import { parseDirectorArgs } from "../scripts/director-args.mjs";
type Cursor = { run_id: number | null; entries: Record<string, string> };
type Inbox = { cursor: Cursor; items: { annotation: { id: number; req_version: number; comments: { body: string }[] } }[]; has_more: boolean; removed_ids: number[] };
test("incremental inbox keeps unread pages, detects revisions and comments, and isolates run cursors", async () => {
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, testDir("inbox-tests"), false);
  try {
    const project = (await app.call("createProject", { name: "inbox", goal: "", script: "" })).data as { id: number };
    const run = (await app.call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: project.id })).data as { id: number };
    await app.call("claimRun", { id: run.id, claimed_by: "test" }); await app.call("startRun", { id: run.id });
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) ids.push(((await app.call("createAnnotation", { project_id: project.id, run_id: run.id, text: `requirement ${i}`, kind: "change" })).data as { id: number }).id);
    const read = async (cursor: Cursor | null = null, limit = 20) => (await app.call("getReviewInbox", { run_id: run.id, cursor, limit })).data as Inbox;
    const first = await read(null, 1); expect(first.items).toHaveLength(1); expect(first.has_more).toBe(true);
    const second = await read(first.cursor); expect(second.items.map(item => item.annotation.id)).toEqual(ids.slice(1));
    const empty = await read(second.cursor); expect(empty.items).toHaveLength(0);
    await app.call("updateAnnotationRequirement", { id: ids[0], expected_req_version: 1, text: "revised" });
    const changed = await read(empty.cursor); expect(changed.items).toHaveLength(1); expect(changed.items[0]!.annotation.req_version).toBe(2);
    await app.call("addAnnotationComment", { annotation_id: ids[0], body: "new discussion", req_version: 2 });
    const discussion = await read(changed.cursor); expect(discussion.items).toHaveLength(1); expect(discussion.items[0]!.annotation.comments.at(-1)!.body).toBe("new discussion");
    await expect(app.call("getReviewInbox", { cursor: discussion.cursor })).rejects.toThrow("范围不匹配");
    await app.call("addRunBatch", { run_id: run.id, outputs: [{ label: "回应", ref: "deliverables/response.mp4" }], responds_to: [ids[0]], response_versions: { [ids[0]!]: 2 } });
    const priority = await read(null, 1);
    expect(priority.items.map(item => item.annotation.id)).toEqual([ids[1]!]);
    expect((await read(priority.cursor)).items.map(item => item.annotation.id)).toEqual([ids[2]!, ids[0]!]);
    await app.call("deleteRun", { id: run.id });
    const deleted = await read(discussion.cursor); expect(deleted.removed_ids).toEqual(ids); expect(deleted.cursor.entries).toEqual({});
  } finally { app.raw.close(); }
});

test("the workbench mailbox groups current video and text notes without consuming them", async () => {
  expect(parseDirectorArgs(["inbox", "--projects", "--all"])).toMatchObject({ projects: true });
  expect(() => parseDirectorArgs(["inbox", "--projects", "--seed"])).toThrow();
  expect(() => parseDirectorArgs(["inbox", "--projects", "--run", "4"])).toThrow();
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, testDir("inbox-tests"), false);
  try {
    const call = async (action: string, args: unknown) => (await app.call(action, args)).data;
    const create = async (name: string) => await call("createProject", { name, goal: "", script: "开场需要更短。" }) as { id: number };
    const footage = await create("首镜样片"), script = await create("年度回顾文案");
    await create("无修改要求的项目");
    const run = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id: footage.id }) as { id: number };
    await call("claimRun", { id: run.id, claimed_by: "test" });
    await call("startRun", { id: run.id });
    const read = () => readReviewMailbox(app.reader.db);
    expect(read().projects).toEqual([]);
    const video = await call("createAnnotation", { project_id: footage.id, run_id: run.id, kind: "change", text: "加快淡出" }) as { id: number };
    const review = await call("getProjectTextReview", { project_id: script.id }) as { version: { id: number } };
    const text = await call("createTextReviewNote", {
      project_id: script.id, range: { version_id: review.version.id, start: 0, end: 2 }, text: "这一句缩短"
    }) as { id: number };
    const found = read();
    expect(found.projects.map(project => project.project_id)).toEqual([footage.id, script.id]);
    expect(found.projects[0]?.items[0]).toMatchObject({
      source: "video", version: 1, href: "/?module=runs&run=" + run.id + "&annotation=" + video.id
    });
    expect(found.projects[1]?.items[0]).toMatchObject({ source: "text", quote: "开场", text: "这一句缩短" });
    expect(read()).toEqual(found);

    await call("addAnnotationComment", { annotation_id: video.id, body: "已回填链接", author: "Codex", req_version: 1 });
    expect(read().projects[0]?.items[0]).toMatchObject({ reply: { author: "Codex", body: "已回填链接" } });
    await call("updateAnnotationRequirement", { id: video.id, expected_req_version: 1, text: "先淡出再切" });
    await call("updateTextReviewNote", { project_id: script.id, note_id: text.id, expected_revision: 1,
      operation: { kind: "reply", author: "用户", body: "写得更口语" } });
    const changed = read();
    expect(changed.projects[0]?.items).toMatchObject([{ id: video.id, version: 2, text: "先淡出再切" }]);
    expect(changed.projects[0]?.items[0]?.reply).toBeUndefined();
    expect(changed.projects[1]?.items).toMatchObject([{ id: text.id, reply: { body: "写得更口语" } }]);
    await call("updateTextReviewNote", { project_id: script.id, note_id: text.id, expected_revision: 2,
      operation: { kind: "set_resolved", resolved: true } });
    expect(read().projects.map(project => project.project_id)).toEqual([footage.id]);
    await call("addRunBatch", { run_id: run.id, outputs: [{ label: "回应", ref: "deliverables/response.mp4" }], responds_to: [video.id], response_versions: { [video.id]: 2 } });
    expect(read().projects).toEqual([]);
  } finally { app.raw.close(); }
});
