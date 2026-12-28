import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import { type MotionResource, resourceInScope } from "../../../../shared/design-resources.mjs";
import { FILM_TYPES } from "../../../../shared/film-types";
import { searchLessonResources } from "../../../../shared/lesson-search";
import { normalizeKeywordText as normalize, retrievalTerms, keywordPosition } from "../../../../shared/retrieval-keywords.mjs";
import { capabilitySearchFields, searchCapabilities, searchResources, searchDesignUnits, searchFilmTypes } from "../../../../runtime/ai-search.mjs";
import { loadDesignRegistry } from "../../design-registry";
import * as schema from "../../schema";
import { lessonOut } from "../lessons";
import { readFavoriteIds } from "../library-favorites";
import { loadStyleNodes, toStyleOption, styleOptionSchema } from "./style-tree";
import { rankStylesBySemantic } from "../../../../shared/style-tree";
import { capOut } from "./capability";
import { activeCapabilityRows, currentCapabilityContracts } from "./capability-match";
import { BusinessError } from "./audit";
import { designResourceRecords } from "../design-library";
import { extractNegatedTerms, stripNegated } from "./negation";

const kinds = ["capability", "lesson", "resource", "unit", "film_type"] as const;
type Kind = typeof kinds[number];
const kindSchema=z.enum(kinds);
const sourceSchema=z.object({kind:kindSchema, ref:z.string(), field:z.string(), status:z.string().optional(), system_id:z.string().optional()});
type SourceRef=z.infer<typeof sourceSchema>;
const candidateSchema=z.object({term:z.string(), sources:z.array(sourceSchema), relation:z.enum(["literal","related-source","explore","negated"])});
type Candidate=z.infer<typeof candidateSchema>;
const sourceState=z.object({kind:kindSchema, state:z.enum(["available","unavailable"]).optional(), scope_filtered:z.boolean().optional(), note:z.string().optional()});
const resultSchema=z.object({ref:z.string(),label:z.string(),status:z.string().optional(),system_id:z.string().optional(),
  matched_terms:z.array(z.string()),reason:z.string(),favorite:z.literal(true).optional(),read_more:z.object({argv:z.array(z.string())})});
type Result=z.infer<typeof resultSchema>;
const pageSchema=sourceState.extend({total:z.number().int().nonnegative().nullable(), results:z.array(resultSchema), has_more:z.boolean()});
const detectionSchema=z.object({term:z.string(), counts:z.array(sourceState.extend({total:z.number().int().nonnegative().nullable()})),
  total:z.number().int().nonnegative(), similar:z.array(z.object({term:z.string(),total:z.number().int().positive(),sources:z.array(sourceSchema),reason:z.string()}))});
const revision=z.string().regex(/^[a-f0-9]{64}$/);
const hintOptions=z.object({known_revision:revision.optional(),limit:z.number().int().min(1).max(40).optional(),compact:z.boolean().optional()});
export const keywordHintRequest=z.union([z.boolean(),hintOptions]).optional().describe("词表提示可关闭 false；传上次 keyword_revision 为 known_revision 以省略未变词表。传 compact:true 得到前 8 个或更少的短词表，keyword_has_more 提示可展开。仅发现资源，不指定技术路线。");
export const keywordHintReceipt={
  candidate_keywords:z.array(candidateSchema).optional(), catalog_revision:revision.optional(), keyword_revision:revision.optional(),
  keyword_sources:z.array(sourceState).optional(), keyword_unchanged:z.literal(true).optional(),
  keyword_has_more:z.boolean().optional(), keyword_read_more:z.object({action:z.literal("inspectResourceKeywords"),args:z.object({project_id:z.number().int().positive(),candidate_limit:z.number().int().min(1).max(40),goal:z.string().max(2000).optional()})}).optional(),
};
export const keywordBridgeRequest=z.strictObject({
  project_id:z.number().int().positive().optional(), goal:z.string().max(2000).optional(),
  terms:z.array(z.string().trim().min(1).max(80)).max(16).default([]),
  scopes:z.array(kindSchema).min(1).max(kinds.length).optional(),
  candidate_limit:z.number().int().min(1).max(40).default(20),
  limit:z.number().int().min(1).max(8).default(2), known_revision:revision.optional(), include_candidates:z.boolean().optional(),
}).describe("goal 可为当前镜头或目标；terms 由 AI 自主选择、扩展。只返回当前授权工程资料和长期资料；不冻结、不自动执行。带 terms 时默认不重复回候选词，include_candidates=true 才附。");
export const keywordBridgeResponse=z.object({
  ...keywordHintReceipt, detections:z.array(detectionSchema), search:z.array(pageSchema),
  // 语义风格树命中：按同中类>同大类>手法标签排，压过字面误导（如像素→纸片小人、玻璃→彩色玻璃窗）。
  style_semantic:z.array(styleOptionSchema.extend({via:z.string(),score:z.number()})).optional(),
  matching_note:z.string(),
});

