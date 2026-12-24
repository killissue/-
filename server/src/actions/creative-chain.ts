import {and,desc,eq,lt,ne,or,sql} from "drizzle-orm";
import {type Ctx,defineAction,z,type ActionsModule} from "../../../runtime/actions";
import {chainReportSchema,chainRecord,chainRing,diffusionFieldPatch,diffusionCell,diffusionKeys,diffusionState,diffusionStatus,expansionInput,
  diffusionFields,type DiffusionState,
  expansionRecord,readChain,readDiffusion,ringState} from "../../../shared/creative-chain";
import {filmTypeSchema} from "../../../shared/film-types";
import * as schema from "../schema";
import {audited,BusinessError} from "./lib/audit";
import {buildChainReport} from "./lib/creative-chain";
import {queryKeywordBridge,keywordBridgeRequest} from "./lib/keyword-bridge";
import {getRunRow,annotationBlocking} from "./lib/run";
import {activeCapabilityRows} from "./lib/capability-match";
import {loadStyleNodes,buildStyleOptions,styleOptionsSchema,styleOptionSchema} from "./lib/style-tree";
const id=z.number().int().positive(),revision=z.number().int().nonnegative();
const text=z.string().trim().max(600);
const viewOption=z.enum(["full","compact"]).optional().describe("full 兼容原回执；compact 省略原始全快照和风格树，只给状态/变化格/候选摘要，可按 read_full 展开");
const summaryCell=z.object({status:diffusionCell.shape.status,value_preview:z.string().optional(),value_truncated:z.literal(true).optional(),keyword_count:z.number().optional(),ref:z.string().optional()});
const stateResponse=z.object({
  project_id:id,revision,status:z.enum(["draft","ready","locked"]),stale_goal:z.boolean(),
  snapshot:diffusionState.nullable().optional(),
  fields:z.array(z.enum(diffusionKeys)),style_options:styleOptionsSchema.optional(),
  view:z.literal("compact").optional(),
  summary:z.object({has_snapshot:z.boolean(),cells:z.partialRecord(z.enum(diffusionKeys),summaryCell),
    constraints_count:z.number(),open_questions_count:z.number(),film_type:filmTypeSchema.optional(),updated_at:z.iso.datetime().optional(),
    keyword_checks:z.object({checked:z.number(),matched:z.number(),no_match:z.number(),unavailable:z.number()})}).optional(),
  changes:z.object({fields:diffusionFields,removed_fields:z.array(z.enum(diffusionKeys)).optional(),constraints:z.array(text).optional(),
    open_questions:z.array(text).optional(),film_type:filmTypeSchema.nullable().optional()}).optional(),
  style_summary:z.object({
    selected_ref:z.string().optional(),
    candidates:z.array(styleOptionSchema.pick({ref:true,name:true,family:true,grade:true,favorite:true,favorite_resource_id:true}).extend({via:z.string()})).max(3),
    has_more:z.boolean(),repeated_style:styleOptionsSchema.shape.repeated_style.optional(),
  }).optional(),
  read_full:z.object({action:z.literal("getProjectDiffusion"),args:z.object({project_id:id})}).optional(),
  read_more:z.object({action:z.literal("recommendForProject"),args:z.object({project_id:id,view:z.literal("compact").optional()})}),
}).refine(v=>v.view==="compact"?v.snapshot===undefined&&v.style_options===undefined&&!!v.summary&&!!v.style_summary&&!!v.read_full:
  v.snapshot!==undefined&&!!v.style_options,"扩散回执模式与内容不一致");
