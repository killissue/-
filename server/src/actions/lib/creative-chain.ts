import type {z} from "../../../../runtime/actions";
import {type ChainReport, type ChainRecord, type DiffusionState, chainReportSchema, diffusionState, diffusionStatus, readChain, rings, ringLabels, diffusionLabels} from "../../../../shared/creative-chain";
import {parseRunSteps} from "../../../../shared/execution";
import {isVideoOutput} from "../../../../scripts/lib/video-output.mjs";
import {parseRunBatches,parseRunOutputs,type RunBatch,type RunRow} from "./run";

const compact=(value:string,max=130)=>Array.from(value).slice(0,max).join("");
function packOf(row:RunRow){try{return JSON.parse(row.taskPackJson)||{};}catch{return {};}}
export function frozenDiffusion(row:RunRow):DiffusionState|null{
  return diffusionState.safeParse(packOf(row).diffusion).data??null;
}
type Ring=typeof rings[number];
type Observed=z.infer<typeof import("../../../../shared/creative-chain").chainRingReport>["observed"];
const observation=(state:Observed["state"],values:string[],note:string):Observed=>({
  state,count:new Set(values).size,evidence:[...new Set(values)].slice(0,10).map(v=>compact(v,160)),note,
});
type Expansion=ChainReport["rings"][number]["expansions"][number];

function diffusionExpansions(d:DiffusionState|null):Expansion[]{
  if(!d)return [];
  return Object.entries(d.fields).flatMap(([key,cell])=>{
    if(cell.status!=="filled"||!cell.value)return [];
    const match=d.keyword_checks.find(c=>cell.keywords.some(k=>k.normalize("NFKC").toLowerCase()===c.term.normalize("NFKC").toLowerCase())&&c.total>0);
    // 选了结构化 ref（语义树风格单元）与只填文本分开记：basis=ref 是明确选择，绿标依据是选择本身。
    const ref=key==="style"&&typeof cell.ref==="string"&&cell.ref?cell.ref:undefined;
    return [{item:compact(diffusionLabels[key as keyof typeof diffusionLabels]+"："+cell.value,280),
      basis:ref?"ref":match?"keyword":"invented",dimension:key as keyof typeof diffusionLabels,
      ...(ref&&{source:{kind:"unit" as const,ref}}),
      support:ref||match?"green":"yellow",
      reason:ref?"已选语义树风格 ref "+ref+"（结构化选择，非关键词猜测）；不证明画面已按此风格做出":match?"本地词曾真实命中 "+match.total+" 项；不证明表达正确或已采用":"AI 自主判断；未登记可核查的目录命中",
      at:d.updated_at} as Expansion];
  });
}

// A document-only follow-up does not replace the last video. Never carry a
// decode receipt from an earlier cut over to a new video batch.
function videoStatus(batch:RunBatch){
  const check=batch.checks?.find(c=>c.check==="FFmpeg 完整解码");
  if(check?.result==="fail")return "broken";
  if(check?.result==="pass"&&check.evidence&&batch.outputs.some(o=>o.ref===check.evidence))return "done";
  return "active";
}

