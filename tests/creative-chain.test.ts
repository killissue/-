import {test,expect} from "bun:test";
import {eq} from "drizzle-orm";
import {runs} from "../server/src/schema";
import {buildChainReport} from "../server/src/actions/lib/creative-chain";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {Actions} from "../server/src/actions";
import type {z} from "zod";
import motion from "../scripts/capabilities/forma-motion.json";
const root=resolve(import.meta.dir,"..");
type Result<N extends keyof typeof Actions>=z.output<(typeof Actions)[N]["response"]>;
test("optional six-grid and evidence-backed nine-ring report freeze decisions, not a new gate",async()=>{
  const app=await createApplication(root,testDir("creative-chain"),false);
  const restored=await createApplication(root,testDir("creative-chain-restored"),false);
  const call=async<N extends keyof typeof Actions>(name:N,args:unknown)=>(await app.call(name,args)).data as Result<N>;
  try{
    await call("upsertCapability",{...motion,wired_evidence:{kind:"probe",ref:"isolated test fixture: capability contract"}});
    const {id:project,diffusion_hint}=await call("createProject",{goal:"给一款智能水杯做个产品宣传视频",diffusion_hints:true,keyword_hints:false});
    expect(diffusion_hint?.fields.length).toBe(6);
    const blank=await call("getProjectDiffusion",{project_id:project});expect(blank.snapshot).toBeNull();
    await expect(call("getProjectDiffusion",{})).rejects.toThrow(/project_id：期望数字/);
    const field=(value:string,keywords:string[]=[],status:"filled"|"pending"|"needs_you"="filled")=>({status,value,keywords});
    const incomplete=await call("updateProjectDiffusion",{project_id:project,expected_revision:0,fields:{
      audience:field("通勤人群"),message:field("保温与颜值"),format:field("20秒横屏"),style:field("玻璃质感与动效编排",["动效编排"]),
      structure:field("开场到产品揭示",[],"needs_you")},open_questions:["学生还是通勤？"]});
    expect(incomplete.status).toBe("draft");
    await expect(call("updateProjectDiffusion",{project_id:project,expected_revision:1,open_questions:["a","b","c","d"]})).rejects.toThrow();
    const ready=await call("updateProjectDiffusion",{project_id:project,expected_revision:1,film_type:"feature-demo",
      fields:{structure:field("杯子亮相→功能→收束",["接触帧"]),audio:field("音乐待定",[],"pending")},open_questions:[]});
    expect(ready.status).toBe("ready");expect(ready.snapshot?.fields.audience?.value).toBe("通勤人群");
    expect(ready.snapshot?.keyword_checks.find(k=>k.term==="动效编排")?.total).toBeGreaterThan(0);
    const recommendation=await call("recommendForProject",{project_id:project});
    expect("type" in recommendation&&recommendation.type?.label).toBeTruthy();
    const s=await call("upsertScene",{project_id:project,slug:"cup",intent:"让用户了解产品",dur_frames:60});
    expect(s.id).toBeGreaterThan(0);
    const run=await call("createRun",{project_id:project});
    expect(run.chain?.read_more.args.run_id).toBe(run.id);
    expect((await call("getProjectDiffusion",{project_id:project})).status).toBe("locked");
    const edited=await call("updateProjectDiffusion",{project_id:project,expected_revision:2,fields:{style:{value:"改成纸片叙事"}}});
    expect(edited.snapshot?.fields.style?.status).toBe("filled");
    expect(edited.snapshot?.fields.style?.keywords).toEqual(["动效编排"]);
    expect(edited.revision).toBe(3);
    let report=await call("getChainReport",{run_id:run.id});
    expect(report.diffusion?.snapshot.fields.style?.value).toContain("玻璃质感");
    expect(report.rings.length).toBe(9);
    expect(report.rings.find(r=>r.ring==="scene")?.observed.count).toBe(1);
    expect(report.rings.find(r=>r.ring==="probe")?.state).toBe("pending");
    await expect(call("claimRun",{id:run.id,run_id:run.id+1,claimed_by:"测试"})).rejects.toThrow();
    await call("claimRun",{run_id:run.id,claimed_by:"fixture",keyword_hints:false});
    await call("startRun",{run_id:run.id});
    await call("planRunSteps",{run_id:run.id,steps:[{key:"make",title:"完成短片"}]});
    const added=await call("recordChainExpansion",{run_id:run.id,expected_revision:0,ring:"resources",state:"done",expansions:[
      {item:"用动效编排同步接触",basis:"keyword",source:{kind:"capability",ref:"forma-motion",term:"动效编排"}},
      {item:"引用不存在的工具",basis:"recall",source:{kind:"capability",ref:"ghost"}},
      {item:"让水杯倒影替代文字",basis:"invented"},
    ]});
    expect(added.revision).toBe(1);
    const again=await call("recordChainExpansion",{run_id:run.id,expected_revision:1,ring:"resources",expansions:[{item:"让水杯倒影替代文字",basis:"invented"}]});
    expect(again.revision).toBe(1);
    report=await call("getChainReport",{run_id:run.id});
    const resources=report.rings.find(r=>r.ring==="resources")!;
    expect(resources.expansion_count).toBe(3);expect(resources.supported_count).toBe(1);
    expect(resources.declared_state).toBe("done");expect(resources.observed.state).toBe("pending");
    expect(resources.expansions[1]?.support).toBe("yellow");
    await expect(call("recordChainExpansion",{run_id:run.id,expected_revision:1,ring:"probe",state:"skipped"})).rejects.toThrow("state_note");
    await call("recordChainExpansion",{run_id:run.id,expected_revision:1,ring:"probe",state:"skipped",state_note:"低风险单镜，无需额外试拍"});
    expect((await call("getChainReport",{run_id:run.id})).rings.find(r=>r.ring==="probe")?.state).toBe("skipped");
    const step=await call("updateRunStep",{run_id:run.id,key:"make",status:"running",note:"实际执行"});
    expect(step.chain).toBeTruthy();
    await call("updateRunStep",{run_id:run.id,key:"make",status:"completed",note:"完成"});
    // A real media end-to-end fixture additionally tests publish and acceptance.
    await call("addRunBatch",{run_id:run.id,outputs:[{label:"记录样例",ref:"deliverables/fixture.txt"}]});
    await call("completeRun",{run_id:run.id});
    const final=await call("getChainReport",{run_id:run.id});
    expect(final.rings.find(r=>r.ring==="delivery")?.state).toBe("done");
    expect(final.rings.find(r=>r.ring==="render")?.state).not.toBe("done");
    await call("updateProject",{id:project,name:"水杯改题",goal:"改为摄影作品"});
    expect((await call("getProjectDiffusion",{project_id:project})).stale_goal).toBe(true);
    const newRun=await call("createRun",{project_id:project});expect(newRun.chain).toBeUndefined();
    expect((await call("getChainReport",{run_id:run.id})).diffusion?.snapshot.fields.style?.value).toContain("玻璃质感");
    const backup=await call("exportAll",{include_logs:false});await restored.call("importAll",backup);
    const after=(await restored.call("getChainReport",{run_id:run.id})).data as Result<"getChainReport">;
    expect(after).toEqual(final);
    const old=await call("createProject",{goal:"无扩散测试",keyword_hints:false});
    expect(old.diffusion_hint).toBeUndefined();
    const plain=await call("createRun",{project_id:old.id,scene_skip_reason:"设计测试，无分镜"});
    expect(plain.chain).toBeUndefined();expect((await call("getChainReport",{run_id:plain.id})).enabled).toBe(false);
  }finally{app.reader.raw.close();app.raw.close();restored.reader.raw.close();restored.raw.close();}
},20000);

