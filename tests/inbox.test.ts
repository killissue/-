import { test, expect } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
type Cursor = { run_id: number | null; entries: Record<string, string> };
type Inbox = { cursor: Cursor; items: { annotation: { id: number; req_version: number; comments: { body: string }[] } }[]; has_more: boolean; removed_ids: number[] };
test("incremental inbox keeps unread pages, detects revisions and comments, and isolates run cursors", async () => {
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, mkdtempSync(resolve(root, "work/inbox-tests-")), false);
  try {
    const project = (await app.call("createProject", { name: "inbox", goal: "", script: "" })).data as { id: number };
    const run = (await app.call("createRun", { project_id: project.id })).data as { id: number };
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
    await app.call("deleteRun", { id: run.id });
    const deleted = await read(discussion.cursor); expect(deleted.removed_ids).toEqual(ids); expect(deleted.cursor.entries).toEqual({});
  } finally { app.raw.close(); }
});
