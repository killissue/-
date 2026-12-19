import { and,desc,eq } from "drizzle-orm";
import type { Ctx } from "../../../../runtime/actions";
import { dimensions,identifiers,trainingRow,type Detector,type Sample } from "../../../../shared/review-learning";
import type { Handoff } from "../../../../shared/collaboration";
import * as schema from "../../schema";

type Role=Sample["role"];
type Rule={axis:keyof typeof dimensions; roles:Role[]; signal:RegExp; trigger:RegExp; question:string};
const impact=/落锤|锤击|锻[造打铁]|砸|撞击|碰撞|受力|变形|压痕|铁砧|捶打|击打|hammer|impact|forg(e|ing)/i;
const heat=/炽热|烧红|热铁|赤铁|高温|炉火|熔[融岩]|发光|火焰|glow|red.hot/i;
const voice=/旁白|播报|对白|讲解|配音|口播|人声|voice/i;
const movement=/运动|动作|移动|切镜|转场|动画|连续|走路|掉落|落地|跳跃|跑步|motion/i;
const writing=/撰写|文案|脚本|段落|解说词|写稿|文稿/;
const rules:Record<Detector,Rule>={
  direction:{axis:"intent",roles:["director","review"],signal:/跑题|偏[离移题]|方向不对|原始需求|原意|主旨|违背|与.{0,48}不符|忘了需求|偏离初衷/,
    trigger:/./,question:"对照原始需求和明确约束，观众最后记住的是否还是用户要表达的事？"},
  surroundings:{axis:"attention",roles:["art","motion","director"],signal:/背景|周围|环境|配角|遗漏细节|细节缺失|次要|漏画|漏掉|没画/,
    trigger:/背景|环境|场景|空间|布景|街道|房间/,question:"主体发生变化时，周围物体或背景有没有遗漏与它相关的细节？"},
  impact:{axis:"physics",roles:["motion","art"],signal:/受力|穿[模透]|重量|碰撞|形变|变形|落点|反作用|惯性|回弹|物理/,
    trigger:impact,question:"接触瞬间的受力位置、相对运动和局部形变是否吻合？未受力处有没有一起变形？"},
  residue:{axis:"cause",roles:["motion","art"],signal:/压痕|凹痕|留痕|痕迹|卸力|抬锤|永久形变|恢复原状/,
    trigger:/锻打|锻铁|铁砧|压痕|凹痕|塑性|forge/i,question:"如果要表现永久形变，对比接触前和卸力后，落点是否留下了相应的痕迹？"},
  continuity:{axis:"continuity",roles:["motion","director","art"],signal:/前后|连贯|连续|突[跳变]|闪烁|跳帧|跳切|瞬移|断[裂层]|时序|上一[帧镜]|消失/,
    trigger:movement,question:"逐段对照变化前后，位置、外观或叙事状态有没有缺少过渡或突然复原？"},
  materials:{axis:"visual",roles:["art"],signal:/质感|材质|纹理|光影|阴影|塑料感|层次|明暗|反射/,
    trigger:/质感|材质|金属|铁砧|热铁|铁料|铁坯|玻璃|木箱|木纹|木材|光影|纹理|布料|三维|3d/i,question:"从明暗、纹理和反射能否辨认材质？主体与周围是否共享一致的光照关系？"},
  heat:{axis:"visual",roles:["art"],signal:/热光|红光|发光|照亮|映[照红]|热辐射|反光|高温|烧红|溢光/,
    trigger:heat,question:"高亮或高温主体对附近表面的明暗、色彩影响，是否随遮挡和距离变化？"},
  causality:{axis:"cause",roles:["director","motion","sound"],signal:/因果|没[有做]*反应|缺少反馈|没有结果|没有反馈|尘土|扬尘|灰尘|扬起|冲击反馈/,
    trigger:/落地|掉落|灰尘|爆炸|水花|尘土|碰撞|冲击|因果|原理/,question:"关键事件发生后，受影响的对象有没有可观察的响应？结果是否早于原因出现？"},
  sync:{axis:"sync",roles:["sound","motion","director"],signal:/音[频效画]|声音|旁白|配音|口型|字幕|不同步|声画|节拍|配乐/,
    trigger:/音[频效画]|声音|旁白|配音|口型|字幕|声画|节拍|配乐/,question:"关键动作、声音、字幕或讲解同时出现时，时点和表达的含义是否对应？"},
  focus:{axis:"balance",roles:["director","art","sound","motion"],signal:/喧宾夺主|抢[戏眼]|遮[挡住]|盖[住过]|重点|主次|主角|主体不清|看不清|分散注意|太抢/,
    trigger:/特效|火花|爆炸|重点|主次|配乐|前景|主体/,question:"次要细节、特效或声音是否遮住了观众最需要看清或听清的内容？"},
};

