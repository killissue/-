import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {issueDraftProof} from "../server/src/actions/lib/trial-proof";
import {trends,type TrialRow} from "../shared/creative-trial";
import {parseDirectorArgs} from "../scripts/director-args.mjs";
import {resourceAtLevel} from "../shared/design-resources.mjs";

test("资料按需展开，不推断缺失原则，旧的完整读法保持不变",()=>{
  const r={id:"vfx",title:"落尘",kind:"reference",summary:"落地",keep:"延迟",preview:"poster",source:"origin"};
  expect(parseDirectorArgs(["resources","--id","vfx"])).toEqual({command:"resources",id:"vfx"});
  for(let i=0;i<=4;i++){
    expect(parseDirectorArgs(["resources","--id","vfx","--level",String(i)])).toMatchObject({level:i});
    const v=resourceAtLevel(r,i);
    expect("summary" in v).toBe(i>=1);
    expect("keep" in v).toBe(i>=2);
    expect("preview" in v).toBe(i>=3);
    expect("source" in v).toBe(i===4);
  }
  expect(resourceAtLevel(r,2).note).toBeNull();
  expect(()=>parseDirectorArgs(["resources","--id","vfx","--level","5"])).toThrow();
});

test("仅同题同档案的有效双稿影响选项，手填、跨项目冒用、过期和重复评价不计。备份可还原并撤销",async()=>{
  const root=resolve(import.meta.dir,"..");
  const app=await createApplication(root,testDir("trial-local"),false);
  const other=await createApplication(root,testDir("trial-restore"),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const model="motion-1";
  const vote={factor:"explore",criterion:"quality",preference:"variant",reason:"动作清晰"};
  const rows:TrialRow[]=[];
  try{
    for(let i=0;i<4;i++){
      const {id:project_id}=await call("createProject",{name:"铁砧",goal:"铁锤落下时铁块形变",script:""});
      const node_id="idea-a",ptr={project_id,node_id};
      const plan=async(adaptive:boolean)=>{
        const {board}=await call("getCollaborationBoard",{project_id});
        const {title,instruction,inputs,include_references,include_goal,include_intent}=board.nodes.find((n:any)=>n.id===node_id);
        await call("changeCollaborationBoard",{project_id,change:{kind:"configure",node_id,expected_revision:board.revision,
          settings:{model,adaptive,title,instruction,inputs,include_goal,include_intent,include_references}}});
      };
      await plan(false);
      expect((await call("getCollaborationContext",ptr)).context.explore).toBeUndefined();
      const side=(side:string)=>call("getCollaborationContext",{...ptr,trial:{factor:"explore",side}});
      const a=await side("base"),b=await side("variant");
      expect(a.trial_key).toBe(b.trial_key);
      expect(b.context).toEqual({...a.context,explore:true});
      const key=a.trial_key,base="从正面观察接触",variant="拍摄压痕逐渐变深";
      const source={type:"text",key,node:node_id,base,variant,proofs:[issueDraftProof(key,"base",base),issueDraftProof(key,"variant",variant)]};
      const put=(src:unknown)=>call("recordCreativeTrial",{project_id,vote,source:src});
      await expect(put({...source,variant:"被改写"})).rejects.toThrow("已改变");
      await expect(put({...source,key:"0".repeat(64)})).rejects.toThrow("交接");
      if(i===3){
        const manual=await put({...source,proofs:undefined});
        expect(manual.source).toBe("manual");
        await plan(true);
        const now=await call("getCollaborationContext",ptr);
        expect(now.context.explore).toBe(true);
        expect(now.trends.find((t:any)=>t.factor==="explore").variant).toBe(3);
        break;
      }
      if(i===1)await expect(put({...source,proofs:[issueDraftProof(key,"variant",base),source.proofs[1]]})).rejects.toThrow("失效");
      const row=await put(source);
      expect(JSON.stringify(row)).not.toContain(variant);
      expect(row.model).toBe(model);
      rows.push(row);
      await expect(put(source)).rejects.toThrow("已评价");
    }
    const first=rows[0]!;
    const trend=(r:TrialRow[],name=model)=>trends(r,name,first.topic,first.role).find(t=>t.factor==="explore")!;
    expect(trend([...rows,...rows]).variant).toBe(3);
    expect(trend(rows.slice(0,2)).signal).toBe("unknown");
    expect(trend(rows,"another").signal).toBe("unknown");
    expect(trend(rows.map(r=>({...r,preference:"base"}))).signal).toBe("less");
    expect(trend([...rows,{...first,project:55,preference:"tie"},{...first,project:56,preference:"neither"}]).signal).toBe("unknown");
    const {json}=await call("exportAll",{include_logs:false});
    await other.call("importAll",{json});
    const get=async()=>((await other.call("listCreativeTrials",{project_id:first.project})).data as any).items;
    expect(await get()).toEqual([first]);
    await other.call("removeCreativeTrial",{project_id:rows[1]!.project,id:first.id});
    expect(await get()).toHaveLength(1);
    await other.call("removeCreativeTrial",{project_id:first.project,id:first.id});
    expect(await get()).toHaveLength(0);
  }finally{for(const a of [app,other]){a.reader.raw.close();a.raw.close();}}
});

test("可选参考只在所选分支与参考试演中出现，明确要求始终保留",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("trial-reference"),false);
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try{
    const {id:project_id}=await call("createProject",{name:"锻打",goal:"铁块发生形变",script:""});
    const brief=await call("getProjectImagination",{project_id});
    await call("saveProjectImagination",{project_id,expected_revision:brief.state.revision,operation:"brief",constraints:"持续两秒",references:"侧面逆光"});
    const read=(node_id:string,trial?:unknown)=>call("getCollaborationContext",{project_id,node_id,trial});
    expect((await read("idea-a")).context.references).toBeUndefined();
    expect((await read("idea-b")).context.references).toBe("侧面逆光");
    await call("changeCollaborationBoard",{project_id,change:{kind:"add",role:"idea",title:"独立构思 C",expected_revision:0}});
    expect((await read("branch-1")).context.references).toBeUndefined();
    const a=await read("idea-b",{side:"base",factor:"reference"});
    const b=await read("idea-b",{side:"variant",factor:"reference"});
    expect(b.context).toEqual({...a.context,references:"侧面逆光"});
    expect(a.context.constraints).toBe("持续两秒");
    expect(a.context.references).toBeUndefined();
    await expect(read("idea-b",{side:"variant",factor:"review"})).rejects.toThrow("没有适用");
    await expect(read("direction",{side:"base",factor:"explore"})).rejects.toThrow("等待");
    await call("saveProjectImagination",{project_id,expected_revision:brief.state.revision+1,operation:"brief",constraints:"持续三秒",references:"侧面逆光"});
    await expect(call("recordCreativeTrial",{project_id,source:{type:"text",node:"idea-b",key:a.trial_key,base:"甲",variant:"乙"},
      vote:{factor:"reference",criterion:"quality",preference:"base",reason:""}})).rejects.toThrow("交接");
  }finally{app.reader.raw.close();app.raw.close();}
});
test("operate rejects inline edits without echoing the payload",()=>{
 const parse=()=>parseDirectorArgs(["operate","--project","1","--target","canvas","--apply",'{"private":"never_echo"}']);
 expect(parse).toThrow(/JSON 文件路径/);
 try{parse();}catch(error){expect(String(error)).not.toContain("never_echo");}
});