type DiffusionChanges=NonNullable<z.infer<typeof stateResponse.shape.changes>>;
const different=(a:unknown,b:unknown)=>JSON.stringify(a)!==JSON.stringify(b);
function changedDiffusion(prior:DiffusionState|null,next:DiffusionState):DiffusionChanges{
  const fields:DiffusionChanges["fields"]={},removed_fields:typeof diffusionKeys[number][]=[];
  for(const key of diffusionKeys){if(!different(prior?.fields[key],next.fields[key]))continue;
    if(next.fields[key])fields[key]=next.fields[key];else removed_fields.push(key);}
  return {fields,...(removed_fields.length&&{removed_fields}),
    ...(different(prior?.constraints??[],next.constraints)&&{constraints:next.constraints}),
    ...(different(prior?.open_questions??[],next.open_questions)&&{open_questions:next.open_questions}),
    ...((prior?.film_type??null)!==(next.film_type??null)&&{film_type:next.film_type??null})};
}
async function projectFor(ctx:Ctx,project_id:number){
  const p=ctx.db<typeof schema>().select().from(schema.projects).where(eq(schema.projects.id,project_id)).get();
  if(!p)throw new BusinessError("项目不存在："+project_id);return p;
}
async function diffusionView(ctx:Ctx,p:Awaited<ReturnType<typeof projectFor>>,view:"full"|"compact"="full",changes?:DiffusionChanges){
  const d=readDiffusion(p.diffusionJson),stale=!!d&&d.goal!==p.goal;
  const db=ctx.db<typeof schema>(),r=schema.runs;
  const locked=d&&!stale&&db.select({id:r.id}).from(r).where(and(eq(r.projectId,p.id),
    sql`case when json_valid(${r.taskPackJson}) then json_extract(${r.taskPackJson}, '$.diffusion.revision') end = ${d.revision}`,
    sql`case when json_valid(${r.taskPackJson}) then json_extract(${r.taskPackJson}, '$.diffusion.goal') end = ${d.goal}`)).limit(1).get();
  // 风格候选随扩散回执走：大类地图+语义排序候选+最近用过+重复提醒（语义风格树）。
  const styleCell=d?.fields.style;
  const queryText=[styleCell?.value??"",...(styleCell?.keywords??[]),p.goal].join(" ");
  // recent/repeated 读扩散 ref 历史（选过即算用过），不等建单冻结/结单才积累。
  const pr=schema.projects;
  const history=db.select({project_id:pr.id,ref:sql<string|null>`case when json_valid(${pr.diffusionJson}) then
    json_extract(${pr.diffusionJson},'$.fields.style.ref') end`}).from(pr)
    .where(ne(pr.id,p.id)).orderBy(desc(pr.updatedAt),desc(pr.id)).limit(48).all();
  const seenProjects=new Set<number>(),recent:{ref:string,project_id:number}[]=[];
  for(const item of history){if(seenProjects.has(item.project_id))continue;seenProjects.add(item.project_id);
    if(typeof item.ref==="string"&&item.ref)recent.push({ref:item.ref,project_id:item.project_id});}
  let styleOptions;
  try{styleOptions=buildStyleOptions(loadStyleNodes(ctx),queryText,recent,styleCell?.ref);}
  catch{styleOptions=buildStyleOptions([],"",[],undefined);}
  const common={project_id:p.id,revision:d?.revision??0,status:locked?"locked" as const:stale?"draft" as const:diffusionStatus(d),
    stale_goal:stale,fields:[...diffusionKeys],read_more:{action:"recommendForProject" as const,args:{project_id:p.id}}};
  if(view!=="compact")return {...common,snapshot:d,style_options:styleOptions};
  const cells:NonNullable<z.infer<typeof stateResponse.shape.summary>>["cells"]={};
  for(const key of diffusionKeys){
    const cell=d?.fields[key];if(!cell)continue;
    const value_preview=Array.from(cell.value).slice(0,40).join("");
    cells[key]={status:cell.status,...(!changes&&{value_preview,...(value_preview!==cell.value&&{value_truncated:true as const}),
      keyword_count:cell.keywords.length,...(cell.ref&&{ref:cell.ref})})};
  }
  const checks=d?.keyword_checks??[];
  const summary={has_snapshot:!!d,cells,constraints_count:d?.constraints.length??0,open_questions_count:d?.open_questions.length??0,
    ...(d?.film_type&&{film_type:d.film_type}),...(d?.updated_at&&{updated_at:d.updated_at}),
    keyword_checks:{checked:checks.length,matched:checks.filter(c=>c.total>0).length,
      no_match:checks.filter(c=>!c.total&&!c.unavailable).length,unavailable:checks.filter(c=>c.unavailable).length}};
  const candidates=styleOptions.candidates.slice(0,3).map(({ref,name,family,grade,via,favorite,favorite_resource_id})=>({
    ref,name,family,grade,via,...(favorite&&{favorite,favorite_resource_id}),
  }));
  return {...common,view:"compact" as const,summary,...(changes&&{changes}),
    style_summary:{...(styleCell?.ref&&{selected_ref:styleCell.ref}),candidates,
      has_more:styleOptions.candidates.length>candidates.length||styleOptions.families.some(f=>f.styles.some(s=>!candidates.some(c=>c.ref===s.ref))),
      ...(styleOptions.repeated_style&&{repeated_style:styleOptions.repeated_style})},
    read_full:{action:"getProjectDiffusion" as const,args:{project_id:p.id}},
    read_more:{action:"recommendForProject" as const,args:{project_id:p.id,view:"compact" as const}}};
}
const normalized=(s:string)=>s.normalize("NFKC").toLowerCase().trim();
async function checkTerms(ctx:Ctx,project_id:number,words:string[],goal:string){
  if(!words.length)return [];
  const result=await queryKeywordBridge(ctx,keywordBridgeRequest.parse({project_id,goal,terms:words,limit:1,candidate_limit:1}));
  return result.detections.map(d=>({term:d.term,total:d.total,unavailable:d.counts.some(c=>c.total===null),checked_at:new Date().toISOString()}));
}
async function validateSource(ctx:Ctx,projectId:number,input:z.output<typeof expansionInput>){
  const source=input.source;
  if(input.basis==="invented")return {support:"yellow" as const,reason:"原创假设；不要求从既有资源推出"};
  if(input.basis==="ref"){
    const node=source?.kind==="unit"?loadStyleNodes(ctx).find(n=>n.ref===source.ref):undefined;
    return node?{support:"green" as const,reason:"已选语义树风格 ref "+node.ref+"（"+node.name+"）；结构化选择，不证明已做出"}
      :{support:"yellow" as const,reason:"ref 依据须附 kind=unit 的已挂树风格 ref"};
  }
  if(!source)return {support:"yellow" as const,reason:"没有可定位的来源"};
  const db=ctx.db<typeof schema>(),{kind,ref,system_id,term}=source;
  if(input.basis==="keyword"&&(!term||kind==="project"||kind==="run"))return {support:"yellow" as const,reason:"关键词支撑须附实际查询词和目录来源"};
  if(input.basis==="recall"){
    if(kind==="capability"){
      const rows=activeCapabilityRows(db.select().from(schema.capabilities).where(eq(schema.capabilities.slug,ref)).all());
      if(rows.length===1)return {support:"green" as const,reason:"能力登记存在（"+rows[0]!.status+"）；不证明已执行"};
      return {support:"yellow" as const,reason:"能力不在当前有效登记或标识歧义"};
    }
    if(kind==="lesson"){
      const item=/^[1-9]\d*$/.test(ref)?db.select({status:schema.lessons.status}).from(schema.lessons).where(eq(schema.lessons.id,Number(ref))).get():undefined;
      return item?{support:"green" as const,reason:"经验记录存在（"+item.status+"）；可能是反例"}:{support:"yellow" as const,reason:"经验不存在"};
    }
    if(kind==="project"||kind==="run"){
      const key=Number(ref);
      const exists=Number.isSafeInteger(key)&&key>0&&(kind==="project"?db.select({id:schema.projects.id}).from(schema.projects).where(eq(schema.projects.id,key)).get():db.select({id:schema.runs.id}).from(schema.runs).where(eq(schema.runs.id,key)).get());
      return exists?{support:"green" as const,reason:"历史记录可定位；是否适用由 AI 判断"}:{support:"yellow" as const,reason:"历史记录不存在"};
    }
  }
  if(kind==="project"||kind==="run")return {support:"yellow" as const,reason:"该类历史来源不是目录词"};
  // Reuse the exact current scope and matcher, not a new guessed keyword index.
  const result=await queryKeywordBridge(ctx,keywordBridgeRequest.parse({project_id:projectId,goal:input.item,
    terms:[input.basis==="keyword"?term:ref],scopes:[kind],limit:8,candidate_limit:1}));
  const page=result.search[0],hit=page?.results.find(r=>r.ref===ref&&(kind!=="unit"||r.system_id===system_id));
  const notUsable=hit?.status==="metadata-missing-local-file"||hit?.status==="deprecated";
  return hit&&!notUsable?{support:"green" as const,reason:"真实检索命中该标识"+(hit.status?"（"+hit.status+"）":"")+"；不证明适用或已用"}:
    {support:"yellow" as const,reason:page?.state==="unavailable"?"来源目前不可读取":notUsable?"来源文件或登记不可用":"未能复现指定来源的实际命中"};
}

