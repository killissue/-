import {z} from "zod";
import {filmTypeSchema, FILM_TYPES, findFilmType} from "./film-types";
import {FILM_TYPE_STAGE_HINTS} from "./film-type-stage-hints.mjs";

export const semanticRegistryKey="semantic_categories_v1";
export const SEMANTIC_STAGES=["script","visual","direction","production","reverse","revision","review","delivery"] as const;
export type SemanticStage=typeof SEMANTIC_STAGES[number];
export const SEMANTIC_STAGE_LABELS:Record<SemanticStage,string>={script:"写稿",visual:"视觉规划",direction:"导演编排",production:"制作",reverse:"逆向",revision:"修改",review:"审片",delivery:"交付"};
export const customCategoryId=z.string().regex(/^custom-[a-z0-9][a-z0-9-]{0,47}$/);
export const semanticCategoryId=z.union([filmTypeSchema,customCategoryId]);
export const writingSkillId=z.string().regex(/^writing-[a-z0-9][a-z0-9-]{0,47}$/);
export const stagePromptsSchema=z.partialRecord(z.enum(SEMANTIC_STAGES),z.string().trim().max(700));
export const semanticCategorySchema=z.strictObject({
 id:semanticCategoryId,label:z.string().trim().min(1).max(60),base_type:filmTypeSchema,
 description:z.string().trim().max(240),general_prompt:z.string().trim().max(1600),
 stage_prompts:stagePromptsSchema,writing_skill_ids:z.array(writingSkillId).max(3).refine(a=>new Set(a).size===a.length),
 enabled:z.boolean()
});
export const writingSkillSchema=z.strictObject({
 id:writingSkillId,label:z.string().trim().min(1).max(60),prompt:z.string().trim().min(1).max(1200),enabled:z.boolean()
});
export const semanticRegistrySchema=z.strictObject({revision:z.number().int().nonnegative(),categories:z.array(semanticCategorySchema).max(52),writing_skills:z.array(writingSkillSchema).max(60)})
 .superRefine((r,ctx)=>{
  const ids=new Set(r.writing_skills.map(s=>s.id));
  if(r.categories.filter(c=>c.id.startsWith("custom-")).length>40)ctx.addIssue({code:"custom",message:"自定义类别最多 40 项"});
  if(ids.size!==r.writing_skills.length||new Set(r.categories.map(c=>c.id)).size!==r.categories.length)ctx.addIssue({code:"custom",message:"类别或写稿技能 ID 重复"});
  for(const c of r.categories){
   const builtin=findFilmType(c.id);
   if(builtin&&(c.base_type!==builtin.id||c.label!==builtin.label||!c.enabled))ctx.addIssue({code:"custom",message:"内置类别的标识、名称、基础类型及启用状态不能更改"});
   if(c.writing_skill_ids.some(id=>!ids.has(id)))ctx.addIssue({code:"custom",message:"绑定的写稿技能不存在"});
  }
 });
export type SemanticCategory=z.infer<typeof semanticCategorySchema>;
export type WritingSkill=z.infer<typeof writingSkillSchema>;
export type SemanticRegistry=z.infer<typeof semanticRegistrySchema>;
export const emptySemanticRegistry:SemanticRegistry={revision:0,categories:[],writing_skills:[]};
export function defaultSemanticCategory(id:string):SemanticCategory|undefined{
 const base=findFilmType(id);
 if(!base)return undefined;
 const raw=(FILM_TYPE_STAGE_HINTS as Record<string,Record<string,string>>)[id]??{};
 return {id:base.id,label:base.label,base_type:base.id,description:base.description,general_prompt:base.guidance.join("\n"),stage_prompts:{...raw},writing_skill_ids:[],enabled:true};
}
export function semanticCategories(registry:SemanticRegistry):SemanticCategory[]{
 return [...FILM_TYPES.map(t=>registry.categories.find(c=>c.id===t.id)??defaultSemanticCategory(t.id)!),...registry.categories.filter(c=>c.id.startsWith("custom-"))];
}
export const semanticSnapshotSchema=z.strictObject({
 id:semanticCategoryId,label:z.string(),description:z.string().max(240),base_type:filmTypeSchema,revision:z.number().int().nonnegative(),
 general_prompt:z.string().max(1600),stage_prompts:stagePromptsSchema,
 writing_skills:z.array(writingSkillSchema).max(3)
});
export type SemanticSnapshot=z.infer<typeof semanticSnapshotSchema>;
export function semanticSnapshot(registry:SemanticRegistry,filmType:string,customId?:string):SemanticSnapshot|undefined{
 const category=registry.categories.find(c=>c.id===(customId||filmType)&&c.base_type===filmType);
 if(!category)return undefined; // untouched defaults retain their existing context shape
 return semanticSnapshotSchema.parse({id:category.id,label:category.label,description:category.description,base_type:category.base_type,revision:registry.revision,
  general_prompt:category.general_prompt,stage_prompts:category.stage_prompts,
  writing_skills:category.writing_skill_ids.flatMap(id=>registry.writing_skills.filter(s=>s.id===id&&s.enabled))});
}
export function semanticForStage(snapshot:SemanticSnapshot|undefined,stage:string):SemanticSnapshot|undefined{
 if(!snapshot)return undefined;
 const s=SEMANTIC_STAGES.find(v=>v===stage);
 return {...snapshot,stage_prompts:s&&Object.hasOwn(snapshot.stage_prompts,s)?{[s]:snapshot.stage_prompts[s]}:{},writing_skills:s==="script"?snapshot.writing_skills:[]};
}
