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
