import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { contactAudioReview } from "../shared/contact-audio.mjs";

test("publication binds the declared contact timing to exact video bytes and cannot relabel the same old mix", async () => {
  const temp = mkdtempSync(join(tmpdir(),"dd-audio-receipt-")), deliverables = join(temp,"media");
  mkdirSync(deliverables);
  const previous = process.env.DIRECTOR_DELIVERABLES_DIR;
  process.env.DIRECTOR_DELIVERABLES_DIR = deliverables;
  const app = await createApplication(resolve(import.meta.dir,".."),join(temp,"data"),false);
  const call = async (name: string,args: unknown) => (await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"音效交付",goal:"杯底响",script:"杯底响"});
    await call("upsertScene",{project_id,title:"落桌",slug:"cup",dur_frames:90,intent:"落桌",style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
    const {id:run_id}=await call("createRun",{project_id});
    await call("planRunSteps",{run_id,steps:[{key:"move",title:"落桌"},{key:"foley",title:"对齐杯底声",motion_step_key:"move"}]});
    await call("claimRun",{id:run_id,claimed_by:"test"}); await call("startRun",{id:run_id});
    const update=(key:string,status:string,more={})=>call("updateRunStep",{run_id,key,status,note:"验证",...more});
    const align=async(frame:number)=>{
      await update("move","completed",{motion_contacts:{scene_id:"cup",source_revision:"r"+frame,points:[{id:"cup",frame}]}});
      const key=(await call("getRunBrief",{run_id,contact_goal:"foley"})).contact_handoff.input.timing_key as string;
      await update("foley","running",{contact_input_key:key});await update("foley","completed",{contact_input_key:key});
      return key;
    };
    const file=(name:string,content:string)=>{
      writeFileSync(join(deliverables,name),content);
      return {ref:"deliverables/"+name,sha256:createHash("sha256").update(content).digest("hex")};
    };
    const old=file("old.mp4","fixture-only: old render"), newFile=file("new.mp4","fixture-only: new mix");
    const receipt=(item:typeof old,timing_key:string)=>({...item,timings:[{goal_key:"foley",timing_key}]});
    const register=(value:ReturnType<typeof receipt>)=>call("addRunBatch",{run_id,outputs:[{label:"视频",ref:value.ref}],contact_audio:value});
    const first=await align(20);
    await expect(register(receipt({...old,sha256:"a".repeat(64)},first))).rejects.toThrow("内容已变");
    await register(receipt(old,first));
    const latest=await align(32);
    await expect(register(receipt(old,latest))).rejects.toThrow("不能改签");
    await expect(register(receipt(newFile,first))).rejects.toThrow("与当前已完成");
    await register(receipt(newFile,latest));
    const {runs:[run]}=await call("listRuns",{run_id});
    expect(contactAudioReview(run.steps,run.batches[0].contact_audio).state).toBe("stale");
    expect(contactAudioReview(run.steps,run.batches[1].contact_audio).state).toBe("current");
  } finally {
    if (previous === undefined) delete process.env.DIRECTOR_DELIVERABLES_DIR;
    else process.env.DIRECTOR_DELIVERABLES_DIR = previous;
    app.reader.raw.close();app.raw.close();releaseTestDatabaseHandles(); rmSync(temp,{recursive:true,force:true});
  }
});
