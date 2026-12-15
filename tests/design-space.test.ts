import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { visualPlanSchema, type DesignOperation, type DesignView } from "../shared/design-space";

test("CDS preserves long-script IDs, limits direct invalidation and binds approvals to revisions", async () => {
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, testDir("design-space"), false);
  try {
    const script = Array.from({ length: 105 }, (_, index) => `第 ${index + 1} 段。这里是用于拆分、关联和候选确认的原始文案。`).join("\n\n");
    const { id: project } = (await app.call("createProject", { name: "长文设计验证", goal: "验证连续设计", script })).data as { id: number };
    const write = async (revision: number, operation: DesignOperation, actor: "user" | "ai" = "user") =>
      (await app.call("applyDesignSpace", { project_id: project, expected_revision: revision, actor, operation })).data as DesignView;
    let current = await write(0, { kind:"initialize", from:"script" });
    const mutate = async (op: DesignOperation, actor?: "user" | "ai") => { current = await write(current.revision, op, actor); };
    const status = (id: string) => current.statuses.find(part => part.id === id)?.status;
    expect(current.state.segments.length).toBe(105);
    const originalIds = current.state.segments.map(part => part.id);
    const first = originalIds[0]!, third = originalIds[2]!, fourth = originalIds[3]!, fifth = originalIds[4]!, eighth = originalIds[7]!;
    const candidate = (id: string, needsNeighbors = false): DesignOperation => ({ kind:"candidate", segment_id:id, candidate:{
      title:"样例方向", description:"从固定镜头表达连续形变", features:{tone:"#aa5566",duration:"3"}, keys:["tone","duration"],neighbors:needsNeighbors,preview:null,annotation:null,
    } });
    const select = (id: string, index = 0) => {
      const option = current.state.segments.find(part=>part.id===id)!.candidates[index]!;
      return mutate({kind:"select",segment_id:id,option:{id:option.id,revision:option.revision}});
    };
    await mutate({kind:"rule",rule:{scene_id:null,key:"tone",value:"#aa5566",kind:"soft"}});
    for (const id of originalIds.slice(0,8)) {
      await mutate(candidate(id,id===fourth));
      await select(id);
    }
    for (const id of originalIds.slice(0,8)) await mutate({kind:"confirm",segment_id:id});
    expect(current.statuses.filter(item=>item.status==="green").length).toBe(8);
    const context = async (segment_id: string, neighbors: boolean) =>
      (await app.call("getDesignCandidateContext",{project_id:project,segment_id,neighbors,keys:["tone"]})).data as {fingerprint:string;reusable:{id:string}[]};
    const firstContext = await context(first,false);
    expect(firstContext.reusable.length).toBe(1);

    await mutate({kind:"relation",relation:{from:eighth,to:third,kind:"object",source:"ai",confidence:.82}},"ai");
    await mutate({kind:"relation",relation:{from:third,to:eighth,kind:"object",source:"user",confidence:1}});
    expect([status(third),status(eighth)]).toEqual(["yellow","yellow"]);
    await mutate({kind:"review_many",segment_ids:[third,eighth]});
    await mutate(candidate(third));
    await select(third,1);
    expect([status(third),status(fourth),status(fifth),status(eighth)]).toEqual(["gray","yellow","green","yellow"]);
    const unaffectedContext = await context(first,false);
    expect(unaffectedContext.fingerprint).toBe(firstContext.fingerprint);
    expect(unaffectedContext.reusable).toEqual(firstContext.reusable);
    expect((await context(fourth,true)).reusable.length).toBe(0);
    await mutate({kind:"confirm",segment_id:third});
    await mutate({kind:"review_many",segment_ids:[fourth,eighth]});
    const compatible = current.revision;
    await mutate({kind:"rule",rule:{scene_id:null,key:"tone",value:"#b05a69",kind:"soft"}});
    expect(current.statuses.filter(item=>item.status==="yellow").length).toBe(0);
    await expect(write(compatible,{kind:"archive",segment_id:first})).rejects.toThrow("已有新修订");

    await mutate({kind:"rule",rule:{scene_id:null,key:"tone",value:"#55ff22",kind:"soft"}});
    expect(current.statuses.filter(item=>item.status==="yellow").length).toBe(8);
    await mutate({kind:"review_many",segment_ids:originalIds.slice(0,8)});
    const contractResponse=(await app.call("getDesignContracts",{project_id:project})).data as {json:string};
    expect(JSON.parse(contractResponse.json).contracts.length).toBe(8);
    const newRun=(await app.call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id:project})).data as {id:number};
    await expect(write(current.revision,{kind:"rule",rule:{scene_id:null,key:"duration",value:"2",kind:"hard"}},"ai")).rejects.toThrow("用户");
    await mutate({kind:"rule",rule:{scene_id:null,key:"duration",value:"2",kind:"hard"}});
    expect(status(first)).toBe("red");
    await expect(write(current.revision,{kind:"review_many",segment_ids:[first,fourth]})).rejects.toThrow("黄灯");
    await expect(write(current.revision,{kind:"confirm",segment_id:first})).rejects.toThrow("硬约束");
    const frozen=(await app.call("listRuns",{run_id:newRun.id})).data as {runs:{task_pack_json:string;drift:string}[]};
    expect(JSON.parse(frozen.runs[0]!.task_pack_json).designContracts.length).toBe(8);
    expect(frozen.runs[0]!.drift).toBe("drifted");
    await mutate({kind:"remove_rule",scene_id:null,key:"duration"});

    const atSplit = current.revision;
    const firstPart=current.state.segments[0]!;
    await mutate({kind:"split",segment_id:first,first:firstPart.text.slice(0,5),second:firstPart.text.slice(5)});
    expect(current.state.segments[1]?.id).toBe(first);
    expect(current.state.segments[1]?.selected).toEqual(firstPart.selected);
    expect(current.statuses[0]?.status).toBe("gray");
    expect(status(first)).toBe("yellow");
    const left=current.state.segments[0]!.id;
    await mutate({kind:"merge",segment_id:left});
    expect(current.state.aliases[first]).toBe(left);
    expect(current.state.archived.find(part=>part.id===first)?.selected).toEqual(firstPart.selected);
    await mutate({kind:"archive",segment_id:left});
    await mutate({kind:"restore",revision:atSplit});
    expect(current.state.segments.map(part=>part.id)).toEqual(originalIds);
    expect(current.state.segments[0]?.selected).toEqual(firstPart.selected);

    const durations=[];
    for(let i=0;i<12;i++){
      const began=performance.now();
      await mutate({kind:"rule",rule:{scene_id:null,key:"motion",value:`风格 ${i}`,kind:"free"}});
      durations.push(performance.now()-began);
    }
    const p95=durations.sort((a,b)=>a-b)[Math.ceil(durations.length*.95)-1]!;
    console.log(`CDS 105 段 · 本地事务及状态投影 P95 ${p95.toFixed(1)} ms`);
    expect(current.statuses.filter(item=>item.status==="green").length).toBe(8);
    const exported=(await app.call("exportAll",{include_logs:false})).data as {json:string};
    await app.call("importAll",exported);
    expect((await app.call("getDesignSpace",{project_id:project})).data).toEqual(current);
  } finally { app.raw.close(); }
});

