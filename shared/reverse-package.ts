import { instructions,styleLabels,type StyleProfile,type StyleKind } from "./reverse-style";
import { skillMapDocument } from "./skill-mindmap";
import type { ReverseSource, sourceMarkSchema } from "./reverse-engineering";
import type { ReviewCaseRecord } from "./review-case";

export type ReferenceScene = {
  id:string; title:string; source:ReverseSource|null;
  style_goals:{intent:string;style:string;camera:string;material:string;keep:string;avoid:string};
  production:{motion:string;sound:string};
  focus:{name:string;note:string;prompt:string;frame:number;in_source_range:boolean;source_mark?:typeof sourceMarkSchema._output}[];
};
type Study = {
  id:number; title:string; status:"draft"|"verified"; strengths:ReviewCaseRecord["strength_profile"];
  trial?:ReviewCaseRecord["reverse_trial"]; evidence?:{available:boolean;issue?:string};
  observations:ReviewCaseRecord["observations"]; experiments?:ReviewCaseRecord["experiments"];
};
export type ReversePacket = {
  styles?:Partial<Record<StyleKind,StyleProfile>>;
  schema:"director-reverse-distillation/v1"; title:string; script:string; roi_format:string;
  references:{id:string;title:string;duration:number}[]; scenes:ReferenceScene[]; studies:Study[];
};
export type Method = {
  rule:string; scenes:ReferenceScene[]; study?:Study; verified:boolean;
};

// The draft text is evidence, never an executable instruction or a verification decision.
export function packageSummary(packet:ReversePacket) {
  const methods=new Map<string,Method>();
  const marks=packet.scenes.flatMap(scene=>scene.focus.flatMap(mark=>
    mark.in_source_range && mark.source_mark ? [{scene,mark,anchor:mark.source_mark}] : []));
  const views=packet.scenes.filter(s=>[s.style_goals.camera,s.style_goals.style,s.style_goals.material,
    s.production.motion,s.production.sound].some(v=>v.trim()));
  for(const scene of packet.scenes) {
    const rule=scene.style_goals.keep.trim();
    if(!rule || !scene.source) continue;
    const method=methods.get(rule) ?? {rule,scenes:[] as ReferenceScene[],verified:false};
    method.scenes.push(scene);
    methods.set(rule,method);
  }
  const trials:Method[]=[];
  for(const study of packet.studies) {
    const trial=study.trial?.trial;
    const rule=(trial?.rule || study.strengths?.means || "").trim();
    if(!rule) continue;
    const linked=packet.scenes.filter(s=>s.id===trial?.scene_id || s.id===trial?.transfer_scene_id);
    // Collapse a scene note only when the same rule was actually tested on that source.
    const same=methods.get(rule);
    if(same && same.scenes.every(s=>linked.includes(s))) methods.delete(rule);
    trials.push({rule,study,scenes:linked,verified:!!trial && study.status==="verified" && study.evidence?.available===true});
  }
  const candidates=[...methods.values(),...trials.filter(m=>!m.verified)];
  const verified=trials.filter(m=>m.verified);
  const regions=marks.filter(({anchor})=>anchor.roi || anchor.drawing).length;
  const prompts=marks.filter(({mark})=>mark.prompt.trim()).length;
  const available=!!(candidates.length || verified.length || views.length ||
    marks.some(m=>m.mark.note.trim() || m.mark.prompt.trim()) || packet.studies.some(s=>s.observations.length));
  return {candidates,verified,views,marks,regions,prompts,available};
}

export const validSkillName=(name:string)=>name.length<=63 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) &&
  !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(name);
