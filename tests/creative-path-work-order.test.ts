import {localSources,projectAssist} from "../scripts/local-assist.mjs";
import {buildRunContext} from "../scripts/run-context.mjs";
import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {testDir} from "../scripts/lib/test-work.mjs";
import {createApplication} from "../runtime/application";
import {importCreativePathAsset} from "../server/src/creative-path-assets";
import {creativePathBoardSchema,type CreativePathBoardData} from "../shared/creative-path-brief";
import {compileCreativePathWorkOrder} from "../shared/creative-path-work-order";

const root=resolve(import.meta.dir,"..");
const sample=(name="雨夜",kind:"requires"|"borrows"="requires"):CreativePathBoardData=>({
  name,
  cards:[
    {id:"question",title:"这支片解释什么",body:"观察",tone:"ochre"},
    {id:"reference",title:"节奏样片",body:"只拆切点",tone:"pale",stamps:[{kind:"reverse",note:"输出节奏表"}]},
    {id:"angle",title:"画面参考",body:"只借构图",tone:"pale",stamps:[{kind:"studio",note:"预演镜头"}]},
    {id:"script",title:"开场稿",body:"先写已有依据的一段",tone:"pale",stamps:[{kind:"script",note:"主体结构"}]},
    {id:"noise",title:"环境备忘",body:"街道远处的雨声",tone:"sage"},
  ],
  bundles:[{id:"clip-scene",title:"影棚参考叠",cardIds:["question","angle"],stamps:[{kind:"studio",note:"只做预演"}]}],
  links:[{a:"reference",b:"clip-scene",kind,note:"节奏表"},{a:"noise",b:"script"}],
});
test("纸片位置可选、随板保存，不能改变开工逻辑",()=>{
  const board=sample();
  const moved={...board,cards:board.cards.map((card,i)=>({...card,position:{x:113*i,y:44+i}})),
    bundles:board.bundles?.map(bundle=>({...bundle,position:{x:777,y:198}}))};
  expect(creativePathBoardSchema.parse(board)).toEqual(board);
  expect(creativePathBoardSchema.parse(moved)).toEqual(moved);
  expect(compileCreativePathWorkOrder(moved,"creative")).toEqual(compileCreativePathWorkOrder(board,"creative"));
  for(const x of [-1,1.5,4097])expect(creativePathBoardSchema.safeParse({...board,cards:[{...board.cards[0],position:{x,y:15}}]}).success).toBe(false);
});
test("只改关系类型会改变依赖；顺序、纸色和既有灰线不改变执行逻辑",()=>{
  const board=sample();
  const wait=compileCreativePathWorkOrder(board,"creative"), parallel=compileCreativePathWorkOrder(sample("雨夜","borrows"),"creative");
  const state=(p:typeof wait)=>Object.fromEntries(p.tasks.map(t=>[t.id,t.state]));
  expect(state(wait)).toEqual({angle:"waiting","clip-scene":"waiting",script:"ready"});
  expect(state(parallel)).toEqual({angle:"ready","clip-scene":"ready",script:"ready"});
  expect(wait.notes.filter(n=>n.id==="noise").map(n=>n.excerpt)).toEqual(["街道远处的雨声"]);
  expect(wait.relations).toHaveLength(1);
  expect(compileCreativePathWorkOrder({...board,cards:[...board.cards].reverse().map(c=>({...c,tone:"sage"})),links:[...board.links].reverse()},"creative")).toEqual(wait);
  expect(compileCreativePathWorkOrder(board,"reverse").tasks.map(t=>t.id)).toEqual(["reference"]);
});

