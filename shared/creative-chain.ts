import {z} from "zod";
import {filmTypeSchema} from "./film-types";

export const diffusionKeys=["audience","message","format","style","structure","audio"] as const;
export const diffusionLabels:Record<typeof diffusionKeys[number],string>={audience:"受众",message:"核心信息／卖点",format:"时长与规格",style:"画风与表达",structure:"场景结构",audio:"声音与字幕"};
export const diffusionKey=z.enum(diffusionKeys);
const text=z.string().trim().max(600);
const word=z.string().trim().min(1).max(80);
export const diffusionCell=z.strictObject({
  status:z.enum(["filled","pending","needs_you"]),
  value:text.default(""),
  keywords:z.array(word).max(6).default([]),
  confidence:z.enum(["low","medium","high"]).optional(),
  // 选中的语义风格单元 ref（如 styles/paper-collage）；下游 recommend/量尺/审查按 ref 联动，不只靠文本猜。
  ref:z.string().trim().max(160).optional(),
}).refine(x=>x.status!=="filled"||!!x.value,"filled 格必须提供具体内容");
export const wordCheck=z.object({term:word,total:z.number().int().nonnegative(),unavailable:z.boolean(),checked_at:z.iso.datetime()});
export const diffusionFields=z.partialRecord(diffusionKey,diffusionCell);
export const diffusionFieldPatch=z.partialRecord(diffusionKey,z.strictObject({status:z.enum(["filled","pending","needs_you"]).optional(),value:text.optional(),keywords:z.array(word).max(6).optional(),confidence:z.enum(["low","medium","high"]).optional(),ref:z.string().trim().max(160).optional()}));
export const diffusionState=z.strictObject({
  version:z.literal(1),revision:z.number().int().nonnegative(),goal:z.string().max(16000),
  fields:diffusionFields, constraints:z.array(text).max(12),open_questions:z.array(text).max(3),
  film_type:filmTypeSchema.optional(),keyword_checks:z.array(wordCheck).max(16),
  updated_at:z.iso.datetime(),
});
export type DiffusionState=z.infer<typeof diffusionState>;
export function diffusionStatus(d:DiffusionState|null):"draft"|"ready"{
  if(!d)return "draft";
  const values=Object.values(d.fields);
  return values.filter(f=>f.status==="filled").length>=4&&!values.some(f=>f.status==="needs_you")&&!d.open_questions.length?"ready":"draft";
}
export function readDiffusion(raw:string):DiffusionState|null {
  if(!raw)return null;
  return diffusionState.parse(JSON.parse(raw));
}
export const rings=["direction","requirements","assignment","resources","scene","probe","render","review","delivery"] as const;
export const chainRing=z.enum(rings);
export const ringLabels:Record<typeof rings[number],string>={direction:"方向",requirements:"需求",assignment:"分工",resources:"资源",scene:"场景",probe:"试演",render:"渲染",review:"审查",delivery:"交付"};
export const ringState=z.enum(["pending","active","done","skipped","broken"]);
const sourceRef=z.strictObject({kind:z.enum(["capability","lesson","resource","unit","film_type","project","run"]),
  ref:z.string().trim().min(1).max(200),system_id:z.string().max(100).optional(),term:word.optional()});
export const expansionInput=z.strictObject({item:z.string().trim().min(1).max(280),basis:z.enum(["recall","keyword","invented","ref"]),
  source:sourceRef.optional(),dimension:diffusionKey.optional()});
export const expansionRecord=expansionInput.extend({support:z.enum(["green","yellow"]),reason:z.string().max(220),at:z.iso.datetime()});
export const expansionRing=z.strictObject({input:text.optional(),expansions:z.array(expansionRecord).max(48),
  state:ringState.optional(),state_note:text.optional(),updated_at:z.iso.datetime()});
export const chainRecord=z.strictObject({version:z.literal(1),revision:z.number().int().nonnegative(),rings:z.partialRecord(chainRing,expansionRing)});
export type ChainRecord=z.infer<typeof chainRecord>;
export function readChain(raw:string):ChainRecord { return raw?chainRecord.parse(JSON.parse(raw)):{version:1,revision:0,rings:{}}; }

const observed=z.object({state:ringState, count:z.number().int().nonnegative(), evidence:z.array(z.string()).max(10), note:z.string()});
export const chainRingReport=z.object({ring:chainRing,label:z.string(),state:ringState,declared_state:ringState.optional(),
  observed, expansion_count:z.number().int().nonnegative(),supported_count:z.number().int().nonnegative(),
  support_rate:z.number().min(0).max(1).nullable(), expansions:z.array(expansionRecord).max(48),input:text.optional(),state_note:text.optional()});
export const chainReportSchema=z.object({run_id:z.number().int(),project_id:z.number().int(),revision:z.number().int(),enabled:z.boolean(),
  summary:z.string(),rings:z.array(chainRingReport).length(9),least_recorded_ring:chainRing.nullable(),
  completed_rings:z.number().int(),yellow_count:z.number().int(),gaps:z.array(z.object({ring:chainRing,note:z.string()})).max(20),
  diffusion:z.object({snapshot:diffusionState,status:z.literal("locked")}).nullable(),
  repeated_style:z.object({count:z.number().int(),project_ids:z.array(z.number().int()),note:z.string()}).optional(),
  zero_expansion_history:z.array(z.object({ring:chainRing,count:z.number().int(),project_ids:z.array(z.number().int()),note:z.string()})).max(9).optional()});
export type ChainReport=z.infer<typeof chainReportSchema>;
