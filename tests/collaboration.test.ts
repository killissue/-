import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {boardSchema,emptyPlan,nodeSettings,type BoardView,type Task} from "../shared/collaboration";
import {draftNode} from "../server/src/text-assist";

const root=resolve(import.meta.dir,"..");
function setup(label:string){
  return createApplication(root,testDir(label),false);
}
function workspace(app:Awaited<ReturnType<typeof setup>>,project_id:number){
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  const board=async()=>await call("getCollaborationBoard",{project_id}) as BoardView;
  const read=(node_id:string)=>call("getCollaborationContext",{project_id,node_id});
  const change=(change:unknown)=>call("changeCollaborationBoard",{project_id,change}) as Promise<BoardView>;
  const submit=(node_id:string,token:string,text:string)=>change({kind:"submit",node_id,token,text});
  return {board,read,change,submit};
}
const config=(n:Task)=>nodeSettings.parse({title:n.title,instruction:n.instruction,inputs:n.inputs,include_references:n.include_references,include_goal:n.include_goal,include_intent:n.include_intent});
test("独立交接允许并行提交，不泄漏同级构思或旧稿，退回只使依赖该稿的节点失效",async()=>{
 const app=await setup("cooperation");
 try{
   const {id}= (await app.call("createProject",{name:"锻造",goal:"锤击热铁",script:"旧稿内容",creative_intent:"原方向"})).data as {id:number};
   const {board,read,change,submit}=workspace(app,id);
   expect((await board()).board.revision).toBe(0);
   await change({kind:"add",role:"idea",title:"独立构思 C",expected_revision:0});
   const a=await read("idea-a"),b=await read("idea-b"),c=await read("branch-1");
   expect(JSON.stringify(a)).not.toMatch(/旧稿内容|原方向|独立构思 B/);
   const d0=await read("direction");
   await expect(submit("direction",d0.token,"抢跑")).rejects.toThrow("等待");
   await Promise.all([submit("idea-a",a.token,"重量"),submit("idea-b",b.token,"热与冷"),submit("branch-1",c.token,"第三稿不选")]);
   await expect(submit("idea-a",a.token,"过时")).rejects.toThrow("变化");
   const d=await read("direction");
   expect(d.context.inputs.map((item:{text:string})=>item.text)).toEqual(["重量","热与冷"]);
   expect(JSON.stringify(d)).not.toContain("第三稿不选");
   await submit("direction",d.token,"抬锤留痕");
   const production=await Promise.all(["art","motion","sound"].map(read));
   expect(JSON.stringify(production)).not.toContain("热与冷");
   for(const [i,k] of ["art","motion","sound"].entries())await submit(k,production[i].token,k+"稿");
   const review=await read("review");
   await submit("review",review.token,"检查落点");
   const accept=await read("accept");
   const before=await board();
   const state=await change({expected_revision:before.board.revision,kind:"request",node_id:"review",target:"motion",note:"补上压痕"});
   expect(state.states.find(n=>n.id==="motion")?.status).toBe("revision");
   expect(state.states.find(n=>n.id==="art")?.status).toBe("done");
   expect((await read("motion")).context).toMatchObject({feedback:"补上压痕",prior:"motion稿"});
   expect(JSON.stringify(await read("art"))).not.toContain("补上压痕");
   await expect(submit("accept",accept.token,"确认")).rejects.toThrow("变化");
   await submit("motion",(await read("motion")).token,"卸力后留痕");
   expect((await board()).states.find(n=>n.id==="review")?.status).toBe("stale");
   await expect(change({expected_revision:0,kind:"add",role:"idea",title:"旧版"})).rejects.toThrow("更新");
   const current=await board(),dir=current.board.nodes.find(n=>n.id==="direction")!;
   const controls={...config(dir),inputs:["branch-1"],include_goal:false,include_intent:true};
   await change({kind:"configure",node_id:dir.id,expected_revision:current.board.revision,settings:controls});
   const adjusted=await read("direction");
   expect(adjusted.context.goal).toBeUndefined();
   expect(adjusted.context.intent).toBe("原方向");
   expect(adjusted.context.inputs).toHaveLength(1);
   expect((await read("art")).context.inputs).toHaveLength(0);
   await draftNode(adjusted.context,new AbortController().signal,async (prompt,schema)=>{
     expect(prompt).toContain("第三稿不选");
     expect(prompt).not.toMatch(/热与冷|锤击热铁|旧稿内容/);
     return {result:schema.parse({text:"保留慢动作"})};
   });
   await expect(draftNode(accept.context,new AbortController().signal)).rejects.toThrow("用户");
 }finally{app.reader.raw.close();app.raw.close();}
});
test("分支配置、备份与恢复、跨项目隔离、上下文变化和旧备份",async()=>{
 const app=await setup("cooperation-backup");
 try{
   const create=async(name:string)=>(await app.call("createProject",{name,goal:"火星",script:""})).data as {id:number};
   const a=await create("甲"),b=await create("乙");
   const one=workspace(app,a.id),two=workspace(app,b.id);
   const initial=await one.read("idea-a");
   await expect(two.submit("idea-a",initial.token,"误投")).rejects.toThrow("变化");
   const branch=await one.change({kind:"add",expected_revision:0,title:"新的方式",role:"idea"});
   expect(branch.board.nodes.some(n=>n.id==="branch-1")).toBe(true);
   await one.submit("idea-a",initial.token,"局部");
   const {json}=(await app.call("exportAll",{})).data as {json:string};
   await app.call("importAll",{json});
   expect((await one.board()).states.find(n=>n.id==="idea-a")?.status).toBe("done");
   await one.change({kind:"remove",expected_revision:2,node_id:"branch-1"});
   expect((await one.board()).board.nodes).toHaveLength(8);
   await app.call("updateProject",{id:a.id,name:"甲",goal:"木箱"});
   expect((await one.board()).states.find(n=>n.id==="idea-a")?.status).toBe("stale");
   const old=JSON.parse(json);for(const p of old.projects)delete p.collaboration;
   await app.call("importAll",{json:JSON.stringify(old)});
   expect((await one.board()).board.revision).toBe(0);
 }finally{app.reader.raw.close();app.raw.close();}
});
test("拒绝同级窥读、缺失节点及向上游传稿的循环",()=>{
 for(const key of ["idea-b","missing","review"]){
  const plan=emptyPlan();plan.nodes[0]!.inputs=[key];
  expect(boardSchema.safeParse(plan).success).toBe(false);
 }
});