type Field={field:string;value:string;weight:number;declared?:boolean};
type Entry={ref:string;label:string;status?:string;system_id?:string;fields:Field[]};
type Source={kind:Kind;items:Entry[];scope_filtered:boolean;note?:string;unavailable?:boolean;
  query:(query:string,limit:number)=>{total:number;results:Result[];has_more:boolean}};
type SearchItem={id:string|number;label:string;status?:string;system_id?:string;matched_terms?:string[];
  evidence?:{field:string;quote:string};favorite?:boolean;read_more:{argv:string[]}};
const compact=(value:string,max:number)=>Array.from(value).slice(0,max).join("");
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const field=(name:string,value:unknown,weight:number,declared=false):Field=>({field:name,value:Array.isArray(value)?value.filter(v=>typeof v==="string").join("、"):typeof value==="string"?value:"",weight,declared});
const plainPage=(page:{total:number;results:SearchItem[];has_more:boolean},statuses?:Map<string,string>)=>({
  total:page.total,has_more:page.has_more,results:page.results.map(row=>({
    ref:String(row.id),label:compact(row.label,80),status:statuses?.get(String(row.id))??row.status,
    system_id:row.system_id,matched_terms:row.matched_terms??[],...(row.favorite&&{favorite:true as const}),
    reason:compact(row.evidence?`${row.evidence.field}：${row.evidence.quote}`:"精确标识命中",190),read_more:row.read_more,
  }))
});
// Omit default state (available) and scope_filtered=false; only unusual states travel. Zero-loss: absence means available/unfiltered.
const safeState=(source:Source):z.infer<typeof sourceState>=>({kind:source.kind,
  ...(source.unavailable&&{state:"unavailable" as const}),...(source.scope_filtered&&{scope_filtered:true}),
  ...(source.note&&{note:source.note})});

function unique<T>(values:T[],id:(value:T)=>string) {
  const counts=new Map<string,number>();
  for(const item of values)counts.set(id(item),(counts.get(id(item))??0)+1);
  return values.filter(item=>counts.get(id(item))===1);
}

function resourceStatus(entry:MotionResource,library:string) {
  const refs=[entry.guide,entry.archive,entry.preview,entry.original,entry.poster,...(entry.files??[]).map(file=>file.ref)]
    .filter((ref):ref is string=>typeof ref==="string"&&ref.startsWith("/guides/")&&!ref.split("/").includes(".."));
  // Directory titles are evidence of registration, not proof a local asset is runnable.
  if(refs.some(ref=>!existsSync(resolve(library,"."+ref))))return "metadata-missing-local-file";
  return refs.length?"metadata-local-refs-present":"metadata-only";
}

