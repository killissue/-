import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { packFingerprint } from "../server/src/actions/lib/hash";
import { buildStageStyleDraft } from "../server/src/actions/lib/stage-style";
import type { RunBatch } from "../server/src/actions/lib/run";

const root = resolve(import.meta.dir,"..");
const transfer = { stage:"visual", scene_id:"intro", transfer_scene_id:"sample",
  rule:"过场保留原标签的屏幕锚点", check:"遮罩变化时标签位置不跳",
  baseline_batch_id:"A", accepted_batch_id:"B", transfer_batch_id:"C" } as const;

test("stage choices are references, frozen independently, never leaked to generic recall or other stages",async()=>{
  const app=await createApplication(root,mkdtempSync(resolve(root,"work/style-preview-")),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"演示不同主题",goal:"按节奏演示标签",script:""});
    await call("upsertScene",{project_id,slug:"intro",intent:"让观众看清标签"});
    const lesson=(rule:string,status:string="verified")=>({rule,status,why:"连续注意焦点",check_text:"标签不跳",triggers:["标签"]});
    const {id:visual}=await call("upsertLesson",{...lesson("标签锚点不随切换走"),style_stage:"visual"});
    const {id:script}=await call("upsertLesson",{...lesson("先短标签，再展开"),style_stage:"script"});
    const {id:candidate}=await call("upsertLesson",lesson("无依据","candidate"));
    let digests:Record<string,string>={};
    const save=(stage_style:unknown)=>call("setProjectDesignStack",{project_id,expected_version:0,style_selection:stage_style,style_digests:digests});
    await expect(save({visual:[candidate]})).rejects.toThrow("尚未验证");
    await expect(save({visual:[visual],script:[visual]})).rejects.toThrow("不重复");
    const recommend=(stage:string,query:string)=>call("getProjectDesignStack",{project_id,style_preview:{stage,query}});
    expect((await recommend("visual","标签")).style_recommendation.suggestions.map((r:any)=>r.id)).toEqual([visual]);
    expect((await recommend("script","标签")).style_recommendation.suggestions.map((r:any)=>r.id)).toEqual([script]);
    expect((await recommend("visual","不要标签")).style_recommendation.suggestions).toEqual([]);
    expect((await recommend("visual","察看镜头，避免标签")).style_recommendation.suggestions).toEqual([]);
    expect((await recommend("visual","标签")).stage_style.selection).toEqual({});
    await expect(save({production:[visual]})).rejects.toThrow("归属其他阶段");
    await expect(save({visual:[visual]})).rejects.toThrow("未预览");
    digests=Object.fromEntries((await Promise.all(["visual","script"].map(stage=>recommend(stage,"标签"))))
      .flatMap(view=>view.style_recommendation.suggestions.map((row:any)=>[row.id,row.digest])));
    await save({visual:[visual],script:[script]});
    expect((await recommend("visual","标签")).style_recommendation.suggestions).toEqual([]);
    expect((await recommend("visual","标签")).stored).toBe(false);
    await expect(save({})).rejects.toThrow("已被修改");
    const live=async()=>JSON.parse((await call("buildTaskPack",{project_id})).json);
    const old=await live();
    expect(old.designStack).toBeUndefined();
    expect(old.lessons.some((item:{id:number})=>item.id===visual)).toBe(false);
    const {id:run_id}=await call("createRun",{project_id});
    const focus=(style_stage:string)=>call("getRunFocus",{run_id,scene_id:"intro",style_stage});
    expect((await focus("visual")).stage_style.rules.map((r:any)=>r.id)).toEqual([visual]);
    expect((await focus("script")).stage_style.rules.map((r:any)=>r.id)).toEqual([script]);
    expect((await focus("production")).stage_style.rules).toEqual([]);
    const generic=await call("getRunFocus",{run_id,scene_id:"intro"});
    expect(generic.stage_style).toBeUndefined();
    const summary=[{stage:"script",count:1,unavailable:0},{stage:"visual",count:1,unavailable:0}];
    expect(generic.style_summary).toEqual(summary);
    expect((await call("getRunBrief",{run_id})).style_summary).toEqual(summary);
    expect((await focus("visual")).stage_style.rules[0].why).toBe("连续注意焦点");
    await call("upsertLesson",{id:visual,...lesson("新规则")});
    expect((await focus("visual")).stage_style.rules[0].rule).toBe("标签锚点不随切换走");
    const current=await live();
    expect(current.stage_style.visual).toBeUndefined();
    expect(current.stage_style_unavailable).toEqual([{stage:"visual",id:visual}]);
    expect(packFingerprint(current)).not.toBe(packFingerprint(old));
    const exported=await call("exportAll",{include_logs:false});
    const temp=mkdtempSync(resolve(root,"work/style-backup-"));
    const restored=await createApplication(root,temp,false);
    try {
      await restored.call("importAll",{json:exported.json});
      const result=(await restored.call("getProjectDesignStack",{project_id})).data as any;
      expect(result.stage_style.phases.visual).toBeUndefined();
      expect(result.stage_style.phases.script[0]).toMatchObject({id:script,rule:"先短标签，再展开"});
      expect(result.stored).toBe(false);
    } finally {restored.raw.close();}
    await call("setLessonStatus",{id:visual,status:"candidate"});
    const later=await live();
    expect(later.stage_style.visual).toBeUndefined();
    expect(later.stage_style_unavailable).toEqual([{stage:"visual",id:visual}]);
  } finally {app.raw.close();}
});

