import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {parseDirectorArgs} from "../scripts/director-args.mjs";
import {auditResources,localSources,projectAssist,runAssist} from "../scripts/local-assist.mjs";
import {searchDirector} from "../scripts/ai-search.mjs";

function fixture() {
  const calls:string[]=[];
  const entries=["visual","script"].map(kind=>({id:kind+"-kit",reverse_skill:{kind},kind:"recipe",
    title:"图墙 "+kind,keywords:["图墙","甩镜"],summary:"从图墙展开",source:"本机"}));
  const state={title:"图墙",mode:"production",notes:[] as any[]};
  const source=()=>localSources(async(name:string)=>{
    calls.push(name);
    switch(name) {
      case "listProjects":return {projects:[{id:7,name:"图墙",project_mode:state.mode,goal:"图墙展开",latest_version_no:1}]};
      case "getProject":return {versions:[{version_no:1,script:"只给文案的文字"}],runs:{latest:null}};
      case "getProjectTextReview":return {notes:state.notes};
      case "listScenes":return {fps:30,scenes:[{id:3,title:state.title,slug:"intro",dur_frames:60,guides:[{id:"scene/example"}],
        marks:[{prompt:"聚焦",source_mark:{id:"a",second:1}},{source_mark:{id:"b",second:1}}],carry:{reverse_source:{id:"a",start:0,end:2}}}]};
      case "getProjectDesignStack":return {stage_style:{phases:{script:[{rule:"剧本规则"}],production:[{rule:"制作规则"}]}}};
      case "listSceneResourcePlans":return {plans:[]};
      case "listGuides":return {guides:[{id:"scene/example",title:"图墙构图",category:"画面"}]};
      case "listCapabilities":return {capabilities:[]};
      case "listDesignUnits":return {total:0,units:[]};
      case "searchLessons":return {lessons:[],total:0};
      default:throw Error("意外调用 "+name);
    }
  },async(path:string)=>{
    calls.push(path);
    if(path.startsWith("/api/reverse-video")) return Response.json({data:[]});
    if(path.endsWith("catalog.json"))return Response.json({resources:entries});
    return new Response("已挂载的画面指南");
  });
  return {source,state,calls};
}

test("资料检查共用相同路径，跳过站外链接，只报告缺失和相同归档",async()=>{
  const calls:string[]=[];
  const archiveSha256="a".repeat(64);
  const audit=await auditResources([
    {id:"a",poster:"/guides/shared.png",archive:"/guides/a.zip",archiveSha256,guide:"https://example.org/"},
    {id:"b",poster:"/guides/shared.png",archive:"/guides/b.zip",archiveSha256,preview:"/guides/../other"},
  ],async(path:string)=>{calls.push(path);return path.endsWith(".png")?"HTTP 404":"ok"});
  expect(calls.sort()).toEqual(["/guides/a.zip","/guides/b.zip","/guides/shared.png"]);
  expect(audit.issues).toEqual([{path:"/guides/shared.png",status:"HTTP 404",ids:["a","b"]}]);
  expect(audit.same_archive_hash).toEqual([["a","b"]]);
});

test("同一次检索只读取一次目录和注册表，逆向 Skill 的详情可由资料路径读取",async()=>{
  const {source,calls}=fixture();
  const {sections}=await searchDirector({query:"图墙",scope:"all",limit:4},source());
  expect(sections.skills.total).toBe(2);
  expect(sections.skills.results[0].read_more.argv).toEqual(["resources","--id","script-kit"]);
  expect(sections.projects.results[0].read_more.argv).toEqual(["context","--project","7"]);
  expect(sections.guides.total).toBe(1);
  expect(new Set(calls).size).toBe(calls.length);
});

test("项目指引按阶段隔离，去重，保留已选指南，内容变化使上次摘要失效",async()=>{
  const {source,state}=fixture();
  const options={projectId:7,sceneId:"intro",stage:"production",query:"图墙"};
  const focus=await projectAssist(options,source());
  expect(focus).toMatchObject({guidance:[{excerpt:"已挂载的画面指南"}],pinned:[{rule:"制作规则"}]});
  expect(JSON.stringify(focus).match(/"id":"visual-kit"/g)).toHaveLength(1);
  expect(JSON.stringify(focus)).not.toContain("script-kit");
  expect(JSON.stringify(focus)).not.toContain("只给文案的文字");
  expect(await projectAssist({...options,since:focus.revision},source())).toMatchObject({unchanged:true});
  state.title="镜头有改动";
  expect((await projectAssist({...options,since:focus.revision},source())).revision).not.toBe(focus.revision);
  const script=await projectAssist({projectId:7,stage:"script"},source());
  expect(script).toMatchObject({pinned:[{rule:"剧本规则"}]});
  expect(JSON.stringify(script)).not.toContain("visual-kit");
  expect(JSON.stringify(script)).not.toContain("制作规则");
  state.mode="reverse";
  const reverse=await projectAssist({projectId:7},source());
  expect(reverse.stage).toBe("reverse");
  expect(reverse).toMatchObject({reference:{total:1}});
  await expect(projectAssist({projectId:7,sceneId:"not-found"},source())).rejects.toThrow("没有场景");
});

test("自动接手不混用项目和冻结单，拒绝错误范围和歧义参数",()=>{
  expect(runAssist({project_id:7,progress:{current:{title:"出分镜"}},planning:{changed:true}})).toMatchObject({stage:"visual",planning_changed:true});
  for(const argv of [["context","--project","7","--run","2"],["context","--project","7","--stage","bad"],
    ["context","--project","7","--since","1"],["storyboard","--project","7"]]) expect(()=>parseDirectorArgs(argv)).toThrow();
});

test("按小目标自动附带对应阶段的冻结规则，后续编辑不改变执行单",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("auto-stage"),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try {
    const {id:project_id}=await call("createProject",{name:"场景调度",goal:"突出标签",script:"介绍标签"});
    await call("upsertScene",{project_id,slug:"intro",intent:"突出标签"});
    const selection:Record<string,number[]>={},digests:Record<string,string>={};
    for(const stage of ["script","visual"]){
      const {id}=await call("upsertLesson",{rule:stage+" 标签方式",status:"verified",why:"区分阶段",check_text:"标签",triggers:["标签"],style_stage:stage});
      const view=await call("getProjectDesignStack",{project_id,style_preview:{stage,query:"标签"}});
      digests[id]=view.style_recommendation.suggestions.find((s:any)=>s.id===id).digest;
      selection[stage]=[id];
    }
    await call("setProjectDesignStack",{project_id,expected_version:0,style_selection:selection,style_digests:digests});
    const {id:run_id}=await call("createRun",{project_id});
    await call("planRunSteps",{run_id,steps:[{key:"plan",title:"制作视觉分镜"}]});
    await call("claimRun",{id:run_id,claimed_by:"测试"});await call("startRun",{id:run_id});
    await call("updateRunStep",{run_id,key:"plan",status:"running",note:"制作"});
    await call("setProjectDesignStack",{project_id,expected_version:1,style_selection:{},style_digests:{}});
    const brief=await call("getRunBrief",{run_id,auto_guidance:true});
    expect(brief.inferred_stage).toBe("visual");
    expect(brief.stage_style.rules[0].rule).toBe("visual 标签方式");
    expect(JSON.stringify(brief)).not.toContain("script 标签方式");
    expect((await call("getRunBrief",{run_id})).stage_style).toBeUndefined();
  } finally {app.reader.raw.close();app.raw.close()}
});
