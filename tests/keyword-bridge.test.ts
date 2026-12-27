import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { searchCapabilities } from "../scripts/ai-search.mjs";
import { keywordBridgeResponse } from "../server/src/actions/lib/keyword-bridge";

const root=resolve(import.meta.dir,"..");
const motion=JSON.parse(readFileSync(resolve(root,"scripts/capabilities/forma-motion.json"),"utf8"));
const receipt=(data:unknown)=>keywordBridgeResponse.parse(data);

test("real forma-motion registration with empty triggers is discoverable from its actual name, inputs and contracts",async()=>{
  const app=await createApplication(root,testDir("keyword-bridge-real"),false);
  try{
    expect(motion.triggers).toEqual([]);
    // The real manifest is registered through the standard action, not a synthetic alias.
    await app.call("upsertCapability",{...motion,wired_evidence:{kind:"probe",ref:"bundled files present: shared/motion-score.ts"}});
    const project=(await app.call("createProject",{goal:"冲击联动"})).data as {
      id:number;candidate_keywords:{term:string;sources:{ref:string;field:string}[]}[];keyword_revision:string;
    };
    const related=project.candidate_keywords.filter(c=>c.sources.some(s=>s.ref==="forma-motion"));
    expect(related.map(c=>c.term)).toContain("动效编排");
    expect(related.some(c=>c.sources.some(s=>s.field==="contract.effect")&&c.term==="ext:impact-sync")).toBe(true);
    expect(project.candidate_keywords.length).toBeLessThanOrEqual(20);
    expect(Buffer.byteLength(JSON.stringify(project))).toBeLessThan(2048);
    const terms=["冲击联动","接触帧","动效编排","ext:impact-sync","formamotion","绝对无关的标记xyzzy"];
    const result=receipt((await app.call("inspectResourceKeywords",{project_id:project.id,scopes:["capability"],terms})).data);
    for(const row of result.detections){
      expect(row.counts).toHaveLength(1);
      expect(row.counts[0]?.total).toBe(searchCapabilities([motion],row.term,8).total);
      if(row.term==="formamotion"){expect(row.total).toBe(0);expect(row.similar.some(s=>s.term==="forma-motion"&&s.total>0)).toBe(true);}
    }
    expect(result.detections.find(d=>d.term==="冲击联动")?.total).toBe(1);
    expect(result.search[0]?.results).toMatchObject([{ref:"forma-motion",status:"wired",read_more:{argv:["search","--scope","capabilities","--id",expect.any(String)]}}]);
    const run=(await app.call("createRun",{project_id:project.id,scene_skip_reason:"单元回归，不制作画面"})).data as {id:number};
    const claim=(await app.call("claimRun",{id:run.id,claimed_by:"AI",keyword_hints:{known_revision:project.keyword_revision}})).data;
    expect(claim).toMatchObject({ok:true,keyword_unchanged:true});
    expect(claim).not.toHaveProperty("candidate_keywords");
    const persisted=app.raw.query("SELECT task_pack_json FROM runs WHERE id=?").get(run.id) as {task_pack_json:string};
    expect(persisted.task_pack_json).not.toContain("candidate_keywords");
    expect(persisted.task_pack_json).not.toContain("keyword_revision");
    const noHints=(await app.call("createProject",{goal:"自由探索",keyword_hints:false})).data;
    expect(noHints).not.toHaveProperty("candidate_keywords");
    // Catalog change invalidates the prior receipt, not the frozen task pack.
    const updated={...motion,description:motion.description+" 独有标记zyxw"};
    await app.call("upsertCapability",{...updated,id:((await app.call("listCapabilities",{})).data as {capabilities:{id:number}[]}).capabilities[0]!.id});
    const refreshed=receipt((await app.call("inspectResourceKeywords",{project_id:project.id,known_revision:project.keyword_revision,terms:["zyxw"]})).data);
    expect(refreshed.keyword_revision).not.toBe(project.keyword_revision);
    expect(refreshed.detections[0]?.total).toBe(1);
    expect((app.raw.query("SELECT task_pack_json FROM runs WHERE id=?").get(run.id) as {task_pack_json:string}).task_pack_json).toBe(persisted.task_pack_json);
  }finally{app.raw.close();}
});

test("scope, unavailable catalog, real resource IDs, missing local source and failed lesson status are explicit",async()=>{
  const library=testDir("keyword-bridge-library");
  mkdirSync(resolve(library,"guides/design-assets"),{recursive:true});
  const catalog=resolve(library,"guides/design-assets/catalog.json");
  // Some application bootstrap steps require the shipped registry's manifest.
  const app=await createApplication(root,testDir("keyword-bridge-scoped"),false,{libraryDir:library});
  try {
    const p=((await app.call("createProject",{goal:"可编辑试样",keyword_hints:false})).data as {id:number}).id;
    const other=((await app.call("createProject",{goal:"其他工程",keyword_hints:false})).data as {id:number}).id;
    const entry=(id:string,title:string,project_id?:number)=>({id,kind:"local",title,summary:title,keywords:[title],source:"用户提供",
      ...(project_id===undefined?{}:{project_id,storage:"project_cache"}),archive:"/guides/design-assets/missing-fixture.zip"});
    writeFileSync(catalog,JSON.stringify({resources:[entry("local-sample","独有试样xyz",p),entry("other-sample","其他工程secretzyx",other),
      entry("long-sample","长期资源abc")]}));
    expect(existsSync(resolve(library,"guides/design-assets/missing-fixture.zip"))).toBe(false);
    const query=receipt((await app.call("inspectResourceKeywords",{project_id:p,scopes:["resource"],goal:"独有试样xyz",terms:["xyz","secretzyx","abc"]})).data);
    expect(query.detections.map(d=>d.total)).toEqual([1,0,1]);
    expect(query.detections.every(d=>d.counts[0]?.scope_filtered)).toBe(true);
    expect(query.search[0]?.results.map(r=>r.ref).sort()).toEqual(["local-sample","long-sample"]);
    expect(query.search[0]?.results.every(r=>r.status==="metadata-missing-local-file")).toBe(true);
    const noProject=receipt((await app.call("inspectResourceKeywords",{scopes:["resource"],terms:["xyz"]})).data);
    expect(noProject.detections[0]?.total).toBe(0);
    await app.call("upsertLesson",{rule:"失败样例failuremarker",why:"原因",check_text:"检查",triggers:["failuremarker"],
      status:"failed",fail_reason:"示例未通过",source_project:"测试"});
    const lesson=receipt((await app.call("inspectResourceKeywords",{project_id:p,scopes:["lesson"],terms:["failuremarker"]})).data);
    expect(lesson.search[0]?.results).toMatchObject([{status:"failed"}]);
    writeFileSync(catalog,"not a catalog");
    const failed=receipt((await app.call("inspectResourceKeywords",{project_id:p,scopes:["resource"],terms:["xyz"]})).data);
    expect(failed.detections[0]?.counts).toMatchObject([{total:null,state:"unavailable"}]);
    expect(failed.search[0]).toMatchObject({state:"unavailable",total:null,results:[]});
    expect((await app.call("createProject",{goal:"目录坏了也能建项"})).data).toHaveProperty("id");
  }finally{app.raw.close();}
});