async function loadSources(ctx:Ctx,projectId:number|undefined, scopes:Kind[]):Promise<Source[]>{
  const db=ctx.db<typeof schema>();
  const favorites=readFavoriteIds(ctx), savedResources=new Set(favorites.resource_ids), savedCapabilities=new Set(favorites.capability_ids);
  const load:Record<Kind,()=>Promise<Omit<Source,"kind">>>={
    capability:async()=>{
      const all=await db.select().from(schema.capabilities);
      const records=activeCapabilityRows(all).map(row=>{const out=capOut(row);return {...out,status:out.wired_unverified?"wired（自报接通、未核验）":out.status,contracts:currentCapabilityContracts(row)};});
      const items=records.map(r=>({ref:r.slug,label:r.name,status:r.status,fields:capabilitySearchFields(r).map(([key,value,weight]:[string,unknown,number])=>
        field(key==="title"?"name":key==="id"?"slug":key,value,weight,["id","title","triggers","contract.effect","contract.accepts","contract.produces"].includes(key)))}));
      return {items,scope_filtered:records.length!==all.length,query:(q,l)=>plainPage(searchCapabilities(records,q,l,entry=>savedCapabilities.has(entry.id)))};
    },
    lesson:async()=>{
      const records=(await db.select().from(schema.lessons)).map(lessonOut);
      const items=records.map(r=>({ref:String(r.id),label:r.rule,status:r.status,fields:[field("triggers",r.triggers,7,true),field("rule",r.rule,6),
        field("why",r.why,3),field("check_text",r.check_text,4),field("fail_reason",r.fail_reason,3),field("source_project",r.source_project,1)]}));
      return {items,scope_filtered:false,query:(q,l)=>{
        const found=searchLessonResources(records,{query:q,limit:l});
        return {total:found.total,has_more:found.has_more,results:found.lessons.map(r=>({ref:String(r.id),label:compact(r.rule,80),status:r.status,
          matched_terms:r.matched_terms,reason:compact(r.excerpt,190),read_more:{argv:["lessons","--id",String(r.id)]}}))};
      }};
    },
    resource:async()=>{
      const rawResources=designResourceRecords(ctx.paths.library,undefined,ctx.paths.data);
      const raw={resources:rawResources};
      const all:MotionResource[]=raw.resources.filter((r:unknown):r is MotionResource=>!!r&&typeof r==="object"
        && typeof (r as MotionResource).id==="string"&&typeof (r as MotionResource).title==="string");
      const records=unique(all.filter(r=>resourceInScope(r,projectId)),r=>r.id).map(r=>({
        ...r,summary:typeof r.summary==="string"?r.summary:"",source:typeof r.source==="string"?r.source:"",
        keywords:Array.isArray(r.keywords)?r.keywords.filter(v=>typeof v==="string"):[],
        author:typeof r.author==="string"?r.author:undefined,keep:typeof r.keep==="string"?r.keep:undefined,
        replace:typeof r.replace==="string"?r.replace:undefined,note:typeof r.note==="string"?r.note:undefined,
        files:Array.isArray(r.files)?r.files.filter(f=>f&&typeof f.ref==="string"):[],
      }));
      const statuses=new Map(records.map(r=>[r.id,resourceStatus(r,ctx.paths.library)]));
      const items=records.map(r=>({ref:r.id,label:r.title,status:statuses.get(r.id),fields:[field("id",r.id,9,true),field("title",r.title,8,true),field("keywords",r.keywords,7,true),...(r.kind==="model"?[field("kind","三维模型 3D GLB",2,true)]:[]),
        field("summary",r.summary,4),field("keep",r.keep,3),field("replace",r.replace,3),field("note",r.note,2),field("source",r.source,1),field("author",r.author,1)]}));
      return {items,scope_filtered:records.length!==raw.resources.length,query:(q,l)=>plainPage(searchResources(records,q,l,undefined,entry=>savedResources.has(entry.id)&&statuses.get(entry.id)!=="metadata-missing-local-file"),statuses)};
    },
    unit:async()=>{
      // No duplicate catalog projections (resources and capability rows have their own source).
      // Validate actual manifest metadata without hashing any referenced asset bytes.
      // Read fresh so external additions/removals are visible and revision invalidation is reliable.
      const reg=loadDesignRegistry(resolve(ctx.paths.library,"design-systems"),true);
      const all=reg.units.filter(u=>u.origin==="manifest");
      const styleSemantic=new Map(loadStyleNodes(ctx,reg).map(node=>[node.system_id+":"+node.ref,node]));
      const records=unique(all.filter(u=>u.manifest.status!=="deprecated").map(u=>{
        const semantic=styleSemantic.get(u.system_id+":"+u.manifest.id);
        return {
        id:u.manifest.id,name:u.manifest.name,kind:u.manifest.kind,status:u.manifest.status,
        ref:u.ref,system_id:u.system_id,triggers:u.manifest.triggers,tags:u.manifest.tags,
        ...(semantic&&{semantic_family:semantic.semantic.family,semantic_techniques:semantic.semantic.techniques,...(semantic.favorite&&{favorite:true})}),
        };
      }),r=>r.system_id+":"+r.id);
      const items=records.map(r=>({ref:r.id,label:r.name,status:r.status,system_id:r.system_id,fields:[
        field("id",r.id,9,true),field("name",r.name,8,true),field("triggers",r.triggers,7,true),field("tags",r.tags,6,true),
        ...("semantic_family" in r&&r.semantic_family?[field("semantic.family",r.semantic_family,7,true),field("semantic.techniques",r.semantic_techniques,7,true)]:[])]}));
      return {items,scope_filtered:records.length!==all.length||reg.issues.length>0,...(reg.issues.length&&{note:"注册表有未通过检查的单元或引用；命中仅代表已读取元数据"}),query:(q,l)=>plainPage(searchDesignUnits(records,q,l))};
    },
    film_type:async()=>{
      const items=FILM_TYPES.map(r=>({ref:r.id,label:r.label,status:"classification",fields:[
        field("id",r.id,9,true),field("label",r.label,8,true),field("keywords",r.keywords,7,true),field("description",r.description,4)]}));
      return {items,scope_filtered:false,query:(q,l)=>plainPage(searchFilmTypes(FILM_TYPES,q,l))};
    },
  };
  return Promise.all(scopes.map(async kind=>{
    try{return {kind,...await load[kind]()};}catch{return {kind,items:[],scope_filtered:false,unavailable:true,note:"目录读取失败，未将未知计为零",query:()=>({total:0,results:[],has_more:false})};}
  }));
}

