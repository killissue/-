import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {buildRunContext} from "../scripts/run-context.mjs";
import {connectedNodes,emptyPlan,suggestLayout,boardSchema} from "../shared/collaboration";

const setup=async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("delivery-plan"),false);
  const call=async (key:string,args:unknown)=>(await app.call(key,args)).data as any;
  const sheet=await call("createCreativePathShell",{board:{name:"交接实测",cards:[
    {id:"image",title:"画面计划",body:"灰度对照+彩色揭示",tone:"pale"},
    {id:"sound",title:"声音",body:"结尾留白 2 秒",tone:"sage"},
    {id:"evidence",title:"参考",body:"必须复制远处的环境声",tone:"sage"}],links:[]}});
  const p={project_id:sheet.project_id};
  await call("startCreativePathProject",{...p,expected_version_id:sheet.version_id,brief_revision:sheet.brief_revision,goal:"展示色差",script:"先猜再揭示"});
  await call("upsertScene",{...p,slug:"reveal",title:"揭晓",intent:"比较两色",dur_frames:120});
  const board=async()=>call("getCollaborationBoard",p);
  const submit=async(node_id:string,text="交接探针"+node_id)=>{
    const {token}=await call("getCollaborationContext",{...p,node_id});
    return call("changeCollaborationBoard",{...p,change:{kind:"submit",token,node_id,text}});
  };
  const preview=async(run_id?:number)=>call("getDeliveryBoard",{...p,run_id});
  return {app,p,call,submit,preview,board,close(){app.reader.raw.close();app.raw.close();}};
};
test("只冻结有效确认路径，退回使新交接失效，历史执行单和分支隔离不变",async()=>{
  const {p,call,submit,preview,board,close}=await setup();
  try{
    await call("changeCollaborationBoard",{...p,change:{kind:"add",role:"art",title:"备选",expected_revision:0}});
    for(const node of ["idea-a","idea-b","direction","art","motion","sound","branch-1","review"])await submit(node);
    const pending=(await preview()).plan;
    expect(pending.awaiting_confirmation).toBe(true);
    expect(JSON.stringify(pending)).not.toContain("交接探针");
    await submit("accept");
    expect((await call("getCollaborationBoard",{...p,view:"next"})).nodes).toEqual([]);
    await expect(call("createRun",{...p,delivery:{version:pending.version,choices:[]}})).rejects.toThrow("交接内容已变化");
    const {id:run_id}=await call("createRun",{...p,acceptance_checks:["结尾留白 2 秒"]});
    const frozen=await preview(run_id);
    expect(frozen.run.required).toEqual(["结尾留白 2 秒"]);
    expect(frozen.plan.items.filter((i:any)=>i.source==="node").map((i:any)=>i.text))
      .toEqual(["交接探针direction","交接探针art","交接探针motion","交接探针sound"]);
    expect(frozen.plan.items.find((i:any)=>i.id==="card-evidence").category).toBe("reference");
    const brief=await call("getRunBrief",{run_id});
    expect(brief.delivery).toMatchObject({confirmed:4,required:1,reference:1});
    expect(brief.master_review.pending_count).toBe(1);
    const readRun=async()=>(await call("listRuns",{run_id})).runs[0];
    const run=await readRun();
    expect(run.drift).toBe("same");
    expect((buildRunContext(run,[],"http://localhost") as any).production_handoff).toEqual(frozen.plan);
    await call("changeCollaborationBoard",{...p,change:{kind:"request",node_id:"review",target:"sound",note:"保留尾音",expected_revision:(await board()).board.revision}});
    expect(JSON.stringify((await preview()).plan)).not.toContain("交接探针");
    expect((await preview(run_id)).plan).toEqual(frozen.plan);
    expect((await readRun()).drift).toBe("drifted");
    const {id}=await call("createProject",{goal:"另一个项目"});
    await expect(call("getDeliveryBoard",{project_id:id,run_id})).rejects.toThrow("不属于");
  }finally{close();}
});

