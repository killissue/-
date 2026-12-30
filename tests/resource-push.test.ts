import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { acceptedWeights, recordFeedback, traceFilmTypeFocus } from "../server/src/actions/lib/resource-push";
import { getFilmTypeFocusBundle } from "../shared/film-type-stage-hints.mjs";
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

test("resource_push uses primary focus and drops stage terms when the step stage advances", async () => {
  const app = await createApplication(resolve(import.meta.dir, ".."), testDir("push-film-focus"), false);
  try {
    const call = async (name: string, args: object) => (await app.call(name, args)).data as any;
    const primary = await call("upsertLesson", { rule: "先核对因果顺序再拆步骤", why: "讲解片主焦点", check_text: "因果顺序可复述", triggers: ["因果顺序"], status: "verified" });
    const scriptTerm = await call("upsertLesson", { rule: "文案先因后果且图文不复述", why: "文案阶段", check_text: "先因后果", triggers: ["先因后果"], status: "verified" });
    const reviewTerm = await call("upsertLesson", { rule: "核对因果可跟与图文不重复", why: "复核阶段", check_text: "因果可跟", triggers: ["因果可跟"], status: "verified" });
    const { id: project_id } = await call("createProject", { name: "讲解焦点", goal: "说明一件日常小事", script: "先问为什么" });
    await call("upsertScene", { project_id, slug: "intro", title: "开场", intent: "提出问题", dur_frames: 60 });
    const untyped = await call("createRun", { project_id, scene_skip_reason: "仅测试推荐" });
    expect(untyped.resource_push.some((item: { ref: string }) => item.ref === "lesson:" + primary.id)).toBe(false);

    await call("setProjectFilmType", { project_id, film_type: "explainer" });
    const typed = await call("createRun", { project_id });
    const pack = JSON.parse((await call("listRuns", { run_id: typed.id })).runs[0].task_pack_json);
    expect(pack.film_type_focus.primary).toEqual([...getFilmTypeFocusBundle("explainer", "production").primary]);
    expect(pack.film_type_focus.stage).toEqual([]);
    expect(traceFilmTypeFocus(JSON.stringify(pack)).keys).toEqual(["film_type:explainer:primary"]);
    expect(typed.resource_push.some((item: { ref: string }) => item.ref === "lesson:" + primary.id)).toBe(true);

    await call("planRunSteps", { run_id: typed.id, steps: [
      { key: "script", title: "文案撰稿" },
      { key: "review", title: "审片验收" },
      { key: "make", title: "制作成片" },
    ] });
    await call("claimRun", { id: typed.id, claimed_by: "test" });
    await call("updateRunStep", { run_id: typed.id, key: "script", status: "running", note: "script" });
    const scriptTrace = traceFilmTypeFocus(JSON.stringify(pack), { title: "文案撰稿" });
    expect(scriptTrace.stage).toEqual(["先因后果", "图文不复述"]);
    expect(scriptTrace.keys).toEqual(["film_type:explainer:primary", "stage:script:terms"]);
    const scriptStep = (await call("listRuns", { run_id: typed.id })).runs[0].steps.find((step: { key: string }) => step.key === "script");
    expect(scriptStep.resource_push.some((item: { ref: string }) => item.ref === "lesson:" + scriptTerm.id)).toBe(true);
    expect(scriptStep.resource_push.some((item: { ref: string }) => item.ref === "lesson:" + reviewTerm.id)).toBe(false);
    await call("updateRunStep", { run_id: typed.id, key: "script", status: "completed", note: "done" });

    await call("updateRunStep", { run_id: typed.id, key: "review", status: "running", note: "review" });
    const reviewTrace = traceFilmTypeFocus(JSON.stringify(pack), { title: "审片验收" });
    expect(reviewTrace.stage).toEqual(["因果可跟", "图文不重复"]);
    expect(reviewTrace.stage).not.toContain("先因后果");
    const reviewStep = (await call("listRuns", { run_id: typed.id })).runs[0].steps.find((step: { key: string }) => step.key === "review");
    expect((reviewStep.resource_push ?? []).some((item: { ref: string }) => item.ref === "lesson:" + reviewTerm.id)).toBe(true);
    expect((reviewStep.resource_push ?? []).some((item: { ref: string }) => item.ref === "lesson:" + scriptTerm.id)).toBe(false);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});