const generic=new Set(["forma","动画","视频","画面","项目","制作","工具","设计","工作台","效果","素材","资源","原理","文件","模型","渲染","需要","使用","可以","本地","检查","说明","参考","输出","输入","支持","示例","版本"]);
const segmenter=new Intl.Segmenter("zh",{granularity:"word"});
const stop=(s:string)=>generic.has(s)||!s||!retrievalTerms(s).length;
// Cache tokenization of the actual metadata text only. Sources, permissions, status,
// ranking and revision are always read anew. Bounded so no persistent index is needed.
const phraseCache=new Map<string,string[]>();
function phraseTerms(f:Field,expand:boolean,stopWord:(s:string)=>boolean) {
  const words=new Set<string>();
  const normalized=normalize(compact(f.value,f.declared?1000:330));
  const cacheKey=JSON.stringify([normalized,!!f.declared,expand&&f.weight>=3]);
  const cached=phraseCache.get(cacheKey);if(cached)return cached;
  const push=(t:string)=>{t=t.trim();if(!stopWord(t)&&Array.from(t).length>=2&&Array.from(t).length<=40)words.add(t);};
  for(const part of normalized.split(/[、，。；;·|：\n]+/u)){
    if(f.declared)push(part);
    for(const word of retrievalTerms(part))push(word);
    // Preserve short actual compound words (e.g. 动效编排, 接触帧) without adding invented synonyms.
    if(f.declared&&part.length<=16)push(part);
    if(expand&&f.weight>=3)for(const match of part.matchAll(/[\p{Script=Han}]{2,}/gu)){
      const points=[...segmenter.segment(match[0])];
      for(let i=0;i<points.length-1;i++){
        const a=points[i]!.segment,b=points[i+1]!.segment;
        if(a.length>=2&&b.length>=2&&a.length+b.length<=8)push(a+b);
        else if(a.length>=2&&/^[帧层轴点线面光声]$/u.test(b))push(a+b);
      }
    }
  }
  const result=[...words];
  if(phraseCache.size>=4096)phraseCache.delete(phraseCache.keys().next().value!);
  phraseCache.set(cacheKey,result);return result;
}
type TermInfo={term:string; sources:SourceRef[]; sourceKeys:Set<string>; score:number; relation:Candidate["relation"]};
function vocabulary(sources:Source[],goal:string) {
  const positiveGoal=stripNegated(goal);
  const negatedNormalized=normalize(extractNegatedTerms(goal).join(" "));
  const goalNormalized=normalize(positiveGoal), goalTerms=retrievalTerms(positiveGoal).filter(t=>!stop(t)).slice(0,48);
  const collected=new Map<string,TermInfo>();
  const memo=new Map<string,boolean>();
  const stopWord=(word:string)=>{
    if(!memo.has(word))memo.set(word,stop(word));
    return memo.get(word)!;
  };
  for(const source of sources){
    for(const entry of source.items){
      const fields=entry.fields.map(f=>({...f,normalized:normalize(f.value)}));
      const sourceKey=JSON.stringify([source.kind,entry.system_id,entry.ref]);
      let relevance=0;
      for(const t of goalTerms)relevance+=Math.max(0,...fields.filter(f=>keywordPosition(f.normalized,t)>=0).map(f=>f.weight));
      for(const [contractIndex,f] of fields.entries()){
        if(!f.declared&&!relevance)continue;
        // Only titles, tags, IDs and a few real short phrases; avoid ingesting prose as context.
        const terms=phraseTerms(f,!!relevance,stopWord);
        const exactTerms=new Set(f.normalized.split(/[、，。；;·|\n]+/u).map(t=>t.trim()));
        const src:SourceRef={kind:source.kind,ref:entry.ref,field:f.field,status:entry.status,system_id:entry.system_id};
        const nameOrId=["name","title","label","slug","contract.effect","keywords","tags","triggers"].includes(f.field);
        const directContract=f.field==="contract.effect"&&fields.slice(contractIndex+1,contractIndex+6).some(field=>
          field.field.startsWith("contract.")&&goalTerms.some(t=>keywordPosition(field.normalized,t)>=0));
        for(const term of terms){
          const literal=keywordPosition(goalNormalized,term)>=0;
          const negated=!literal&&negatedNormalized.length>0&&keywordPosition(negatedNormalized,term)>=0;
          const relation:Candidate["relation"]=literal?"literal":negated?"negated":relevance?"related-source":"explore";
          const exact=exactTerms.has(term);
          const humanTitle=["name","title","label"].includes(f.field)&&/\p{Script=Han}/u.test(term);
          const score=(literal?75:0)-(negated?35:0)+Math.min(75,relevance*2)+f.weight*2+(exact?12:0)+(nameOrId?7:0)+(humanTitle?25:0)+(directContract?18:0)
            +(source.kind==="capability"?4:0)-(entry.status==="failed"?9:0)-(f.field==="source_project"?15:0);
          const prev=collected.get(term);
          if(!prev)collected.set(term,{term,sources:[src],sourceKeys:new Set([sourceKey]),score,relation});
          else {
            prev.sourceKeys.add(sourceKey);
            if(score>prev.score){
              prev.score=score;
              prev.relation=relation;
              prev.sources=[src,...prev.sources.filter(s=>s.kind!==src.kind||s.ref!==src.ref||s.system_id!==src.system_id)].slice(0,2);
            }else if(prev.sources.length<2&&!prev.sources.some(s=>s.kind===src.kind&&s.ref===src.ref&&s.system_id===src.system_id))prev.sources.push(src);
          }
        }
      }
    }
  }
  return [...collected.values()].sort((a,b)=>
    (b.score-Math.log2(b.sourceKeys.size)*5)-(a.score-Math.log2(a.sourceKeys.size)*5)||cmp(a.term,b.term));
}
function candidates(vocab:TermInfo[],limit:number,budget:number,oneSource=false) {
  const result:Candidate[]=[],perKind=new Map<Kind,number>(),perRef=new Map<string,number>();
  let explore=0;
  // Reserve a small diverse shortlist before global ranking, so a large
  // resource catalog cannot crowd out the best matched capability or lesson.
  const bestRelated=kinds.flatMap(kind=>{
    const hit=vocab.find(t=>t.relation!=="explore"&&t.sources[0]?.kind===kind);
    // Keep at most one distinct contract term for the selected capability,
    // since that is the precise handoff to structured matching.
    if(kind==="capability"&&hit){
      const contract=vocab.find(t=>t.relation!=="explore"&&t.sources[0]?.kind===kind&&t.sources[0].ref===hit.sources[0]?.ref&&t.sources[0].field==="contract.effect");
      if(contract&&contract!==hit)return [hit,contract];
    }
    return hit?[hit]:[];
  });
  const ordered=[...new Set(bestRelated),...vocab.filter(t=>!bestRelated.includes(t))];
  for(const t of ordered){
    const primary=t.sources[0]!;
    const key=JSON.stringify([primary.kind,primary.system_id,primary.ref]);
    if((perKind.get(primary.kind)??0)>=Math.max(3,Math.ceil(limit*.45))||(perRef.get(key)??0)>=3)continue;
    // Only a small marked exploration quota; do not pad with arbitrary frequent terms.
    if(t.relation==="explore"&&(explore>=Math.min(5,Math.ceil(limit*.25))||t.sourceKeys.size<2))continue;
    let next={term:t.term,sources:t.sources.slice(0,oneSource?1:2),relation:t.relation};
    if(Buffer.byteLength(JSON.stringify([...result,next]))>budget)next={...next,sources:next.sources.slice(0,1)};
    if(Buffer.byteLength(JSON.stringify([...result,next]))>budget)continue;
    result.push(next);
    perKind.set(primary.kind,(perKind.get(primary.kind)??0)+1);
    perRef.set(key,(perRef.get(key)??0)+1);
    if(t.relation==="explore")explore++;
    if(result.length>=limit)break;
  }
  return result;
}
function nearScore(a:string,b:string){
  a=normalize(a);b=normalize(b);
  if(a===b||a.length<2||b.length<2)return 0;
  if(a.includes(b)||b.includes(a))return Math.min(a.length,b.length)/Math.max(a.length,b.length)+1;
  const aa=Array.from(a),bb=Array.from(b);
  if(Math.abs(aa.length-bb.length)>1||Math.min(aa.length,bb.length)<3)return 0;
  // Exact one-character edit (lexical, not semantic).
  let i=0,j=0,edits=0;
  while(i<aa.length&&j<bb.length){
    if(aa[i]===bb[j]){i++;j++;continue;}
    if(++edits>1)return 0;
    if(aa.length>=bb.length)i++;
    if(bb.length>=aa.length)j++;
  }
  edits+=aa.length-i+bb.length-j;
  return edits===1?1:0;
}

