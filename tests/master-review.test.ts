import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { mkdirSync, copyFileSync } from "node:fs";
import { createApplication } from "../runtime/application";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";
import { buildRunContext } from "../scripts/run-context.mjs";
import { masterReview, masterPolicy } from "../shared/master-review.mjs";
import archived from "../integrations/skill-workflows/archived-master-prompt-registration.json";
import { stepPools } from "../shared/design-pools";

const root = resolve(import.meta.dir, "..");
async function fixture() {
  const dir = testDir("forma-review");
  const out = join(dir, "deliverables");
  mkdirSync(out);
  const previous = process.env.DIRECTOR_DELIVERABLES_DIR;
  process.env.DIRECTOR_DELIVERABLES_DIR = out;
  const app = await createApplication(root, join(dir, "data"), false);
  const call = async (name: string, args: object) => (await app.call(name, args)).data as any;
  const { id: project_id } = await call("createProject", { name:"测试", goal:"跨场保留相同信息", script:"初稿" });
  await call("setProjectFps", { project_id, fps:30 });
  for (const slug of ["intro", "after"]) await call("upsertScene", { project_id, slug, dur_frames:30, intent:"保持位置" });
  const start = async (options = {}) => {
    const { id } = await call("createRun", { project_id, ...options });
    await call("claimRun", { id, claimed_by:"fixture" });
    await call("startRun", { id });
    return id as number;
  };
  const list = async (run_id:number) => (await call("listRuns", { run_id })).runs[0];
  return { call, start, out, list, project_id, close() {
    app.reader.raw.close(); app.raw.close();
    if (previous === undefined) delete process.env.DIRECTOR_DELIVERABLES_DIR;
    else process.env.DIRECTOR_DELIVERABLES_DIR = previous;
  }};
}

test("case evidence uses the review slot regardless of activation order", async () => {
  const {call,start,list,close} = await fixture();
  try {
    for (const pools of [["imagination","review"],["review","imagination"],["review"],["imagination"]] as const) {
      const run_id = await start(), ref = "deliverables/check.html";
      const step = {run_id,key:"verify"};
      await call("planRunSteps",{run_id,steps:[{key:step.key,title:"校验"}]});
      await call("updateRunStep",{...step,status:"running",note:"核对字幕"});
      const {batch_id} = await call("addRunBatch",{run_id,outputs:[{ref,label:"审查样本"}]});
      for (const pool of pools) {
        const review = pool === "review";
        await call("activateRunPool",{...step,pool,task:review?"检查字幕可读性":"注意力与光标提示",...(review && {batch_id})});
        const result = review ? {pool,findings:[{element_id:"legibility",category:"evidence_defect",claim:"字幕遮挡",
          action:"检查位置",evidence:{ref,location:"第30帧",observation:"字幕缺失"}}],conclusion:"已定位"}
          : {pool,hypotheses:[],conclusion:"暂不展开"};
        await call("recordRunPoolResult",{...step,result});
      }
      await call("updateRunStep",{...step,status:"completed",note:"已报告"});
      const open = (index:number) => call("openReviewCase",{kind:"defect",title:"字幕风险",pool_findings:[{...step,index}]});
      const first = (await list(run_id)).steps[0].design_pool;
      expect(stepPools({design_pool:first})[0]?.activation.pool).toBe(pools[0]);
      if (pools.some(p=>p==="review")) {
        const {id} = await open(0);
        expect((await call("getReviewCase",{id})).case.pool_findings[0]).toMatchObject({claim:"字幕遮挡",category:"evidence_defect"});
        await expect(open(1)).rejects.toThrow("第 2 条");
      } else await expect(open(0)).rejects.toThrow("没有审查池结论");
    }
  } finally {close();}
});

test("master review is frozen by default across handoffs and work modes, without opt-in", async () => {
  const {call,start,project_id,list,close} = await fixture();
  try {
    const run_id = await start({acceptance_checks:["核对主体"]});
    const run = await list(run_id);
    const frozen = JSON.parse(run.task_pack_json);
    expect(frozen.master_review).toMatchObject({skill:"the-master-prompt",version:2});
    expect(frozen.fixed_region).toBeUndefined();
    const plan = () => call("getRunExecutionPlan",{run_id});
    for (const item of [await call("getRunBrief",{run_id}), await plan(),
      await call("getRunFocus",{run_id,scene_id:"intro"}),buildRunContext(run,[],"http://localhost")]) {
      expect(item.master_review).toMatchObject({phase:"sample",pending:["核对主体"],version:2});
    }
    expect(buildRunContext({...run,task_pack_json:"{}"},[],"http://localhost")).not.toHaveProperty("master_review");
    await call("setProjectFps",{project_id,fps:24,reinterpret_existing:true});
    await call("saveVersion",{project_id,script:"另一个版本",change_reason:"换稿"});
    const changed = await plan();
    expect(changed.changed_scenes).toEqual([]);
    expect(changed.notes.join(" ")).toContain("帧率已变");
    expect(changed.notes.join(" ")).toContain("文稿已变");
    expect((await list(run_id)).task_pack_json).toBe(run.task_pack_json);
    await call("updatePreferences",{patch:{default_run_intent:"pretrain"}});
    const debug = await start();
    expect(await call("getRunExecutionPlan",{run_id:debug})).toMatchObject({mode:"debug",master_review:{phase:"sample"}});
    const ref="deliverables/result.html";
    await call("addRunBatch",{run_id,outputs:[{ref,label:"试验"}],checks:[{check:"核对主体",result:"fail",note:"遮挡",evidence:ref}]});
    expect((await plan()).master_review).toMatchObject({phase:"retest",failed:["核对主体"]});
    await call("addRunBatch",{run_id,outputs:[{ref,label:"重做"}]});
    expect((await plan()).master_review).toMatchObject({phase:"verify",failed:[],pending:["核对主体"]});
  } finally {close();}
});