test("historical warnings only compare explicit records, never infer creativity from absent paperwork",async()=>{
  const app=await createApplication(root,testDir("chain-history"),false);
  const call=async<N extends keyof typeof Actions>(name:N,args:unknown)=>(await app.call(name,args)).data as Result<N>;
  async function make(name:string,tracked:boolean,finish:boolean,status:"filled"|"pending"|"needs_you"="filled"){
    const p=await call("createProject",{goal:name,keyword_hints:false});
    if(tracked)await call("updateProjectDiffusion",{project_id:p.id,expected_revision:0,fields:{style:{status,value:"冷青色产品剪影",keywords:[]}}});
    const r=await call("createRun",{project_id:p.id,scene_skip_reason:"一项测试交付"});
    await call("claimRun",{run_id:r.id,claimed_by:"fixture",keyword_hints:false});await call("startRun",{run_id:r.id});
    if(tracked)await call("recordChainExpansion",{run_id:r.id,expected_revision:0,ring:"resources",state:"done",state_note:"明确未增加资源决定"});
    if(finish){await call("addRunBatch",{run_id:r.id,outputs:[{label:"测试记录",ref:"deliverables/fixture.txt"}]});await call("completeRun",{run_id:r.id});}
    return r.id;
  }
  try{
    const first=await make("作品甲",true,true);await make("作品乙",true,true);
    const third=await make("作品丙",true,true);
    const report=await call("getChainReport",{run_id:third});
    expect(report.repeated_style?.count).toBe(3);
    expect(report.zero_expansion_history?.find(x=>x.ring==="resources")?.count).toBe(3);
    const opt=await call("getChainReport",{run_id:third,include_style_history:false,include_zero_history:false});
    expect(opt.repeated_style).toBeUndefined();expect(opt.zero_expansion_history).toBeUndefined();
    const undecided=await make("风格待用户确认",true,true,"needs_you");
    expect((await call("getChainReport",{run_id:undecided})).repeated_style).toBeUndefined();
    await make("沿用同一段待定文字",true,true,"pending");
    const confirmed=await make("重新确认",true,true);
    expect((await call("getChainReport",{run_id:confirmed})).repeated_style).toBeUndefined();
    const earlier=await call("getChainReport",{run_id:first});
    expect(earlier.repeated_style).toBeUndefined();
    expect(earlier.zero_expansion_history).toBeUndefined();
    expect((await call("getChainReport",{run_id:third})).repeated_style).toEqual(report.repeated_style);
    await make("作品丁，无登记",false,true);
    const fifth=await make("作品戊",true,false);
    const quiet=await call("getChainReport",{run_id:fifth});
    expect(quiet.zero_expansion_history).toBeUndefined();expect(quiet.repeated_style).toBeUndefined();
    expect(quiet.rings.find(x=>x.ring==="resources")?.observed.state).toBe("pending");
  }finally{app.reader.raw.close();app.raw.close();}
},20000);