test("visual plans attach only in-batch stills and enter new snapshots after a user confirmation", async () => {
  const root = resolve(import.meta.dir,"..");
  const app = await createApplication(root,testDir("design-visual"),false);
  try {
    const project = (await app.call("createProject",{name:"视觉设计校验",goal:"",script:"对照片段"})).data as { id:number };
    const project_id = project.id;
    const run = (await app.call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id})).data as { id:number };
    await app.call("claimRun",{id:run.id,claimed_by:"test"});
    const ref = "deliverables/test/clip.mp4";
    const still = "deliverables/test/still.png";
    const {batch_id} = (await app.call("addRunBatch",{run_id:run.id,outputs:[{label:"片段",ref},{label:"关键帧",ref:still}]})).data as { batch_id:string };
    let view = (await app.call("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"initialize",from:"script"}})).data as DesignView;
    const segment_id = view.state.segments[0]!.id;
    const visual = visualPlanSchema.parse({
      framing:"固定镜头，文本居中", fps:30, frames:60, focus:"note",
      palette:[{id:"ink",label:"正文",hex:"#123456"}],
      layers:[{id:"note",label:"正文",color:"ink",role:"subject",rect:[10,10,80,80]}],
      beats:[{frame:12,label:"开始输入",detail:"文字逐字出现",layer:"note"}],
      stills:[{frame:20,ref:still}],
    });
    expect(visualPlanSchema.safeParse({...visual,focus:"absent"}).success).toBe(false);
    expect(visualPlanSchema.safeParse({...visual,stills:[{frame:60,ref:still}]}).success).toBe(false);
    const write = async (operation: unknown, actor = "user") => {
      view = (await app.call("applyDesignSpace",{project_id,expected_revision:view.revision,actor,operation})).data as DesignView;
    };
    const candidate = {title:"对照样片",description:"同机位",preview:{run_id:run.id,batch_id,ref},visual};
    await expect(write({kind:"candidate",segment_id,candidate:{...candidate,visual:{...visual,stills:[{frame:20,ref:"deliverables/foreign/still.png"}]}}},"ai")).rejects.toThrow("同一预览批次");
    await write({kind:"candidate",segment_id,candidate},"ai");
    const option = view.state.segments[0]!.candidates[0]!;
    const contracts = async () => JSON.parse(((await app.call("getDesignContracts",{project_id})).data as { json:string }).json).contracts;
    expect(await contracts()).toHaveLength(0);
    await write({kind:"select",segment_id,option:{id:option.id,revision:option.revision}});
    await write({kind:"confirm",segment_id});
    expect((await contracts())[0].visual).toEqual(visual);
    const next = (await app.call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id})).data as { id:number };
    const snapshot = async (run_id: number) => JSON.parse(((await app.call("listRuns",{run_id})).data as {runs:{task_pack_json:string}[]}).runs[0]!.task_pack_json);
    expect((await snapshot(run.id)).designContracts).toBeUndefined();
    expect((await snapshot(next.id)).designContracts[0].visual).toEqual(visual);
  } finally { app.raw.close(); }
});
