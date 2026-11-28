import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root = resolve(import.meta.dir, "..");
test("plan drift notices script, goal, timing, style and recipe content changes while excluding execution receipts", async () => {
  const app = await createApplication(root, mkdtempSync(resolve(root, "work/semantic-drift-")), false);
  try {
    const project = (await app.call("createProject", { name: "语义漂移", goal: "原目标", script: "原文案" })).data as { id: number };
    const sceneInput = { project_id: project.id, title: "片头", slug: "intro", dur_frames: 90, intent: "表达目标", style: "温暖", camera: "中景", motion: "推近", material: "SVG", sound: "无对白", keep: "轮廓完整", avoid: "遮挡", layers: [], marks: [{ name: "grab", frame: 30, note: "抓住" }], cues: [] };
    const scene = (await app.call("upsertScene", sceneInput)).data as { id: number };
    const recipeInput = { project_id: project.id, title: "配方", recipe: { format: "67js.scene", schemaVersion: 1, geometries: [], materials: [], nodes: [], background: "#000000" } };
    const recipe = (await app.call("upsertRecipe3d", recipeInput)).data as { id: number };
    const snapshot = async () => ((await app.call("createRun", { project_id: project.id })).data as { id: number }).id;
    const drift = async (id: number) => ((await app.call("listRuns", { run_id: id })).data as { runs: { drift: string }[] }).runs[0]!.drift;
    let runId = await snapshot();
    expect(await drift(runId)).toBe("same");
    await app.call("addReceipt", { project_id: project.id, moment: "intro.grab", executed_by: "tool", note: "真实执行结果", verified: "passed", recipe_id: recipe.id });
    expect(await drift(runId)).toBe("same");
    await app.call("updateProject", { id: project.id, name: "语义漂移", goal: "新目标" });
    expect(await drift(runId)).toBe("drifted");
    runId = await snapshot();
    await app.call("saveVersion", { project_id: project.id, script: "新文案", change_reason: "修改表达" });
    expect(await drift(runId)).toBe("drifted");
    runId = await snapshot();
    await expect(app.call("setProjectFps", { project_id: project.id, fps: 24 })).rejects.toThrow("已有场景");
    expect(await drift(runId)).toBe("same");
    await app.call("setProjectFps", { project_id: project.id, fps: 24, reinterpret_existing: true });
    expect(await drift(runId)).toBe("drifted");
    runId = await snapshot();
    await app.call("upsertScene", { ...sceneInput, id: scene.id, dur_frames: 120, style: "冷色", marks: [{ name: "grab", frame: 50, note: "抓住" }] });
    expect(await drift(runId)).toBe("drifted");
    runId = await snapshot();
    await app.call("upsertRecipe3d", { ...recipeInput, id: recipe.id, recipe: { ...recipeInput.recipe, background: "#123456" } });
    expect(await drift(runId)).toBe("drifted");
    runId = await snapshot();
    await app.call("claimRun", { id: runId, claimed_by: "fixture" });await app.call("startRun", { id: runId });
    await app.call("planRunSteps", { run_id: runId, steps: [{ key: "verify", title: "验证" }] });
    await app.call("updateRunStep", { run_id: runId, key: "verify", status: "running", note: "运行不改变冻结计划" });
    expect(await drift(runId)).toBe("same");
  } finally { app.raw.close(); }
});