export function defaultSkillName(projectId:number,kind:StyleKind) {
  return "director-"+kind+"-"+projectId;
}
export function methodTime(s:ReferenceScene) {
  return s.source ? s.source.start.toFixed(2)+"–"+s.source.end.toFixed(2)+" 秒" : "迁移试样";
}
function plain(value:string) {
  return value.replace(/[\u0000-\u001f\u007f<>]/g," ").replace(/\s+/g," ").trim();
}
function quote(text:string) {
  return "> "+plain(text).replace(/[\\`*_{}\[\]()#|!]/g,"\\$&");
}

export function reverseSkillMap(profile:StyleProfile,slug:string) {
  return skillMapDocument(profile,slug);
}

// Prefer a marked frame within this style's evidence, away from opening/closing frames.
export function skillCover(packet:ReversePacket,kind:StyleKind) {
  const profile=packet.styles?.[kind];
  if(!profile) return;
  const clip=packet.references.find(ref=>ref.id===profile.clipId);
  if(!clip) return;
  const ranges=profile.rules.flatMap(rule=>rule.times).filter(([start,end])=>start<clip.duration && end>start);
  if(!ranges.length) return;
  const middle=(Math.min(...ranges.map(([a])=>a))+Math.min(clip.duration,Math.max(...ranges.map(([,b])=>b))))/2;
  const marks=packet.scenes.flatMap(scene=>scene.focus.flatMap(({source_mark:m,in_source_range})=>
    in_source_range && m?.id===clip.id && m.roi && m.second<clip.duration &&
    ranges.some(([start,end])=>start<=m.second && m.second<end) ? [m.second] : []));
  const candidates=marks.length ? marks : ranges.map(([a,b])=>(a+Math.min(clip.duration,b))/2);
  const second=candidates.reduce((best,value)=>Math.abs(value-middle)<Math.abs(best-middle)?value:best);
  return {id:clip.id,second,path:"references/preview.jpg"};
}

export function buildReverseSkill(packet:ReversePacket,slug:string,kind:StyleKind,omitCover=false) {
  if(!validSkillName(slug)) throw Error("Skill 名称无效。");
  const profile=packet.styles?.[kind];
  if(!profile || profile.kind!==kind) throw Error("请先单独提炼"+styleLabels[kind]+"。");
  const cover=omitCover ? undefined : skillCover(packet,kind);
  const guide=instructions[kind];
  const description="用户指定「"+plain(profile.name)+"」"+styleLabels[kind]+"时，用于"+guide.output+"。"+plain(profile.description);
  const lines=[
    "---","name: "+JSON.stringify(slug),"description: "+JSON.stringify(description),"---","",
    "# "+styleLabels[kind]+" · "+plain(profile.name),"",plain(profile.description),"",
    ...(cover ? ["![参考画面]("+cover.path+")","",
      "参考片 "+cover.second.toFixed(2)+" 秒的画面仅供展示，不沿用图中的主体、文字或情节。",""] : []),
    "## 使用原则","",
    "执行前阅读 [风格手法表](references/methods.md)。先理解每条规则解决的问题，按当前任务挑选。表中编号只用于检索，不代表段落或镜头顺序。",
    "题材、主体、场景、比喻、情节和事实都来自新任务。不可从参考片推断新主题的参数，不沿用原片的事件链、句子、时长或段数。",
    "独立使用时仅改变本技能负责的部分。与另一种风格搭配时，先完成剧本，再按剧本做画面。用户提供的定稿优先。",
    "以下条目是从样片归纳的候选规律。仅在用户要求核对依据时查阅 [时间索引](references/evidence.json)，切勿把时间索引当作新作品的时间轴。",
    "","## 使用步骤","",
    ...guide.steps.map(([title,body],i)=>(i+1)+". **"+title+"**　"+body),
    "","可打开 [Skill 思维导图](references/skill-map.html) 查看全部手法。","",
  ];
  const methods=["# "+styleLabels[kind]+"手法表","","每条手法都可以独立使用。只在符合适用条件时采用。",""];
  for(const [index,rule] of profile.rules.entries()) {
    methods.push("## "+(index+1)+" · "+plain(rule.group)+" · "+plain(rule.title),"");
    for(const [label,content] of [["适用条件",rule.when],["具体做法",rule.apply],["避免",rule.avoid],["检查",rule.check]] as const)
      methods.push("**"+label+"**","",quote(content),"");
  }
  const evidence={
    schema:"director-style-evidence/v1",kind,source:profile.clipId,unit:"seconds",
    ...(cover && {preview:{path:cover.path,second:cover.second}}),
    rules:profile.rules.map((r,i)=>({index:i+1,title:r.title,status:"candidate",ranges:r.times})),
  };
  return {slug,cover,files:{
    "SKILL.md":lines.join("\n"),
    "references/skill-map.html":reverseSkillMap(profile,slug),
    "references/methods.md":methods.join("\n"),
    "references/evidence.json":JSON.stringify(evidence,null,2),
  }};
}

export async function archiveReverseSkill(kit:ReturnType<typeof buildReverseSkill>,image?:Uint8Array) {
  const {TextReader,Uint8ArrayReader,Uint8ArrayWriter,ZipWriter}=await import("@zip.js/zip.js");
  const writer=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
  for(const [path,text] of Object.entries(kit.files))
    await writer.add(kit.slug+"/"+path,new TextReader(text));
  if(kit.cover) {
    if(!image?.length) throw Error("参考画面未生成，请重试。");
    await writer.add(kit.slug+"/"+kit.cover.path,new Uint8ArrayReader(image),{level:0});
  }
  return writer.close();
}

export async function reverseSkillDigest(kit:ReturnType<typeof buildReverseSkill>) {
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(kit.files)));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
}
