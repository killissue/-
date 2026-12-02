import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { packFingerprint } from "../server/src/actions/lib/hash";

const root=resolve(import.meta.dir,"..");
const fixture=()=>createApplication(root,mkdtempSync(resolve(root,"work/script-transition-")),false);
const resource=JSON.parse(readFileSync(resolve(root,"docs/examples/script-transition.json"),"utf8"));
type State = { version:{id:number}; transition_resources: {id:string;uses:number;favorite:boolean}[]; notes:unknown[];
  transitions:{id:number;revision:number;boundary:unknown}[] };
const close=(app:Awaited<ReturnType<typeof fixture>>)=>{app.reader.raw.close();app.raw.close();};

test("selected guides and transitions freeze into packs; duplicate placements do not inflate usage and favorites come first",async()=>{
 const app=await fixture(), copy=await fixture();
 try {
  const script="第一段：光进入画面。\n\n第二段：色板出现。\n\n第三段：解释机制。";
  const right=script.indexOf("第二段"), third=script.indexOf("第三段");
  const project_id=((await app.call("createProject",{name:"测试",goal:"",script})).data as {id:number}).id;
  const review=()=>app.call("getProjectTextReview",{project_id}).then(r=>r.data as State);
  const pack=()=>app.call("buildTaskPack",{project_id}).then(r=>JSON.parse((r.data as {json:string}).json));
  const v=(await review()).version.id;
  const place=(resource_id:string,left_start=0,right_start=right)=>app.call("changeScriptTransition",{project_id,version_id:v,operation:{kind:"place",resource_id,left_start,right_start}});
  await expect(app.call("importScriptTransition",{resource:{...resource,category:"mask"}})).rejects.toThrow();
  await app.call("importScriptTransition",{resource});
  await expect(app.call("importScriptTransition",{resource})).rejects.toThrow("重复");
  expect((await review()).transition_resources.find(r=>r.id===resource.id)?.uses).toBe(0);
  await expect(place(resource.id,0,third)).rejects.toThrow("相邻段落");
  const initial=await pack();
  const run=((await app.call("createRun",{project_id})).data as {id:number}).id;
  const frozen=()=>app.raw.query("SELECT task_pack_json FROM runs WHERE id=?").get(run);
  const before=frozen();
  await app.call("createTextReviewNote",{project_id,range:{version_id:v,start:0,end:3},references:{guide_ids:["characters/public-sign-figure"]}});
  await place(resource.id); await place(resource.id);
  let info=await review();
  expect(info.transitions).toHaveLength(1);
  expect(info.notes).toHaveLength(1);
  expect(info.transition_resources[0]).toMatchObject({id:resource.id,uses:1});
  await app.call("setScriptTransitionFavorite",{id:"fade-black",favorite:true});
  expect((await review()).transition_resources[0]).toMatchObject({id:"fade-black",uses:0,favorite:true});
  const withLayout=await pack();
  expect(withLayout.project.script).toBe(script);
  expect(withLayout.script_layout.references[0].guides[0].path).toBe("guides/characters/public-sign-figure.md");
  expect(withLayout.script_layout.transitions[0]).toEqual({left_start:0,right_start:right,resource});
  expect(packFingerprint(withLayout)).not.toBe(packFingerprint(initial));
  expect(frozen()).toEqual(before);
  const backup=(await app.call("exportAll",{include_logs:false})).data as {json:string};
  await copy.call("importAll",{json:backup.json});
  const copied=(await copy.call("getProjectTextReview",{project_id})).data as State;
  expect(copied.transitions).toHaveLength(1);
  expect(copied.transition_resources.slice(0,2)).toMatchObject([{id:"fade-black",favorite:true},{id:resource.id,uses:1}]);
  await app.call("saveVersion",{project_id,script:script.replace("第二段：","新插入一段。\n\n第二段："),expected_version_id:v,change_reason:"插入段落"});
  info=await review();
  expect(info.transitions[0]!.boundary).toBeNull();
  expect((await pack()).script_layout.transitions).toEqual([]);
  await app.call("changeScriptTransition",{project_id,version_id:info.version.id,operation:{kind:"remove",id:info.transitions[0]!.id,expected_revision:info.transitions[0]!.revision}});
  expect((await review()).transitions).toHaveLength(0);
 } finally {close(app);close(copy);}
});
