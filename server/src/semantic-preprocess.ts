import {z} from "zod";
import {createHash} from "node:crypto";
import {preprocessSkills,type PreprocessStage} from "../../shared/skill-kind";
import {designViewSchema,type DesignView} from "../../shared/design-space";
import {freezeStoryEventTrack} from "../../shared/story-event-track";
import {preprocessCandidateFor,preprocessContentFor,preprocessCandidateSchema,preprocessBasisSchema,preprocessRequestSchema,type PreprocessBasis,type PreprocessRequest} from "../../shared/semantic-preprocess";
import type {TextAssistSkill} from "../../runtime/text-assist-skills";

type Call=(name:string,args:unknown)=>Promise<{data:unknown}>;
type LoadSkill=(slug:string)=>Promise<TextAssistSkill|null|undefined>;
type Ask=(stage:PreprocessStage,context:PreprocessContext,signal:AbortSignal)=>Promise<{content?:unknown;notice?:string}>;
type Snapshot={project_id:number;version_id:number;script_version:number;design_revision:number;stage:PreprocessStage;use_graph:boolean};
export type PreprocessContext={
 schema:"forma-preprocess-context/v1";basis:PreprocessBasis;script:string;
 graph:DesignView["state"]["script_relation_graph"]|null;
 previous_graph:DesignView["state"]["script_relation_graph"]|null;
 clock:{fps:number;shots:{id:string;label:string;start:number;frames:number}[];formats:string[]}|null;
 skill:{slug:string;name:string;guidance:string};
 candidate_schema:unknown;
 instructions:string[];
};
const sourceVersion=z.object({id:z.number().int().positive(),version_no:z.number().int().positive(),script:z.string()});
const projectMeta=z.object({versions:z.array(z.object({id:z.number().int().positive(),version_no:z.number().int().positive()}))});
const sceneMeta=z.object({fps:z.number(),formats:z.array(z.string()),scenes:z.array(z.object({slug:z.string(),title:z.string(),dur_frames:z.number()}))});
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const shortError=(e:unknown)=>e instanceof Error?e.message:String(e);
function cycle(edges:{from:string;to:string}[]){
 const seen=new Set<string>(),active=new Set<string>();
 const visit=(n:string):boolean=>{if(active.has(n))return true;if(seen.has(n))return false;active.add(n);if(edges.some(e=>e.from===n&&visit(e.to)))return true;active.delete(n);seen.add(n);return false};
 return edges.some(e=>visit(e.from));
}
export function verifyPreprocessCandidate(raw:unknown,ctx:PreprocessContext){
 const c=preprocessCandidateSchema.parse(raw);
 if(c.stage!==ctx.basis.stage||JSON.stringify(c.basis)!==JSON.stringify(preprocessBasisSchema.parse(ctx.basis)))throw Error("候选来源已变化：请针对最新保存文稿、图谱或镜头重新预处理");
 const wanted=new Set<string>();
 if(c.stage==="graph"){
  if(c.graph.script_version!==ctx.basis.script_version)throw Error("候选图谱文稿版本不一致");
  if(c.graph.edges.some(e=>e.scope||e.anchors))throw Error("关系预处理不生成镜头锚点");
  if(cycle(c.graph.edges.filter(e=>e.kind==="before")))throw Error("剧情先后关系成环");
  const old=ctx.previous_graph;
  if(old?.script_version===ctx.basis.script_version&&old.edges.some(e=>e.scope))throw Error("当前图谱已有镜头绑定，禁止整图覆盖");
  for(const n of c.graph.nodes){
   const prior=old?.nodes.find(o=>o.kind===n.kind&&o.label===n.label);
   if(prior&&prior.id!==n.id)throw Error("同一已知对象/节拍 ID 发生变化："+n.label);
   wanted.add("node:"+n.id);
  }
  for(const e of c.graph.edges)wanted.add("edge:"+e.id);
 }else{
  const clock=ctx.clock;if(!clock)throw Error("剧情推进需要当前镜头时钟");
  if(c.track.script_version!==ctx.basis.script_version)throw Error("候选事件轨文稿版本不一致");
  const graph=ctx.graph??undefined;
  if(ctx.basis.use_graph){
   if(!graph||c.track.graph_revision!==graph.graph_revision)throw Error("必须绑定所选当前图谱修订");
   let linked=0;
   for(const o of c.track.track.objects){
    const found=graph.nodes.find(n=>n.kind==="object"&&(n.label===o.label||n.id===o.id));
    if(found&&o.graph_node!==found.id)throw Error("已知对象必须复用图谱 ID："+o.label);
    if(o.graph_node){
     if(o.id!==o.graph_node)throw Error("图谱与事件轨对象 ID 应保持一致："+o.id);
     linked++;
    }
   }
   if(graph.nodes.some(n=>n.kind==="object")&&!linked)throw Error("选用了关系图谱，但未链接任何对象；请复用对象 ID 或独立生成");
  }else if(c.track.graph_revision!==undefined||c.track.track.objects.some(o=>o.graph_node))throw Error("独立模式不能引用图谱");
  freezeStoryEventTrack({...c.track,track_revision:1},ctx.basis.script_version,clock.fps,clock.shots.map(s=>({id:s.id,dur:s.frames})),graph);
  for(const o of c.track.track.objects)wanted.add("object:"+o.id);
  for(const e of c.track.track.events)wanted.add("event:"+e.id);
 }
 const seen=new Set<string>();
 for(const item of c.claims){
  const k=item.target+":"+item.id;
  if(!wanted.has(k)||seen.has(k))throw Error("候选证据引用多余或重复："+k);
  seen.add(k);
  if(item.source==="text"&&(!item.quote||!ctx.script.includes(item.quote)))throw Error("原文引用未找到："+k);
  if(item.source==="assumption"&&item.quote!==null)throw Error("假设不能伪装成原文引用："+k);
 }
 if(seen.size!==wanted.size)throw Error("存在没有依据或假设标记的节点/事件");
 return c;
}