test("escalation cannot be cleared by marking a leaf complete",async()=>{
  const {call,start,close} = await fixture();
  try {
    const run_id = await start(), key = "take";
    await call("planRunSteps",{run_id,steps:[{key,title:"设计"}]});
    const update=(status:string)=>call("updateRunStep",{run_id,key,status,note:"执行"});
    const attempt=(result:string)=>call("recordRunAttempt",{run_id,step_key:key,result,note:"对照结果"});
    await update("running");
    for(let n=0;n<3;n++)await attempt("fail");
    expect((await call("getRunExecutionPlan",{run_id})).master_review.phase).toBe("retest");
    await expect(update("completed")).rejects.toThrow("复测");
    await attempt("success");
    await update("completed");
    await expect(attempt("fail")).rejects.toThrow("重新开始");
    expect((await call("getRunExecutionPlan",{run_id})).steps[0]).toMatchObject({status:"completed",escalate:false});
  }finally{close();}
});

test("only frozen windows measure the native output, bind the file and reject a stale or forged pass",async()=>{
  const {call,start,list,out,close}=await fixture();
  try {
    const fixed_region={roi:[.4,.43,.2,.14],first_frame:25,end_frame:36};
    const generate=async(name:string,loss:boolean)=>{
      await runFfmpeg(["-v","error","-f","lavfi","-i","color=navy:s=320x180:r=30:d=2",
        "-vf","drawbox=x=120:y=72:w=80:h=36:color=white:t=fill"+(loss?":enable='not(eq(n,30))'":""),
        "-c:v","libx264","-threads","1",join(out,name)]);
    };
    await generate("loss.mp4",true); await generate("good.mp4",false);
    const run_id=await start({fixed_region});
    const batch=(name:string,extra={})=>call("addRunBatch",{run_id,outputs:[{ref:"deliverables/"+name,label:"片"}],...extra});
    const check="固定区域 · 逐帧连续性", checks=[{check,result:"pass",note:"手填",evidence:"deliverables/loss.mp4"}];
    await expect(batch("loss.mp4",{checks})).rejects.toThrow("工作台实测");
    const {batch_id}=await batch("loss.mp4");
    const failed=(await list(run_id)).batches[0];
    expect(failed.checks[0]).toMatchObject({result:"fail",check});
    expect(failed.checks[0].note).toContain("第 30 帧");
    await expect(call("recordBatchChecks",{run_id,batch_id,checks})).rejects.toThrow("工作台实测");
    const finish=()=>call("completeRun",{id:run_id});
    await expect(finish()).rejects.toThrow("检查未通过");
    await expect(call("acceptRunBatch",{run_id,batch_id})).rejects.toThrow("检查未通过");
    await batch("good.mp4",{covers:["intro"]});
    await expect(finish()).rejects.toThrow("缺少");
    copyFileSync(join(out,"good.mp4"),join(out,"replace.mp4"));
    await batch("replace.mp4",{full_timeline:true});
    copyFileSync(join(out,"loss.mp4"),join(out,"replace.mp4"));
    await expect(finish()).rejects.toThrow("已变化");
    await batch("good.mp4");
    expect((await call("getRunBrief",{run_id})).master_review.pending_count).toBe(0);
    await finish();
    expect((await list(run_id)).status).toBe("done");
    const normal=await start();
    await call("addRunBatch",{run_id:normal,outputs:[{ref:"deliverables/loss.mp4",label:"无约束"}],full_timeline:true});
    await call("completeRun",{id:normal});
  }finally{close();}
},20000);

