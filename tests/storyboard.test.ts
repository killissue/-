import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { parseStoryboard } from "../server/src/actions/storyboard";

const board = [
  "| 镜头与时间（秒） | 口播与重音 | 画面动作、转场与声音 |",
  "|---|---|---|",
  "| 01　0–1.50 | 介绍颗粒 | 镜头推进，展示颗粒。 |",
  "| 02　1.50–2.10 | 区分泡孔 | 颗粒变大，进入内部。 |",
].join("\n");

test("无分镜须说明原因，交付同步整张表，拒绝不连续的镜头和重复覆盖",async()=>{
  const dir=testDir("storyboard");
  const previous=process.env.DIRECTOR_DELIVERABLES_DIR;
  process.env.DIRECTOR_DELIVERABLES_DIR=dir;
  const app=await createApplication(resolve(import.meta.dir,".."),resolve(dir,"data"),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"分镜入库",goal:"同步",script:"核对两镜"});
    for (const scene_skip_reason of [undefined,"  ","跳过"]) {
      await expect(call("createRun",{project_id,scene_skip_reason})).rejects.toThrow("具体理由");
    }
    const scene_skip_reason="仅做旁白节奏试样，画面待外部分镜返回";
    const {id:run_id}=await call("createRun",{project_id,scene_skip_reason});
    const brief=()=>call("getRunBrief",{run_id});
    const list=async()=>(await call("listScenes",{project_id})).scenes;
    expect((await brief()).planning).toMatchObject({skip_reason:scene_skip_reason,frozen_scenes:0,current_scenes:0});
    await call("claimRun",{id:run_id,claimed_by:"测试"});
    await call("startRun",{id:run_id});
    const outputs=[{label:"分镜表",ref:"deliverables/shots.md"}];
    const deliver=()=>call("addRunBatch",{run_id,outputs});
    const file=resolve(dir,"shots.md");
    await Bun.write(file,board.replace("1.50–2.10","1.70–2.10"));
    await expect(deliver()).rejects.toThrow("不连续");
    expect(await list()).toHaveLength(0);
    expect((await brief()).latest_batch).toBeNull();
    await Bun.write(file,board);
    const {batch_id}=await deliver();
    expect((await list()).map((s:any)=>s.dur_frames)).toEqual([45,18]);
    expect((await brief()).planning).toMatchObject({frozen_scenes:0,current_scenes:2});
    await expect(call("importRunStoryboard",{run_id,batch_id})).rejects.toThrow("不能覆盖");
    await call("completeRun",{id:run_id,outputs});
    expect(await list()).toHaveLength(2);
    const next=await call("createRun",{project_id});
    expect((await call("getRunBrief",{run_id:next.id})).planning.frozen_scenes).toBe(2);
    expect(parseStoryboard(board,30).frames).toBe(63);
  } finally {
    app.reader.raw.close();app.raw.close();
    if(previous===undefined)delete process.env.DIRECTOR_DELIVERABLES_DIR;else process.env.DIRECTOR_DELIVERABLES_DIR=previous;
  }
});

test("建单前同步分镜，重复提交不覆盖编辑，镜数相同也报告实际变化",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("preflight-storyboard"),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"预检",goal:"检查",script:"两镜"});
    const sync=(markdown:string,version_no=1)=>call("syncProjectStoryboard",{project_id,markdown,version_no,fps:30});
    await expect(sync(board,2)).rejects.toThrow("文案版本");
    await expect(sync(board.replace("1.50–2.10","1.70–2.10"))).rejects.toThrow("不连续");
    expect((await call("listScenes",{project_id})).scenes).toHaveLength(0);
    expect(await sync(board)).toMatchObject({count:2,frames:63,created:true});
    const {id:run_id}=await call("createRun",{project_id});
    const brief=async()=>(await call("getRunBrief",{run_id})).planning;
    expect((await brief()).changed).toBeUndefined();
    const [scene]=(await call("listScenes",{project_id})).scenes;
    await call("upsertScene",{project_id,id:scene.id,title:"手改标题"});
    expect(await sync(board)).toMatchObject({created:false});
    expect((await brief()).changed).toBe(true);
    await expect(sync(board.replace("介绍颗粒","换口播"))).rejects.toThrow("未覆盖");
    expect((await call("listScenes",{project_id})).scenes[0].title).toBe("手改标题");
  } finally {app.reader.raw.close();app.raw.close()}
});

test("小目标分镜与完成状态在同一事务中写入，不改变原任务包",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("step-storyboard"),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"先写分镜",goal:"规划",script:"两镜"});
    const {id:run_id}=await call("createRun",{project_id,scene_skip_reason:"本次产出分镜表，尚未开始制作画面"});
    await call("planRunSteps",{run_id,steps:[{key:"board",title:"分镜"}]});
    await call("claimRun",{id:run_id,claimed_by:"测试"});
    await call("startRun",{id:run_id});
    const step=(storyboard:string)=>call("updateRunStep",{run_id,key:"board",status:"completed",note:"分镜已生成",storyboard});
    await expect(step("不完整")).rejects.toThrow("分镜表");
    expect((await call("getRunBrief",{run_id})).progress.complete).toBe(0);
    await step(board);
    expect(await call("getRunBrief",{run_id})).toMatchObject({progress:{complete:1},planning:{frozen_scenes:0,current_scenes:2,changed:true}});
  } finally {app.reader.raw.close();app.raw.close()}
});
