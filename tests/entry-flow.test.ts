import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";

const size=(data:unknown)=>Buffer.byteLength(JSON.stringify(data));
test("一句话建项、精简片型、无片型推荐、就绪节点与草图入口均可独立调用",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("entry-flow"),false);
  try{
    const call=async(action:string,args:unknown)=>(await app.call(action,args)).data as any;
    await expect(call("createProject",{goal:"  "})).rejects.toThrow("项目名称");
    const goal="暗色科技发布片，光照粒子";
    const {id}=await call("createProject",{goal});
    const pid={project_id:id};
    const created=await call("getProject",{id});
    expect(created.project.name).toBe(goal);
    expect(created.versions[0].script).toBe("");
    const names=await call("listFilmTypes",{view:"names"});
    const full=await call("listFilmTypes",{});
    expect(names.types).toEqual(full.types.map(({id,label}:any)=>({id,label})));
    expect(size(names)).toBeLessThan(size(full)/4);
    expect((await call("listFilmTypes",{id:"launch"})).types).toEqual(full.types.filter((t:any)=>t.id==="launch"));
    const rec=await call("recommendForProject",pid);
    expect(rec.film_type).toBe("");
    expect([...rec.styles,...rec.units].some(x=>x.matched_by.includes("粒子")||x.matched_by.includes("光照"))).toBe(true);
    expect((await call("getProject",{id})).project.film_type||"").toBe("");
    const board=await call("getCollaborationBoard",pid);
    const compact=await call("getCollaborationBoard",{...pid,view:"compact"});
    const next=await call("getCollaborationBoard",{...pid,view:"next"});
    expect(compact.nodes).toHaveLength(board.board.nodes.length);
    expect(size(compact)).toBeLessThan(size(board)/2);
    expect(next.nodes).toEqual(compact.nodes.filter((n:any)=>n.status==="ready"));
    expect(next.nodes.length).toBeLessThan(compact.nodes.length);
    expect((await call("listSketches",pid)).items).toEqual([]);
    await expect(call("listSketches",{project_id:99999999})).rejects.toThrow("项目不存在");
    console.log("bytes",size(full),size(names),size(board),size(compact),size(next));
  }finally{app.reader.raw.close();app.raw.close();}
});
test("从空记录准备同题对照，真实登记路径可回读与撤销，人工稿不能变成模型样本",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("entry-trial"),false);
  try{
    const call=async(action:string,args:unknown)=>(await app.call(action,args)).data as any;
    const pid={project_id:(await call("createProject",{goal:"锤击热铁"})).id};
    const list=()=>call("listCreativeTrials",pid);
    expect((await list()).hint).toContain("prepareCreativeTrial");
    const pair=await call("prepareCreativeTrial",pid);
    expect(pair.variant).toEqual({...pair.base,explore:true});
    expect((await list()).items).toHaveLength(0);
    const vote={preference:"tie",criterion:"quality",factor:pair.factor,reason:"测试样本"};
    const input={...pid,source:{...pair.source,base:"锤头落下",variant:"铁块受压"},vote};
    const saved=await call("recordCreativeTrial",input);
    expect(saved.source).toBe("manual");
    expect((await list()).items).toEqual([saved]);
    await expect(call("recordCreativeTrial",input)).rejects.toThrow("已评价");
    await call("removeCreativeTrial",{...pid,id:saved.id});
    expect((await list()).items).toHaveLength(0);
  }finally{app.reader.raw.close();app.raw.close();}
});
