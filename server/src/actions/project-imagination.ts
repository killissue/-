import { and, eq } from "drizzle-orm";
import { defineAction, type ActionsModule, type Ctx, z } from "../../../runtime/actions";
import { imaginationState, intentText, readImagination, reopenImagination } from "../../../shared/project-imagination";
import { creativePathBoardSchema } from "../../../shared/creative-path-brief";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";

import { ordinaryLessons, matchLessonsForScenes } from "./lib/task-pack";
import { parseFormats } from "./lib/scene";
import { parseStringArray } from "./lib/parse";
import { fitsLessonFormat } from "../../../shared/lesson-format.mjs";

function recall(ctx:Ctx, project:typeof schema.projects.$inferSelect, constraints:string) {
  const rows=ordinaryLessons(ctx.db<typeof schema>().select().from(schema.lessons).all(),project.stageStyleJson);
  const byId=new Map(rows.map(row=>[row.id,row]));
  const formats=parseFormats(project.formatsJson);
  const {lessons,knownFailures}=matchLessonsForScenes([],rows,[project.goal,constraints].join("\n"));
  const eligible=lessons.filter(l=>fitsLessonFormat(l.rule,parseStringArray(byId.get(l.id)!.triggersJson),formats));
  return {source:"project_goal_and_constraints" as const,eligible:eligible.length,
    excluded:{format:lessons.length-eligible.length,failed:knownFailures.length},
    items:eligible.slice(0,5).map(({id,rule,matchedBy})=>({id,rule:rule.slice(0,300),matchedBy:matchedBy.slice(0,5)}))};
}

const id = z.number().int().positive();
const p = schema.projects;
function load(ctx: Ctx, projectId: number) {
  const row = ctx.db<typeof schema>().select().from(p).where(eq(p.id, projectId)).get();
  if (!row) throw new BusinessError("项目不存在");
  if (row.projectMode==="reverse") throw new BusinessError("逆向项目使用原片分析");
  if (row.creativePathJson && !row.creativePathStarted) throw new BusinessError("请先按用户指引启动项目");
  return row;
}

// Only test for downstream work. No drafts, scene content or old agent output
// enter the imagination prompt.
function hasProduction(ctx:Ctx,id:number){
  const db=ctx.db<typeof schema>();
  const {scenes,runs}=schema;
  return !!(db.select({id:scenes.id}).from(scenes).where(eq(scenes.projectId,id)).get()||
    db.select({id:runs.id}).from(runs).where(eq(runs.projectId,id)).get());
}
export const projectImaginationActions = {
  getProjectImagination: defineAction({
    description:"只读项目原始目标、明确要求和构思状态。重新构思时默认不带旧稿，不调取工作台推荐。",
    request:z.strictObject({project_id:id,include_lessons:z.boolean().optional(),include_previous:z.boolean().optional()}),
    response:z.object({title:z.string(),goal:z.string(),state:imaginationState,has_production:z.boolean().optional(),
      lesson_reference:z.object({source:z.literal("project_goal_and_constraints"),eligible:z.number(),
        excluded:z.object({format:z.number(),failed:z.number()}),
        items:z.array(z.object({id,rule:z.string(),matchedBy:z.array(z.string())}))}).optional(),
      materials:z.array(creativePathBoardSchema.shape.cards.element.pick({id:true,title:true,body:true,asset:true,stamps:true})).optional()}),
    async handler(ctx,{project_id,include_previous,include_lessons}) {
      const row = load(ctx,project_id);
      const state = readImagination(row.imaginationJson);
      if (!include_previous) delete state.previous;
      const materials = row.creativePathJson ? creativePathBoardSchema.parse(JSON.parse(row.creativePathJson)).cards
        .map(({id,title,body,asset,stamps})=>({id,title,body,asset,stamps})) : undefined;
      return {title:row.name,goal:row.goal,state,materials,...(include_lessons&&{lesson_reference:recall(ctx,row,state.constraints??"")}),...(hasProduction(ctx,project_id)&&{has_production:true})};
    },
  }),
  saveProjectImagination: defineAction({
    description:"按读取的 revision 采用自由构思、重新构思或跳过。可单独更新明确约束与参考说明。只影响以后的制作单。",
    request:z.strictObject({project_id:id,expected_revision:z.number().int().nonnegative(),
      operation:z.enum(["adopt","reopen","skip","brief"]),intent:intentText.optional(),
      constraints:imaginationState.shape.constraints.optional(),references:imaginationState.shape.references.optional()}),
    response:imaginationState.safeExtend({resume:z.object({read:z.array(z.string()),instruction:z.string()}).optional()}),
    async handler(ctx,args) {
      return audited(ctx,{module:"project",action:"项目想象池",targetType:"project",targetId:args.project_id},async()=>{
        const row=load(ctx,args.project_id);
        const current=readImagination(row.imaginationJson);
        if(current.revision!==args.expected_revision) throw new BusinessError("构思版本已变化，请重新读取");
        if((args.operation==="adopt")!==!!args.intent) throw new BusinessError("仅采用构思时需填写创作意图");
        const next=reopenImagination(current);
        if(args.constraints!==undefined) next.constraints=args.constraints;
        if(args.references!==undefined) next.references=args.references;
        if(args.operation==="adopt") {next.phase="adopted";next.intent=args.intent;}
        if(args.operation==="skip") next.phase="skipped";
        const saved=imaginationState.parse(next);
        const updated=ctx.db<typeof schema>().update(p).set({imaginationJson:JSON.stringify(saved),updatedAt:new Date()})
          .where(and(eq(p.id,row.id),eq(p.imaginationJson,row.imaginationJson),eq(p.goal,row.goal))).returning({id:p.id}).get();
        if(!updated) throw new BusinessError("项目已变化，请重新读取");
        ctx.invalidateQueries();
        if(saved.phase==="open")return saved;
        return {...saved,resume:{read:["context","--project",String(row.id)],
          instruction:"构思阶段结束。读取当前项目，按素材依赖、已有分镜或执行单继续；构思不代表制作完成，旧执行单仍用冻结版本。"}};
      },r=>({detail:args.operation+" · v"+r.revision}));
    },
  }),
} satisfies ActionsModule;
