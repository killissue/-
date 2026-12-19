import { creativeIntent, creativeRequirements } from "../../../../shared/project-imagination";
import { and, eq } from "drizzle-orm";
import type { Ctx } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { findShotJudgmentGaps, shotJudgmentReview, type ShotJudgmentReview } from "../../../../shared/shot-judgment";
import { asRecord } from "./parse";
import { sceneRenderContract } from "./render-relations";
import { sha256Hex } from "./hash";

export async function readShotJudgment(ctx: Ctx, runId: number, sceneId: string) {
  return ctx.db<typeof schema>().select().from(schema.shotJudgmentReviews).where(and(
    eq(schema.shotJudgmentReviews.runId, runId),eq(schema.shotJudgmentReviews.sceneId, sceneId),
  )).get();
}
export function parseShotJudgment(raw: string) {
  return shotJudgmentReview.parse(JSON.parse(raw));
}
export function frozenJudgmentInputs(raw: string, sceneId: string) {
  const pack=asRecord(JSON.parse(raw));
  const shot=(Array.isArray(pack?.scenes) ? pack.scenes : []).map(asRecord).find(s=>s?.id===sceneId);
  if (!shot || pack?.purpose==="sketch") throw Error("只能查漏制作单中的冻结分镜");
  const constraints=asRecord(shot.constraints);
  const sources: ShotJudgmentReview["sources"]=[];
  for(const kind of ["keep","avoid"] as const) {
    const values=constraints?.[kind];
    if(Array.isArray(values)) values.forEach((value,i)=>{
      if(typeof value==="string"&&value.trim()) sources.push({id:`require:${kind}:${i}`,kind,description:value.trim().slice(0,1500)});
    });
  }
  const entries=asRecord(pack?.render_relations);
  const contract=Object.hasOwn(entries??{},sceneId) ? sceneRenderContract.parse(entries?.[sceneId]) : undefined;
  contract?.relations.forEach((entry,i)=>sources.push({id:`graph:${i}`,kind:"graph",
    description:"编导关系 "+entry.id+" · "+JSON.stringify(entry).slice(0,1300)}));
  const creative=creativeIntent.safeParse(pack?.creative_intent).data;
  const requirements=creativeRequirements.safeParse(pack?.creative_requirements).data;
  const direction=creative ? [creative.intent,creative.constraints] : requirements ? [requirements.constraints] : [];
  return {direction,sources,stamp:sha256Hex(raw),intent:String(shot.why??""),motion:String(shot.motion??"")};
}
export function reviseShotJudgment(
  saved: ShotJudgmentReview,
  proposal: ShotJudgmentReview["original"],
  replies: NonNullable<ShotJudgmentReview["revision"]>["dispositions"],
  at: string,
) {
  const remaining=findShotJudgmentGaps(proposal,saved.sources);
  const keys = new Set(replies.map(x=>x.id));
  const missing = new Set(remaining.map(x=>x.id));
  if(keys.size!==replies.length || replies.some(reply=>!saved.findings.some(gap=>gap.id===reply.id)))
    throw Error("查漏回复只能引用本次原始提示，且不可重复");
  if(replies.some(reply=>reply.decision==="incorporate"&&missing.has(reply.id)))
    throw Error("标为已补的提示仍缺对应内容");
  return shotJudgmentReview.parse({...saved,revision:{proposal,remaining,dispositions:replies,at}});
}
