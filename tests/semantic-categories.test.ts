import {test,expect} from "bun:test";
import {resolve} from "node:path";
import {testDir} from "../scripts/lib/test-work.mjs";
import {createApplication} from "../runtime/application";
import {builtinCategory,categorySchema} from "../shared/semantic-category";
import {semanticStageHint} from "../shared/film-type-stage-hints.mjs";

test("语义类别按调试开关写入、隔离版本、创建项目并冻结执行单",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("semantic-categories"),false);
  try {
    const draft={name:"观察短片",base:"explainer",prompt:"保留细节",prompts:{script:"以一个问题引入"},skill:null,disableSkill:true,archived:false};
    const save=(id?:string,expected_revision=0,prompt=draft.prompt)=>app.call("saveSemanticCategory",{id,expected_revision,category:{...draft,prompt}});
    await app.call("updatePreferences",{patch:{default_run_intent:"work"}});
    await expect(save()).rejects.toThrow("调试模式");
    await app.call("updatePreferences",{patch:{default_run_intent:"pretrain"}});
    const result=(await save()).data as {category:unknown};
    const c=categorySchema.parse(result.category);
    expect(c.revision).toBe(1);
    expect(semanticStageHint(c,"script")).toContain("以一个问题引入");
    await expect(save()).rejects.toThrow("已存在");
    await expect(save(c.id,0)).rejects.toThrow("版本");
    const p=(await app.call("createProject",{name:"观察",goal:"观察一滴水",script:"水滴落下。",semantic_category:c.id})).data as {id:number};
    const read=async()=>((await app.call("getProject",{id:p.id})).data as {semantic_category?:typeof c}).semantic_category;
    expect(await read()).toEqual(c);
    await app.call("upsertScene",{project_id:p.id,title:"落下",slug:"drop",intent:"水滴落下",dur_frames:60});
    const run=(await app.call("createRun",{project_id:p.id})).data as {id:number};
    await save(c.id,1,"改版指引");
    expect((await read())?.prompt).toBe("改版指引");
    const brief=(await app.call("getRunBrief",{run_id:run.id})).data as {semantic_category?:typeof c};
    expect(brief.semantic_category?.prompt).toBe("保留细节");
    await app.call("setProjectFilmType",{project_id:p.id,film_type:"brand"});
    expect(await read()).toBeUndefined();
  } finally {app.reader.raw.close();app.raw.close();}
},30000);

test("内置片种保留原结构，类别提示不跨阶段",()=>{
  const item=builtinCategory("explainer");
  item.prompts.script="只给初稿";
  expect(semanticStageHint(item,"script")).toBe("只给初稿");
  expect(semanticStageHint(item,"visual")).not.toContain("只给初稿");
});