export function describe(id:Detector){
  return {id,dimension:dimensions[rules[id].axis],question:rules[id].question};
}
export function extract(text:string){
  return identifiers.filter(id=>rules[id].signal.test(text)).slice(0,3);
}
export function topic(text:string):Sample["topic"]{
  return impact.test(text)?"impact":heat.test(text)?"heat":voice.test(text)?"voice":
    writing.test(text)?"writing":movement.test(text)?"movement":"general";
}
// Scope is derived exclusively from the current worker's own inputs.
export function taskText(x:Handoff){
  return [x.goal,x.intent,x.constraints,x.instruction,...x.inputs.map(i=>i.text)].filter(Boolean).join("\n");
}
export function samples(ctx:Ctx,project:number|undefined,group?:Sample["topic"]){
  const t=schema.reviewLearning;
  return ctx.db<typeof schema>().select({json:t.sampleJson}).from(t)
    .where(and(project===undefined?undefined:eq(t.projectId,project),group?and(eq(t.pending,0),eq(t.topic,group)):undefined))
    .all().map(row=>trainingRow.parse(JSON.parse(row.json)));
}
export function rank(text:string,role:Role,model:string,history:Sample[],resolved:Map<Detector,Set<number>>){
  const group=topic(text);
  const results=identifiers.flatMap(id=>{
    const rule=rules[id];
    const learned=history.some(s=>s.topic===group&&s.detector===id&&(s.role===role||role==="review")&&s.outcome==="helped");
    if(role!=="review"&&!rule.roles.includes(role)&&!learned)return [];
    const direct=rule.trigger.test(text)||(id==="sync"&&role==="sound");
    // Never infer a specialized physical requirement from an unrelated scene.
    if(!direct&&["heat","impact","materials","sync"].includes(id))return [];
    if(!direct&&id==="residue"&&(group!=="impact"||!learned))return [];
    const relevant=history.filter(s=>s.detector===id&&s.outcome!=="pending"&&s.topic===group&&
      (s.role===role||role==="review"));
    const same=relevant.filter(s=>s.model===model&&(s.role===role||(role==="review"&&!!model)));
    const confirmed=new Set(relevant.filter(s=>s.outcome==="helped").map(s=>s.project)).size;
    const matched=new Set(same.filter(s=>s.outcome==="helped").map(s=>s.project)).size;
    const discounted=new Set(same.filter(s=>s.outcome!=="helped").map(s=>s.project)).size;
    const annotations=direct?resolved.get(id)?.size??0:0;
    if(!direct&&(!confirmed||group==="general"))return [];
    const initial=id==="direction"?4:direct?2:0;
    // Saturate the shared prior. Direct feedback affects only the evaluated role/profile.
    const score=initial+Math.min(2,confirmed)+Math.min(2,annotations)*0.5+
      Math.min(4,matched*2)-Math.min(8,discounted*3);
    if(score<=0)return [];
    return [{score,check:describe(id),stats:{id,confirmed,matched,discounted,annotations}}];
  }).sort((a,b)=>b.score-a.score);
  const selected:typeof results=[];
  for(const item of results){
    if(!selected.some(s=>s.check.dimension===item.check.dimension))selected.push(item);
    if(selected.length===3)break;
  }
  return {checks:selected.map(s=>s.check),stats:selected.map(s=>s.stats)};
}
export function suggestions(ctx:Ctx,text:string,role:Role,model=""){
  const a=schema.annotations;
  const notes=ctx.db<typeof schema>().select({project:a.projectId,body:a.text}).from(a)
    .where(and(eq(a.kind,"problem"),eq(a.origin,"live"),eq(a.status,"resolved"),eq(a.reqVersion,a.handledReqVersion)))
    .orderBy(desc(a.id)).limit(300).all();
  const evidence=new Map<Detector,Set<number>>();
  for(const note of notes)for(const id of extract(note.body)){
    if(!evidence.has(id))evidence.set(id,new Set());
    evidence.get(id)!.add(note.project);
  }
  return rank(text,role,model,samples(ctx,undefined,topic(text)),evidence);
}
