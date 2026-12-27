import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import type {z} from "zod";
import {Actions} from "../server/src/actions";

const root=resolve(import.meta.dir,"..");
type Result<N extends keyof typeof Actions>=z.output<(typeof Actions)[N]["response"]>;
const wireBytes=(value:unknown)=>Buffer.byteLength(JSON.stringify(value));

test("bounded summary projects paginate without dropping rows; legacy list stays complete",async()=>{
  const app=await createApplication(root,testDir("canvas-compact-projects"),false);
  const call=async<N extends keyof typeof Actions>(name:N,args:unknown={})=>(await app.call(name,args)).data as Result<N>;
  try{
    for(let i=0;i<35;i++)await call("createProject",{name:"项目 "+i+" 👨‍🎨"+"长名称".repeat(40),
      goal:"画布排版、微动效、文本布局、统一材质与光影。".repeat(30),keyword_hints:false});
    const legacy=await call("listProjects");
    expect(legacy.projects).toHaveLength(35);
    expect(legacy.project_summaries).toBeUndefined();expect(legacy.page).toBeUndefined();
    const compact=await call("listProjects",{fields:"summary"});
    expect(compact.projects).toEqual([]);
    expect(compact.project_summaries?.length).toBeGreaterThan(0);
    expect(compact.project_summaries?.length).toBeLessThanOrEqual(8);
    expect(compact.project_summaries?.[0]).toMatchObject({name_truncated:true,goal_truncated:true});
    expect(compact.page).toMatchObject({fields:"summary",total:35,limit:8,offset:0,has_more:true,
      next_offset:compact.project_summaries?.length});
    expect(wireBytes(compact)).toBeLessThan(3000);
    let page=compact,seen:number[]=[];
    while(true){
      expect(wireBytes(page)).toBeLessThan(3000);
      seen.push(...page.project_summaries!.map(p=>p.id));
      if(!page.page!.has_more)break;
      page=await call("listProjects",{fields:"summary",offset:page.page!.next_offset});
    }
    expect(seen).toEqual(legacy.projects.map(p=>p.id));
    const fullPage=await call("listProjects",{limit:2,offset:3});
    expect(fullPage.page).toMatchObject({fields:"full",total:35,limit:2,offset:3,has_more:true,next_offset:5});
    expect(fullPage.projects).toEqual(legacy.projects.slice(3,5));
    console.log("listProjects JSON bytes:",wireBytes(legacy),"→",wireBytes(compact),"(default summary page)");
  }finally{app.reader.raw.close();app.raw.close();}
});

