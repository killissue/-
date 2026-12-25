import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { runStepsSchema } from "../shared/execution";

const root = resolve(import.meta.dir, "..");

test("contact consumers must link to a different independent leaf", () => {
  expect(runStepsSchema.safeParse([{key:"same",title:"Self",motion_step_key:"same"}]).success).toBe(false);
  expect(runStepsSchema.safeParse([
    {key:"group",title:"Group"},{key:"clip",title:"Clip",parent_key:"group"},
    {key:"audio",title:"Audio",motion_step_key:"group"},
  ]).success).toBe(false);
  expect(runStepsSchema.safeParse([
    {key:"clip",title:"Clip"},{key:"a",title:"A",motion_step_key:"clip"},
    {key:"b",title:"B",motion_step_key:"a"},
  ]).success).toBe(false);
});

test("one frozen global contact handoff survives rereads, and only changed timing invalidates the dependent audio", async () => {
  const work = mkdtempSync(join(tmpdir(),"director-motion-"));
  const app = await createApplication(root, work, false);
  try {
    const call = async (name: string,args: Record<string, unknown>) => (await app.call(name,args)).data as any;
    const {id:project_id} = await call("createProject",{name:"雪地动作",goal:"脚步跟随落点",script:"落雪"});
    const scene = {project_id,intent:"行走",style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]};
    await call("upsertScene",{...scene,title:"开头",slug:"intro",dur_frames:60});
    await call("upsertScene",{...scene,title:"脚步",slug:"walk",dur_frames:60});
    const {id:run_id} = await call("createRun",{project_id});
    await call("planRunSteps",{run_id,steps:[
      {key:"motion",title:"生成动作"},{key:"foley",title:"对齐脚步声",motion_step_key:"motion"},{key:"title",title:"添加文字"},
    ]});
    await call("claimRun",{id:run_id,claimed_by:"test"});
    await call("startRun",{id:run_id});
    const update = (key:string,status:string,more:Record<string,unknown>={}) => call("updateRunStep",{run_id,key,status,note:"测试",...more});
    const publish = (frame:number,source_revision:string) => update("motion","completed",{motion_contacts:{
      scene_id:"walk",source_revision,points:[{id:"right-foot-1",frame}],
    }});
    const read = async () => (await call("getRunBrief",{run_id,contact_goal:"foley"})).contact_handoff;
    await expect(read()).resolves.toMatchObject({ state:"blocked", input:null });
    await expect(update("foley","running")).rejects.toThrow("尚未交付");
    await expect(update("motion","completed")).rejects.toThrow("须回写");
    await expect(publish(12,"bad-local-frame")).rejects.toThrow("全片帧");
    await update("motion","running");
    await publish(72,"walk-v1");
    const first = await read();
    expect(first).toMatchObject({goal_key:"foley",source_key:"motion",state:"ready",
      input:{source_revision:"walk-v1",points:[{id:"right-foot-1",frame:72}]}});
    const key = first.input.timing_key;
    await expect(update("foley","completed",{contact_input_key:key})).rejects.toThrow("先用这份");
    await update("foley","running",{contact_input_key:key});
    await update("foley","completed",{contact_input_key:key,evidence:"deliverables/old-foley.wav"});
    await update("title","completed");
    expect((await read()).state).toBe("applied");
    await publish(72,"walk-v2");
    expect(await read()).toMatchObject({state:"applied",input:{timing_key:key,source_revision:"walk-v2"}});

    await publish(74,"walk-v3");
    const stale = await read(), newKey = stale.input.timing_key;
    expect(stale).toMatchObject({state:"stale",input:{points:[{frame:74}]}});
    expect(newKey).not.toBe(key);
    const result = await call("getRunBrief",{run_id});
    expect(result.progress.complete).toBe(2);
    expect(result.contact_handoff.state).toBe("stale");
    const finish = () => call("completeRun",{id:run_id,summary:"已完成",outputs:[{label:"成片",ref:"deliverables/descriptive-test.mp4"}],check_results:[]});
    await expect(finish()).rejects.toThrow("对齐脚步声");
    await expect(update("foley","running",{contact_input_key:key})).rejects.toThrow("已经更新");
    await update("foley","running",{contact_input_key:newKey});
    // A concurrent source correction cannot become a completed receipt for the old input.
    await publish(76,"walk-v4");
    await expect(update("foley","completed",{contact_input_key:newKey})).rejects.toThrow("已经更新");
    const latest = (await read()).input.timing_key;
    await update("foley","running",{contact_input_key:latest});
    await update("foley","completed",{contact_input_key:latest,evidence:"deliverables/new-foley.wav"});
    const run = (await call("listRuns",{run_id})).runs[0];
    expect(run.steps.find((s:any)=>s.key==="title").status).toBe("completed");
    expect(run.steps.find((s:any)=>s.key==="foley").updates).toContainEqual(expect.objectContaining({
      status:"completed",contact_input_key:key,evidence:"deliverables/old-foley.wav",
    }));
    expect((await read()).state).toBe("applied");
    await finish();
  } finally { app.reader.raw.close(); app.raw.close(); releaseTestDatabaseHandles(); rmSync(work,{recursive:true,force:true}); }
});
