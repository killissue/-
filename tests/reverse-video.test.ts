import { testDir } from "../scripts/lib/test-work.mjs";
import { expect,test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { importReverseVideo, listReverseVideos, reverseVideoDir, reverseVideoFile } from "../server/src/reverse-video";
import { runFfmpeg } from "../scripts/lib/video-output.mjs";
const root=resolve(import.meta.dir,"..");

test("reverse mode is independent of film type; existing projects remain standard",async()=>{
  const dir=testDir("reverse-creation");
  const app=await createApplication(root,dir,false);
  try {
    const call=async (name:string,args:unknown)=>(await app.call(name,args)).data as any;
    const {id}=await call("createProject",{name:"参考片工程",goal:"找锚点",script:"",project_mode:"reverse"});
    const {id:normal}=await call("createProject",{name:"成片",goal:"",script:""});
    expect((await call("getProject",{id})).project).toMatchObject({project_mode:"reverse",film_type:""});
    expect((await call("getProject",{id:normal})).project.project_mode).toBeUndefined();
  } finally { app.raw.close(); }
});
test("reverse import accepts real video only and deduplicates within separate project storage",async()=>{
  const dir=testDir("reverse-video");
  const folder=reverseVideoDir(dir,42);
  expect(await listReverseVideos(folder)).toEqual([]);
  await expect(importReverseVideo(folder,new File(["not a video"],"bad.mp4"))).rejects.toThrow("不是所选视频");
  const path=resolve(dir,"fixture.mp4");
  await runFfmpeg(["-v","error","-f","lavfi","-i","color=c=navy:s=96x64:r=10","-t","1","-c:v","libx264","-pix_fmt","yuv420p",path]);
  const f=new File([await Bun.file(path).arrayBuffer()],"素材.mp4");
  const imported=await importReverseVideo(folder,f);
  expect(imported).toMatchObject({duration:1,width:96,height:64,title:"素材.mp4"});
  expect(await importReverseVideo(folder,f)).toEqual(imported);
  expect((await listReverseVideos(folder)).length).toBe(1);
  expect(await reverseVideoFile(folder,imported.id)).toBe(imported.id+".mp4");
  expect(await reverseVideoFile(folder,"../"+imported.id)).toBeNull();
  expect(await listReverseVideos(reverseVideoDir(dir,43))).toEqual([]);
});

test("a frozen source and its accepted, distinct A/B pairs survive handoff and cannot bypass approval",async()=>{
  const dir=testDir("reverse-proof");
  const outputDir=mkdtempSync(resolve(root,"deliverables/reverse-proof-"));
  let app=await createApplication(root,dir,false);
  const call=async (name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const {basename}=await import("node:path");
  const {copyFileSync,rmSync}=await import("node:fs");
  const render=async (name:string,color:string)=>{
    const path=resolve(outputDir,name+".mp4");
    await runFfmpeg(["-v","error","-f","lavfi","-i",`color=c=${color}:s=96x64:r=10`,"-t","1","-c:v","libx264","-pix_fmt","yuv420p",path]);
    return path;
  };
  try {
    const [original,a,b,c,d]=await Promise.all([render("source","navy"),render("a","aqua"),render("b","red"),render("c","yellow"),render("d","black")]);
    const {id:project_id}=await call("createProject",{name:"逆向验收",goal:"跨场保住主标签",script:"",project_mode:"reverse"});
    const {id:other}=await call("createProject",{name:"正向试用",goal:"标签锚点",script:""});
    const created=Number((app.raw.query("select created_at from projects where id=?").get(project_id) as {created_at:number} | null)?.created_at);
    const mediaDir=reverseVideoDir(dir,project_id,created);
    const clip=await importReverseVideo(mediaDir,new File([await Bun.file(original).arrayBuffer()],"source.mp4"));
    const source={id:clip.id,start:.1,end:.8};
    const mark={id:clip.id,second:.31,basis:"media"};
    const {id:scene}=await call("upsertScene",{project_id,slug:"intro",intent:"让标题在过场可读",carry:{reverse_source:source}});
    await call("upsertScene",{id:scene,project_id,marks:[{name:"anchor",frame:6,note:"标签没被遮",source_mark:mark}]});
    await call("upsertScene",{project_id,slug:"transfer",intent:"在另一主体验证同一个原则"});
    await call("setProjectFps",{project_id,fps:60,reinterpret_existing:true});
    await call("upsertScene",{id:scene,project_id,marks:[{name:"anchor",frame:6,note:"保留原时刻，只改文字"}]});
    const {id:caseId}=await call("openReviewCase",{kind:"strength",title:"标签跨场连续",project_id,
      observations:[{ref:clip.id,location:"0.31s",text:"背景变，前景标题没跳"}]});
    const readCase=async()=> (await call("getReviewCase",{id:caseId,verify_reverse_evidence:true})).case;
    const opened=await readCase();
    const alien=await call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id:other});
    const record=(update:Record<string,unknown>,expected_updated_at=opened.updated_at)=>call("recordReviewFinding",{id:caseId,expected_updated_at,...update});
    const begin=async()=>{
      await call("updatePreferences",{patch:{default_run_intent:"pretrain"}});
      const {id}=await call("createRun",{project_id});
      await call("planRunSteps",{run_id:id,steps:[{key:"test",title:"对照"}]});
      await call("claimRun",{id,claimed_by:"fixture"}); await call("startRun",{id});
      await call("updateRunStep",{run_id:id,key:"test",status:"running",note:"测试对照"});
      await call("updateRunStep",{run_id:id,key:"test",status:"completed",note:"短片齐备",evidence:"四支短片"});
      return id as number;
    };
    await expect(record({run_ids:[alien.id]})).rejects.toThrow("同一项目");
    const run_id=await begin();
    app.raw.close();
    app=await createApplication(root,dir,false);
    const focus=await call("getRunFocus",{run_id,scene_id:"intro"});
    expect(focus.reference_clip).toEqual({source,marks:[{name:"anchor",source_mark:mark}]});
    expect(focus.scene_plan.plan.carry).toBeUndefined();
    const batch=async (scene_id:string,path:string)=>(await call("addRunBatch",{run_id,covers:[scene_id],
      outputs:[{label:basename(path),ref:`deliverables/${basename(outputDir)}/${basename(path)}`}]})).batch_id;
    const baseline_batch_id=await batch("intro",a), accepted_batch_id=await batch("intro",b);
    await call("acceptRunBatch",{run_id,batch_id:accepted_batch_id});
    const transfer_baseline_batch_id=await batch("transfer",c), transfer_batch_id=await batch("transfer",d);
    await call("acceptRunBatch",{run_id,batch_id:transfer_batch_id});
    const style_trial={stage:"visual",rule:"切场时保住主标签锚点",check:"背景改变时标签保持可读",scene_id:"intro",transfer_scene_id:"transfer",
      baseline_batch_id,accepted_batch_id,transfer_batch_id};
    await call("recordRunDecision",{run_id,key:"test",decision:{source:"ai",choice:"变量开关",reason:"保住阅读位置",style_trial}});
    const trial={...style_trial,transfer_baseline_batch_id,source_mark_name:"anchor",variable:"标签固定层开关",
      held_constant:["镜头长度","标签字样"],original_subject:"罗盘",transfer_subject:"潮汐"};
    const why="读者不必重新找标题";
    const lesson={style_stage:"visual",rule:trial.rule,check_text:trial.check,why,reverse_case_id:caseId,triggers:["标签"]};
    const {id:lessonId}=await call("upsertLesson",{...lesson,status:"candidate"});
    await expect(call("upsertLesson",{...lesson,status:"verified"})).rejects.toThrow("用户确认");
    await expect(call("setLessonStatus",{id:lessonId,status:"verified"})).rejects.toThrow("用户确认");
    const attach={reverse_trial:{run_id,trial},strength_profile:{goal:"连读标题",conditions:"背景切换",means:"固定屏幕坐标",
      failure_bounds:"新标题代替旧标题时不用",evidence:"两组开关"},experiments:[{variable:trial.variable,held_constant:trial.held_constant,
      result:"已分别检查",basis:"四个试样",outcome:"supports"}],submit_for_approval:true};
    copyFileSync(b,d);
    await expect(record(attach)).rejects.toThrow("内容重复");
    rmSync(d);
    await runFfmpeg(["-v","error","-i",b,"-map","0:v:0","-c","copy","-metadata","comment=changed container",d]);
    await expect(record(attach)).rejects.toThrow("解码画面相同");
    rmSync(d); await render("d","black");
    const waiting=await record(attach);
    const motion=(await readCase()).reverse_trial.motion;
    expect(motion.reference.frames).toBe(7);
    expect(motion.samples.map((s:{observation:{frames:number}})=>s.observation.frames)).toEqual([10,10,10,10]);
    await expect(record({note:"旧版本覆盖"})).rejects.toThrow("已被更新");
    const confirm=(expected_updated_at:string)=>call("resolveReviewCase",{id:caseId,expected_updated_at,decision:"confirm",note:"测试注入：确认试样"});
    await expect(confirm(waiting.updated_at)).rejects.toThrow("分别保留");
    const annotation_ids=[];
    for(const [batch_id,path] of [[accepted_batch_id,b],[transfer_batch_id,d]] as const)
      annotation_ids.push((await call("createAnnotation",{project_id,run_id,batch_id,output_label:basename(path),text:"测试注入：保留结果",kind:"keep"})).id);
    const ready=await record({annotation_ids,submit_for_approval:true},waiting.updated_at);
    expect((await confirm(ready.updated_at)).status).toBe("confirmed");
    await expect(call("upsertLesson",{...lesson,id:lessonId,rule:"改写未经验证的新规则",status:"verified"})).rejects.toThrow("重新审查");
    await call("setLessonStatus",{id:lessonId,status:"verified"});
    const view=async()=>call("getProjectDesignStack",{project_id:other,style_preview:{stage:"visual",query:"标签"}});
    const suggestion=(await view()).style_recommendation.suggestions.find((item:any)=>item.id===lessonId);
    expect(suggestion).toMatchObject({conditions:"背景切换",failure_bounds:"新标题代替旧标题时不用"});
    await call("setProjectDesignStack",{project_id:other,expected_version:0,style_selection:{visual:[lessonId]},style_digests:{[lessonId]:suggestion.digest}});
    expect((await view()).stage_style.phases.visual[0].rule).toBe(trial.rule);
    copyFileSync(a,d);
    expect((await call("getReviewCase",{id:caseId,verify_reverse_evidence:true})).reverse_evidence.available).toBe(false);
    expect((await view()).stage_style.unavailable).toEqual([{stage:"visual",id:lessonId}]);
    await expect(call("setLessonStatus",{id:lessonId,status:"verified"})).rejects.toThrow("内容重复");
  } finally { app.raw.close(); rmSync(outputDir,{recursive:true,force:true}); }
},20_000);

