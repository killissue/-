import { randomBytes } from "node:crypto";
import {eq} from "drizzle-orm";
import {type Ctx,defineAction,z} from "../../../../runtime/actions";
import {builtinCategory,categoryDraft,categoryId,categorySchema,type Category} from "../../../../shared/semantic-category";
import {FILM_TYPES,findFilmType} from "../../../../shared/film-types";
import {manuscriptSkill} from "../../../../shared/skill-kind";
import {parsePreferences} from "../../../../shared/preferences";
import * as schema from "../../schema";
import {audited,BusinessError} from "./audit";

const key="semantic_categories_v1";
export const projectCategoryKey=(id:number)=>"semantic_category_project_"+id;
function setting(ctx:Ctx,name:string) {
  return ctx.db<typeof schema>().select().from(schema.settings).where(eq(schema.settings.key,name)).get()?.value;
}
function records(ctx:Ctx) {
  const raw=setting(ctx,key);
  return raw ? z.array(categorySchema).parse(JSON.parse(raw)) : [];
}
function all(ctx:Ctx) {
  const rows=records(ctx);
  return [...FILM_TYPES.map(t=>rows.find(r=>r.id===t.id)??builtinCategory(t.id)),...rows.filter(r=>!findFilmType(r.id))];
}
export function resolveCategory(ctx:Ctx,id:string) {
  const item=all(ctx).find(c=>c.id===id);
  if(!item||item.archived) throw new BusinessError("类别已停用或不存在，请重新选择");
  return item;
}
export function projectCategory(ctx:Ctx,id:number,base:string) {
  if(!base)return undefined;
  const selected=setting(ctx,projectCategoryKey(id)) || base;
  const entries=records(ctx);
  const item=entries.find(c=>c.id===selected && c.base===base);
  if (!item || item.archived) return entries.find(c=>c.id===base && !c.archived);
  return item;
}
export const semanticActions = {
  getSemanticCategories:defineAction({
    readOnly:true,description:"读取内置和自定义项目类别、分阶段提示及初稿技能。可按项目查询实际选择。",
    request:z.object({project_id:z.number().int().positive().optional()}),
    response:z.object({categories:z.array(categorySchema),selected:z.string().optional()}),
    handler(ctx,args){
      const categories=all(ctx);
      if(!args.project_id)return {categories};
      const p=ctx.db<typeof schema>().select().from(schema.projects).where(eq(schema.projects.id,args.project_id)).get();
      if(!p)throw new BusinessError("项目不存在");
      return {categories,selected:projectCategory(ctx,p.id,p.filmType)?.id??p.filmType};
    }
  }),
  saveSemanticCategory:defineAction({
    description:"预训练调试模式维护类别。新建省略 id，修改须提交当前 revision。仅影响后续指引及新执行单。",
    request:z.strictObject({id:categoryId.optional(),expected_revision:z.number().int().nonnegative(),category:categoryDraft}),
    response:z.object({category:categorySchema}),
    async handler(ctx,args){
      return audited(ctx,{module:"project",action:"保存语义类别",targetType:"settings",targetLabel:args.category.name},async()=>{
        if(parsePreferences(setting(ctx,"app_preferences")).default_run_intent!=="pretrain")
          throw new BusinessError("请在设置中切换到预训练调试模式");
        const db=ctx.db<typeof schema>();
        const catalog=all(ctx);
        const old=catalog.find(c=>c.id===args.id);
        if((args.id&&!old)||(old?.revision??0)!==args.expected_revision)throw new BusinessError("类别版本已变化，请刷新后再编辑");
        const draft=args.category;
        if(old && old.base!==draft.base)throw new BusinessError("已登记的基础片种不可变更，请另建类别");
        if(old && findFilmType(old.id) && (draft.archived||draft.name!==old.name))throw new BusinessError("内置类型保留原名且不能停用");
        if(catalog.some(c=>c.id!==args.id&&c.name.toLowerCase()===draft.name.toLowerCase()))throw new BusinessError("项目类别名称已存在");
        if(draft.skill && !draft.disableSkill && !draft.archived){
          const matches=db.select().from(schema.capabilities).where(eq(schema.capabilities.slug,draft.skill)).all();
          if(matches.length!==1||!matches[0]||!manuscriptSkill(matches[0]))throw new BusinessError("请选择已登记的写稿技能");
        }
        const category:Category={...draft,skill:draft.disableSkill?null:draft.skill,
          id:old?.id??"custom-"+randomBytes(12).toString("hex"),revision:args.expected_revision+1};
        const next=[...records(ctx).filter(r=>r.id!==category.id),category];
        const value=JSON.stringify(next);
        db.insert(schema.settings).values({key,value}).onConflictDoUpdate({target:schema.settings.key,set:{value}}).run();
        ctx.invalidateQueries();
        return {category};
      },r=>({detail:r.category.name+" v"+r.category.revision}));
    }
  })
};
