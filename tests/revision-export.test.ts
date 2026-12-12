import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { editFrameAtOutputFrame, planVideoExport } from "../shared/export-timing.mjs";

const root = resolve(import.meta.dir, "..");
test("revision plan resolves each exact marked file, never switches to a newer batch, and flags the original when missing", async () => {
  const home = testDir("revision-original");
  const libraryDir = resolve(home, "library");
  const media = resolve(libraryDir, "试跑证据");
  mkdirSync(media, { recursive: true });
  writeFileSync(resolve(media, "a.mp4"), "first fixture");
  writeFileSync(resolve(media, "b.mp4"), "second fixture");
  const app = await createApplication(root, resolve(home, "data"), false, { libraryDir });
  try {
    const call = async (action: string, args: unknown) => (await app.call(action, args)).data as any;
    const { id: project } = await call("createProject", { name: "原件校验", goal: "只改指定原件", script: "" });
    await call("upsertScene", { project_id: project, title: "片头", slug: "intro", dur_frames: 150, intent: "主画面",
      style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [] });
    const { id: run } = await call("createRun", { project_id: project });
    await call("claimRun", { id: run, claimed_by: "test" });
    await call("startRun", { id: run });
    const add = (file: string) => call("addRunBatch", { run_id: run, outputs: [{ label: file, ref: "viz3d-run/" + file }] });
    const mark = (batch: string, file: string) => call("createAnnotation", { project_id: project, run_id: run,
      batch_id: batch, output_label: file, address: "intro", kind: "change", text: "校验原件",
      anchor: { frame: 30, x: .2, y: .3, output_ref: "viz3d-run/" + file, media_time: 1 } });
    const a = await add("a.mp4");
    const note = await mark(a.batch_id, "a.mp4");
    const b = await add("b.mp4");
    const other = await mark(b.batch_id, "b.mp4");
    const plan = (...ids: number[]) => call("getRunRevisionPlan", { run_id: run, annotation_ids: ids });
    expect((await plan(note.id)).source_batch.id).toBe(a.batch_id);
    expect((await plan(note.id)).source_outputs[0]).toMatchObject({ status: "ready", output: { ref: "viz3d-run/a.mp4" } });
    expect((await plan(note.id, other.id)).source_batch).toBeNull();
    expect((await plan(note.id, other.id)).revision_scope.mode).toBe("review");
    expect((await plan(note.id, other.id)).source_outputs.map((item: { status: string }) => item.status)).toEqual(["ready", "ready"]);
    unlinkSync(resolve(media, "a.mp4"));
    expect((await plan(note.id)).source_outputs[0]).toMatchObject({ status: "missing_file", output: { ref: "viz3d-run/a.mp4" } });
    expect((await plan(note.id)).source_batch).toBeNull();
  } finally { app.reader.raw.close(); app.raw.close(); }
});

test("1080p export preserves edit duration and has independent native samples at 60 fps", () => {
  const edit = { fps: 30, total: 150 };
  const output30 = planVideoExport(edit, { fps: 30, orientation: "wide" });
  const output60 = planVideoExport(edit, { fps: 60, orientation: "vertical" });
  expect(output30).toMatchObject({ fps: 30, frames: 150, width: 1920, height: 1080, duration_seconds: 5 });
  expect(output60).toMatchObject({ fps: 60, frames: 300, width: 1080, height: 1920, duration_seconds: 5 });
  expect([0, 1, 2].map(frame => editFrameAtOutputFrame(frame, output60))).toEqual([0, .5, 1]);
  expect(editFrameAtOutputFrame(132, output60)).toBe(66);
  expect(edit).toEqual({ fps: 30, total: 150 });
  expect(() => planVideoExport({ fps: 24, total: 25 }, { fps: 30, orientation: "wide" })).toThrow("无法精确保留");
});