test("建单分类仅作用于当次，旧批证据不沿用，未举证不能通过",async()=>{
  const {p,call,preview,close}=await setup();
  try{
    const plan=(await preview()).plan;
    const pick=(id:string)=>({version:plan.version,choices:[{id,category:"required"}]});
    await expect(call("createRun",{...p,delivery:pick("card-missing")})).rejects.toThrow("不存在");
    const {id:run_id}=await call("createRun",{...p,delivery:pick("card-image")});
    expect((await preview(run_id)).run.required).toEqual(["灰度对照+彩色揭示","结尾留白 2 秒"]);
    expect((await preview()).plan).toEqual(plan);
    await call("claimRun",{id:run_id,claimed_by:"沙盒"});
    await call("startRun",{id:run_id});
    const ref="deliverables/proof.json",outputs=[{label:"测试证据",ref}];
    const batch=async()=>(await call("addRunBatch",{run_id,outputs})).batch_id;
    const batch_id=await batch();
    const record=(result:string,evidence:string)=>call("recordBatchChecks",{run_id,batch_id,
      checks:[{check:"结尾留白 2 秒",result,note:"测试夹具",evidence}]});
    await expect(record("pass","other.json")).rejects.toThrow("不属于");
    for(const result of ["manual","fail","pass"]){
      await record(result,ref);
      expect((await preview(run_id)).run.checks[1].status).toBe(result);
    }
    await expect(call("acceptRunBatch",{run_id,batch_id})).rejects.toThrow("灰度对照");
    await batch();
    expect((await preview(run_id)).run.checks.map((c:any)=>c.status)).toEqual(["pending","pending"]);
  }finally{close();}
});

test("小任务和分章排期无游离节点，旧候选仍可读，保存过的计划不会被替换",async()=>{
  for(const [goal,n] of [["仅改颜色",3],["只做声音",3],["做 5 秒粒子特效",5],["做 15 秒特效",8]] as const){
    const plan=emptyPlan(suggestLayout(goal));
    expect(connectedNodes(plan).size).toBe(n);
    expect(plan.nodes.length).toBe(n);
  }
  const {p,app,call,close}=await setup();
  try{
    const change={kind:"plan",expected_revision:0,layout:"chapters",chapters:["第一章","第二章"]};
    const {board}=await call("changeCollaborationBoard",{...p,change});
    expect(connectedNodes(board).size).toBe(7);
    expect(board.nodes.find((n:any)=>n.id==="review").inputs).toEqual(["chapter-1","chapter-2"]);
    await expect(call("changeCollaborationBoard",{...p,change:{...change,expected_revision:1}})).rejects.toThrow("不能覆盖");
    const legacy=emptyPlan();
    legacy.nodes.splice(2,0,{...legacy.nodes[0]!,id:"idea-c",title:"旧候选"});
    app.raw.query("UPDATE projects SET collaboration_json=? WHERE id=?").run(JSON.stringify(boardSchema.parse(legacy)),p.project_id);
    expect((await call("getCollaborationBoard",{...p,view:"compact"})).nodes).toHaveLength(9);
    expect((await call("getCollaborationBoard",{...p,view:"next"})).nodes.map((n:any)=>n.id)).toEqual(["idea-a","idea-b"]);
    expect((await call("getCollaborationContext",{...p,node_id:"idea-c"})).context.task).toBe("旧候选");
  }finally{close();}
});

test("一句话建项识别明确要求，参考和引用不升级为验收，手动项去重",async()=>{
  const {call,close}=await setup();
  try{
    const {id:project_id}=await call("createProject",{goal:"做一段短片，结尾留白 2 秒。参考「必须有火花」。禁止字幕。"});
    const {id:run_id}=await call("createRun",{project_id,scene_skip_reason:"纯声音试验",acceptance_checks:["禁止字幕"]});
    const {run}=await call("getDeliveryBoard",{project_id,run_id});
    expect(run.required).toEqual(["禁止字幕","结尾留白 2 秒"]);
  }finally{close();}
});
