import { z } from "zod";
import { capabilityNeedSchema, capabilityMatchInput, capabilityPlanSchema, matchCapabilityNeeds, type CapabilityProvider, type CapabilityQuery } from "./capability-match";

// A route is a typed proposal for ONE subject. Inputs are asserted by the
// caller, not verified artifacts. Never wire formats across subjects by name.
export const capabilityPathInput=z.strictObject({
  goal:capabilityNeedSchema.omit({inputs_from:true}),
  exclude:capabilityMatchInput.shape.exclude,
});
const issue=z.object({
  code:z.enum(["NO_CONTRACT","INCOMPATIBLE","EXCLUDED","MISSING_INPUT","CYCLE","DEPTH_LIMIT","SEARCH_LIMIT","PLAN_LIMIT"]),
  format:z.string().optional(),via:z.string().optional(),detail:z.string(),
});
export const capabilityPathResult=z.object({
  routes:z.array(z.object({
    plan:capabilityPlanSchema,
    status:z.literal("needs-runtime-check"),
    checks:z.array(z.object({need:z.string(),slug:z.string(),readiness:z.enum(["check-local","check-install"]),wait_for:z.array(z.string()),local_probe:z.object({state:z.enum(["files-found","missing","unknown"]),detail:z.string()}).optional()})),
    estimated_cost:z.literal("unknown"),
  })).max(3),
  issues:z.array(issue).max(16),
  expanded:z.number().int().nonnegative(),
  incomplete:z.boolean(),
  next:z.string(),
});
type Input=z.output<typeof capabilityPathInput>;
type Result=z.output<typeof capabilityPathResult>;
type Need=CapabilityQuery["needs"][number];
type Choice=z.output<typeof capabilityPlanSchema>["choices"][number];
type Candidate={provider:CapabilityProvider;contract:CapabilityProvider["contracts"][number]};
type State={needs:Need[];choices:Choice[];available:Map<string,string>};
const DEPTH=4, BUDGET=100, LIMIT=3;
export function findCapabilityPaths(input:Input,providers:CapabilityProvider[]):Result {
  const {goal,exclude}=input;
  const issues:Result["issues"]=[];
  const seenIssues=new Set<string>();
  function warn(code:Result["issues"][number]["code"],detail:string,format?:string,via?:string){
    const k=JSON.stringify([code,format,via]);
    if(seenIssues.has(k))return;
    const entry={code,detail,...(format&&{format}),...(via&&{via})};
    if(issues.length<16){seenIssues.add(k);issues.push(entry);}
    else if(code==="SEARCH_LIMIT"&&!issues.some(i=>i.code==="SEARCH_LIMIT")){
      issues[issues.length-1]=entry;seenIssues.add(k);
    }
  }
  let expanded=0,incomplete=false;
  const all=providers.flatMap(provider=>provider.contracts.map(contract=>({provider,contract})));
  const dim=(c:Candidate)=>c.contract.dimension==="any"||c.contract.dimension===goal.dimension;
  const permitted=(c:Candidate)=>dim(c)&&!exclude.includes(c.provider.slug);
  const compare=(a:Candidate,b:Candidate)=>Number(b.provider.status==="wired")-Number(a.provider.status==="wired")||
    a.contract.accepts.filter(f=>!goal.inputs.includes(f)).length-b.contract.accepts.filter(f=>!goal.inputs.includes(f)).length||
    (b.provider.routeScores?.get(b.contract.id) ?? 0.5) - (a.provider.routeScores?.get(a.contract.id) ?? 0.5) ||
    a.provider.slug.localeCompare(b.provider.slug)||a.contract.id.localeCompare(b.contract.id);
  const eligible=all.filter(permitted).sort(compare);
  const byOutput=new Map<string,Candidate[]>();
  for(const c of eligible)for(const output of new Set(c.contract.produces)){
    const entries=byOutput.get(output)??[];entries.push(c);byOutput.set(output,entries);
  }
  const rootAll=all.filter(c=>c.contract.effect===goal.effect);
  const roots=eligible.filter(c=>c.contract.effect===goal.effect&&
    (goal.mode==="authored"||c.contract.mode==="simulation")&&(!goal.output||c.contract.produces.includes(goal.output)));
  if(!roots.length){
    const compatible=rootAll.filter(c=>dim(c)&&(goal.mode==="authored"||c.contract.mode==="simulation")&&(!goal.output||c.contract.produces.includes(goal.output)));
    warn(!rootAll.length?"NO_CONTRACT":!compatible.length?"INCOMPATIBLE":"EXCLUDED",
      "没有满足当前效果、维度、制作方式、产物和排除项的已登记契约；可由 AI 自制或补登记。",goal.output);
  }
  // Only the explicit declared output is available to downstream needs. A
  // multi-output producer is not assumed to have produced all artifacts.
  const nextKey=(state:State)=>{let n=state.needs.length+1;while(goal.key==="path-"+n||state.needs.some(x=>x.key==="path-"+n))n++;return "path-"+n;};
  const spend=()=>{if(expanded>=BUDGET){incomplete=true;warn("SEARCH_LIMIT","搜索达到 100 个候选状态，不能断言没有其他路线。");return false;}expanded++;return true;};
  function* solve(c:Candidate,state:State,output:string|undefined,depth:number,stack:Set<string>,isRoot:boolean):Generator<State>{
    if(!spend())return;
    const via=c.provider.slug+"/"+c.contract.id;
    if(depth>DEPTH){incomplete=true;warn("DEPTH_LIMIT","达到四层上游搜索边界。",output,via);return;}
    const needKey=isRoot?goal.key:nextKey(state);
    const portList=[...new Set(c.contract.accepts)];
    function* fill(i:number,current:State):Generator<State>{
      if(expanded>=BUDGET){incomplete=true;warn("SEARCH_LIMIT","搜索达到候选状态上限。");return;}
      if(i===portList.length){
        const links=portList.filter(f=>!goal.inputs.includes(f)).map(format=>({need:current.available.get(format)!,format}));
        if(links.length>6||current.needs.length>=12){incomplete=true;warn("PLAN_LIMIT","现有执行单最多 12 个需求、每项最多 6 个上游，建议拆小目标。",output,via);return;}
        const key=isRoot?needKey:nextKey(current);
        const need:Need=isRoot?{...goal,inputs_from:links}:{key,subject:goal.subject,effect:c.contract.effect,
          dimension:goal.dimension,mode:c.contract.mode,outcome:c.contract.gives,output,inputs:goal.inputs,inputs_from:links,priority:goal.priority};
        const choice:Choice={need:key,slug:c.provider.slug,route:c.contract.id,version:c.provider.version,
          reason:"类型契约连通候选；AI 仍需核对语义、真实输入、环境与可见效果。"};
        const available=new Map(current.available);
        if(output)available.set(output,key);
        yield {needs:[...current.needs,need],choices:[...current.choices,choice],available};
        return;
      }
      const format=portList[i]!;
      if(goal.inputs.includes(format)||current.available.has(format)){yield* fill(i+1,current);return;}
      if(stack.has(format)){warn("CYCLE","上游输出依赖自身或循环，不能凭空视为已有输入。",format,via);return;}
      const producers=byOutput.get(format)??[];
      if(!producers.length){warn("MISSING_INPUT","没有兼容且已登记的上游产物；需补输入、登记或由 AI 自制。",format,via);return;}
      for(const producer of producers){
        if(expanded>=BUDGET){incomplete=true;break;}
        for(const next of solve(producer,current,format,depth+1,new Set([...stack,format]),false)){
          yield* fill(i+1,next);
          if(expanded>=BUDGET)break;
        }
      }
      if(expanded>=BUDGET)warn("SEARCH_LIMIT","搜索预算用尽，仍可能存在其他路线。");
    }
    yield* fill(0,state);
  }
  const routes:Result["routes"]=[];
  const signatures=new Set<string>();
  for(const root of roots){
    for(const state of solve(root,{needs:[],choices:[],available:new Map()},goal.output,1,new Set(goal.output?[goal.output]:[]),true)){
      const plan=capabilityPlanSchema.safeParse({query:{needs:state.needs,exclude},choices:state.choices});
      if(!plan.success){warn("PLAN_LIMIT","候选无法写入现有执行单契约。");continue;}
      // Frozen execution uses the existing matcher (including its six-item cap).
      // Do not return a path that planRunSteps itself would reject.
      const matches=matchCapabilityNeeds(plan.data.query,providers).results;
      if(!state.choices.every(ch=>matches.find(r=>r.need.key===ch.need)?.candidates.some(c=>c.slug===ch.slug&&c.version===ch.version&&c.contract.id===ch.route&&!c.missing_inputs.length))){
        incomplete=true;warn("PLAN_LIMIT","候选超出现有匹配器可选范围或契约检查未通过。");continue;
      }
      const id=JSON.stringify(state.choices.map(ch=>[ch.need,ch.slug,ch.route,ch.version]));
      if(signatures.has(id))continue;
      signatures.add(id);
      routes.push({plan:plan.data,status:"needs-runtime-check",estimated_cost:"unknown",checks:state.choices.map((choice,i)=>({
        need:choice.need,slug:choice.slug,readiness:providers.find(p=>p.slug===choice.slug)?.status==="wired"?"check-local":"check-install",
        wait_for:(state.needs[i]?.inputs_from??[]).map(link=>link.need),
      }))});
      // Continue within search budget so a later, simpler connected route is not hidden.
    }
  }
  routes.sort((a,b)=>a.checks.filter(c=>c.readiness==="check-install").length-b.checks.filter(c=>c.readiness==="check-install").length||
    a.plan.query.needs.length-b.plan.query.needs.length);
  if(routes.length>LIMIT)incomplete=true;
  return {routes:routes.slice(0,LIMIT),issues,expanded,incomplete,next:routes.length?
    "核对候选的视觉语义、实际输入和本机环境后，由 AI 选择一条 plan 写入 planRunSteps.capability_plan；不是执行许可。":
    "给缺失端口补真实输入、显式转换或自制方案；不要伪造可运行记录。"};
}