test("native V2 retains useful decision guidance, rejects ambiguous pass, preserves V1 semantics",()=>{
  const base={project:{goal:"保留主体"},checks:["主体"],master_review:masterPolicy};
  const review=(pack:any,batch:any=null,status="running",escalated=false)=>masterReview(pack,batch,null,status,escalated).master_review!;
  expect(review(base).next).toContain("原样保留、删去冗余、局部替换");
  expect(review({...base,project:{goal:""}}).next).toContain("未确认推断");
  expect(review(base,{id:"b",checks:[]}).next).toContain("技术合格与审美选择分开");
  const conflicting={id:"b",checks:[{check:"主体",result:"pass",evidence:"b.png"},{check:"主体",result:"fail"}]};
  expect(review(base,conflicting)).toMatchObject({phase:"retest",pending:["主体"]});
  expect(review(base,{id:"b",checks:[{check:"主体",result:"pass",evidence:"  "}]}).pending).toEqual(["主体"]);
  expect(review(base,{id:"b",checks:[{check:"主体",result:"pass",evidence:"b.png"}]}).pending).toEqual([]);
  expect(review(base,null,"running",true).next).toContain("重试上限");
  expect(review(base,null,"done").next).toContain("未验证什么");
  const old={...base,master_review:{skill:masterPolicy.skill,version:1,sample:"冻结旧提示"}};
  expect(review(old)).toMatchObject({version:1,next:"冻结旧提示"});
  expect(review(old,conflicting)).toMatchObject({version:1,pending:[],phase:"retest"});
  expect(review(old,null,"done").next).toBe("核对最终证据与人工验收状态。");
});

test("retired independent registration never appears, old records and policies survive restart", async()=>{
  const dir=testDir("forma-startup");
  const slug=archived.slug;
  let app=await createApplication(root,dir);
  const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as any;
  const shutdown=()=>{app.reader.raw.close();app.raw.close();};
  try {
    const catalog=async()=>(await call("listCapabilities",{query:slug})).capabilities;
    expect(await catalog()).toEqual([]);
    expect((await call("listCapabilities",{query:"aura-clash-ui"})).capabilities).toHaveLength(1);
    const {id:project_id}=await call("createProject",{name:"审查",goal:"目标",script:""});
    const {id:run_id}=await call("createRun",{scene_skip_reason:"仅测试执行单流程，无需制作画面",project_id});
    const original=(await call("listRuns",{run_id})).runs[0].task_pack_json;
    const old=JSON.parse(original);old.master_review={skill:slug,version:1,sample:"旧冻结提示"};
    const oldJson=JSON.stringify(old);
    app.raw.query("UPDATE runs SET task_pack_json=? WHERE id=?").run(oldJson,run_id);
    // Simulate a legacy imported active registration, without calling the now-disabled new registration API.
    app.raw.query("INSERT INTO capabilities (slug,name,kind,version,repo_url,contracts_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(slug,archived.name,archived.kind,archived.version,archived.repo_url,JSON.stringify(archived.contracts),Date.now(),Date.now());
    const raw=app.raw.query("SELECT * FROM capabilities WHERE slug=?").get(slug);
    shutdown();app=await createApplication(root,dir);
    expect(await catalog()).toEqual([]);
    expect(app.raw.query("SELECT * FROM capabilities WHERE slug=?").get(slug)).toEqual(raw);
    expect(JSON.parse((await call("exportAll")).json).capabilities.some((c:any)=>c.slug===slug)).toBe(true);
    expect((await call("getRunBrief",{run_id})).master_review).toMatchObject({skill:slug,version:1,next:"旧冻结提示"});
    expect((await call("listRuns",{run_id})).runs[0]).toMatchObject({task_pack_json:oldJson,drift:"same"});
    const c=archived.contracts[0]!;
    const goal={key:"review",subject:"审查",effect:c.effect,dimension:"2d",mode:c.mode,output:c.produces[0],inputs:c.accepts,outcome:c.gives};
    expect((await call("findCapabilityPaths",{goal})).routes).toEqual([]);
    expect((await call("matchCapabilityNeeds",{needs:[goal]})).results[0].candidates.some((r:any)=>r.slug===slug)).toBe(false);
    await expect(call("upsertCapability",archived)).rejects.toThrow("不再独立登记");
    const {id:newRun}=await call("createRun",{scene_skip_reason:"仅测试执行单流程，无需制作画面",project_id});
    expect((await call("getRunBrief",{run_id:newRun})).master_review).toMatchObject({skill:slug,version:2});
    await call("planRunSteps",{run_id:newRun,steps:[{key:"review",title:"审查"}]});
    expect((await call("getRunStepCapabilities",{run_id:newRun,key:"review"})).options.some((r:any)=>r.slug===slug)).toBe(false);
    await expect(call("recordRunStepCapability",{run_id:newRun,key:"review",slug,change:{kind:"choose",selected:true}})).rejects.toThrow("移除");
    expect((await call("getCapabilityUsage")).rows.some((r:any)=>r.slug===slug)).toBe(false);
  } finally {shutdown();}
});
