import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApplication } from "../runtime/application";

const digest=(value:string)=>createHash("sha256").update(value).digest("hex");

test("delivery records only an exact local assembly and verifies inherited shots against the named batch", async () => {
  const temp=mkdtempSync(join(tmpdir(),"director-assembly-batch-")), media=join(temp,"media");
  mkdirSync(media);
  const previous=process.env.DIRECTOR_DELIVERABLES_DIR;
  process.env.DIRECTOR_DELIVERABLES_DIR=media;
  const app=await createApplication(resolve(import.meta.dir,".."),join(temp,"data"),false);
  const call=async(action:string,args:unknown)=>(await app.call(action,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"换镜",goal:"只改中间镜头",script:"第一镜、第二镜、第三镜"});
    for(const slug of ["first","second","third"]) await call("upsertScene",{project_id,slug,title:slug,dur_frames:30,
      intent:"观察",style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
    const {id:run_id}=await call("createRun",{project_id});
    await call("claimRun",{id:run_id,claimed_by:"测试"});await call("startRun",{id:run_id});
    const load=async()=>(await call("listRuns",{run_id})).runs[0];
    const packHash=digest((await load()).task_pack_json);
    const getSource=(name:string)=>({ref:"deliverables/"+name,sha256:digest(name)});
    const original=getSource("v1.mp4"), revised=getSource("v2.mp4");
    const shots=["first","second","third"].map(scene_id=>({scene_id,...getSource(scene_id+".mp4"),reused:false}));
    const common={version:1,run_id,pack_sha256:packHash,fps:30,has_audio:false};
    const set=(name:string,receipt:unknown)=>{
      writeFileSync(join(media,name),name); // Exercise byte binding here; FFmpeg is tested separately.
      writeFileSync(join(media,name+".scenes.json"),JSON.stringify(receipt));
    };
    const publish=(ref:string)=>call("addRunBatch",{run_id,covers:["second"],outputs:[{label:"片",ref}]});
    const v1={...common,output:original,shots};
    set("v1.mp4",{...v1,output:{...original,sha256:"0".repeat(64)}});
    await expect(publish(original.ref)).rejects.toThrow("成片内容与凭据不一致");
    set("v1.mp4",v1);
    const {batch_id}=await publish(original.ref);
    expect((await load()).batches[0]).toMatchObject({scene_assemblies:[v1],full_timeline:true});
    const v2={...common,output:revised,base:{batch_id,...original},shots:[
      {...shots[0],reused:true},{...shots[1],...getSource("second-v2.mp4")},{...shots[2],reused:true},
    ]};
    set("v2.mp4",{...v2,shots:[{...v2.shots[0],sha256:"0".repeat(64)},...v2.shots.slice(1)]});
    await expect(publish(revised.ref)).rejects.toThrow("与底稿记录不一致");
    set("v2.mp4",v2);
    await publish(revised.ref);
    const run=await load();
    expect(run.batches[1].scene_assemblies).toEqual([v2]);
    const {json}=await call("exportAll",{include_logs:false});
    await call("importAll",{json});
    expect((await load()).batches[1].scene_assemblies).toEqual([v2]);
  } finally {
    if(previous===undefined)delete process.env.DIRECTOR_DELIVERABLES_DIR;
    else process.env.DIRECTOR_DELIVERABLES_DIR=previous;
    app.reader.raw.close();app.raw.close();releaseTestDatabaseHandles(); rmSync(temp,{recursive:true,force:true});
  }
});