test("an active debug run turns accepted cross-scene evidence into a candidate, never writes the library",async()=>{
  const app=await createApplication(root,mkdtempSync(resolve(root,"work/style-transfer-")),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"迁移对照",goal:"换对象再试一次",script:""});
    for(const slug of ["intro","sample"]) await call("upsertScene",{project_id,slug,intent:"观察锚点"});
    await call("updatePreferences",{patch:{default_run_intent:"pretrain"}});
    const {id:run_id}=await call("createRun",{project_id});
    await call("planRunSteps",{run_id,steps:[{key:"trial",title:"视觉方法复测"}]});
    await call("claimRun",{id:run_id,claimed_by:"test"});
    await call("startRun",{id:run_id});
    await call("updateRunStep",{run_id,key:"trial",status:"running",note:"试验中"});
    await call("updateRunStep",{run_id,key:"trial",status:"completed",note:"对照已保存",evidence:"before/after/transfer"});
    const batch=async(scene:string,ref:string)=>(await call("addRunBatch",{run_id,covers:[scene],outputs:[{label:ref,ref}]})).batch_id;
    const approve=(batch_id:string)=>call("acceptRunBatch",{run_id,batch_id});
    const baseline_batch_id=await batch("intro","deliverables/base.png");
    const accepted_batch_id=await batch("intro","deliverables/fixed.png");
    await approve(accepted_batch_id);
    const transfer_batch_id=await batch("sample","deliverables/transfer.png");
    const style_trial={...transfer,baseline_batch_id,accepted_batch_id,transfer_batch_id};
    const record=()=>call("recordRunDecision",{run_id,key:"trial",
      decision:{source:"ai",choice:"保留跨景锚点",reason:"换画面后标签连续",style_trial}});
    await expect(record()).rejects.toThrow("都须已有验收");
    await approve(transfer_batch_id);
    const prior=(await call("listLessons",{})).lessons.length;
    const candidate=await record();
    expect(candidate.style_draft).toMatchObject({stage:"visual",lesson:{status:"candidate",triggers:[],rule:transfer.rule}});
    expect((await call("listLessons",{})).lessons.length).toBe(prior);
  } finally {app.raw.close();}
});

test("same file cannot serve as independent transfer evidence",()=>{
  const b=(id:string,scene:string,path:string):RunBatch=>({id,at:new Date().toISOString(),note:"",outputs:[{label:path,ref:path}],covers:[scene],responds_to:[],response_versions:{},reviewed_at:new Date().toISOString()});
  expect(()=>buildStageStyleDraft(transfer,[b("A","intro","a"),b("B","intro","same"),b("C","sample","same")],
    new Set(["intro","sample"]),1,1,"对照")).toThrow("独立产物");
});
