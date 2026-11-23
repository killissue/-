import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import type { CollectionView } from "../shared/collection";

test("collection copies survive project deletion and identical media share a single file", async () => {
  const root=resolve(import.meta.dir,".."), temp=resolve(tmpdir());
  const fixture=mkdtempSync(resolve(temp,"director-collection-tests-"));
  const app=await createApplication(root,fixture,false);
  try {
    const call=async<T>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
    const {id:project}=await call<{id:number}>("createProject",{name:"收藏隔离测试",goal:"收藏独立于项目",script:"画面"});
    const {id:run}=await call<{id:number}>("createRun",{project_id:project});
    await call("claimRun",{id:run,claimed_by:"fixture"});
    await call("startRun",{id:run});
    const ref="viz3d-run/trial/look-hero.png";
    const {batch_id}=await call<{batch_id:string}>("addRunBatch",{run_id:run,outputs:[{label:"历史验证静帧",ref}]});
    const capture={run_id:run,batch_id,ref,title:"留下的静帧",tags:["光影"],note:"轮廓"};
    const first=await call<{id:string}>("collectReviewMedia",capture);
    const second=await call<{id:string}>("collectReviewMedia",{...capture,title:"不同用途"});
    await expect(call("collectReviewMedia",{...capture,ref:"viz3d-run/trial/render-hero4.png"})).rejects.toThrow("此批次");
    const store=resolve(fixture,"collection-media");
    const [asset]=readdirSync(store);
    expect(readdirSync(store).length).toBe(1);
    await call("deleteProject",{id:project});
    const {items}=await call<{items:CollectionView[]}>("listCollections",{query:"光影 轮廓",kind:"image"});
    expect(items.map(item=>item.available)).toEqual([true,true]);
    const backup=JSON.parse((await call<{json:string}>("exportAll",{include_logs:false})).json);
    expect(backup.collections.length).toBe(2);
    const {file_retained}=await call<{file_retained:boolean}>("removeCollection",first);
    expect(file_retained).toBe(true);
    expect(existsSync(resolve(store,asset!))).toBe(true);
    await call("removeCollection",second);
    expect(existsSync(resolve(store,asset!))).toBe(false);
    await call("importAll",{json:JSON.stringify(backup)});
    expect((await call<CollectionView>("getCollection",first)).available).toBe(false);
  } finally {
    app.raw.close();
  }
});
