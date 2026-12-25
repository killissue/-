import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {CHAIN_CAPABILITIES} from "../server/src/actions/lib/presets";
import {type z} from "zod";
import type {Actions} from "../server/src/actions";
const root=resolve(import.meta.dir,"..");
const {contracts,...stock}=CHAIN_CAPABILITIES.find(c=>c.slug==="ffmpeg-editing")!;
type Registry=z.output<typeof Actions.listCapabilities.response>;
type PathResult=z.output<typeof Actions.findCapabilityPaths.response>;
const goal={key:"assemble",subject:"已渲染镜头",effect:"ext:video-assembly",dimension:"any",mode:"authored",inputs:["mp4-segments"],output:"mp4",outcome:"按明确顺序拼接已检查的 MP4"};
const selected=(p:PathResult)=>p.routes.flatMap(r=>r.plan.choices);
test("DU-020: stock old preset and known official version/homepage keep typed assembly, raw records unchanged; overrides explain blockage", async()=>{
 const dir=testDir("du020-ffmpeg");
 let app=await createApplication(root,dir,true);
 const call=async<T=any>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
 const close=()=>{app.reader.raw.close();app.raw.close()};
 const lookup=async()=> (await call<Registry>("listCapabilities",{query:"ffmpeg-editing"})).capabilities;
 const path=()=>call<PathResult>("findCapabilityPaths",{goal});
 const raw=()=>app.raw.query("select * from capabilities where slug='ffmpeg-editing' order by id").all();
 try{
  // seedPresets does not set contracts_json. This is the #57 stock row shape.
  const original=(await lookup())[0]!;
  expect(original.contracts).toEqual(contracts);
  expect((raw()[0] as any).contracts_json).toBeNull();
  expect(selected(await path())).toContainEqual(expect.objectContaining({slug:stock.slug,version:"",route:"assemble-video"}));
  const id=original.id;
  // Simulate the prior user's recorded actual version and official homepage, not a newly installed default.
  await call("upsertCapability",{...stock,id,version:"7.1.1",repo_url:"https://ffmpeg.org/"});
  const prior=raw();
  close(); app=await createApplication(root,dir,true);
  expect((await lookup())[0]).toMatchObject({id,version:"7.1.1",repo_url:"https://ffmpeg.org/",contracts});
  expect((await lookup())[0]?.contract_diagnostic).toBeUndefined();
  expect(selected(await path())).toContainEqual(expect.objectContaining({slug:stock.slug,version:"7.1.1",route:"assemble-video"}));
  const query=await call("matchCapabilityNeeds",{needs:[goal]});
  expect(query.results[0].candidates).toContainEqual(expect.objectContaining({slug:stock.slug,version:"7.1.1"}));
  expect(raw()).toEqual(prior);
  const backup=JSON.parse((await call("exportAll",{include_logs:false})).json);
  expect(backup.capabilities.find((c:any)=>c.slug===stock.slug).contracts).toBeUndefined();

  // Untrusted version, source or changed old stock identity cannot inherit.
  for(const variant of [
   {...stock,version:"custom",repo_url:"https://ffmpeg.org/"},
   {...stock,version:"7.1.1",repo_url:"https://ffmpeg.org.example.invalid"},
   {...stock,version:"7.1.1",repo_url:"https://ffmpeg.org/",description:"用户自定义工具"},
  ]){
   await call("upsertCapability",{...variant,id});
   expect((await lookup())[0]?.contracts).toBeUndefined();
   expect((await lookup())[0]?.contract_diagnostic).toContain("不符");
   expect((await path()).routes).toEqual([]);
   expect((await path()).issues).toContainEqual(expect.objectContaining({code:"NO_CONTRACT",via:stock.slug,detail:expect.stringContaining("不符")}));
  }

  // Deliberate explicit empty override is never interpreted as absent legacy data.
  await call("upsertCapability",{...stock,id,version:"7.1.1",repo_url:"https://ffmpeg.org/",contracts:[]});
  expect((await lookup())[0]?.contracts).toEqual([]);
  expect((await lookup())[0]?.contract_diagnostic).toContain("显式空契约");
  expect((await path()).issues).toContainEqual(expect.objectContaining({via:stock.slug,detail:expect.stringContaining("显式空契约")}));
  expect((raw()[0] as any).contracts_json).toBe("[]");
  // Update via explicit user supplied contract; the declared rather than bundled contract is respected.
  const custom=contracts!.map(c=>({...c,id:"my-assembly",gives:"用户决定的拼接方式"}));
  await call("upsertCapability",{...stock,id,version:"7.1.1",repo_url:"https://ffmpeg.org/",contracts:custom});
  expect((await lookup())[0]?.contracts).toEqual(custom);
  expect((await lookup())[0]?.contract_diagnostic).toBeUndefined();
  expect(selected(await path())).toContainEqual(expect.objectContaining({route:"my-assembly"}));
  app.raw.query("update capabilities set contracts_json=? where id=?").run("invalid-json",id);
  expect((await lookup())[0]?.contract_diagnostic).toContain("损坏");
  expect((await path()).routes).toEqual([]);
  expect((raw()[0] as any).contracts_json).toBe("invalid-json");

  // Legacy duplicate slug must display the reason, never return either route.
  app.raw.query("update capabilities set contracts_json=null where id=?").run(id);
  app.raw.query(`insert into capabilities(slug,name,description,version,repo_url,license,attribution,kind,interfaces_json,inputs,outputs,
     checks_json,triggers_json,contracts_json,status,notes,created_at,updated_at)
     select slug,name,description,version,repo_url,license,attribution,kind,interfaces_json,inputs,outputs,
     checks_json,triggers_json,contracts_json,status,notes,created_at,updated_at from capabilities where id=?`).run(id);
  expect((await lookup()).every(c=>c.contract_diagnostic?.includes("重复 slug"))).toBe(true);
  expect((await path()).routes).toEqual([]);
  expect((await path()).issues).toContainEqual(expect.objectContaining({via:stock.slug,detail:expect.stringContaining("重复 slug")}));
 }finally{close();}
},30000);