test("DU-006：建空壳后，灰线和无连线纸片的正文在真实开工单和项目交接中各出现一次",async()=>{
  const app=await createApplication(root,testDir("creative-path-notes"),false);
  try{
    const call=async (name:string,args:unknown)=>(await app.call(name,args)).data as any;
    const board:CreativePathBoardData={name:"对照与揭示",cards:[
      {id:"question",title:"核心问题",body:"怎样揭示色差？",tone:"ochre"},
      {id:"script",title:"文稿骨架",body:"先猜再揭示",tone:"pale"},
      {id:"image",title:"画面计划",body:"灰度对照+彩色揭示",tone:"pale"},
      {id:"sound",title:"声音",body:"结尾留白 2 秒",tone:"sage"},
      {id:"blank",title:"空白",body:"  ",tone:"sage"},
    ],links:[{a:"question",b:"script"},{a:"script",b:"image",kind:"related"},{a:"image",b:"sound"}]};
    const shell=await call("createCreativePathShell",{board});
    const read=async (project_id:number)=>{
      const packet=await call("getCreativePathWorkOrder",{project_id});
      const context=await projectAssist({projectId:project_id},localSources(call,async()=>new Response('{"resources":[]}'),()=>({}))) as any;
      expect(context.creative_path_kickoff).toEqual(packet);
      expect(packet.work_order.tasks).toEqual([]);
      expect(packet.work_order.relations).toEqual([]);
      return packet.work_order.notes.map((n:any)=>[n.id,n.excerpt]);
    };
    expect(await read(shell.project_id)).toEqual([
      ["image","灰度对照+彩色揭示"],["question","怎样揭示色差？"],["script","先猜再揭示"],["sound","结尾留白 2 秒"],
    ]);
    const project_id=shell.project_id;
    await call("startCreativePathProject",{project_id,expected_version_id:shell.version_id,
      brief_revision:shell.brief_revision,goal:"解释色差",script:""});
    const readNode=(node_id:string)=>call("getCollaborationContext",{project_id,node_id});
    for(const node_id of ["idea-a","idea-b"]){
      const idea=await readNode(node_id);
      expect(idea.context.creative_path).toBeUndefined();
      await call("changeCollaborationBoard",{project_id,change:{kind:"submit",node_id,token:idea.token,text:"方案"+node_id}});
    }
    const summary=(await readNode("direction")).context.creative_path;
    expect(summary.tasks).toEqual([]);
    expect(summary.instruction).toMatch(/4 条文字备注.*getCreativePathWorkOrder.*work_order.notes/);
    expect(JSON.stringify(summary)).not.toContain("结尾留白");
    const single=await call("createCreativePathShell",{board:{name:"只写声音",cards:[board.cards[3]],links:[]}});
    expect(await read(single.project_id)).toEqual([["sound","结尾留白 2 秒"]]);
  }finally{app.reader.raw.close();app.raw.close();}
});

test("DU-006：补充正文不改变跨分支用途、任务或依赖，也不把整叠逆向资料带入创作",()=>{
  const board=sample();
  board.bundles!.push({id:"reverse-pack",title:"拆解",cardIds:["reference","noise"],stamps:[{kind:"reverse",note:""}]});
  board.cards.push({id:"extra",title:"色彩",body:"蓝色",tone:"pale"});
  board.links.push({a:"noise",b:"extra",kind:"supports"});
  for(const role of ["creative","reverse"] as const){
    const original=compileCreativePathWorkOrder({...board,cards:board.cards.map(c=>c.id==="extra"?{...c,body:""}:c)},role);
    const order=compileCreativePathWorkOrder(board,role);
    expect(order.tasks).toEqual(original.tasks);
    expect(order.relations).toEqual(original.relations);
    expect(order.notes.filter(n=>n.id==="extra")).toHaveLength(1);
    expect(order.notes.filter(n=>n.id==="noise")).toHaveLength(role==="reverse"?1:0);
    expect(order.notes.some(n=>order.tasks.some(t=>t.id===n.id))).toBe(false);
  }
});

