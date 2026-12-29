import {test,expect} from "bun:test";
import {readFileSync,statSync} from "node:fs";
import {resolve} from "node:path";
import {getFilmTypeStageHint} from "../shared/film-type-stage-hints.mjs";
import {runAssist,focusedRunAssist} from "../scripts/local-assist.mjs";
import {buildRunContext} from "../scripts/run-context.mjs";
import {findDesignResources,isLocalSoundFile,resourceInScope} from "../shared/design-resources.mjs";
import {searchResources} from "../runtime/ai-search.mjs";
const root=resolve(import.meta.dir,"..");
const catalog=JSON.parse(readFileSync(resolve(root,"library/guides/design-assets/catalog.json"),"utf8")).resources;
const ids=["real-foley-evening","real-foley-stone-steps","real-foley-cloth","real-foley-tools","real-foley-tool-click","real-foley-lantern","real-foley-electric-flicker","real-foley-switch"];
test("creative-short sound consideration enters existing stage contexts, without mandating a route or leaking into other types",()=>{
 for(const [stage,term] of [["direction","允许留白"],["production","实录或采样"],["revision","保留原画面及时长"],["review","最终混流音轨"]] as const){
  const h=getFilmTypeStageHint("creative-short",stage)!;expect(h).toContain(term);const a=runAssist({project_id:1,inferred_stage:stage,film_type:"creative-short"});expect(a.stageHint).toBe(h);expect(a.instruction).toContain(h);
 }
 expect(getFilmTypeStageHint("creative-short","production")).toContain("合成或无声由创作意图决定");
 expect(getFilmTypeStageHint("creative-short","production")).toContain("需要配音时先试听");
 expect(getFilmTypeStageHint("creative-short","delivery")).toBeNull();
 expect(getFilmTypeStageHint("brand","production")).toBeNull();
 expect(getFilmTypeStageHint("explainer","production")).toBeNull();
});
test("recorded sound assets are optional, searchable through the existing catalogue and backed by actual playable local files",()=>{
 for(const id of ids){const e=catalog.find((x:any)=>x.id===id)!;expect(e.kind).toBe("sound");expect(e.storage).toBe("long_term");expect(resourceInScope(e)).toBe(true);expect(e.note).toContain("CC0 1.0");expect(e.note).toContain("非无损原始文件");expect(e).not.toHaveProperty("stage_guidance");expect(e.source).toMatch(/^https:\/\/freesound.org\//);expect(e.files.every((f:any)=>isLocalSoundFile(f.ref))).toBe(true);
  for(const f of e.files)expect(statSync(resolve(root,"library",f.ref.slice(1))).size).toBeGreaterThan(1024);
  expect(readFileSync(resolve(root,"library",e.guide.slice(1)),"utf8")).toContain("合成、采样、无声均可");
 }
 for(const [q,id] of [["石板 脚步","real-foley-stone-steps"],["黄昏 村落","real-foley-evening"],["油灯 提手","real-foley-lantern"],["衣料 摩擦","real-foley-cloth"],["机械 开关","real-foley-switch"]] as const){
  expect(findDesignResources(catalog,q,"sound").some((x:any)=>x.id===id)).toBe(true);
  expect(searchResources(catalog,q,8).results.some((x:any)=>x.id===id)).toBe(true);
 }
});


test("focused scene, focused revision and full run inherit the same frozen film-type hint without a new stage",()=>{
 const focus={project_id:1,project_direction:{film_type:"creative-short"},scene:{id:"shot"}};
 expect(focusedRunAssist(focus,"production")?.stageHint).toContain("实录或采样");
 expect(focusedRunAssist({...focus,annotation:{id:1}},undefined)?.stageHint).toContain("仅涉及声音");
 expect(focusedRunAssist({...focus,project_direction:{film_type:"brand"}},"production")).toBeUndefined();
 expect(focusedRunAssist({project_id:1,scene:{id:"shot"}},undefined)).toBeUndefined();
 const run={id:1,project_id:1,status:"running",title:"制作",steps:[{key:"film",title:"制作",status:"running"}],checks:[],check_results:[],task_pack_json:JSON.stringify({project:{film_type:"creative-short"},scenes:[]})};
 expect(buildRunContext(run,[],"http://127.0.0.1:18735").local_assist?.stageHint).toContain("实录或采样");
 expect(buildRunContext({...run,task_pack_json:"{}"},[],"http://127.0.0.1:18735").local_assist).toBeUndefined();
});