export function buildChainReport(row:RunRow,record:ChainRecord=readChain(row.chainJson),blocking=0):ChainReport{
  const pack=packOf(row),diffusion=frozenDiffusion(row);
  const steps=parseRunSteps(row.stepsJson),leaves=steps.filter(s=>!steps.some(child=>child.parent_key===s.key));
  const batches=parseRunBatches(row.batchesJson),latest=batches.at(-1);
  const probes=steps.flatMap(s=>(s.technical_probes??[]).map(p=>({key:s.key,p})));
  const videoBatches=batches.filter(b=>b.outputs.some(o=>isVideoOutput(o.ref)));
  const currentVideo=videoBatches.at(-1);
  const videoLabels={active:"待核验",done:"完整解码通过",broken:"解码未通过"};
  const adopted=leaves.flatMap(s=>[
    ...(s.usage??[]).map(u=>u.kind+":"+u.slug+"（实际使用回报）"),
    ...(s.resource_push??[]).filter(p=>p.state==="used"||p.state==="reference").map(p=>p.ref+"（"+p.state+"）"),
  ]);
  const planned=leaves.flatMap(s=>s.capability_plan?.choices??[]);
  const plannedSlugs=new Set(planned.map(c=>c.slug));
  const choices=[
    ...planned.map(c=>c.slug+"/"+c.route+"（选用，非运行）"),
    ...leaves.flatMap(s=>s.capability_choices??[]).filter(slug=>!plannedSlugs.has(slug)).map(slug=>slug+"（手动选用，非运行）"),
  ];
  const requiredGaps=leaves.flatMap(s=>(s.capability_match?.results??[]).filter(r=>r.need.priority==="required"&&!!r.gap&&r.gap!=="needs-input").filter(r=>!s.technical_plan?.decisions.some(d=>d.need===r.need.key&&d.route==="self-built")).map(r=>s.key+"/"+r.need.key+" "+r.gap));
  const plannedScenes=Array.isArray(pack.scenes)?pack.scenes.flatMap((s:{id?:string;title?:string;guides?:{title?:string}[]})=>{
    if(!s?.id)return [];
    const guides=Array.isArray(s.guides)?s.guides.map(g=>g?.title).filter(Boolean):[];
    return [s.id+" "+(s.title??"")+(guides.length?" · 场景参考："+guides.join("、"):"")];
  }):[];
  const done=row.status==="done",running=row.status==="claimed"||row.status==="running";
  const observations:Record<Ring,Observed>={
    direction:observation(pack.project?.goal?"done":"pending",pack.project?.goal?[String(pack.project.goal)]:[],"原始目标，未用 AI 生成内容替换用户输入"),
    requirements:observation(diffusion?diffusionStatus(diffusion)==="ready"?"done":"active":"pending",
      diffusion?Object.entries(diffusion.fields).filter(([,f])=>f.status==="filled").map(([k,f])=>diffusionLabels[k as keyof typeof diffusionLabels]+"："+f.value):[],
      diffusion?"冻结的需求扩散六格；未填项合法":"本单未启用扩散架子，不意味着没有思考"),
    assignment:observation(leaves.length?"done":"pending",
      leaves.map(s=>s.key+" "+s.title),"现有叶目标；拆分数量不是创造力"),
    resources:observation(requiredGaps.length?"broken":adopted.length?"done":choices.length?"active":"pending",
      [...adopted,...choices],"已选路线和实际回报分开；契约缺口不等于无法自建"),
    scene:observation(plannedScenes.length?"done":pack.scene_skip_reason?"skipped":"pending",plannedScenes,
      pack.scene_skip_reason?"显式跳过："+compact(String(pack.scene_skip_reason)):"冻结场景，不推断未登记的场景"),
    probe:observation(probes.some(({p},i)=>!probes.slice(i+1).some(next=>next.key===probes[i]!.key)&&p.review?.result==="fail")?"broken":
      probes.length?"done":steps.some(s=>s.technical_plan?.probe)?"active":"pending",
      probes.map(({key,p})=>key+" "+p.ref+(p.review?" · "+p.review.result:"")+(p.reference_evidence?.length?" · 参考实测报告":"")),
      "已有试拍凭据，未计划试拍不算失败"),
    render:observation(currentVideo?videoStatus(currentVideo):running?"active":"pending",
      videoBatches.reverse().map(b=>b.id+" · "+videoLabels[videoStatus(b)]+" · "+b.outputs.filter(o=>isVideoOutput(o.ref)).map(o=>o.ref).join("、")),
      currentVideo?"以最新视频批次 "+currentVideo.id+" 为准，补充文档不改变视频核验结果。":"尚无视频批次。"),
    review:observation(blocking||latest?.checks?.some(c=>c.result==="fail")?"broken":latest?.reviewed_at?"done":latest?"active":"pending",
      latest?[...(latest.checks??[]).map(c=>c.check+"："+c.result),...(latest.reviewed_at?["用户验收："+latest.id]:[])]:[],
      "采用真实批次检查、阻断批注及用户验收；视觉量尺建议不作为失败"),
    delivery:observation(done?"done":row.status==="failed"?"broken":batches.length?"active":"pending",
      parseRunOutputs(row.outputsJson).map(o=>o.ref),"以实际结单状态为准，不把试拍当成成片"),
  };
  // An explicit skipped stage or AI declaration is visible beside, not
  // substituted for, the facts from the underlying workbench.
  const fromDiffusion=diffusionExpansions(diffusion);
  const keyOf=(s:string)=>s.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
  const result=rings.map(r=>{
    const saved=record.rings[r],facts=observations[r];
    const expansions=[...new Map([...(r==="requirements"?fromDiffusion:[]),...(saved?.expansions??[])].map(x=>[keyOf(x.item),x])).values()].slice(0,48);
    const supported=expansions.filter(x=>x.support==="green").length;
    const state=facts.state==="broken"?"broken":facts.state==="done"?"done":saved?.state==="skipped"&&facts.count===0?"skipped":
      facts.state==="active"?"active":saved?.state==="active"?"active":facts.state;
    return {ring:r,label:ringLabels[r],state,observed:facts,declared_state:saved?.state,expansion_count:expansions.length,
      supported_count:supported,support_rate:expansions.length?supported/expansions.length:null,expansions,input:saved?.input,state_note:saved?.state_note};
  });
  const tracked=result.filter(r=>r.state!=="skipped"&&(record.rings[r.ring]!==undefined||r.ring==="requirements"&&diffusion));
  const least=tracked.sort((a,b)=>a.expansion_count-b.expansion_count)[0]?.ring??null;
  const yellow=result.reduce((sum,r)=>sum+r.expansion_count-r.supported_count,0);
  const completed=result.filter(r=>r.state==="done").length;
  const gaps:ChainReport["gaps"]=[];
  for(const gap of requiredGaps.slice(0,6))gaps.push({ring:"resources",note:"能力契约缺口："+compact(gap)});
  if(diffusion?.keyword_checks.some(c=>c.total===0&&!c.unavailable))gaps.push({ring:"resources",note:"有实查零命中词；用 inspectResourceKeywords 可查看真实近词，原词仍可保留探索"});
  if(!pack.project?.film_type&&diffusion)gaps.push({ring:"requirements",note:"未设置片型；仍可按目标检索，不需要强选分类"});
  if(blocking)gaps.push({ring:"review",note:"实际未解决的阻断批注："+blocking});
  if(observations.probe.state==="broken")gaps.push({ring:"probe",note:"有实际试拍未通过；查看当前路线回执"});
  return chainReportSchema.parse({run_id:row.id,project_id:row.projectId,revision:record.revision,enabled:!!diffusion||!!row.chainJson,
    summary:"已观察 "+completed+"/9 环完成 · "+(least?"记录最少："+ringLabels[least]+" · ":"")+"未登记来源／原创 "+yellow+" 项（不是负面评分）",
    rings:result,least_recorded_ring:least,completed_rings:completed,yellow_count:yellow,gaps,
    diffusion:diffusion?{snapshot:diffusion,status:"locked"}:null});
}

export function makeChainSummary(row:RunRow) {
  if(!row.chainJson&&!row.taskPackJson.includes('"diffusion":'))return undefined;
  if(!row.chainJson&&!frozenDiffusion(row))return undefined;
  const report=buildChainReport(row);
  return {summary:report.summary,read_more:{action:"getChainReport" as const,args:{run_id:row.id}}};
}
