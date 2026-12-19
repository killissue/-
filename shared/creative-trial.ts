import {z} from "zod";
import {modelProfile,scope} from "./review-learning";

export const factor=z.enum(["reference","review","explore"]);
export type Factor=z.infer<typeof factor>;
export const factorLabel={version:"仅比较版本",reference:"项目参考",review:"单项查漏",explore:"局部想象"};
export const preference=z.enum(["base","variant","tie","neither"]);
export type Preference=z.infer<typeof preference>;
export const preferenceLabel={base:"原方案更好",variant:"干预版更好",tie:"平局",neither:"都不用"};
const hash=z.string().regex(/^[0-9a-f]{64}$/);
const number=z.number().int().positive();
const clip=z.strictObject({ref:z.string().min(1).max(1024),batch:z.string().min(1).max(100)});
export const videoPair=z.strictObject({run_id:number,base:clip,variant:clip,start:z.number().int().nonnegative(),end:number,fps:number});
export const trialSetup=z.strictObject({factor,side:z.enum(["base","variant"])});
export const judgement=z.strictObject({
  factor:factor.or(z.literal("version")),preference,reason:z.string().trim().max(300),
  criterion:z.enum(["intent","quality","originality","stability"]),
});
export const criterionLabel={intent:"意图传达",quality:"整体表现",originality:"原创性",stability:"细节稳定性"};
export const trialRow=judgement.extend({
  id:hash,project:number,model:modelProfile,topic:scope,role:z.enum(["idea","director","art","motion","sound","review","video"]),
  at:z.iso.datetime(),source:z.enum(["draft","manual","video"]),
  node:z.string().max(46),base_hash:hash,variant_hash:hash,context_hash:hash,clip:videoPair.optional(),
  base_ms:z.number().int().nonnegative().optional(),variant_ms:z.number().int().nonnegative().optional(),
});
export type TrialRow=z.infer<typeof trialRow>;
export const trend=z.strictObject({factor,base:z.number(),variant:z.number(),tie:z.number(),neither:z.number(),
  signal:z.enum(["more","less","unknown"])});
export type Trend=z.infer<typeof trend>;

// Each project gets at most one vote per factor. Nothing here turns a tie into a win.
export function trends(rows:TrialRow[],model:string,topic:TrialRow["topic"],role:TrialRow["role"],criterion:TrialRow["criterion"]="quality"):Trend[]{
  return factor.options.map(f=>{
    const last=new Map<number,TrialRow>();
    for(const r of rows){
      if(r.source!=="draft"||r.factor!==f||r.model!==model||r.role!==role||r.topic!==topic||r.criterion!==criterion)continue;
      if((last.get(r.project)?.at??"")<r.at)last.set(r.project,r);
    }
    const counts={base:0,variant:0,tie:0,neither:0};
    for(const r of last.values())counts[r.preference]++;
    const n=last.size;
    // Conservative opt-in hint. A profile name is not proof that a specific provider was used.
    const enough=!!model&&n>=3;
    const signal=enough&&counts.variant/n>=.75?"more":enough&&counts.base/n>=.75?"less":"unknown";
    return {factor:f,...counts,signal};
  });
}