test("compact AI route avoids a blank read, exposes expandable terms and only changed diffusion fields",async()=>{
  const app=await createApplication(root,testDir("canvas-compact-diffusion"),false);
  const call=async<N extends keyof typeof Actions>(name:N,args:unknown={})=>(await app.call(name,args)).data as Result<N>;
  try{
    const goal="智能水杯产品宣传 玻璃质感 动效编排";
    const legacy=await call("createProject",{goal,diffusion_hints:true});
    const compact=await call("createProject",{goal,diffusion_hints:true,view:"compact"});
    expect(compact.diffusion_hint).toMatchObject({revision:0,args:{project_id:compact.id,view:"compact"}});
    expect(compact.candidate_keywords?.length).toBeGreaterThan(0);
    expect(compact.candidate_keywords?.length).toBeLessThanOrEqual(8);
    expect(compact.keyword_has_more).toBe(true);
    const hint=compact.keyword_read_more!;
    const fullTerms=await call(hint.action,hint.args);
    expect(fullTerms.candidate_keywords?.some(row=>!compact.candidate_keywords?.some(c=>c.term===row.term))).toBe(true);
    const first=await call("getProjectDiffusion",{project_id:legacy.id});
    const firstCompact=await call("getProjectDiffusion",{project_id:compact.id,view:"compact"});
    expect(first.snapshot).toBeNull();
    expect(firstCompact.summary?.has_snapshot).toBe(false);
    expect(firstCompact.snapshot).toBeUndefined();
    expect(firstCompact.style_options).toBeUndefined();
    expect(wireBytes(firstCompact)).toBeLessThan(wireBytes(first));
    const fields={style:{status:"filled" as const,value:goal,ref:"styles/glass-studio",keywords:["动效编排"]}};
    const saved=await call("updateProjectDiffusion",{project_id:legacy.id,expected_revision:0,fields});
    const changed=await call("updateProjectDiffusion",{project_id:compact.id,expected_revision:compact.diffusion_hint?.revision,view:"compact",fields});
    expect(changed.revision).toBe(1);expect(changed.snapshot).toBeUndefined();
    expect(changed.changes?.fields).toEqual(saved.snapshot?.fields);
    expect(changed.style_summary?.selected_ref).toBe("styles/glass-studio");
    expect(changed.style_summary?.candidates[0]?.ref).toBe("styles/glass-studio");
    expect(changed.read_more.args.view).toBe("compact");
    const fullRec=await call("recommendForProject",{project_id:legacy.id});
    const compactRec=await call(changed.read_more.action,changed.read_more.args);
    expect(compactRec.styles[0]?.id).toBe("styles/glass-studio");
    const before=wireBytes(legacy)+wireBytes(first)+wireBytes(saved)+wireBytes(fullRec);
    const after=wireBytes(compact)+wireBytes(changed)+wireBytes(compactRec);
    console.log("AI create/diffuse/recommend JSON bytes (explicit compact direct write, no blank read):",before,"→",after);
    expect(after).toBeLessThan(before*.65);expect(after).toBeLessThan(3000);
    const full=await call(changed.read_full!.action,changed.read_full!.args);
    expect(full.snapshot?.fields.style).toEqual(fields.style);
    await expect(call("updateProjectDiffusion",{project_id:compact.id,expected_revision:0,fields,view:"compact"})).rejects.toThrow();
    const one=await call("updateProjectDiffusion",{project_id:compact.id,expected_revision:1,view:"compact",fields:{
      audience:{status:"filled",value:"通勤人群"}
    }});
    expect(Object.keys(one.changes!.fields)).toEqual(["audience"]);
    expect(one.summary?.cells.style?.status).toBe("filled");
    const same=await call("updateProjectDiffusion",{project_id:compact.id,expected_revision:2,view:"compact",fields:{
      audience:{value:"通勤人群"}
    }});
    expect(same.changes?.fields).toEqual({});
    expect((await call("getProjectDiffusion",{project_id:compact.id})).snapshot?.fields.style?.ref).toBe("styles/glass-studio");
    await call("updateProject",{id:compact.id,name:"新的创作方向",goal:"不同主题"});
    const stale=await call("getProjectDiffusion",{project_id:compact.id,view:"compact"});
    expect(stale.stale_goal).toBe(true);
    const reset=await call("updateProjectDiffusion",{project_id:compact.id,expected_revision:3,view:"compact",fields:{
      message:{status:"filled",value:"详细说明".repeat(20)}
    }});
    expect(reset.changes?.removed_fields?.sort()).toEqual(["audience","style"]);
    expect(reset.summary?.cells.style).toBeUndefined();
    const read=await call("getProjectDiffusion",{project_id:compact.id,view:"compact"});
    expect(read.summary?.cells.message?.value_truncated).toBe(true);
    expect((await call("getProjectDiffusion",{project_id:compact.id})).snapshot?.fields.message?.value).toBe("详细说明".repeat(20));
  }finally{app.reader.raw.close();app.raw.close();}
});

test("comparison selects populated projects before limiting and excludes the current project",async()=>{
 const app=await createApplication(root,testDir("comparison-samples"),false);
 try{
  const ids:number[]=[];
  for(let i=0;i<12;i++){
   const {id}=(await app.call("createProject",{name:"sample "+i,goal:"",script:""})).data as Result<"createProject">;
   ids.push(id);
   for(let j=0;j<(i===0?2:i<10?1:0);j++)await app.call("upsertScene",{project_id:id,slug:"scene"+j,title:"test",intent:"test",dur_frames:48});
  }
  const {comparison}=(await app.call("listProjects",{comparison_for:ids[1]})).data as Result<"listProjects">;
  expect(comparison?.eligible).toBe(9);
  expect(comparison?.samples).toHaveLength(8);
  expect(comparison?.samples[0]?.id).toBe(ids[0]);
  expect(comparison?.samples.map(s=>s.id)).not.toContain(ids[1]);
 }finally{app.raw.close();}
});