async function loaded(ctx:Ctx,projectId:number|undefined,goal:string,scopes:Kind[],limit:number,knownRevision:string|undefined,refresh=false,compactReceipt=false){
  const sources=await loadSources(ctx,projectId,scopes);
  const catalogRevision=hash(sources.map(s=>[safeState(s),[...s.items].sort((a,b)=>cmp((a.system_id??"")+":"+a.ref,(b.system_id??"")+":"+b.ref))]));
  const keywordRevision=hash([catalogRevision,projectId??null,normalize(goal),limit,...(compactReceipt?["compact"]:[])]);
  const allSourceStates=sources.map(safeState);
  const receipt={catalog_revision:catalogRevision,keyword_revision:keywordRevision,keyword_sources:allSourceStates};
  // Normal sources are implied on the automatic short receipt; only unusual
  // source states must travel with project/claim. The explicit inspection still
  // reports all source states and actual counts.
  if(!refresh)receipt.keyword_sources=receipt.keyword_sources.filter(s=>s.state==="unavailable"||s.scope_filtered);
  if(knownRevision===keywordRevision)return {sources,receipt:{...receipt,keyword_unchanged:true as const},vocab:undefined};
  const vocab=vocabulary(sources,goal);
  const overhead=Buffer.byteLength(JSON.stringify({...receipt,candidate_keywords:[]}));
  if(!compactReceipt)return {sources,receipt:{...receipt,candidate_keywords:candidates(vocab,limit,Math.max(2,1950-overhead+2))},vocab};
  // Count what the regular explicit inspection can actually disclose, not all
  // vocabulary strings (which may be intentionally filtered for relevance).
  const expandedOverhead=Buffer.byteLength(JSON.stringify({...receipt,keyword_sources:allSourceStates,candidate_keywords:[]}));
  const expanded=candidates(vocab,40,Math.max(2,1950-expandedOverhead+2));
  const candidate_keywords=candidates(vocab,Math.min(limit,8),Math.max(2,900-overhead),true);
  const selected=new Set(candidate_keywords.map(c=>c.term));
  const keyword_has_more=expanded.some(c=>!selected.has(c.term));
  // The continuation reconstructs the actual hint goal (a run's local goal
  // may differ from its project's). Avoid repeating ordinary project goals.
  const project=keyword_has_more&&projectId!==undefined?ctx.db<typeof schema>().select({goal:schema.projects.goal,name:schema.projects.name})
    .from(schema.projects).where(eq(schema.projects.id,projectId)).get():undefined;
  return {sources,receipt:{...receipt,candidate_keywords,keyword_has_more,
    ...(keyword_has_more&&projectId!==undefined&&{keyword_read_more:{action:"inspectResourceKeywords" as const,args:{
      project_id:projectId,candidate_limit:40,...((project?.goal||project?.name||"")!==goal&&{goal}),
    }}})},vocab};
}

