import { releaseTestDatabaseHandles } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApplication } from "../runtime/application";

const root=resolve(import.meta.dir,"..");
test("review pool preflight preserves the AI draft before claim and suggests result-level gaps",async()=>{
  const work=mkdtempSync(join(tmpdir(),"forma-judgment-"));
  const app=await createApplication(root,work,false);
  try {
    const call=async(name:string,args:Record<string,unknown>)=>(await app.call(name,args)).data as any;
    const {id:project_id}=await call("createProject",{name:"锻打查漏试验",goal:"仅要求真实的锻打近景",script:"赤铁遇锤"});
    await call("upsertScene",{project_id,slug:"forge",title:"落锤",intent:"铁料变薄并留痕",motion:"锤头下落和抬起",
      keep:"远离锤头的端部保留原厚度",dur_frames:48});
    const state=await call("getDesignSpace",{project_id});
    const graph={nodes:["hammer","billet"].map(id=>({id,label:id,kind:"object"})),edges:[{
      id:"fore",kind:"in_front",from:"hammer",to:"billet",scope:{scene_id:"forge",start_frame:0,end_frame:48},
    }],script_version:state.script_version};
    await call("applyDesignSpace",{project_id,expected_revision:state.revision,actor:"ai",operation:{kind:"script_relation_graph",graph}});
    const {id:run_id}=await call("createRun",{project_id});
    const shot={run_id,scene_id:"forge"};
    const original={viewer_result:"单次落锤留下压痕",approach:"将铁料厚度变薄",effects:[
      {key:"dent",kind:"permanent-contact",outcome:"留永久压痕",cause:"第24帧锤头命中"}]};
    const review=(phase:string,p:unknown,extra:Record<string,unknown>={})=>call("reviewRunShotJudgment",{...shot,phase,proposal:p,...extra});
    await expect(review("revise",original,{snapshot:"a".repeat(64),dispositions:[]})).rejects.toThrow(/先保存/);
    const first=await review("capture",original);
    expect(first).toMatchObject({pool:"review",stage:"preflight",standards:{pool:"review"},original,
      sources:[{id:"require:keep:0",description:"远离锤头的端部保留原厚度"},{id:"graph:0",kind:"graph"}]});
    expect(first.findings.map((g:any)=>[g.kind,g.category])).toEqual([
      ["unaddressed-source","predicted_risk"],["unaddressed-source","predicted_risk"],["missing-region","predicted_risk"],["missing-preservation","predicted_risk"],["missing-check","predicted_risk"],
    ]);
    await expect(review("capture",{...original,approach:"覆盖基线"})).rejects.toThrow(/不可覆盖/);
    await expect(review("revise",original,{snapshot:"a".repeat(64),dispositions:[]})).rejects.toThrow(/冻结输入/);
    const dispositions=first.findings.map((g:any)=>({id:g.id,decision:"incorporate",reason:"补上实际受力区域及局部试拍判据"}));
    await expect(review("revise",original,{snapshot:first.snapshot,dispositions})).rejects.toThrow(/仍缺对应内容/);
    const revised={...original,approach:"在锤头覆盖范围内产生局部塑性位移",
      covered_sources:["require:keep:0","graph:0"],effects:[{...original.effects[0],region:"落点下方中央压扁，两侧局部外扩",
        preserve:"远离落点两端厚度不变",check:"侧视对比落锤前与抬锤后轮廓"}]};
    const second=await review("revise",revised,{snapshot:first.snapshot,dispositions});
    expect(second.original).toEqual(first.original);
    expect(second.revision.remaining).toEqual([]);
    expect((await call("getRunFocus",shot)).shot_judgment).toEqual(second);
    expect((await call("listRuns",{run_id})).runs[0].steps).toEqual([]);
    await call("planRunSteps",{run_id,steps:[{key:"test",title:"AI 自选路线，原有执行入口未变"}]});
    const other=await call("createRun",{project_id});
    expect((await call("getRunFocus",{...shot,run_id:other.id})).shot_judgment).toBeUndefined();
    await call("upsertScene",{project_id,slug:"cartoon",title:"橡皮锤夸张演出",intent:"整块道具卡通摊扁",dur_frames:48});
    const cartoon=await call("createRun",{project_id});
    const free=await call("reviewRunShotJudgment",{run_id:cartoon.id,scene_id:"cartoon",phase:"capture",
      proposal:{...original,effects:[{...original.effects[0],treatment:"stylized"}]}});
    expect(free.findings).toEqual([]);
    expect((free.review_checks??[]).map((c:any)=>c.id)).not.toContain("impact");
    await expect(call("reviewRunShotJudgment",{run_id:other.id,scene_id:"wrong",phase:"capture",proposal:original}))
      .rejects.toThrow(/冻结分镜/);
    const refusal=await call("reviewRunShotJudgment",{run_id:other.id,scene_id:"forge",phase:"capture",proposal:original});
    const kept=await call("reviewRunShotJudgment",{run_id:other.id,scene_id:"forge",phase:"revise",proposal:original,
      snapshot:refusal.snapshot,dispositions:[{id:"gap:dent:check",decision:"keep-original",reason:"选用稍后的人工审查"}]});
    expect(kept.revision.remaining).toHaveLength(5);
  } finally {app.reader.raw.close();app.raw.close();releaseTestDatabaseHandles(); rmSync(work,{recursive:true,force:true});}
});

test("motion-intent review distinguishes story action from camera movement without banning deliberate stills",async()=>{
  const work=mkdtempSync(join(tmpdir(),"forma-action-judgment-"));
  const app=await createApplication(root,work,false);
  try {
    const call=async(name:string,args:Record<string,unknown>)=>(await app.call(name,args)).data as any;
    const {id:project_id}=await call("createProject",{name:"修表试演",goal:"主体动作",script:"修表人拨动齿轮，表恢复走动"});
    await call("upsertScene",{project_id,slug:"repair",title:"修表",intent:"表恢复",motion:"腕部转动，齿轮随后转动",dur_frames:192});
    const {id:run_id}=await call("createRun",{project_id});
    const base={viewer_result:"看到修表过程",approach:"静态插画加运镜",motion_intent:"subject-action",effects:[{key:"zoom",kind:"other",outcome:"推近"}]};
    const first=await call("reviewRunShotJudgment",{run_id,scene_id:"repair",phase:"capture",proposal:base});
    expect(first.findings.map((g:any)=>g.kind)).toEqual(["missing-subject-action"]);
    const proposal={...base,approach:"独立的工具、手臂和机械层",
      effects:[{key:"repair",kind:"subject-action",outcome:"表恢复走动",region:"腕部和工具独立运动，接触后齿轮转动",cause:"先接触再启动齿轮，随后抬手",check:"同机位比对启动前、中、后实际帧"}]};
    const revised=await call("reviewRunShotJudgment",{run_id,scene_id:"repair",phase:"revise",proposal,snapshot:first.snapshot,
      dispositions:[{id:first.findings[0].id,decision:"incorporate",reason:"以主体动作替代运镜"}]});
    expect(revised.revision.remaining).toEqual([]);
    expect(revised.original).toEqual(first.original);
    const still=await call("createRun",{project_id});
    const free=await call("reviewRunShotJudgment",{run_id:still.id,scene_id:"repair",phase:"capture",
      proposal:{...base,motion_intent:"intentional-still"}});
    expect(free.findings).toEqual([]);
  } finally {app.reader.raw.close();app.raw.close();releaseTestDatabaseHandles(); rmSync(work,{recursive:true,force:true});}
});
