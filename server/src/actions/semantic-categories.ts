import {eq} from "drizzle-orm";
import {defineAction,z,type ActionsModule} from "../../../runtime/actions";
import {semanticCategories,semanticCategorySchema,semanticCategoryId,writingSkillSchema,semanticSnapshotSchema,defaultSemanticCategory} from "../../../shared/semantic-categories";
import * as schema from "../schema";
import {audited,BusinessError} from "./lib/audit";
import {readSemanticRegistry,readProjectSemantic,updateSemanticRegistry} from "./lib/semantic-categories";
const id=z.number().int().positive(),revision=z.number().int().nonnegative();
export const semanticCategoryActions={
 getSemanticCatalog:defineAction({
  readOnly:true,description:"读取语义管理库：内置及自定义类别的总提示、八阶段提示和写稿技能绑定。未修改的内置类别显示原始指引。仅用于管理或按需查阅。",
  request:z.object({}),response:z.object({revision,categories:z.array(semanticCategorySchema),writing_skills:z.array(writingSkillSchema)}),
  async handler(ctx){const r=readSemanticRegistry(ctx);return {...r,categories:semanticCategories(r)};}
 }),
 listSemanticCategories:defineAction({
  readOnly:true,description:"轻量读取可选类别名称和基础片型；可带项目 ID 查看已选自定义类别。无需展开提示词和全体技能。",
  request:z.object({project_id:id.optional()}),
  response:z.object({categories:z.array(semanticCategorySchema.pick({id:true,label:true,base_type:true,enabled:true})),selected:z.string().optional()}),
  async handler(ctx,{project_id}){
   const r=readSemanticRegistry(ctx);const project=project_id?ctx.db<typeof schema>().select().from(schema.projects).where(eq(schema.projects.id,project_id)).get():undefined;
   if(project_id&&!project)throw new BusinessError("项目不存在");
   return {categories:semanticCategories(r).map(({id,label,base_type,enabled})=>({id,label,base_type,enabled})),...(project&&{selected:project.semanticCategoryId||project.filmType})};
  }
 }),
 saveSemanticCategory:defineAction({
  description:"调试模式下由用户创建或编辑类别及其总提示、各阶段提示和写稿技能绑定；基础片型建立后不更换，内置名称和底层兼容类型保留。停用自定义类别不会改已有项目。",
  request:z.object({expected_revision:revision,category:semanticCategorySchema}),response:z.object({revision,category:semanticCategorySchema}),
  async handler(ctx,a){return audited(ctx,{module:"system",action:"保存语义类别",targetType:"settings",targetLabel:a.category.label},async()=>{
   const next=updateSemanticRegistry(ctx,a.expected_revision,old=>{
    const prior=old.categories.find(c=>c.id===a.category.id)??defaultSemanticCategory(a.category.id);
    if(prior&&prior.base_type!==a.category.base_type)throw new BusinessError("已登记类别不能更换基础片型，请另建类别");
    if(semanticCategories(old).some(c=>c.id!==a.category.id&&c.label===a.category.label))throw new BusinessError("已有同名类别");
    return {...old,categories:[...old.categories.filter(c=>c.id!==a.category.id),a.category]};
   });return {revision:next.revision,category:a.category};
  });}
 }),
 saveWritingSkill:defineAction({
  description:"调试模式下创建、编辑或停用独立的写稿提示技能。只保存文字方法，不执行脚本；只有类别明确绑定且启用时才进入写稿上下文。",
  request:z.object({expected_revision:revision,skill:writingSkillSchema}),response:z.object({revision,skill:writingSkillSchema}),
  async handler(ctx,a){return audited(ctx,{module:"system",action:"保存写稿技能",targetType:"settings",targetLabel:a.skill.label},async()=>{
   const next=updateSemanticRegistry(ctx,a.expected_revision,old=>{
    if(old.writing_skills.some(s=>s.id!==a.skill.id&&s.label===a.skill.label))throw new BusinessError("已有同名写稿技能");
    return {...old,writing_skills:[...old.writing_skills.filter(s=>s.id!==a.skill.id),a.skill]};
   });return {revision:next.revision,skill:a.skill};
  });}
 }),
 setProjectSemanticCategory:defineAction({
  description:"为项目选择用户登记的语义类别（含内置类别），空字符串清空；保留基础片型用于原有推荐和技术兼容。只选择，不修改类别提示。",
  request:z.object({project_id:id,category_id:z.union([semanticCategoryId,z.literal("")])}),response:z.object({category_id:z.string(),film_type:z.string()}),
  async handler(ctx,a){return audited(ctx,{module:"project",action:"选择语义类别",targetType:"project",targetId:a.project_id},async()=>{
   const db=ctx.db<typeof schema>();const p=db.select().from(schema.projects).where(eq(schema.projects.id,a.project_id)).get();
   if(!p)throw new BusinessError("项目不存在");
   const category=a.category_id?semanticCategories(readSemanticRegistry(ctx)).find(c=>c.id===a.category_id):undefined;
   if(a.category_id&&(!category||!category.enabled))throw new BusinessError("类别不存在或已停用");
   const film_type=category?.base_type??"",category_id=category?.id??"";
   db.update(schema.projects).set({filmType:film_type,semanticCategoryId:category_id.startsWith("custom-")?category_id:"",updatedAt:new Date()}).where(eq(schema.projects.id,p.id)).run();
   ctx.invalidateQueries();return {category_id,film_type};
  });}
 }),
 getProjectSemanticContext:defineAction({
  readOnly:true,description:"读取当前项目已生效的语义类别、提示和启用的写稿技能，供 AI 查询；未修改的内置默认仍沿用现有片型指导。",
  request:z.object({project_id:id}),response:z.object({semantic:semanticSnapshotSchema.nullable()}),
  async handler(ctx,a){const p=ctx.db<typeof schema>().select().from(schema.projects).where(eq(schema.projects.id,a.project_id)).get();if(!p)throw new BusinessError("项目不存在");return {semantic:readProjectSemantic(ctx,p)??null};}
 })
} satisfies ActionsModule;