test("area instructions are frozen with the original media time and scene for AI",async()=>{
  const dir=testDir("reverse-area");
  const app=await createApplication(root,dir,false);
  const call=async (name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"选区",goal:"分析卫星轨迹",script:"",project_mode:"reverse"});
    const created=Number((app.raw.query("select created_at from projects where id=?").get(project_id) as {created_at:number}).created_at);
    const path=resolve(dir,"area.mp4");
    await runFfmpeg(["-v","error","-f","lavfi","-i","color=c=navy:s=96x64:r=10","-t","1","-c:v","libx264","-pix_fmt","yuv420p",path]);
    const clip=await importReverseVideo(reverseVideoDir(dir,project_id,created),new File([await Bun.file(path).arrayBuffer()],"area.mp4"));
    const source={id:clip.id,start:0,end:1};
    const source_mark={id:clip.id,second:.42,basis:"media",roi:[.1,.2,.3,.4]};
    const focus={name:"focus-a",source_mark,note:"卫星",prompt:"分析入画时的减速过程"};
    const {id}=await call("upsertScene",{project_id,slug:"orbit",intent:"观察运动",dur_frames:30,
      carry:{reverse_source:source},marks:[{...focus,frame:13}]});
    const read=async()=> (await call("listScenes",{project_id})).scenes[0].marks;
    expect((await read())[0]).toMatchObject(focus);
    await expect(call("upsertScene",{id,project_id,marks:[{...focus,frame:13,source_mark:{...source_mark,roi:[.8,0,.5,.2]}}]})).rejects.toThrow();
    const {id:run_id}=await call("createRun",{project_id});
    await call("upsertScene",{id,project_id,marks:[]});
    expect(await read()).toEqual([]);
    const context=await call("getRunFocus",{run_id,scene_id:"orbit"});
    expect(context.reference_clip).toMatchObject({source,marks:[focus]});
    expect(context.reference_clip.roi_format).toContain("左、上、宽、高");
  } finally {app.raw.close()}
});
