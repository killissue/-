import { expect,test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { nodeSettings,type BoardView,type Task } from "../shared/collaboration";
import { identifiers,type Sample } from "../shared/review-learning";
import { describe,extract,rank } from "../server/src/actions/lib/review-learning";
import { draftNode } from "../server/src/text-assist";

const setup=()=>createApplication(resolve(import.meta.dir,".."),testDir("local-review"),false);
type App=Awaited<ReturnType<typeof setup>>;
function space(app:App,project_id:number){
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const board=()=>call("getCollaborationBoard",{project_id}) as Promise<BoardView>;
  const get=(node_id:string)=>call("getCollaborationContext",{project_id,node_id});
  const edit=async(op:Record<string,unknown>)=>call("changeCollaborationBoard",{project_id,
    change:{expected_revision:(await board()).board.revision,...op}}) as Promise<BoardView>;
  const submit=async(node_id:string,text:string)=>call("changeCollaborationBoard",{project_id,
    change:{kind:"submit",node_id,text,token:(await get(node_id)).token}});
  async function profile(model:string){
    const n=(await board()).board.nodes.find(x=>x.id==="motion") as Task;
    const {title,instruction,inputs,include_goal,include_references,include_intent}=n;
    await edit({kind:"configure",node_id:n.id,settings:nodeSettings.parse({model,title,instruction,inputs,include_goal,include_references,include_intent})});
  }
  return {call,board,get,edit,submit,profile};
}
async function project(app:App,model:string,goal="锤击热铁"){
  const {id}=(await app.call("createProject",{name:"锻造",goal,script:""})).data as {id:number};
  const w=space(app,id);
  await w.submit("idea-a","创意甲");
  await w.submit("idea-b","创意乙");
  await w.submit("direction","特写，表现力量");
  await w.profile(model);
  return {...w,id};
}
const request={kind:"request",node_id:"review",target:"motion",note:"代号石榴：抬锤后压痕消失"};
const ids=(r:any)=>r.candidates?.map((c:any)=>c.id)??[];
test("返工只创建候选。旧稿、重复投票及未交稿不能投正票。学到的检查迁移到相似项目，备份后仍能撤销",async()=>{
  const app=await setup();
  try{
    const a=await project(app,"A"),b=await project(app,"A");
    const before=await b.get("motion");
    expect(ids(before)).toEqual(["impact"]);
    expect(before.context.review_checks).toBeUndefined();
    expect((await b.get("idea-a")).context.review_checks).toBeUndefined();
    await a.submit("motion","石榴原稿");
    const x=await a.edit(request);
    expect(x.rechecks?.map(r=>r.id).sort()).toEqual(["continuity","residue"]);
    expect(ids(await b.get("motion"))).toEqual(ids(before));
    const rate={kind:"assess",node_id:"motion",source_revision:x.board.revision,model:"A",detector:"residue",outcome:"helped"};
    await expect(a.edit(rate)).rejects.toThrow("重新交稿");
    await a.submit("motion","石榴原稿");
    await expect(a.edit(rate)).rejects.toThrow("未改变");
    await a.submit("motion","石榴修订稿，保留锤痕");
    await expect(a.edit({...rate,source_revision:1})).rejects.toThrow("复核项");
    await a.edit(rate);
    await expect(a.edit(rate)).rejects.toThrow("复核项");
    const after=await b.get("motion");
    expect(ids(after)[0]).toBe("residue");
    expect(after.token).toBe(before.token);
    expect(after.review_stats[0]).toMatchObject({confirmed:1,matched:1});
    expect(JSON.stringify(after)).not.toContain("石榴");
    await draftNode(after.context,new AbortController().signal,async(prompt,schema)=>{
      expect(prompt).toContain("卸力后");
      expect(prompt).not.toMatch(/石榴|matched|confirmed/);
      return {result:schema.parse({text:"独立方案"})};
    });
    const c=await project(app,"B");
    expect((await c.get("motion")).review_stats.find((r:any)=>r.id==="residue").matched).toBe(0);
    expect(ids(await (await project(app,"A","播报新闻")).get("motion"))).not.toContain("residue");
    const {json}=await a.call("exportAll",{});
    expect(JSON.stringify(JSON.parse(json).reviewLearning)).not.toContain("石榴");
    await a.call("importAll",{json});
    expect(ids(await b.get("motion"))[0]).toBe("residue");
    await a.edit({kind:"forget",node_id:"motion",model:"A",detector:"residue"});
    expect(ids(await b.get("motion"))).toEqual(ids(before));
  }finally{app.reader.raw.close();app.raw.close();}
});
test("模型反馈只降低相应档案的检查优先级，操作不改变交稿；可跳过学习",async()=>{
  const app=await setup();
  try{
    const a=await project(app,"A"),b=await project(app,"B");
    const discount={kind:"discount",node_id:"motion",detector:"impact",outcome:"covered"};
    await expect(a.edit(discount)).rejects.toThrow("已交稿");
    await a.submit("motion","受力已做");
    await expect(a.edit({...discount,detector:"heat"})).rejects.toThrow("核对");
    const saved=await a.edit(discount);
    expect(saved.states.find(x=>x.id==="motion")?.status).toBe("done");
    expect(ids(await a.get("motion"))).not.toContain("impact");
    expect(ids(await b.get("motion"))).toContain("impact");
    await expect(a.edit(discount)).rejects.toThrow("核对");
    const skip=await a.edit({...request,detectors:[]});
    expect(skip.rechecks).toHaveLength(0);
    expect(skip.learned).toHaveLength(1);
  }finally{app.reader.raw.close();app.raw.close();}
});
test("八个维度，跨角色方向偏移与因果缺失，预测数目和重复项目权重有上限",()=>{
  expect(new Set(identifiers.map(id=>describe(id).dimension)).size).toBe(8);
  expect(extract("偏离原始需求，背景没有反馈")).toEqual(["direction","surroundings","causality"]);
  expect(extract("请再考虑一下")).toEqual([]);
  const sample:Sample={project:1,node:"motion",role:"motion",topic:"impact",revision:1,model:"M",detector:"direction",outcome:"helped"};
  const r=rank("落锤，铁砧压痕、配音、火花、背景、碰撞","motion","M",[sample,sample],new Map());
  expect(r.checks).toHaveLength(3);
  expect(r.stats[0]).toMatchObject({id:"direction",confirmed:1,matched:1});
  expect(r.checks[0]?.question).toContain("用户");
});
test("人工解决的问题批注才产生弱信号，重新打开即撤回，镜头查漏快照不随训练改变",async()=>{
  const app=await setup();
  try{
    const w=await project(app,"A","铁砧锻打");
    const project_id=w.id;
    await w.call("upsertScene",{project_id,slug:"forge",title:"落锤",intent:"锻打铁坯",motion:"锤击",dur_frames:48});
    const {id:run_id}=await w.call("createRun",{project_id});
    await w.call("claimRun",{id:run_id,claimed_by:"test"});
    await w.call("startRun",{id:run_id});
    const {id}=await w.call("createAnnotation",{project_id,run_id,kind:"problem",text:"私密批注：压痕不见了"});
    const stats=async()=>(await w.get("motion")).review_stats.find((r:any)=>r.id==="residue").annotations;
    expect(await stats()).toBe(0);
    await w.call("addRunBatch",{run_id,outputs:[{label:"test",ref:"deliverables/test.mp4"}],responds_to:[id],response_versions:{[id]:1}});
    expect(await stats()).toBe(0);
    await w.call("setAnnotationStatus",{id,action:"resolve",expected_req_version:1});
    expect(await stats()).toBe(1);
    const proposal={viewer_result:"真实锻打",approach:"自由表现",effects:[{key:"metal",kind:"other",outcome:"锤击"}]};
    const capture={run_id,scene_id:"forge",phase:"capture",model:"A",proposal};
    const first=await w.call("reviewRunShotJudgment",capture);
    expect(first.review_checks.some((c:any)=>c.id==="residue")).toBe(true);
    expect(JSON.stringify(first.review_checks)).not.toContain("私密");
    await w.call("setAnnotationStatus",{id,action:"reopen",expected_req_version:1});
    expect(await stats()).toBe(0);
    expect(await w.call("reviewRunShotJudgment",capture)).toEqual(first);
  }finally{app.reader.raw.close();app.raw.close();}
});
