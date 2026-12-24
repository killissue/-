import { and, desc, eq } from "drizzle-orm";
import type { Ctx } from "../../../../runtime/actions";
import { parseRunSteps, type RunStep } from "../../../../shared/execution";
import * as schema from "../../schema";
import { favoriteFirst } from "../../../../shared/library-ranking.mjs";
import { loadStyleNodes } from "./style-tree";
import { readFavoriteIds } from "../library-favorites";
import { designResourceRecords } from "../design-library";
import { splitIntent,terms as visualTerms } from "./visual-intent";
import { parseRunBatches } from "./run";
import { parseStringArray } from "./parse";

type Item = NonNullable<RunStep["resource_push"]>[number];
const stages = [
  /音频|音效|配音|旁白|音乐|audio|sound|tts/,
  /剪辑|渲染|导出|编码|ffmpeg|render/,
  /文案|稿件|改写|script|draft/,
  /视觉|分镜|动画|动效|画面|设计|美术|visual|motion|art|canvas/,
  /审查|审片|验收|质检|review|qc/
];
function terms(text:string) {
  const result = new Set<string>();
  for (const word of text.toLowerCase().match(/[a-z0-9]{2,}|[\u4e00-\u9fff]{2,}/g) ?? []) {
    if (/^[a-z0-9]/.test(word)) result.add(word);
    else for (let i=1;i<word.length;i++) result.add(word.slice(i-1,i+1));
  }
  for (const term of ["动画","动效","设计","视觉","画面","渲染","展示","视频","制作","效果","成片","工具","本地","镜头","风格","code","animation"]) result.delete(term);
  if (text.includes("雪")) result.add("雪");
  return result;
}

// Learn only from the latest accepted delivery of a finished run in this project.
export function acceptedWeights(history:{stepsJson:string;batchesJson:string}[]) {
  const weights = new Map<string,number>();
  for (const row of history) {
    if (!parseRunBatches(row.batchesJson).at(-1)?.reviewed_at) continue;
    const used = new Set<string>();
    for (const step of parseRunSteps(row.stepsJson)) {
      if (step.status !== "completed") continue;
      for (const item of step.resource_push ?? []) if (item.state === "used") used.add(item.ref);
    }
    for (const ref of used) weights.set(ref,Math.min(2,(weights.get(ref) ?? 0)+1));
  }
  return weights;
}