// Read-only advisory; a damaged optional catalog must not make create/claim fail.
export async function keywordHints(ctx:Ctx,projectId:number,goal:string,options:z.infer<typeof keywordHintRequest>){
  if(options===false)return {};
  const cfg=typeof options==="object"?options:{};
  try{return (await loaded(ctx,projectId,compact(goal,2000),[...kinds],cfg.compact?Math.min(cfg.limit??8,8):cfg.limit??20,cfg.known_revision,false,cfg.compact===true)).receipt;}
  catch{return {keyword_sources:kinds.map(kind=>({kind,state:"unavailable" as const,scope_filtered:false,note:"词表暂不可读；不影响创作"}))};}
}

export async function queryKeywordBridge(ctx:Ctx,args:z.infer<typeof keywordBridgeRequest>):Promise<z.infer<typeof keywordBridgeResponse>>{
  const project=args.project_id===undefined?undefined:ctx.db<typeof schema>().select({goal:schema.projects.goal,name:schema.projects.name})
    .from(schema.projects).where(eq(schema.projects.id,args.project_id)).get();
  if(args.project_id!==undefined&&!project)throw new BusinessError("词表检索的项目不存在");
  const goal=args.goal??(project?.goal||project?.name||"");
  const scopes=args.scopes?[...new Set(args.scopes)]:[...kinds];
  // Explicit query sees external additions/changes/removals, not a stale index.
  const {sources,receipt,vocab}=await loaded(ctx,args.project_id,goal,scopes,args.candidate_limit,args.known_revision,true);
  const terms=[...new Map(args.terms.map(term=>[normalize(term),term])).values()];
  let nearVocabulary=vocab;
  const detections=terms.map(term=>{
    const counts=sources.map(s=>({...safeState(s),total:s.unavailable?null:s.query(term,1).total}));
    const total=counts.reduce((sum,c)=>sum+(c.total??0),0);
    const similar: z.infer<typeof detectionSchema>["similar"]=[];
    if(!total){
      const alternatives=(nearVocabulary??=vocabulary(sources,goal)).map(v=>({v,score:nearScore(term,v.term)})).filter(v=>v.score>0)
        .sort((a,b)=>b.score-a.score||b.v.score-a.v.score||cmp(a.v.term,b.v.term)).slice(0,10);
      for(const {v} of alternatives){
        const matched=sources.reduce((sum,s)=>sum+(s.unavailable?0:s.query(v.term,1).total),0);
        if(matched)similar.push({term:v.term,total:matched,sources:v.sources,reason:"文字包含或单字编辑近似；非语义同义词"});
        if(similar.length>=3)break;
      }
    }
    return {term,counts,total,similar};
  });
  const search=terms.length?sources.map(s=>{
    const page=s.unavailable?{total:null,has_more:false,results:[]}:s.query(terms.join(" "),args.limit);
    return {...safeState(s),...page};
  }):[];
  const slimReceipt=terms.length&&!args.include_candidates?{...receipt,candidate_keywords:undefined}:receipt;
  const styleSemantic=(()=>{
    try{
      const query=[...terms,goal].join(" ");
      return rankStylesBySemantic(query,loadStyleNodes(ctx)).slice(0,6)
        .map(row=>({...toStyleOption(row.node),via:row.via,score:row.score}));
    }catch{return [];}
  })();
  return {...slimReceipt,detections,search,
    ...(styleSemantic.length&&{style_semantic:styleSemantic}),
    matching_note:"真实目录词命中；style_semantic 按语义风格树距离排（同中类>同大类>手法标签>字面；同级收藏参考优先），优先于字面命中。相似词不自动替换。搜索范围外的资料未计入；null=来源不可用。片型只分类，候选/失败/登记能力不等于实际验证或可执行。"};
}
