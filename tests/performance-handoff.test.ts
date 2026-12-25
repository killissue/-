import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { test, expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApplication } from "../runtime/application";

test("performance handoff reuses scene fields, freezes one shot, and flags only its changed fields and boundary", async () => {
  const temp = mkdtempSync(join(tmpdir(), "director-performance-"));
  const app = await createApplication(resolve(import.meta.dir, ".."), temp, false);
  const call = async (action: string, args: unknown) => (await app.call(action, args)).data;
  try {
    const { id: project_id } = await call("createProject", { name: "门后的水声", goal: "角色察觉自己漏看了什么", script: "不带进精简交接的完整文案" }) as {id:number};
    const base = { project_id, title: "停住", slug: "pause", dur_frames: 180, intent: "他开始怀疑刚才忽略了什么", style: "", camera: "", motion: "手停在半空，视线落向门缝", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [],
      carry: { in: "", out: "视线落到门缝的水光", hold_frames: 0, performance_handoff: true } };
    await expect(call("upsertScene", { ...base, motion: "" })).rejects.toThrow("表演交接须填写");
    const {id:scene} = await call("upsertScene", base) as {id:number};
    const other = { ...base, slug:"answer", title:"下一镜", intent:"他发现水已经流过门缝", motion:"灯光落下，照出鞋尖边的水", carry: { ...base.carry, out:"收在他的倒影" } };
    const {id:otherScene} = await call("upsertScene", other) as {id:number};
    await call("upsertScene",{...other,slug:"unrelated",title:"非表演场景",carry:{in:"",out:"",hold_frames:0}});
    const {id:run_id} = await call("createRun",{project_id}) as {id:number};
    const focus = async (scene_id: string) => await call("getRunFocus",{run_id,scene_id}) as {performance_handoff?: {
      frozen: {visible_beat:string}; planning_status:string; changed_fields:string[]; review_next_boundary:string|null; suggested_sample_seconds:number;
    }};
    const before = (await focus("pause")).performance_handoff!;
    expect(before).toMatchObject({ planning_status:"same", suggested_sample_seconds:6, frozen: {visible_beat:base.motion}, changed_fields:[], review_next_boundary:null });
    expect(JSON.stringify(await focus("pause"))).not.toContain(other.motion);
    expect(JSON.stringify(await focus("pause"))).not.toContain("不带进精简交接");
    expect((await focus("unrelated")).performance_handoff).toBeUndefined();

    // An older writer that omits the opt-in field retains the already opted-in scene.
    const revised = {...base,id:scene,motion:"指尖停住，肩先转回去",carry:{in:"",out:base.carry.out,hold_frames:0}};
    await call("upsertScene",revised);
    expect((await focus("pause")).performance_handoff).toMatchObject({ planning_status:"changed", changed_fields:["visible_beat"], review_next_boundary:null, frozen:{visible_beat:base.motion} });
    expect((await focus("answer")).performance_handoff?.planning_status).toBe("same");
    const {id:newRun} = await call("createRun",{project_id}) as {id:number};
    expect(await call("getRunFocus",{run_id:newRun,scene_id:"pause"})).toMatchObject({performance_handoff:{planning_status:"same", frozen:{visible_beat:revised.motion}}});
    await call("upsertScene",{...revised,carry:{...revised.carry,out:"接他回头的动作"}});
    expect((await focus("pause")).performance_handoff).toMatchObject({changed_fields:["visible_beat","next_link"],review_next_boundary:"answer"});
    const without = await call("listRuns",{run_id}) as Record<string, unknown>;
    expect(without.review_boundaries).toBeUndefined();
    const boundary = await call("listRuns",{run_id,include_review_boundaries:true}) as Record<string, unknown>;
    expect(boundary.review_boundaries).toEqual([{
      from:"pause",to:"answer",from_title:"停住",to_title:"下一镜",frame:180,
      previous:base.carry.out,current:"接他回头的动作",
    }]);
    await call("upsertScene",{...other,id:otherScene,carry:{...other.carry,performance_handoff:false}});
    expect((await focus("answer")).performance_handoff?.planning_status).toBe("removed");

    // No extra storage/migration: existing JSON backup retains the opt-in.
    const {json} = await call("exportAll",{include_logs:false}) as {json:string};
    await call("importAll",{json});
    const snapshot = await call("listScenes",{project_id}) as {scenes:Array<{slug:string; carry:{performance_handoff?:boolean}}>};
    expect(snapshot.scenes.find(s=>s.slug==="pause")?.carry.performance_handoff).toBe(true);
    expect(snapshot.scenes.find(s=>s.slug==="answer")?.carry.performance_handoff).toBeUndefined();
  } finally {
    app.reader.raw.close();
    app.raw.close();
    releaseTestDatabaseHandles(); rmSync(temp,{force:true,recursive:true});
  }
});