export const creativeChainActions={
  getProjectDiffusion:defineAction({
    description:"按需读取项目需求扩散六格（受众、核心信息、规格、风格、场景结构、声音），待定不拦工；冻结版本由执行单保存，未启用返回空。view=compact 省略大图/全值，返回状态、候选摘要及展开入口。只读。",
    request:z.object({project_id:id,view:viewOption}),response:stateResponse,
    async handler(ctx,args){return diffusionView(ctx,await projectFor(ctx,args.project_id),args.view);},
  }),
  updateProjectDiffusion:defineAction({
    description:"AI 可选补充需求扩散六格，只提交变化字段；expected_revision 防覆盖，pending 合法。批量检测格中关键词，状态按真实填格推导；仅传入明确 film_type 时同步已有项目类型；不凭关键词推断，不创建镜头或阻止制作。view=compact 仅回实际变化格与候选摘要，全量仍可读取。",
    request:z.strictObject({project_id:id,expected_revision:revision,fields:diffusionFieldPatch.optional(),view:viewOption,
      constraints:z.array(text).max(12).optional(),open_questions:z.array(text).max(3).optional(),film_type:z.union([filmTypeSchema,z.null()]).optional()}),
    response:stateResponse,
    async handler(ctx,args){
      return audited(ctx,{module:"project",action:"保存需求扩散",targetType:"project",targetId:args.project_id},async()=>{
        const p=await projectFor(ctx,args.project_id),prior=readDiffusion(p.diffusionJson);
        if(p.projectMode==="reverse")throw new BusinessError("需求扩散用于自主创作项目；逆向保持原流程");
        if((prior?.revision??0)!==args.expected_revision)throw new BusinessError("需求扩散版本已变化，请重新读取");
        const base=prior?.goal===p.goal?prior:null;
        const fields={...base?.fields};
        for(const field of diffusionKeys){const patch=args.fields?.[field];if(patch)fields[field]=diffusionCell.parse({status:"pending",value:"",keywords:[],...fields[field],...patch});}
        const styleRef=fields.style?.ref;
        if(styleRef&&!loadStyleNodes(ctx).some(node=>node.ref===styleRef))
          throw new BusinessError("style 格 ref 不是已挂语义树的风格单元："+styleRef+"（候选见 getProjectDiffusion 的 style_options）");
        const words=[...new Map(Object.values(fields).flatMap(f=>f.keywords).map(w=>[normalized(w),w])).values()];
        if(words.length>16)throw new BusinessError("六格关键词合计最多 16 个，请保留辨识度最高的词");
        const result=diffusionState.parse({version:1,revision:(prior?.revision??0)+1,goal:p.goal,fields,
          constraints:args.constraints??base?.constraints??[],open_questions:args.open_questions??base?.open_questions??[],
          ...(args.film_type!==null&&(args.film_type??base?.film_type)?{film_type:args.film_type??base?.film_type}:{}),
          keyword_checks:await checkTerms(ctx,p.id,words,p.goal),updated_at:new Date().toISOString()});
        const updated=ctx.db<typeof schema>().update(schema.projects).set({diffusionJson:JSON.stringify(result),updatedAt:new Date(),...(args.film_type&&{filmType:args.film_type})})
          .where(and(eq(schema.projects.id,p.id),eq(schema.projects.diffusionJson,p.diffusionJson),eq(schema.projects.goal,p.goal))).returning().get();
        if(!updated)throw new BusinessError("目标或扩散数据已变化，请重新读取");
        ctx.invalidateQueries();return diffusionView(ctx,updated,args.view,args.view==="compact"?changedDiffusion(prior,result):undefined);
      },r=>({detail:"需求扩散 v"+r.revision+" · "+r.status}));
    },
  }),
  recordChainExpansion:defineAction({
    description:"功能链九环拓展登记，可选追加每项真实创作决定（recall/keyword/invented）。来源无法复现降为未核实；跳过须说明。相同决定幂等，声明状态与现有真实证据分开，不拦工。",
    request:z.strictObject({run_id:id,ring:chainRing,expected_revision:revision,input:text.optional(),
      expansions:z.array(expansionInput).max(12).default([]),state:ringState.optional(),state_note:text.optional()}),
    response:z.object({revision,summary:z.string()}),
    async handler(ctx,args){
      return audited(ctx,{module:"run",action:"登记功能链拓展",targetType:"run",targetId:args.run_id},async()=>{
        const r=await getRunRow(ctx,args.run_id),record=readChain(r.chainJson);
        if(r.status==="done"||r.status==="failed")throw new BusinessError("历史执行单只读，请用当前执行单记录");
        if(record.revision!==args.expected_revision)throw new BusinessError("功能链版本已变化，请重新读取");
        if(args.state==="skipped"&&!args.state_note?.trim())throw new BusinessError("跳过环节须填写 state_note");
        const previous=record.rings[args.ring];
        const merge=new Map((previous?.expansions??[]).map(x=>[normalized(x.item),x]));
        const at=new Date().toISOString();
        for(const item of args.expansions){
          const key=normalized(item.item),prior=merge.get(key);
          if(prior&&JSON.stringify(expansionInput.parse({item:prior.item,basis:prior.basis,source:prior.source,dimension:prior.dimension}))===JSON.stringify(item))continue;
          merge.set(key,expansionRecord.parse({...item,...await validateSource(ctx,r.projectId,item),at}));
        }
        if(merge.size>48)throw new BusinessError("每环保留最多 48 个实际决定，请合并重复项");
        const next={input:args.input??previous?.input,expansions:[...merge.values()],state:args.state??previous?.state,state_note:args.state_note??previous?.state_note};
        const unchanged=previous&&JSON.stringify(next)===JSON.stringify({input:previous.input,expansions:previous.expansions,state:previous.state,state_note:previous.state_note});
        if(unchanged)return {revision:record.revision,summary:buildChainReport(r,record).summary};
        const updated=chainRecord.parse({...record,revision:record.revision+1,rings:{...record.rings,[args.ring]:{...next,updated_at:at}}});
        const saved=ctx.db<typeof schema>().update(schema.runs).set({chainJson:JSON.stringify(updated),updatedAt:new Date()}).where(and(eq(schema.runs.id,r.id),
          eq(schema.runs.chainJson,r.chainJson),eq(schema.runs.status,r.status))).returning().get();
        if(!saved)throw new BusinessError("功能链或执行状态已变化，请重新读取");
        ctx.invalidateQueries();return {revision:updated.revision,summary:buildChainReport(saved,updated).summary};
      },x=>({detail:"功能链 v"+x.revision+" · "+args.ring}));
    },
  }),
  getChainReport:defineAction({
    description:"功能链一页纸（只读）：方向→需求→分工→资源→场景→试演→渲染→审查→交付。真实任务包、选择/使用、试拍、批次、人工验收与登记决定分别统计；未留记录不能推断没创意。默认不注入上下文、不增流程门。",
    request:z.object({run_id:id,include_style_history:z.boolean().default(true),include_zero_history:z.boolean().default(true)}),response:chainReportSchema,
    async handler(ctx,args){
      const row=await getRunRow(ctx,args.run_id),db=ctx.db<typeof schema>();
      const anns=await db.select().from(schema.annotations).where(eq(schema.annotations.runId,row.id));
      const current=readChain(row.chainJson);
      const report=buildChainReport(row,current,anns.filter(annotationBlocking).length);
      // Look at explicitly saved style decisions, not whether a model filed paperwork.
      // No style data => no claim. Exact wording only; semantic comparison belongs to AI.
      const style=report.diffusion?.snapshot.fields.style;
      const r=schema.runs;
      // Match the history order, including the id tie-breaker for same-ms completions.
      const cutoff=row.finishedAt??row.createdAt;
      const earlier=and(eq(r.status,"done"),ne(r.projectId,row.projectId),
        or(lt(r.finishedAt,cutoff),and(eq(r.finishedAt,cutoff),lt(r.id,row.id))));
      if(style?.status==="filled"&&args.include_style_history){
        const history=db.select({project_id:r.projectId,style:sql<string|null>`case when json_valid(${r.taskPackJson}) then
          case when json_extract(${r.taskPackJson},'$.diffusion.fields.style.status') = 'filled'
          then json_extract(${r.taskPackJson},'$.diffusion.fields.style.value') end end`}).from(r)
          .where(earlier).orderBy(desc(r.finishedAt),desc(r.id)).limit(24).all();
        const seen=new Set<number>(),same=[row.projectId];
        for(const item of history){if(seen.has(item.project_id))continue;seen.add(item.project_id);
          if(typeof item.style!=="string"||normalized(item.style)!==normalized(style.value))break;
          same.push(item.project_id);if(same.length>=6)break;}
        if(same.length>=3)report.repeated_style={count:same.length,project_ids:same,note:"最近不同作品的明确风格决策文字一致。只提示复核是否有意延续，不判断创意重复。"};
      }
      if(args.include_zero_history){
        const zero=report.rings.filter(r=>current.rings[r.ring]?.state==="done"&&r.expansion_count===0);
        if(zero.length){
          const history=db.select({project_id:r.projectId,chain:r.chainJson,diffusion:sql<string|null>`case when json_valid(${r.taskPackJson}) then json_extract(${r.taskPackJson},'$.diffusion') end`}).from(r)
            .where(earlier).orderBy(desc(r.finishedAt),desc(r.id)).limit(24).all();
          const signals=[];
          for(const z of zero){
            const seen=new Set<number>(),projects=[row.projectId];
            for(const item of history){
              if(seen.has(item.project_id))continue;seen.add(item.project_id);
              let prior,priorDiffusion;
              try{prior=readChain(item.chain).rings[z.ring];priorDiffusion=item.diffusion?diffusionState.safeParse(JSON.parse(item.diffusion)).data:undefined;}catch{break;}
              if(!prior||prior.state!=="done"||prior.expansions.length||
                (z.ring==="requirements"&&priorDiffusion&&Object.values(priorDiffusion.fields).some(f=>f.status==="filled")))break;
              projects.push(item.project_id);if(projects.length>=6)break;
            }
            if(projects.length>=3)signals.push({ring:z.ring,count:projects.length,project_ids:projects,
              note:"连续不同作品明确登记本环完成、且没有登记新增决定。提示复核是否有意复用；未登记不代表没创造。"});
          }
          if(signals.length)report.zero_expansion_history=signals;
        }
      }
      return report;
    },
  }),
} satisfies ActionsModule;
