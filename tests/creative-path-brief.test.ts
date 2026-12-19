import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";

const root=resolve(import.meta.dir,"..");
const board={name:"雨前一刻",cards:[
  {id:"question",title:"核心问题",body:"先看见落雨还是先听到落雨？",tone:"ochre"},
  {id:"script",title:"文稿骨架",body:"开头留白。观测两次。最后回到同一机位。",tone:"pale"},
],links:[{a:"question",b:"script"}]};
type Receipt={project_id:number;version_id:number;brief_revision:string;status:"waiting"|"started";applied?:boolean};
type ProjectData={project:{goal:string;creative_path_status:string};versions:{id:number;script:string}[]};

test("待启动项目保存完整指引，明确启动后只增加一次文稿；备份、重复调用与手工改稿均受保护",async()=>{
  const app=await createApplication(root,testDir("creative-path-brief"),false);
  const restored=await createApplication(root,testDir("creative-path-restored"),false);
  const call=async <T>(action:string,args:unknown)=>(await app.call(action,args)).data as T;
  try{
    const blank=await call<Receipt>("createCreativePathShell",{board});
    const ids={project_id:blank.project_id};
    const detail=()=>call<ProjectData>("getProject",{id:blank.project_id});
    const params={...ids,brief_revision:blank.brief_revision,expected_version_id:blank.version_id,
      goal:"观察同一机位落雨的可听与可见线索",script:"三秒无声空镜，然后让同一滴雨进入画面与声音。"};
    expect(blank.status).toBe("waiting");
    await expect(call("getProjectImagination",ids)).rejects.toThrow("启动项目");
    expect(await call<Receipt>("createCreativePathShell",{board})).toEqual(blank);
    await expect(call("createCreativePathShell",{board:{...board,cards:[...board.cards,{id:"noise",title:"其他",body:"有变化",tone:"sage"}]}})).rejects.toThrow("同名");
    expect((await detail()).versions[0]?.script).toBe("");
    expect((await call<{scenes:unknown[]}>("listScenes",ids)).scenes).toEqual([]);
    const pack=await call<Receipt & {board:typeof board}>("getCreativePathBrief",{name:board.name});
    expect(pack).toMatchObject({board,status:"waiting",project_id:blank.project_id});
    expect(await call<Receipt & {board:typeof board}>("getCreativePathBrief",ids)).toEqual(pack);
    await expect(call("operateCreativeDraft",{...ids,target:"manuscript",intent:"apply",edit:{
      kind:"save_version",expected_version_id:blank.version_id,script:"不可绕过",change_reason:"验证"},})).rejects.toThrow("待启动");
    const backup=await call<{json:string}>("exportAll",{include_logs:false});
    await restored.call("importAll",{json:backup.json});
    expect<unknown>((await restored.call("getCreativePathBrief",ids)).data).toEqual(pack);
    await expect(call("startCreativePathProject",{...params,brief_revision:"a".repeat(64)})).rejects.toThrow("版本不一致");

    await restored.call("startCreativePathProject",{...params,script:""});
    expect((await restored.call("getProjectImagination",ids)).data).toMatchObject({
      state:{phase:"open"},materials:[{title:"核心问题"},{title:"文稿骨架"}],
    });
    const results=await Promise.all([call<Receipt>("startCreativePathProject",params),call<Receipt>("startCreativePathProject",params)]);
    expect(results.filter(r=>r.applied)).toHaveLength(1);
    expect(results[0]?.project_id).toBe(blank.project_id);
    expect((await detail()).versions.map(version=>version.script)).toEqual([params.script,""]);
    expect((await detail()).project.creative_path_status).toBe("started");

    const manual=await call<Receipt>("createCreativePathShell",{board:{...board,name:"有人工修改"}});
    await call("saveVersion",{project_id:manual.project_id,expected_version_id:manual.version_id,script:"不许覆盖这句",change_reason:"人工先写"});
    await expect(call("startCreativePathProject",{...params,project_id:manual.project_id,expected_version_id:manual.version_id,
      brief_revision:manual.brief_revision})).rejects.toThrow("已有修改");
    await call("createProject",{name:board.name,goal:"正常项目",script:"已有稿件"});
    await expect(call("getCreativePathBrief",{name:board.name})).rejects.toThrow("多个同名项目");
  }finally{app.reader.raw.close();app.raw.close();restored.reader.raw.close();restored.raw.close();}
});

test("同一构思原子地派生两种子项目，支持先建一支后补，备份保留同组且不会收编同名项目",async()=>{
  const app=await createApplication(root,testDir("creative-path-group"),false);
  const restored=await createApplication(root,testDir("creative-path-group-restored"),false);
  type Group=Receipt & {group_id:number;members:{project_id:number;role:string;name:string}[]};
  type List={projects:{id:number;name:string;creative_path_group_id?:number;project_mode?:string;creative_path_status?:string}[];
    creative_path_groups:{id:number;name:string}[]};
  const call=async <T>(action:string,args:unknown)=>(await app.call(action,args)).data as T;
  const list=()=>call<List>("listProjects",{});
  try{
    const reverse=await call<Group>("createCreativePathShell",{board,branches:"reverse"});
    expect(reverse.members.map(m=>m.role)).toEqual(["reverse"]);
    expect((await list()).projects.find(p=>p.id===reverse.project_id)?.project_mode).toBe("reverse");
    expect(await call("getCreativePathBrief",{project_id:reverse.project_id})).toBeNull();
    const both=await call<Group>("createCreativePathShell",{board,branches:"both"});
    expect(both.group_id).toBe(reverse.group_id);
    expect(both.members.map(m=>[m.role,m.name])).toEqual([["creative",board.name],["reverse",board.name+" · 逆向"]]);
    expect(both.members.find(m=>m.role==="reverse")?.project_id).toBe(reverse.project_id);
    expect(await call<Group>("createCreativePathShell",{board,branches:"both"})).toEqual(both);
    const current=await list();
    expect(current.projects.filter(p=>p.creative_path_group_id===both.group_id)).toHaveLength(2);
    expect(current.creative_path_groups.find(g=>g.id===both.group_id)).toEqual({id:both.group_id,name:board.name});
    expect(await call<unknown>("getCreativePathGroup",{group_id:both.group_id})).toEqual({group_id:both.group_id,name:board.name,board});
    expect((await call<{scenes:unknown[]}>("listScenes",{project_id:both.project_id})).scenes).toEqual([]);
    const backup=await call<{json:string}>("exportAll",{include_logs:false});
    await restored.call("importAll",{json:backup.json});
    expect((await restored.call("listProjects",{})).data).toEqual(current);
    await call("createProject",{name:"冲突测试 · 逆向",goal:"不能被收编",script:"旧稿",project_mode:"reverse"});
    await expect(call("createCreativePathShell",{board:{...board,name:"冲突测试"},branches:"both"})).rejects.toThrow("同名项目");
    const after=await list();
    expect(after.projects.find(p=>p.name==="冲突测试")).toBeUndefined();
    expect(after.creative_path_groups.find(p=>p.name==="冲突测试")).toBeUndefined();
  }finally{app.reader.raw.close();app.raw.close();restored.reader.raw.close();restored.raw.close();}
});