test("拒绝重复夹纸、循环等待、空产物和悬空连线",()=>{
  const board=sample();
  for(const bad of [
    {...board,bundles:[...board.bundles!,{id:"clip-two",title:"另一叠",cardIds:["angle","script"]}]},
    {...board,links:[...board.links,{a:"clip-scene",b:"angle",kind:"requires",note:"一"},{a:"angle",b:"reference",kind:"requires",note:"二"}]},
    {...board,links:[{a:"reference",b:"clip-scene",kind:"requires",note:" "}]},
    {...board,links:[{a:"reference",b:"nothing",kind:"related"}]},
  ])expect(creativePathBoardSchema.safeParse(bad).success).toBe(false);
});

test("双项目读取同一版开工单，实际逆向产物只放行受影响任务，JSON 迁移后缺原件不放行",async()=>{
  const dir=testDir("creative-path-order"),dest=testDir("creative-path-order-restored");
  const app=await createApplication(root,dir,false), restored=await createApplication(root,dest,false);
  try{
    const call=async (name:string,args:unknown)=>(await app.call(name,args)).data as any;
    const source=await importCreativePathAsset(dir,new File(["三次切点"],"线索.txt"));
    const output=await importCreativePathAsset(dir,new File(["00:02, 00:05, 00:08"],"节奏表.txt"));
    const board=sample();
    board.links.push({a:"angle",b:"noise",kind:"requires",note:"构图"});
    board.cards[1]!.asset={...source,locator:"00:02–00:08"};
    const missing=structuredClone(board);
    missing.cards[1]!.asset!.id="a".repeat(64);
    await expect(call("createCreativePathShell",{board:missing,branches:"both"})).rejects.toThrow("素材缺失");
    const shell=await call("createCreativePathShell",{board,branches:"both"});
    const creator=shell.members.find((m:any)=>m.role==="creative").project_id, reverse=shell.members.find((m:any)=>m.role==="reverse").project_id;
    const work=(project_id:number)=>call("getCreativePathWorkOrder",{project_id});
    const before=await work(creator), other=await work(reverse);
    const waitIn=(packet:any)=>packet.work_order.tasks.find((t:any)=>t.id==="angle");
    expect(other.members).toEqual(before.members);
    expect(other.work_order.tasks[0].asset).toMatchObject({id:source.id,available:true,locator:"00:02–00:08"});
    expect(waitIn(before)).toMatchObject({state:"waiting",wait_for:[{source:"reference",output:"节奏表",asset:null}]});
    const pid={project_id:creator};
    const context=(more={})=>projectAssist({projectId:creator,...more},
      localSources(call,async()=>new Response('{"resources":[]}'),()=>({}))) as Promise<any>;
    expect((await context()).stage).toBe("awaiting_start");
    await expect(call("createRun",{...pid,scene_skip_reason:"只测试项目启动"})).rejects.toThrow("启动项目");
    const brief=await call("getCreativePathBrief",pid);
    await call("startCreativePathProject",{...pid,expected_version_id:brief.version_id,brief_revision:brief.brief_revision,
      goal:"看见雨滴",script:""});
    const live=await context();
    expect(live.stage).toBe("script");
    expect(waitIn(live.creative_path_kickoff).state).toBe("waiting");
    expect(live.creative_path_kickoff.work_order.tasks.some((t:any)=>t.state==="ready")).toBe(true);
    const clean=await context({stage:"imagination"});
    expect(JSON.stringify(clean)).not.toMatch(/只拆切点|只借构图|节奏表|街道远处的雨声/);
    const guided=await context({stage:"imagination",reference:"card:angle"});
    expect(guided.materials).toHaveLength(1);
    expect(guided.materials[0].body).toBe("只借构图");
    await expect(context({stage:"imagination",reference:"card:missing"})).rejects.toThrow("线索卡");
    await call("saveProjectImagination",{...pid,operation:"brief",expected_revision:1,constraints:"必须六秒",references:"可选蓝色滤镜"});
    for(const node_id of ["idea-a","idea-b"]){
      const {context:prompt}=await call("getCollaborationContext",{...pid,node_id});
      expect(prompt.constraints).toBe("必须六秒");
      expect(prompt.creative_path).toBeUndefined();
      expect(prompt.references).toBe(node_id==="idea-b"?"可选蓝色滤镜":undefined);
    }
    for(const node_id of ["idea-a","idea-b"]){
      const {token}=await call("getCollaborationContext",{...pid,node_id});
      await call("changeCollaborationBoard",{...pid,change:{kind:"submit",node_id,token,text:"起稿"}});
    }
    const director=await call("getCollaborationContext",{...pid,node_id:"direction"});
    expect(director.context.creative_path.tasks.find((t:any)=>t.id==="angle").waiting_for).toEqual(["节奏表"]);
    expect(JSON.stringify(director.context)).not.toMatch(/只拆切点|可选蓝色滤镜/);
    await call("saveProjectImagination",{...pid,operation:"adopt",expected_revision:2,intent:"听见雨"});
    await call("upsertScene",{...pid,slug:"rain",title:"滴雨",intent:"观察雨滴",dur_frames:24});
    expect(await context()).toMatchObject({stage:"production",resume:{action:"createRun"}});
    const {id:run_id}=await call("createRun",pid);
    const snapshot=async()=> (await call("getRunBrief",{run_id})).creative_path_snapshot;
    const frozen=await snapshot();
    expect(frozen.tasks.find((t:any)=>t.id==="angle")).toMatchObject({state:"waiting",waiting_for:["节奏表"]});
    expect((await call("getRunExecutionPlan",{run_id})).creative_path_snapshot).toEqual(frozen);
    expect((await call("getRunFocus",{run_id,scene_id:"rain"})).creative_path_snapshot).toEqual(frozen);
    const run=(await call("listRuns",{run_id})).runs[0];
    expect((buildRunContext(run,[],"http://localhost") as any).creative_path_kickoff).toEqual(before);
    await expect(call("recordCreativePathOutput",{...pid,brief_revision:before.brief_revision,
      receipt:{source:"angle",output:"构图",asset:output}})).rejects.toThrow("来源任务仍缺少");
    const receipt={source:"reference",output:"节奏表",asset:output};
    const args={project_id:reverse,brief_revision:before.brief_revision,receipt};
    await expect(call("recordCreativePathOutput",{...args,project_id:creator})).rejects.toThrow("不是");
    await expect(call("recordCreativePathOutput",{...args,receipt:{...receipt,asset:source}})).rejects.toThrow("原素材");
    expect((await call("recordCreativePathOutput",args)).recorded).toBe(true);
    expect((await call("recordCreativePathOutput",args)).recorded).toBe(false);
    expect(waitIn(await work(creator))).toMatchObject({state:"ready",wait_for:[{output:"节奏表",asset:{id:output.id}}]});
    expect(await snapshot()).toEqual(frozen);
    const newer=await call("createRun",pid);
    expect((await call("getRunBrief",{run_id:newer.id})).creative_path_snapshot.tasks.find((t:any)=>t.id==="angle").state).toBe("ready");
    const backup=await call("exportAll",{include_logs:false});
    await restored.call("importAll",{json:backup.json});
    const read=async()=>waitIn((await restored.call("getCreativePathWorkOrder",{project_id:creator})).data);
    expect(await read()).toMatchObject({state:"waiting",wait_for:[{asset:null}]});
    await importCreativePathAsset(dest,new File(["三次切点"],"线索.txt"));
    await importCreativePathAsset(dest,new File(["00:02, 00:05, 00:08"],"节奏表.txt"));
    expect(await read()).toMatchObject({state:"ready",wait_for:[{asset:{id:output.id}}]});
  } finally {
    app.reader.raw.close();app.raw.close();restored.reader.raw.close();restored.raw.close();
  }
});
