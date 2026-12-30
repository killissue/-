import {z} from "zod";
import {filmTypeSchema, findFilmType} from "./film-types";
import {FILM_TYPE_STAGE_HINTS} from "./film-type-stage-hints.mjs";

export const stageNames = {script:"写稿",visual:"视觉规划",direction:"导演",production:"制作",reverse:"逆向",revision:"修订",review:"审片",delivery:"交付"};
export type SemanticStage = keyof typeof stageNames;
export const semanticStages = Object.keys(stageNames) as SemanticStage[];
const stage = z.enum(["script","visual","direction","production","reverse","revision","review","delivery"]);
export const categoryId = z.union([filmTypeSchema,z.string().regex(/^custom-[a-f0-9]{24}$/)]);
export const categoryDraft = z.strictObject({
  name:z.string().trim().min(1).max(48), base:filmTypeSchema,
  prompt:z.string().trim().max(800),
  prompts:z.partialRecord(stage,z.string().trim().max(600)),
  skill:z.string().trim().min(1).max(256).nullable(), // null follows the global default
  disableSkill:z.boolean(), archived:z.boolean(),
});
export const categorySchema = categoryDraft.extend({id:categoryId,revision:z.number().int().nonnegative()});
export type Category = z.output<typeof categorySchema>;
export function inheritedPrompt(base:string,key:SemanticStage) {
  const hints:Readonly<Record<string,Partial<Record<SemanticStage,string>>>> = FILM_TYPE_STAGE_HINTS;
  return hints[base]?.[key] ?? "";
}
export function builtinCategory(id:string):Category {
  const type=findFilmType(id);
  if (!type) throw Error("项目基础片种不存在");
  return {id:type.id,base:type.id,name:type.label,revision:0,prompt:"",prompts:{},skill:null,disableSkill:false,archived:false};
}