export function createSemanticPreprocess(call:Call,loadSkill:LoadSkill,ask:Ask){
 async function context(input:{project_id:number;version_id?:number;stage:PreprocessStage;use_graph?:boolean}):Promise<PreprocessContext>{
  const project=projectMeta.parse((await call("getProject",{id:input.project_id,include_history_body:false})).data);
  const version=project.versions[0];if(!version||input.version_id&&input.version_id!==version.id)throw Error("请先保存或刷新当前文稿版本");
  const [manuscript,viewResult]=await Promise.all([
   call("getProjectVersion",{project_id:input.project_id,version_id:version.id}),call("getDesignSpace",{project_id:input.project_id})]);
  const manuscriptValue=sourceVersion.parse(manuscript.data),view=designViewSchema.parse(viewResult.data);
  if(view.script_version!==manuscriptValue.version_no||!manuscriptValue.script.trim()||manuscriptValue.script.length>24000)throw Error("正文已变更、为空或超过两万四千字符");
  const prior=view.state.script_relation_graph??null;
  const current=prior?.script_version===view.script_version?prior:null;
  if(input.stage==="graph"&&current?.edges.some(e=>e.scope))throw Error("已有镜头绑定的图谱不能整图生成或覆盖，请逐条编辑原图");
  const use_graph=input.stage==="progression"&&(input.use_graph??!!current);
  if(use_graph&&!current)throw Error("没有当前有效的图谱；可选择不使用图谱独立推进");
  let clock:PreprocessContext["clock"]=null;
  if(input.stage==="progression"){
   const m=sceneMeta.parse((await call("listScenes",{project_id:input.project_id,read_only:true})).data);
   if(![12,24,30].includes(m.fps)||m.fps!==view.fps||!m.scenes.length||m.scenes.length>100||m.scenes.some(s=>!s.slug||!Number.isInteger(s.dur_frames)||s.dur_frames<1))
    throw Error("剧情推进需要已保存的有效镜头时钟（12/24/30 fps，有序镜头及正整数帧数）；不自动改分镜");
   let start=0;const shots=m.scenes.map(s=>{const r={id:s.slug,label:s.title.slice(0,100)||s.slug,start,frames:s.dur_frames};start+=s.dur_frames;return r});
   clock={fps:m.fps,shots,formats:m.formats};
  }
  const skill=await loadSkill(preprocessSkills[input.stage]);
  if(!skill||skill.source!=="installed")throw Error("预处理 Skill 未登记或原件不可读取；不使用替代改稿技能");
  const base:Snapshot={project_id:input.project_id,version_id:manuscriptValue.id,script_version:manuscriptValue.version_no,design_revision:view.revision,stage:input.stage,use_graph};
  const graph=use_graph?current:null;
  // Stage-specific snapshot: graph preprocessing never depends on a shot clock.
  const previous_graph=input.stage==="graph"?prior:null;
  const basis:PreprocessBasis={...base,skill_slug:preprocessSkills[input.stage],fingerprint:sha({base,script:manuscriptValue.script,graph,previous_graph,clock,skill:skill.guidance})};
  const instructions=[
   "仅处理保存版资料；输出候选，不改原文、不直接创建镜头、不调用渲染。",
   "candidate 必须带本 context 的 basis，使用提供的 candidate_schema；每条来源必须准确、待确认内容标 assumption。",
   input.stage==="graph"?"只处理关系图谱，不填写帧号及镜头锚点。":use_graph?"沿用当前图谱对象 ID；使用规定镜头区间。":"独立推进，不引用图谱；使用规定镜头区间。",
  ];
  return {schema:"forma-preprocess-context/v1",basis,script:manuscriptValue.script,graph,previous_graph,clock,skill:{slug:skill.slug,name:skill.name,guidance:skill.guidance},candidate_schema:z.toJSONSchema(preprocessCandidateFor(input.stage),{target:"draft-7"}),instructions};
 }
 const fromBasis=(b:PreprocessBasis)=>({project_id:b.project_id,version_id:b.version_id,stage:b.stage,use_graph:b.use_graph});
 return async (raw:unknown,signal:AbortSignal)=>{
  const r:PreprocessRequest=preprocessRequestSchema.parse(raw);
  if(r.op==="context")return {context:await context(r)};
  if(r.op==="generate"){
   const ctx=await context(r);
   const result=await ask(r.stage,ctx,signal);
   if(!result.content)throw Error(result.notice??"AI 未生成预处理候选，原项目未改动");
   // The model supplies only content; the application pins origin and revisions.
   let content:unknown;
   try{content=preprocessContentFor(r.stage).parse(result.content)}
   catch(e){throw Error("AI 候选结构无效："+shortError(e).slice(0,500))}
   signal.throwIfAborted();
   const latest=await context(r);
   const candidate=verifyPreprocessCandidate({schema:"forma-preprocess-candidate/v1",stage:r.stage,basis:ctx.basis,...content as object},latest);
   return {candidate};
  }
  const ctx=await context(fromBasis(r.candidate.basis)),candidate=verifyPreprocessCandidate(r.candidate,ctx);
  if(r.op==="validate")return {candidate};
  signal.throwIfAborted();
  const operation=candidate.stage==="graph"?{kind:"script_relation_graph",graph:candidate.graph}:{kind:"story_event_track",track:candidate.track};
  const view=designViewSchema.parse((await call("applyDesignSpace",{project_id:candidate.basis.project_id,expected_revision:candidate.basis.design_revision,actor:"user",operation})).data);
  return {view};
 };
}
