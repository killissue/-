import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import assert from "node:assert/strict";
import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { createApplication } from "../runtime/application";
import { matchesBatchCloseout, isLateReview, requireReviewedBatch } from "../shared/run-closeout";
import { runOut } from "../server/src/actions/lib/run";

const a = { label: "录音", ref: "deliverables/a.wav" };
const b = { label: "录音", ref: "deliverables/b.wav" };

test("结单允许改名、略去辅助证据，拒绝缺片、空收据、额外产物", () => {
  const clip = { ref: "deliverables/test.MP4" };
  const batch = { outputs: [clip, a] };
  expect(matchesBatchCloseout(batch, [clip])).toBe(true);
  expect(matchesBatchCloseout(batch, [a])).toBe(false);
  expect(matchesBatchCloseout(batch, [])).toBe(false);
  expect(matchesBatchCloseout(batch, [clip, b])).toBe(false);
});

test("无必检的局部批次双向校验结单，补验不篡改历史", async () => {
  const root = resolve(import.meta.dir, "..");
  mkdirSync(resolve(root, "work"), { recursive: true });
  const data = mkdtempSync(resolve(root, "work/closeout-"));
  const app = await createApplication(root, data, false, { libraryDir: resolve(data, "library") });
  const { runs, opLogs } = app.schema;
  const read = (id: number) => app.db.select().from(runs).where(eq(runs.id, id)).get()!;
  const accept = (run_id: number) => app.call("acceptRunBatch", { run_id, batch_id: "batch-1" });
  const complete = (id: number, output: typeof a) => app.call("completeRun", { id, outputs: [output] });
  try {
    const { id: project_id } = (await app.call("createProject", { name: "配音", goal: "", script: "" })).data as { id: number };
    async function start(batched = true, require_batch_review?: boolean) {
      const { id } = (await app.call("createRun", { project_id, require_batch_review, scene_skip_reason: "只交付录音，无需分镜" })).data as { id: number };
      await app.call("claimRun", { id, claimed_by: "验收测试" });
      await app.call("startRun", { id });
      if (batched) await app.call("addRunBatch", { run_id: id, outputs: [a] });
      return id;
    }

    const early = await start();
    await expect(complete(early, b)).rejects.toThrow("结单产物");
    await accept(early);
    await expect(complete(early, b)).rejects.toThrow("结单产物");
    expect(read(early).status).toBe("running");
    await complete(early, { ...a, label: "最终配音" });
    expect(runOut(read(early), "").workflow.phase).toBe("accepted");

    const late = await start();
    await app.call("completeRun", { id: late });
    const before = read(late);
    expect(runOut(before, "").workflow.phase).toBe("completed");
    await accept(late);
    const after = read(late);
    const reviewed = runOut(after, "").batches[0]!.reviewed_at!;
    expect(Date.parse(reviewed)).toBeGreaterThan(before.finishedAt!.getTime());
    expect(after.finishedAt).toEqual(before.finishedAt);
    await accept(late);
    expect(read(late).batchesJson).toBe(after.batchesJson);
    const logs = app.db.select().from(opLogs).where(eq(opLogs.targetId, late)).all();
    expect(logs.filter(log => log.detail.includes("结单后补记用户验收"))).toHaveLength(1);

    // 仅在隔离库中模拟升级前已结单的错配数据，含曾经点击过验收的情形。
    for (const source of [before, after]) {
      app.db.update(runs).set({ outputsJson: JSON.stringify([b]), batchesJson: source.batchesJson })
        .where(eq(runs.id, late)).run();
      await expect(accept(late)).rejects.toThrow("结单产物");
      expect(read(late).batchesJson).toBe(source.batchesJson);
      expect(runOut(read(late), "").workflow.phase).toBe("completed");
    }

    const direct = await start(false);
    await complete(direct, b);
    expect(runOut(read(direct), "").workflow.phase).toBe("completed");

    const strict = await start(false, true);
    await expect(complete(strict, a)).rejects.toThrow("登记交付批次");
    await app.call("addRunBatch", { run_id: strict, outputs: [a] });
    await expect(complete(strict, a)).rejects.toThrow("用户先验收");
    await accept(strict);
    await app.call("addRunBatch", { run_id: strict, outputs: [b] });
    await expect(complete(strict, b)).rejects.toThrow("用户先验收");
    await app.call("acceptRunBatch", { run_id: strict, batch_id: "batch-2" });
    await complete(strict, b);
    expect(runOut(read(strict), "").workflow.phase).toBe("accepted");
  } finally {
    app.reader.raw.close();
    app.raw.close();
    releaseTestDatabaseHandles(); rmSync(data, { recursive: true, force: true });
  }
});

test("严格结单须验收最新批次，旧单兼容，补验时间只作展示", () => {
  const reviewed = {id: "b1", reviewed_at: "2026-01-02T00:00:00.100Z"};
  assert.doesNotThrow(() => requireReviewedBatch(false));
  assert.doesNotThrow(() => requireReviewedBatch(true, reviewed));
  assert.throws(() => requireReviewedBatch(true), /addRunBatch/);
  assert.throws(() => requireReviewedBatch(true, {id: "b2"}), /b2/);
  assert.ok(isLateReview("2026-01-02T00:00:00.099Z", reviewed.reviewed_at));
  assert.ok(!isLateReview(reviewed.reviewed_at, reviewed.reviewed_at));
  assert.ok(!isLateReview(null, reviewed.reviewed_at));
});