test("manual choices are visible without implying use, and removed choices disappear",async()=>{
  const app=await createApplication(root,testDir("chain-choice"),false);
  const call=async<N extends keyof typeof Actions>(name:N,args:unknown)=>(await app.call(name,args)).data as Result<N>;
  try{
    await call("upsertCapability",{...motion,wired_evidence:{kind:"probe",ref:"isolated test fixture: capability contract"}});
    const {id:project_id}=await call("createProject",{goal:"对照选用和实际回报",keyword_hints:false});
    const {id:run_id}=await call("createRun",{project_id,scene_skip_reason:"测试选择"});
    const key="sample",slug=motion.slug;
    await call("planRunSteps",{run_id,steps:[{key,title:"试算节拍"}]});
    await call("claimRun",{run_id,claimed_by:"fixture",keyword_hints:false});
    await call("startRun",{run_id});
    const resources=async()=>(await call("getChainReport",{run_id})).rings.find(r=>r.ring==="resources")!.observed;
    const choose=(selected:boolean)=>call("recordRunStepCapability",{run_id,key,slug,change:{kind:"choose",selected}});
    await choose(true);
    const selected=await resources();
    expect(selected.state).toBe("active");
    expect(selected.count).toBe(1);
    expect(selected.evidence[0]).toContain(slug);
    await choose(false);
    expect((await resources()).state).toBe("pending");
    await choose(true);
    await call("updateRunStep",{run_id,key,status:"running",note:"验证登记"});
    await call("recordRunStepCapability",{run_id,key,slug,change:{kind:"use",evidence:"测试使用回报"}});
    expect((await resources()).state).toBe("done");
  }finally{app.reader.raw.close();app.raw.close();}
},20000);

test("only the newest video batch determines the render state, even after document-only deliveries",async()=>{
  const app=await createApplication(root,testDir("chain-render"),false);
  try{
    const {id:project_id}=(await app.call("createProject",{goal:"渲染批次对照",keyword_hints:false})).data as Result<"createProject">;
    const {id}=(await app.call("createRun",{project_id,scene_skip_reason:"测试批次"})).data as Result<"createRun">;
    const row=app.db.select().from(runs).where(eq(runs.id,id)).get()!;
    const observe=(...batches:unknown[])=>buildChainReport({...row,batchesJson:JSON.stringify(batches)})
      .rings.find(r=>r.ring==="render")!.observed;
    const output=(id:string,ext="mp4")=>({id,outputs:[{label:id,ref:"deliverables/"+id+"."+ext}]});
    const checks=(result:string,evidence:string)=>[{check:"FFmpeg 完整解码",result,evidence,note:"模拟回执"}];
    const old={...output("old"),checks:checks("pass","deliverables/old.mp4")};
    const doc=output("notes","txt"),fresh=output("new");
    expect(observe(old,doc).state).toBe("done");
    const pending=observe(old,fresh,doc);
    expect(pending.state).toBe("active");
    expect(pending.evidence[0]).toContain("new.mp4");
    expect(observe(old,{...fresh,checks:old.checks}).state).toBe("active");
    expect(observe(old,{...fresh,checks:checks("fail","deliverables/new.mp4")}).state).toBe("broken");
    expect(observe(old,{...fresh,checks:checks("pass","deliverables/new.mp4")}).state).toBe("done");
  }finally{app.reader.raw.close();app.raw.close();}
},20000);