export function recommend(ctx:Ctx, projectId:number, raw:string, step?:RunStep):Item[] {
  try {
    const pack = JSON.parse(raw);
    const task = [step?.title,step?.tool].join(" ").toLowerCase();
    const shot=step && (pack.scenes??[]).find((s:{id:string})=>s.id===(step.capability_plan?.scene_id??step.key));
    const goal = [pack.project?.name,pack.project?.goal,pack.title,shot?.why,shot?.motion].join(" ").replace(/(?:不需要|不使用|禁止|不要|无)(?:字幕|文字|旁白|音乐|音效|配音)/g,"").toLowerCase().slice(0,1500);
    const local = terms(task), general = terms(goal);
    const stage = stages.find(pattern=>pattern.test(task));
    const db = ctx.db<typeof schema>();
    const runs = schema.runs;
    const weights = acceptedWeights(db.select({stepsJson:runs.stepsJson,batchesJson:runs.batchesJson})
      .from(runs).where(and(eq(runs.projectId,projectId),eq(runs.status,"done")))
      .orderBy(desc(runs.id)).limit(12).all());
    const ranked:{item:Item;score:number}[] = [];
    function add(ref:string,title:string,keywords:string[],base=0,styleMatch="") {
      if (!title || ref.length>220) return;
      const text = [title,ref.split(":")[1],...keywords].join(" ").toLowerCase();
      const hits = [...terms(text)].filter(t=>local.has(t)||general.has(t));
      const direct = hits.filter(t=>local.has(t));
      const asset = ref.startsWith("resource:");
      const related = stage?.test(text) && !asset && stage !== stages[3];
      // A generic medium alone does not establish a thematic match.
      if (asset && !styleMatch && !hits.some(t=>!["配乐","音效","声音","音频","音乐","合成","剪辑","导出","编码","旁白","配音"].includes(t))) return;
      if (asset && stage && stage !== stages[3] && !direct.length) return;
      if(asset && !styleMatch && !direct.length && hits.length<2 && !weights.has(ref))return;
      if (stage && !related && !direct.length && !base && !(stage===stages[3] && hits.length && (asset || stages[3]?.test(text)))) return;
      const score = base + direct.length*5 + hits.length + (related?3:0);
      if (!score) return;
      const bonus = weights.get(ref) ?? 0;
      ranked.push({score:score+bonus,item:{ref,title:title.slice(0,120),state:"pending",
        reason:[styleMatch||hits.slice(0,4).join("、") || (base?"冻结经验":"阶段相关"),bonus?"已验收版本用过":""].filter(Boolean).join(" · ")}});
    }
    const ids = new Set((pack.capabilities ?? []).map((c:{id:string})=>c.id));
    const c = schema.capabilities;
    for (const row of db.select({slug:c.slug,name:c.name,triggers:c.triggersJson,kind:c.kind}).from(c).all()) {
      if (!ids.has(row.slug)) continue;
      add((row.kind==="skill"?"skill:":"capability:")+row.slug,row.name,[row.triggers]);
    }
    const saved=new Set(readFavoriteIds(ctx).resource_ids);
    if (!pack.resource_workflow) {
      const liveLessons=new Map(db.select({id:schema.lessons.id,rule:schema.lessons.rule,triggers:schema.lessons.triggersJson}).from(schema.lessons).all().map(l=>[l.id,l]));
      for (const lesson of pack.lessons ?? []) {
        // Frozen trigger matches are evidence of relevance, but a clearly
        // format-scoped experience must not be pushed into the opposite
        // single-format project. General lessons mentioning both survive.
        const tags=Array.isArray(lesson.matchedBy)?lesson.matchedBy.filter((x:unknown)=>typeof x==="string"):[];
        // Only consult the current record when its rule is identical to
        // the frozen one. This is advisory ranking, not a new pack field:
        // existing execution fingerprints remain unchanged.
        const current=liveLessons.get(lesson.id);
        const declared=current&&current.rule===lesson.rule?parseStringArray(current.triggers):tags;
        const formats=Array.isArray(pack.formats)?pack.formats:[];
        const onlyWide=formats.length===1&&formats[0]==="wide";
        const onlyVertical=formats.length===1&&formats[0]==="vertical";
        const taggedVertical=(declared.some((x:string)=>/^(竖屏|纵屏|vertical|portrait|9:16)$/i.test(x.trim()))&&/竖屏|纵屏|vertical|portrait|9:16/i.test(lesson.rule))||
          /竖屏专用|仅适用于竖屏/.test(lesson.rule);
        const taggedWide=(declared.some((x:string)=>/^(横屏|宽屏|wide|landscape|16:9)$/i.test(x.trim()))&&/横屏|宽屏|wide|landscape|16:9/i.test(lesson.rule))||
          /横屏专用|仅适用于横屏/.test(lesson.rule);
        if((onlyWide&&taggedVertical&&!taggedWide)||(onlyVertical&&taggedWide&&!taggedVertical))continue;
        add("lesson:"+lesson.id,lesson.rule,tags,1);
      }
      try {
        const styleRef=shot?.style_ref||pack.selected_style?.ref||pack.diffusion?.fields?.style?.ref;
        const style=styleRef&&(!stage||stage===stages[3])
          ?loadStyleNodes(ctx).find(node=>node.ref===styleRef):undefined;
        const linked=new Set(style?.semantic.resource_ids??[]);
        const styleReason=style?"当前已选风格："+style.name+"（"+style.ref+"）关联参考":"";
        const visual=splitIntent([goal,task,shot?.style,shot?.camera,shot?.material].join(" "));
        const spatial=visual.positive;
        const positive=new Set(visualTerms(spatial).flatMap(axis=>axis.values));
        const excluded=new Set(visualTerms(visual.negative).flatMap(axis=>axis.values).filter(term=>!positive.has(term)));
        const wantsModel=/三维|3d|glb|建模|立体场景/i.test(spatial);
        for (const asset of designResourceRecords(ctx.paths.library,{projectId})) {
          const classMatch=linked.has(asset.id);
          if(typeof asset["title"]!=="string")continue;
          if(classMatch&&excluded.size&&visualTerms([asset["title"],asset["summary"],...(Array.isArray(asset["keywords"])?asset["keywords"]:[])].join(" ")).some(axis=>axis.values.some(term=>excluded.has(term))))continue;
          if(asset["kind"]==="model"&&(!wantsModel||stage&&stage!==stages[3]))continue;
          const keywords=asset["kind"]==="model"&&Array.isArray(asset["keywords"])?asset["keywords"].filter((x):x is string=>typeof x==="string"):[];
          add("resource:"+asset.id,asset["title"],keywords,classMatch?3:0,classMatch?styleReason:"");
        }
      } catch { /* The optional catalog can be absent or under repair. */ }
    }
    const sorted=ranked.sort((a,b)=>b.score-a.score || a.item.ref.localeCompare(b.item.ref));
    // Only reorder matched visual material; never displace a capability or lesson slot.
    const assets=favoriteFirst(sorted.filter(row=>row.item.ref.startsWith("resource:")),row=>saved.has(row.item.ref.slice(9)));
    let index=0;
    return sorted.slice(0,3).map(row=>{
      if(!row.item.ref.startsWith("resource:"))return row.item;
      const item=assets[index++]!.item;
      return saved.has(item.ref.slice(9))?{...item,reason:item.reason+" · 收藏优先"}:item;
    });
  } catch { return []; }
}

export function recordFeedback(step:RunStep, feedback:{ref:string;state:"used"|"reference"|"skipped"}[] = []) {
  for (const item of step.resource_push ?? []) {
    const decision = feedback.find(f=>f.ref===item.ref);
    const capability = /^(skill|capability):/.test(item.ref);
    if (step.usage?.some(u=>u.kind+":"+u.slug===item.ref)) item.state="used";
    else if (decision && (!capability || decision.state!=="used")) item.state=decision.state;
    else if (step.status==="completed" && item.state==="pending") item.state="unreported";
  }
}
