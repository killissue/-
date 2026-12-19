import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root = resolve(import.meta.dir, "..");
const workspace = () => testDir("form-simplification");

test("minimal scene creation and partial edits keep generated identity, layers, cues and frozen runs", async () => {
  const app = await createApplication(root, workspace(), false);
  const call = async (name: string, args: unknown) => (await app.call(name, args)).data as any;
  try {
    const { id: project_id } = await call("createProject", { name:"场景减负", goal:"验收", script:"" });
    await expect(call("upsertScene", { project_id })).rejects.toThrow("必须填写表达意图");
    const { id } = await call("upsertScene", { project_id, intent:"看见书被抬起" });
    const read = async () => (await call("listScenes", { project_id })).scenes[0];
    expect(await read()).toMatchObject({ title:"场景 1", slug:"scene-1", layers:[], cues:[] });
    const layer = { id:"book", type:"shape", content:"书", at:{x:.5,y:.5}, in:null, out:null };
    const cue = { id:"pickup", kind:"sfx", file:"lift.wav", at:"0s", gain:.8, fadeOut:0 };
    await call("upsertScene", { id, project_id, layers:[layer], cues:[cue], camera:"固定", style:"纸片",
      motion:"手把书抬起", carry:{ out:"书离开台面", performance_handoff:true } });
    const run = await call("createRun", { project_id });
    const stored = () => app.raw.query("select layers_json, cues_json, carry_json, guides_json, marks_json from scenes where id=?").get(id);
    const frozen = () => app.raw.query("select task_pack_json from runs where id=?").get(run.id);
    const before = stored(), frozenBefore = frozen();
    await call("upsertScene", { id, project_id, camera:"轻推" });
    expect(await read()).toMatchObject({ camera:"轻推", style:"纸片", motion:"手把书抬起" });
    expect(stored()).toEqual(before);
    expect(frozen()).toEqual(frozenBefore);
    await expect(call("upsertScene", { id, project_id, motion:"" })).rejects.toThrow("表演交接须填写");
    await call("upsertScene", { id, project_id, camera:"", cues:[] });
    expect(await read()).toMatchObject({ camera:"", cues:[], layers:[layer] });
    const other = await call("createProject", { name:"另一项目", goal:"", script:"" });
    await expect(call("upsertScene", { id, project_id:other.id, camera:"误写" })).rejects.toThrow("不属于");
  } finally { app.raw.close(); }
});

test("closeout reuses only latest evidenced results and still enforces blocking notes", async () => {
  const app = await createApplication(root, workspace(), false);
  const call = async (name: string, args: unknown) => (await app.call(name, args)).data as any;
  try {
    const { id: project_id } = await call("createProject", { name:"结单减负", goal:"验收", script:"" });
    const { id } = await call("createRun", { scene_skip_reason: "仅测试执行单流程，无需制作画面", project_id, acceptance_checks:["检查遮挡"] });
    await call("claimRun", { id, claimed_by:"reviewer" });
    await call("startRun", { id });
    await expect(call("completeRun", { id })).rejects.toThrow("至少回写一项产物");
    const outputs = [{ label:"核验截图", ref:"deliverables/proof.png" }];
    const batch = async () => (await call("addRunBatch", { run_id:id, outputs })).batch_id;
    const set = async (batch_id: string, result: string, evidence?: string) => call("recordBatchChecks", {
      run_id:id, batch_id, checks:[{ check:"检查遮挡", result, note:"逐帧证据", evidence }],
    });
    const old = await batch();
    await set(old, "pass", outputs[0]!.ref);
    const latest = await batch();
    await expect(call("completeRun", { id, from_batch_id:old })).rejects.toThrow("最新批次已变");
    await expect(call("completeRun", { id })).rejects.toThrow("缺少");
    await set(latest, "manual");
    await expect(call("completeRun", { id })).rejects.toThrow("缺少");
    await set(latest, "fail", outputs[0]!.ref);
    await expect(call("completeRun", { id })).rejects.toThrow("检查未通过");
    await set(latest, "pass", outputs[0]!.ref);
    const { id: note } = await call("createAnnotation", { project_id, run_id:id, kind:"change", text:"先完成修正" });
    await expect(call("completeRun", { id })).rejects.toThrow("未处理批注");
    const { batch_id } = await call("addRunBatch", {run_id:id, outputs, responds_to:[note], response_versions:{[note]:1}});
    await set(batch_id, "pass", outputs[0]!.ref);
    await call("completeRun", { id, from_batch_id:batch_id });
    const { runs } = await call("listRuns", { run_id:id });
    expect(runs[0]).toMatchObject({ status:"done", summary:"交付 1 项产物；检查 1/1 项通过。",
      outputs, check_results:[{ check:"检查遮挡", result:"pass", note:"逐帧证据" }] });
  } finally { app.raw.close(); }
});
