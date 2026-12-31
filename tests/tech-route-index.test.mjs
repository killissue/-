import { test } from "node:test";
import assert from "node:assert/strict";
import { routeIds,routeGuidance,capabilityGuidance } from "../scripts/lib/tech-route-index.mjs";
const ref={system_id:"core",id:"recipes/tech-motion"};
const item={id:"ink",tech_routes:[ref]};
const unit={...ref,origin:"manifest",kind:"recipe",tags:["forma-tech-v1","技术路线"],
  name:"墨迹",status:"candidate",description:"x".repeat(350),relations:{uses:["recipes/tech-draw"]}};
test("无索引和非法路径不发起请求",async()=>{
  let calls=0;
  for(const entry of [{},{tech_routes:[{...ref,id:"../x"}]}])
    assert.equal(await routeGuidance(entry,()=>calls++),undefined);
  assert.equal(calls,0);
});
test("入口只给编号，按需读取最新路线，不执行技术栈",async()=>{
  assert.deepEqual(routeIds(item),[ref]);
  const calls=[];
  const result=await routeGuidance(item,(name,args)=>{calls.push([name,args]);return {unit}});
  assert.deepEqual(calls,[["getDesignUnit",ref]]);
  assert.equal(result.routes[0].guidance.length,240);
  assert.deepEqual(result.routes[0].stacks,[{system_id:"core",id:"recipes/tech-draw"}]);
});
test("失效、跨系统及非路线不混入指引",async()=>{
  for(const returns of [()=>{throw Error("missing")},()=>({unit:{...unit,system_id:"other"}}),
    ()=>({unit:{...unit,status:"deprecated"}}),()=>({unit:{...unit,tags:["forma-tech-v1","主技术栈"]}})])
    assert.deepEqual((await routeGuidance(item,returns)).routes,[{...ref,unavailable:true}]);
});
test("失效不影响同风格其他路线",async()=>{
  const result=await routeGuidance({...item,tech_routes:[{...ref,id:"recipes/removed"},ref]},()=>({unit}));
  assert.ok(result.routes[0].unavailable);
  assert.equal(result.routes[1].name,"墨迹");
});

test("专项路线和精确案例可追到契约，不猜测失效绑定",async()=>{
  const index=await routeGuidance(item,()=>({unit}));
  const stack={...unit,id:"recipes/tech-draw",version:"1",tags:["forma-tech-v1","主技术栈"],
    body:{tech_modules:["ink-tool@v1","missing@v0","120 BPM","ink-tool@v1"]}};
  const cap={slug:"ink-tool",status:"wired",version:"v1",contracts:[{id:"draw"}]};
  const related={...cap,slug:"paint",contracts:[{id:"brush",style_hints:{examples:[{resource_ids:["ink"],fit:"potential"}]}}]};
  const result=await capabilityGuidance(item,index,(name)=>{
    if(name==="getDesignUnit") return {unit:stack};
    assert.equal(name,"listCapabilities");
    return {capabilities:[related,cap,{...cap,slug:"missing",contract_diagnostic:"blocked"},{...cap,slug:"ink"}]};
  });
  assert.deepEqual(result.candidates.map(c=>c.slug),["ink-tool","paint"]);
  assert.deepEqual(result.candidates[0].sources,[{system_id:"core",id:stack.id,version:"1",selected:false}]);
  assert.equal(result.candidates[1].fit,"potential");
  assert.deepEqual(result.unresolved,["missing@v0"]);
  const stale=await capabilityGuidance({...item,user_stacks:[{...ref,id:stack.id,role:"main",version:"0"}]},
    index,name=>name==="getDesignUnit"?{unit:stack}:{capabilities:[cap]});
  assert.equal(stale.issues[0].selected,true);
  assert.deepEqual(stale.candidates,[]);
  assert.equal((await capabilityGuidance(item,index,()=>{throw Error()})).unavailable,true);
  assert.equal(await capabilityGuidance(item,undefined,()=>assert.fail()),undefined);
});
