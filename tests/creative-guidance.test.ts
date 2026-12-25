import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {guidance, frozenChecks, requiredHandoff} from "../shared/creative-guidance.mjs";
import {buildRunContext} from "../scripts/run-context.mjs";

test("建议与硬要求同名也不能改变冻结验收范围",()=>{
  const plan={items:[
    {id:"m",title:"母题",check:"保留静帧",source:"intent",category:"intent"},
    {id:"u",title:"边界",check:"保留静帧",source:"constraint",category:"required"},
    {id:"r",title:"参考",check:"不得重复",source:"card",category:"reference"}
  ]};
  const checks=requiredHandoff(plan);
  expect(checks).toEqual(["保留静帧"]);
  const view=guidance(plan,checks,true);
  expect(view.required?.[0]?.origins).toEqual([{source:"constraint",id:"u"}]);
  expect(view.suggestions?.map(s=>s.id)).toEqual(["m","r"]);
  expect(view.require_batch_review).toBe(true);
  expect(frozenChecks({checks})).toEqual([]);
  expect(guidance({},[],false)).not.toHaveProperty("required");
});

test("原始必验项不可重分类，普通创作意图不变成验收项",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("creative-guard"),false);
  const call=async(key:string,args:unknown)=>(await app.call(key,args)).data as any;
  try{
    const {id:project_id}=await call("createProject",{goal:"禁止字幕。参考「必须快速剪辑」。建议每章保留同一棵树。",script:"树的四季"});
    const {plan}=await call("getDeliveryBoard",{project_id});
    const item=plan.items.find((i:{source:string})=>i.source==="goal");
    const base={project_id,scene_skip_reason:"手绘四季"};
    for(const category of ["intent","reference"]){
      await expect(call("createRun",{...base,delivery:{version:plan.version,choices:[{id:item.id,category}]}}))
        .rejects.toThrow("原始必验项");
    }
    const {id:run_id}=await call("createRun",{...base,acceptance_checks:["禁止字幕"]});
    const board=await call("getDeliveryBoard",{project_id,run_id});
    expect(board.run.required).toEqual(["禁止字幕"]);
    const run=(await call("listRuns",{run_id})).runs[0];
    const view=buildRunContext(run,[],"http://localhost").creative_guidance;
    expect(view.required?.map((v:{check:string})=>v.check)).toEqual(board.run.required);
    expect(view.required?.[0]?.origins[0].source).toBe("goal");
  }finally{app.reader.raw.close();app.raw.close();}
});
