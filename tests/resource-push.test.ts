import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { acceptedWeights, recordFeedback } from "../server/src/actions/lib/resource-push";
import { runStepSchema, type RunStep } from "../shared/execution";

test("offer, handoff, use, empty stage and accepted-only learning",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("push-loop"),false);
  try {
    const call=async (name:string,args:object)=>(await app.call(name,args)).data as {
      id:number;resource_push:NonNullable<RunStep["resource_push"]>;runs:{steps:RunStep[]}[]
    };
    await call("upsertCapability",{slug:"bell-test",name:"钟琴音效",description:"",version:"",repo_url:"",license:"",attribution:"",kind:"skill",interfaces:[],inputs:"",outputs:"",checks:[],triggers:["钟琴"],status:"registered-manual",notes:""});
    const project=await call("createProject",{name:"圣诞纸盒",goal:"钟琴",script:""});
    const run=await call("createRun",{project_id:project.id,scene_skip_reason:"仅测试推荐"});
    const run_id=run.id;
    const ref="skill:bell-test";
    expect(run.resource_push.some(x=>x.ref===ref)).toBe(true);
    await call("planRunSteps",{run_id,steps:[{key:"sound",title:"钟琴音效"},{key:"qc",title:"质检"}]});
    const claim=await call("claimRun",{id:run_id,claimed_by:"test"});
    const update=(key:string,status:string,extra={})=>call("updateRunStep",{run_id,key,status,note:"test",...extra});
    const start=await update("sound","running");
    expect(start.resource_push ?? []).toEqual([]);
    expect(claim.resource_push[0]?.ref).toBe(ref);
    expect((await call("getRunBrief",{run_id,auto_guidance:true})).resource_push[0]?.ref).toBe(ref);
    const done=await update("sound","completed",{usage:[{slug:"bell-test",kind:"skill"}]});
    expect(done.resource_push).toBeUndefined();
    const listed=await call("listRuns",{run_id});
    expect(listed.runs[0]!.steps.find(step=>step.key==="sound")?.resource_push?.[0]?.state).toBe("used");
    expect((await update("qc","running")).resource_push).toEqual([]);
    await update("qc","completed");
    const stepsJson=JSON.stringify((await call("listRuns",{run_id})).runs[0]!.steps);
    const batch={id:"1",reviewed_at:new Date().toISOString()};
    const row={stepsJson,batchesJson:JSON.stringify([batch])};
    expect(acceptedWeights([row]).get(ref)).toBe(1);
    expect(acceptedWeights([{stepsJson,batchesJson:JSON.stringify([batch,{id:"2"}])}]).size).toBe(0);
  } finally {app.reader.raw.close();app.raw.close();}
});

test("reference, skip and silence stay distinct from execution",()=>{
  const step=runStepSchema.parse({key:"draw",title:"画面",status:"completed",resource_push:["resource:d3","resource:k7","skill:example"].map(ref=>({ref,title:ref,reason:"test",state:"pending"}))});
  recordFeedback(step,[{ref:"resource:d3",state:"reference"},{ref:"resource:k7",state:"skipped"},{ref:"skill:example",state:"used"}]);
  expect(step.resource_push?.map(item=>item.state)).toEqual(["reference","skipped","unreported"]);
});

test("single landscape project does not push a clearly portrait-scoped frozen lesson; general light advice remains",async()=>{
 const app=await createApplication(resolve(import.meta.dir,".."),testDir("push-format"),false);
 try{
 const call=async(name:string,args:object)=>(await app.call(name,args)).data as any;
 const vertical=await call("upsertLesson",{rule:"竖屏专用 光色安排",why:"竖屏布局",check_text:"9:16",triggers:["竖屏","光色"],status:"verified"});
 const general=await call("upsertLesson",{rule:"光色分离",why:"主体对比",check_text:"检查",triggers:["光色"],status:"verified"});
 const {id:project_id}=await call("createProject",{name:"光色",goal:"光色",script:"光色"});
 await call("setProjectFormats",{project_id,formats:["wide"]});
 await call("upsertScene",{project_id,slug:"light",title:"光色",intent:"光色",dur_frames:30});
 const run=await call("createRun",{project_id});
 expect(run.resource_push.some((x:any)=>x.ref==="lesson:"+general.id)).toBe(true);
 expect(run.resource_push.some((x:any)=>x.ref==="lesson:"+vertical.id)).toBe(false);
 }finally{app.reader.raw.close();app.raw.close();}
});
