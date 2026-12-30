import {matchResourceStages,resourceStageGuidanceSchema} from "./lib/resource-stage-guidance";
import {categoryId,categorySchema} from "../../../shared/semantic-category";
import {projectCategory,projectCategoryKey,resolveCategory} from "./lib/semantic-category";
import { routeBriefSchema, routeBriefSummarySchema } from "../../../shared/route-decision";
import { probeLocalReadiness } from "../../../runtime/readiness-probe";
import { adviseRoute } from "../route-advisor";
import {diffusionKeys} from "../../../shared/creative-chain";
import { keywordHints, keywordHintReceipt, keywordHintRequest } from "./lib/keyword-bridge";
import { loadStyleNodes } from "./lib/style-tree";
import { rankStylesBySemantic, STYLE_FAMILIES, STYLE_GRADES } from "../../../shared/style-tree";
import { initialImagination, intentText, readImagination, reopenImagination } from "../../../shared/project-imagination";
// 由 server/src/actions.ts 原样迁出（拆分第 4 组，2026-11-22），逻辑未改。
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { type BatchItem } from "drizzle-orm/batch";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { scriptStyleSchema } from "../../../shared/script-styles";
import { textSelectionReferencesSchema } from "../../../shared/text-review";
import { loadVendoredIndex } from "../design-registry";
import { GUIDES } from "../guides";
import * as schema from "../schema";
import { audited, BusinessError, diffSummary, truncVal } from "./lib/audit";
import { designSystemsDir } from "./lib/design-unit-lookup";
import { okResponse } from "./lib/parse";
import { appendProjectVersion, BADGE_LABEL, designSystemOut, guideOut, projectOut, projectOutSchema, projectSummary, recommendGuideList, versionOutSchema } from "./lib/project";
import { annotationBlocking, runPurpose } from "./lib/run";
import { deletePaletteStats, rankPickerItems, readPickerStats } from "./lib/picker-stats";
import { resolveTextReferences } from "./lib/text-notes";

export const projectActions = {
  listProjects: defineAction({
    readOnly: true,
    description: "传 comparison_for=当前项目 ID 时只返回至多 8 个有分镜的其他创作项目摘要，按场数和更新时间排序。默认列出全部创作项目（完整记录，兼容现有界面），按最近更新倒序。AI 可传 fields=summary，返回 project_summaries（projects 为空）及分页信息；默认最多 8 条，摘要按字节预算可能少返回，按 page.next_offset 翻页；详情按 id 调 getProject。fields=full 可显式分页完整记录。",
    request: z.object({comparison_for:z.number().int().positive().optional(),fields:z.enum(["full","summary"]).optional(),limit:z.number().int().min(1).max(50).optional(),offset:z.number().int().nonnegative().max(1000000).optional()}),
    response: z.object({
      projects:z.array(projectOutSchema),
      comparison:z.object({eligible:z.number(),samples:z.array(z.object({
        id:z.number(),name:z.string(),scene_count:z.number()
      }))}).optional(),
      project_summaries:z.array(z.object({
        id:z.number(),name:z.string(),name_truncated:z.literal(true).optional(),goal_excerpt:z.string(),goal_truncated:z.literal(true).optional(),
        fps:z.number(),film_type:z.string(),project_mode:z.literal("reverse").optional(),creative_path_group_id:z.number().int().positive().optional(),
        creative_path_status:z.enum(["waiting","started"]).optional(),latest_version_no:z.number().nullable(),updated_at:z.string(),
      })).optional(),
      page:z.object({fields:z.enum(["full","summary"]),total:z.number().int().nonnegative(),limit:z.number().int().positive(),
        offset:z.number().int().nonnegative(),has_more:z.boolean(),next_offset:z.number().int().nonnegative().optional()}).optional(),
      creative_path_groups:z.array(z.object({id:z.number().int().positive(),name:z.string(),name_truncated:z.literal(true).optional()})).optional(),
    }),
    async handler(ctx,args) {
      const db = ctx.db<typeof schema>();
      if(args.comparison_for!==undefined){
        const p=schema.projects,s=schema.scenes;
        const eligible=db.select({id:p.id,name:p.name,scene_count:sql<number>`count(*)`})
          .from(p).innerJoin(s,eq(p.id,s.projectId))
          .where(sql`${p.id} <> ${args.comparison_for} and coalesce(${p.projectMode},'') <> 'reverse'`)
          .groupBy(p.id).orderBy(sql`count(*) desc`,desc(p.updatedAt),desc(p.id)).all();
        return {projects:[],comparison:{eligible:eligible.length,samples:eligible.slice(0,8)}};
      }
      const versions = schema.projectVersions;
      const summaries = db.select({
        projectId: versions.projectId,
        count: sql<number>`count(*)`.as("version_count"),
        latest: sql<number>`max(${versions.versionNo})`.as("latest_version_no"),
      }).from(versions).groupBy(versions.projectId).as("version_summaries");
      const fields=args.fields??"full",paged=fields==="summary"||args.limit!==undefined||args.offset!==undefined;
      const limit=args.limit??(fields==="summary"?8:20),offset=args.offset??0;
      const query=db
        .select({ project: schema.projects, count: summaries.count, latest: summaries.latest })
        .from(schema.projects)
        .leftJoin(summaries, eq(summaries.projectId, schema.projects.id))
        .orderBy(desc(schema.projects.updatedAt),desc(schema.projects.id));
      const rows=paged ? await query.limit(limit).offset(offset) : await query;
      const total=paged ? Number(db.select({total:sql<number>`count(*)`}).from(schema.projects).get()?.total??0):0;
      const ids=new Set(rows.flatMap(({project})=>project.creativePathGroupId===null?[]:[project.creativePathGroupId]));
      const group=schema.creativePathGroups;
      const groups=ids.size ? db.select({id:group.id,name:group.name}).from(group).where(inArray(group.id,[...ids])).all() : [];
      const full=rows.map(({project,count,latest})=>projectOut(project,count??0,latest??null));
      const short=(value:string,max:number)=>Array.from(value).slice(0,max).join("");
      const projectSummaries=fields==="summary"?full.map(p=>{
        const name=short(p.name,72),goal_excerpt=short(p.goal,48);
        return {id:p.id,name,...(name!==p.name&&{name_truncated:true as const}),goal_excerpt,
          ...(goal_excerpt!==p.goal&&{goal_truncated:true as const}),fps:p.fps,film_type:p.film_type,
          project_mode:p.project_mode,creative_path_group_id:p.creative_path_group_id,
          creative_path_status:p.creative_path_status,latest_version_no:p.latest_version_no,updated_at:p.updated_at};
      }):undefined;
      const pageFor=(count:number)=>{
        const has_more=count>0&&offset+count<total;
        return {fields,total,limit,offset,has_more,...(has_more&&{next_offset:offset+count})};
      };
      if(projectSummaries){
        // Bound actual wire bytes as well as row count. A long record cannot
        // consume the agent's whole context, and next_offset uses what was
        // returned rather than the requested limit (never skips clipped rows).
        const summaryGroups=()=>groups.filter(group=>projectSummaries.some(p=>p.creative_path_group_id===group.id)).map(group=>{
          const name=short(group.name,48);
          return {...group,name,...(name!==group.name&&{name_truncated:true as const})};
        });
        const result=()=>{const gs=summaryGroups();return {projects:[],project_summaries:projectSummaries,
          page:pageFor(projectSummaries.length),...(gs.length&&{creative_path_groups:gs})};};
        while(projectSummaries.length>1&&Buffer.byteLength(JSON.stringify(result()))>2800)projectSummaries.pop();
        return result();
      }
      return {projects:full,...(paged&&{page:pageFor(rows.length)}),...(groups.length&&{creative_path_groups:groups})};
    },
  }),

  createProject: defineAction({
    description: "只传 goal 即可创建。name 留空取目标开头，script 留空建立空白 v1，不调用模型。回执附匹配的文稿阶段资源指引（如有）与本地 candidate_keywords，keyword_hints=false 可关闭，view=compact 默认给较短词表且扩散入口自带初始修订号，可直接更新；keyword_hints={compact:true} 只回前 8 个或更少并标记是否可展开；用 inspectResourceKeywords 检测 AI 自选的查询词。",
    request: z.object({
      semantic_category: categoryId.optional(),
      name: z.string().optional(),
      goal: z.string().optional(),
      script: z.string().optional(),
      creative_intent: intentText.optional(),
      script_style: scriptStyleSchema.optional(),
      project_mode:z.enum(["production","reverse"]).optional(),
      keyword_hints:keywordHintRequest,
      view:z.enum(["full","compact"]).optional().describe("compact 默认使用短词表并为扩散提示附初始修订号；未指定保持原回执"),
      diffusion_hints:z.boolean().optional().describe("显式需要需求扩散架子时返回六格入口，不写入未知决定"),
      include_route_brief:z.boolean().optional().describe("为 true 时在建项响应内附带完整 4 路线决策卡；默认返回精简推荐以控响应体积"),
    }),
    response: z.object({ id: z.number(), ...keywordHintReceipt,diffusion_hint:z.object({action:z.literal("getProjectDiffusion"),args:z.object({project_id:z.number(),view:z.literal("compact").optional()}),revision:z.literal(0).optional(),fields:z.array(z.enum(diffusionKeys))}).optional(),
      resource_stage_guidance:z.array(resourceStageGuidanceSchema).max(2).optional(),style_candidates:z.array(z.object({ref:z.string(),name:z.string(),family:z.enum(STYLE_FAMILIES),grade:z.enum(STYLE_GRADES),via:z.string(),favorite:z.literal(true).optional(),favorite_resource_id:z.string().optional()})).max(3).optional(),route_brief:routeBriefSummarySchema.optional() }),
    async handler(ctx, args) {
      const goal=args.goal??"";
      const name=args.name?.trim()||Array.from(goal.trim().split(/[。！？\n]/)[0]||goal.trim()).slice(0,32).join("");
      return audited(
        ctx,
        {
          module: "project",
          action: "新建项目",
          targetType: "project",
          targetLabel: name,
        },
        async () => {
          if (!name) throw new Error("请写一句创作目标或项目名称，文稿可以稍后补。");
          const db = ctx.db<typeof schema>();
          const category=args.semantic_category && args.project_mode!=="reverse" ? resolveCategory(ctx,args.semantic_category) : undefined;
          const project = db.transaction(tx => {
            const row = tx.insert(schema.projects)
              .values({ name, goal,...(category && {filmType:category.base}),
                imaginationJson:args.project_mode==="reverse"?"":JSON.stringify(initialImagination(args.creative_intent)),
                scriptStyle: args.script_style,projectMode:args.project_mode })
              .returning({ id: schema.projects.id })
              .get();
            if (!row) throw new Error("createProject: insert returned no rows");
            if(category && category.id!==category.base)
              tx.insert(schema.settings).values({key:projectCategoryKey(row.id),value:category.id}).run();
            tx.insert(schema.projectVersions).values({
              projectId: row.id,
              versionNo: 1,
              script: args.script??"",
              changeReason: "初始版本",
              sourceVersionNo: null,
            }).run();
            return row;
          });
          ctx.invalidateQueries();
          return project;
        },
        (r) => ({
          targetId: r.id,
          detail: `创作目标：${truncVal(goal)}；已生成 v1 初始版本`,
        }),
      ).then(async project=>{
        // 建项即给风格选项（语义命中时 top3），不用先猜着去扩散格找；选中仍存进扩散 style 格 ref。
        let styleCandidates;
        if(args.project_mode!=="reverse"){try{
          const ranked=rankStylesBySemantic(goal||name,loadStyleNodes(ctx)).slice(0,3);
          if(ranked.length)styleCandidates=ranked.map(row=>({ref:row.node.ref,name:row.node.name,family:row.node.semantic.family,grade:row.node.semantic.grade,via:row.via,...(row.node.favorite&&{favorite:true as const,favorite_resource_id:row.node.favorite_resource_id})}));
        }catch{/* 风格树不可读不拦建项 */}}
        const hintOptions=args.keyword_hints===false||args.project_mode==="reverse"&&args.keyword_hints===undefined?false:
          args.view==="compact"?{...(typeof args.keyword_hints==="object"?args.keyword_hints:{}),compact:typeof args.keyword_hints==="object"?args.keyword_hints.compact??true:true}:args.keyword_hints;
        const guides=args.project_mode!=="reverse"&&hintOptions!==false?matchResourceStages(ctx.paths.library,goal||name,"script",project.id):[];
        const fullRouteBrief = args.project_mode !== "reverse"
          ? adviseRoute({ goal: goal || name, creative_intent: args.creative_intent, readiness: probeLocalReadiness(ctx.paths) })
          : undefined;
        const route_brief = fullRouteBrief
          ? (args.include_route_brief ? fullRouteBrief : { recommended_route: fullRouteBrief.recommended_route })
          : undefined;
        return {...project,...(guides.length?{resource_stage_guidance:guides}:{}),...await keywordHints(ctx,project.id,goal||name,hintOptions),
          ...(args.diffusion_hints&&args.project_mode!=="reverse"&&{diffusion_hint:{action:"getProjectDiffusion" as const,args:{project_id:project.id,...((args.view==="compact"||typeof hintOptions==="object"&&hintOptions.compact)&&{view:"compact" as const})},...(args.view==="compact"&&{revision:0 as const}),fields:[...diffusionKeys]}}),
          ...(styleCandidates&&{style_candidates:styleCandidates}),
          ...(route_brief?{route_brief}:{})};
      });
    },
  }),

  updateProject: defineAction({
    description: "修改项目的名称与创作目标（文案走版本管理，不在此改）。",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().min(1),
      goal: z.string(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let detail = "";
      return audited(
        ctx,
        {
          module: "project",
          action: "更新项目",
          targetType: "project",
          targetId: args.id,
          targetLabel: args.name,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const old = db.select().from(schema.projects).where(eq(schema.projects.id,args.id)).get();
          const reset = old?.imaginationJson && old.goal!==args.goal;
          db.update(schema.projects)
            .set({name: args.name, goal: args.goal, updatedAt: new Date(),
              ...(reset && {imaginationJson:JSON.stringify(reopenImagination(readImagination(old.imaginationJson)))})})
            .where(eq(schema.projects.id, args.id)).run();
          detail = old
            ? diffSummary(
                { name: old.name, goal: old.goal },
                { name: args.name, goal: args.goal },
                [
                  ["name", "名称"],
                  ["goal", "创作目标"],
                ],
              ) || "无字段变化"
            : "项目不存在或已删除，仅执行了更新";
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ detail }),
      );
    },
  }),

  listGuides: defineAction({
    readOnly: true,
    description:
      "列出指南库内置只读索引（Modern Web Guidance，209 篇：id 即相对路径 / 分类 / 标题 / 摘要），可按 id、分类、标题、摘要关键词搜索；筛选后按收藏、使用次数排序。同分保留目录顺序；total 为全库条数。",
    request: z.object({ query: z.string().default("") }),
    response: z.object({ total: z.number(), guides: z.array(guideOut) }),
    async handler(ctx, args) {
      const q = args.query.trim().toLowerCase();
      // 子串命中，或词干前缀命中（animation → anim*，连同 animate / animated 一并找出）
      const stem = q.replace(/(ation|tion|ing|ed|es|s)$/, "");
      const filtered = q
        ? GUIDES.filter((g) => {
            const text = [g.id, g.category, g.title, g.originalTitle, g.summary]
              .join(" ")
              .toLowerCase();
            if (text.includes(q)) return true;
            if (stem.length >= 4 && stem !== q) {
              return (text.match(/[a-z0-9][a-z0-9-]*/g) ?? []).some((w) =>
                w.startsWith(stem),
              );
            }
            return false;
          })
        : GUIDES;
      return {
        total: GUIDES.length,
        guides: rankPickerItems(filtered, readPickerStats(ctx.db<typeof schema>()).guide).map((g) => ({
          id: g.id,
          category: g.category,
          title: g.title,
          summary: g.summary,
        })),
      };
    },
  }),

  recommendGuides: defineAction({
    readOnly: true,
    description:
      "按关键词重叠为场景推荐参考指南：拿场景文本（意图 why / 风格 / 运镜 / 运动 / 材质 / 声音 / 约束 / 图层内容）与指南库的标题、分类、id、摘要做词重叠计分，默认仅推荐项目参考（scope=project），明确选择网页实现（scope=web）才匹配 Web 指南。排除已挂载及无匹配的指南，按收藏、使用次数、匹配分选前 8 篇。这是关键词匹配，不是语义理解。",
    request: z.object({
      text: z.string(),
      exclude_ids: z.array(z.string()).default([]),
      scope: z.enum(["project", "web"]).default("project"),
    }),
    response: z.object({
      recommendations: z.array(
        guideOut.extend({
          score: z.number(),
          matched: z.array(z.string()),
        }),
      ),
    }),
    async handler(ctx, args) {
      return {
        recommendations: recommendGuideList(args.text, args.exclude_ids, readPickerStats(ctx.db<typeof schema>()).guide, args.scope),
      };
    },
  }),

  listDesignSystems: defineAction({
    readOnly: true,
    description:
      "列出设计系统库内置只读索引（5 套：官方组 3 套置顶 — IBM Carbon / GitHub Primer / Ant Design 官方 token，底座组 2 套紧随 — Radix Colors / Open Props；id / 名称 / 类别 / 主色 / 主字体 / 标记 badge / 来源 source），可按名称、类别、id、字体、标记（官方 / 底座）关键词搜索。索引为外部库快照，不可编辑。",
    request: z.object({ query: z.string().default("") }),
    response: z.object({ systems: z.array(designSystemOut) }),
    async handler(ctx, args) {
      const q = args.query.trim().toLowerCase();
      const systems = loadVendoredIndex(designSystemsDir(ctx));
      const filtered = q
        ? systems.filter((d) =>
            [d.id, d.name, d.category, d.font, d.source, BADGE_LABEL[d.badge] ?? ""]
              .join(" ")
              .toLowerCase()
              .includes(q),
          )
        : systems;
      return {
        systems: filtered.map((d) => ({
          id: d.id,
          name: d.name,
          category: d.category,
          color: d.color,
          font: d.font,
          official: d.official,
          badge: d.badge,
          source: d.source,
        })),
      };
    },
  }),

  setProjectDesignSystem: defineAction({
    description:
      "给项目选择一套设计系统（designSystemId，须为设计系统库索引中的 id），或传空字符串清空选择；任务包将按此真实引用契约文件。项目已启用设计系统栈时，只允许重复保存当前兼容值；请用 setProjectDesignStack 修改栈。",
    request: z.object({
      id: z.number().int().positive(),
      design_system_id: z.string(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let detail = "";
      return audited(
        ctx,
        {
          module: "project",
          action: "设置设计系统",
          targetType: "project",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const dsId = args.design_system_id.trim();
          const systems = new Map(loadVendoredIndex(designSystemsDir(ctx)).map(system => [system.id, system]));
          if (dsId !== "" && !systems.has(dsId)) {
            throw new Error(`设计系统库中没有 id「${dsId}」`);
          }
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.projects)
            .where(eq(schema.projects.id, args.id))
            .limit(1);
          const [stack] = await db.select({ projectId: schema.projectDesignStacks.projectId })
            .from(schema.projectDesignStacks).where(eq(schema.projectDesignStacks.projectId, args.id)).limit(1);
          if (stack) {
            if (dsId === old?.designSystemId) return { ok: true };
            throw new BusinessError("项目已启用设计系统栈，请在栈中修改设计系统");
          }
          await db
            .update(schema.projects)
            .set({ designSystemId: dsId, updatedAt: new Date() })
            .where(eq(schema.projects.id, args.id));
          const labelOf = (id: string) =>
            id === "" ? "（未选择）" : (systems.get(id)?.name ?? id);
          detail = `设计系统：${labelOf(old?.designSystemId ?? "")} → ${labelOf(dsId)}`;
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ detail }),
      );
    },
  }),

  deleteProject: defineAction({
    description: "删除一个项目及其全部版本、场景、评价、执行单与验证收据记录；其场景在各对比中的关联一并移除（对比本身保留）。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "project",
          action: "删除项目",
          targetType: "project",
          targetId: args.id,
          detail: "连同其版本、场景、评价、执行单与验证收据一并删除",
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.projects)
            .where(eq(schema.projects.id, args.id))
            .limit(1);
          label = old?.name ?? "";
          const projScenes = await db
            .select({ id: schema.scenes.id })
            .from(schema.scenes)
            .where(eq(schema.scenes.projectId, args.id));
          const projSceneIds = projScenes.map((s) => s.id);
          const deleteStmts: BatchItem<"sqlite">[] = [
            ...(projSceneIds.length > 0
              ? [
                  db
                    .delete(schema.comparisonScenes)
                    .where(
                      inArray(schema.comparisonScenes.sceneId, projSceneIds),
                    ),
                ]
              : []),
            db.delete(schema.reviews).where(eq(schema.reviews.projectId, args.id)),
            db
              .delete(schema.annotations)
              .where(eq(schema.annotations.projectId, args.id)),
            db
              .delete(schema.executionReceipts)
              .where(eq(schema.executionReceipts.projectId, args.id)),
            db.delete(schema.runs).where(eq(schema.runs.projectId, args.id)),
            db.delete(schema.recipes3d).where(eq(schema.recipes3d.projectId, args.id)),
            deletePaletteStats(db, (db.select({ id: schema.colorSchemes.id }).from(schema.colorSchemes)
              .where(eq(schema.colorSchemes.projectId, args.id))).all().map(row => row.id)),
            db.delete(schema.colorSchemes).where(eq(schema.colorSchemes.projectId, args.id)),
            db.delete(schema.scenes).where(eq(schema.scenes.projectId, args.id)),
            db
              .delete(schema.projectVersions)
              .where(eq(schema.projectVersions.projectId, args.id)),
            db.delete(schema.settings).where(eq(schema.settings.key,projectCategoryKey(args.id))),
            db.delete(schema.projects).where(eq(schema.projects.id, args.id)),
          ];
          const [firstDel, ...restDel] = deleteStmts;
          if (firstDel) await db.batch([firstDel, ...restDel]);
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),

  getProject: defineAction({
    readOnly: true,
    description:
      "读取一个项目的详情与全部历史版本（只增不改，倒序），并附该项目执行单的状态计数与最近一张执行单摘要，以及「下一步建议」suggestions：按项目当前状态实时计算（不存状态、无忽略功能），固定顺序——无场景→先建场景（跳视觉规划）；有场景无执行单→生成执行单（跳视觉规划任务包区）；有已完成执行单但无评价→写评价（跳评价中心）；存在无任何时刻验证收据的场景→补执行验证（跳执行收据）；有三维配方但无关联收据→跑端到端回填证据（跳视觉规划三维配方区）；其后追加协同批注两条：本项目有 open 批注→「有 N 条批注待 AI 处理」、有 addressed 未 resolved 批注→「有批注已重渲，待你确认」（均跳执行收据对应执行单，anchor 为 run-<id>）。每条含 key/text/reason/target_module/target_anchor，一条不触发时为空数组。",
    request: z.object({ id: z.number().int().positive(), include_history_body: z.boolean().default(true), include_direction:z.boolean().optional() }),
    response: z.object({
      project: projectOutSchema.nullable(), semantic_category:categorySchema.optional(),
      direction:z.object({phase:z.enum(["open","adopted","skipped"]),revision:z.number(),constraints:z.string(),
        has_notes:z.boolean(),intent:z.string().optional(),references:z.string().optional()}).optional(),
      versions: z.array(versionOutSchema),
      suggestions: z.array(
        z.object({
          key: z.string(),
          text: z.string(),
          reason: z.string(),
          target_module: z.enum(["plan", "reviews", "runs"]),
          target_anchor: z.string(),
        }),
      ),
      route_brief: routeBriefSchema.optional(),
      runs: z.object({
        counts: z.object({
          total: z.number(),
          pending: z.number(),
          claimed: z.number(),
          running: z.number(),
          done: z.number(),
          failed: z.number(),
        }),
        latest: z
          .object({
            id: z.number(),
            title: z.string(),
            status: z.enum([
              "pending",
              "claimed",
              "running",
              "done",
              "failed",
            ]),
            summary: z.string(),
            created_at: z.string(),
            finished_at: z.string().nullable(),
          })
          .nullable(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const emptyRuns = {
        counts: {
          total: 0,
          pending: 0,
          claimed: 0,
          running: 0,
          done: 0,
          failed: 0,
        },
        latest: null,
      };
      const [p] = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.id, args.id))
        .limit(1);
      if (!p)
        return { project: null, versions: [], suggestions: [], runs: emptyRuns };
      const v = schema.projectVersions;
      const versions = await db.select({id:v.id,versionNo:v.versionNo,changeReason:v.changeReason,
        sourceVersionNo:v.sourceVersionNo,createdAt:v.createdAt,script:args.include_history_body ? v.script : sql<string>`
          CASE WHEN ${v.versionNo} = (SELECT MAX(recent.version_no) FROM project_versions AS recent WHERE recent.project_id = ${args.id})
          THEN ${v.script} ELSE '' END`})
        .from(v).where(eq(v.projectId, args.id)).orderBy(desc(v.versionNo));
      const s = await projectSummary(ctx, args.id);
      const allRunRows = await db
        .select()
        .from(schema.runs)
        .where(eq(schema.runs.projectId, args.id))
        .orderBy(desc(schema.runs.id));
      const runRows = allRunRows.filter(row => runPurpose(row.taskPackJson) === "production");
      const counts = { ...emptyRuns.counts, total: runRows.length };
      for (const r of runRows) counts[r.status] += 1;
      const latestRun = runRows[0];
      // ----- 下一步建议（调度建议，实时计算、不落库、固定顺序） -----
      const sceneRows = await db
        .select()
        .from(schema.scenes)
        .where(eq(schema.scenes.projectId, args.id))
        .orderBy(asc(schema.scenes.sortOrder), asc(schema.scenes.id));
      const reviewRows = await db
        .select({ id: schema.reviews.id })
        .from(schema.reviews)
        .where(eq(schema.reviews.projectId, args.id));
      const receiptRows = await db
        .select()
        .from(schema.executionReceipts)
        .where(eq(schema.executionReceipts.projectId, args.id));
      type Suggestion = {
        key: string;
        text: string;
        reason: string;
        target_module: "plan" | "reviews" | "runs";
        target_anchor: string;
      };
      const suggestions: Suggestion[] = [];
      if (sceneRows.length === 0) {
        suggestions.push({
          key: "no-scenes",
          text: "先去视觉规划建第一个场景",
          reason: "项目还没有任何场景，任务包没有可执行的内容",
          target_module: "plan",
          target_anchor: "scenes",
        });
      }
      if (sceneRows.length > 0 && runRows.length === 0) {
        suggestions.push({
          key: "no-runs",
          text: "生成一张执行单把计划发出去",
          reason: `已有 ${sceneRows.length} 个场景，但还没有执行单，计划尚未被发出执行`,
          target_module: "plan",
          target_anchor: "taskpack",
        });
      }
      if (counts.done > 0 && reviewRows.length === 0) {
        suggestions.push({
          key: "done-no-review",
          text: "对照执行结果写评价",
          reason: `已有 ${counts.done} 张已完成执行单，但项目还没有任何评价记录`,
          target_module: "reviews",
          target_anchor: "",
        });
      }
      if (sceneRows.length > 0) {
        const receiptScenes = new Set(
          receiptRows.map((r) => r.moment.split(".")[0] || r.moment),
        );
        const uncovered = sceneRows.filter(
          (sc) => sc.slug && !receiptScenes.has(sc.slug),
        );
        if (uncovered.length > 0) {
          suggestions.push({
            key: "scene-no-receipt",
            text: "补该场景的执行验证",
            reason: `场景 ${uncovered.map((sc) => sc.slug || sc.title).join("、")} 尚无任何时刻验证收据`,
            target_module: "runs",
            target_anchor: "receipts",
          });
        }
      }
      // ----- 协同批注建议（排在既有五条之后）：open 待 AI 处理 / addressed 待人确认 -----
      const annRows = await db
        .select()
        .from(schema.annotations)
        .where(eq(schema.annotations.projectId, args.id))
        .orderBy(asc(schema.annotations.id));
      const openAnns = annRows.filter((a) => annotationBlocking(a));
      if (openAnns.length > 0) {
        const firstRunId = openAnns[0]?.runId;
        const runTitle =
          allRunRows.find((r) => r.id === firstRunId)?.title ?? `执行单 #${firstRunId}`;
        suggestions.push({
          key: "annotations-open",
          text: `有 ${openAnns.length} 条批注待 AI 处理`,
          reason: `执行单「${runTitle}」等有未处理的阻断批注（实时批注与预置指令型）未被重渲批次回应（这类批注会拦住执行单完成；预置强调型不计）`,
          target_module: "runs",
          target_anchor: firstRunId ? `run-${firstRunId}` : "runs",
        });
      }
      const addressedAnns = annRows.filter((a) => a.status === "addressed");
      if (addressedAnns.length > 0) {
        const firstRunId = addressedAnns[0]?.runId;
        const runTitle =
          allRunRows.find((r) => r.id === firstRunId)?.title ?? `执行单 #${firstRunId}`;
        suggestions.push({
          key: "annotations-addressed",
          text: "有批注已重渲，待你确认",
          reason: `执行单「${runTitle}」等有 ${addressedAnns.length} 条批注已被重渲批次回应（addressed），等你确认解决或重新打开`,
          target_module: "runs",
          target_anchor: firstRunId ? `run-${firstRunId}` : "runs",
        });
      }
      const route_brief = p.projectMode !== "reverse"
        ? adviseRoute({
            goal: p.goal || p.name,
            creative_intent: p.imaginationJson ? readImagination(p.imaginationJson).intent : undefined,
            readiness: probeLocalReadiness(ctx.paths),
          })
        : undefined;
      return {
        project: projectOut(p, s.count, s.latest),
        ...(route_brief ? { route_brief } : {}),
        ...(p.filmType && {semantic_category:projectCategory(ctx,p.id,p.filmType)}),
        ...(args.include_direction&&p.imaginationJson&&p.projectMode!=="reverse"?{direction:(()=>{
          const {phase,revision,constraints,references,intent}=readImagination(p.imaginationJson);
          return {phase,revision,constraints,has_notes:!!references,...(phase==="adopted"?{intent,references}:{})};
        })()}:{}),
        suggestions,
        versions: versions.map((v) => ({
          id: v.id,
          version_no: v.versionNo,
          script: v.script,
          change_reason: v.changeReason,
          source_version_no: v.sourceVersionNo,
          created_at: v.createdAt.toISOString(),
        })),
        runs: {
          counts,
          latest: latestRun
            ? {
                id: latestRun.id,
                title: latestRun.title,
                status: latestRun.status,
                summary: latestRun.summary,
                created_at: latestRun.createdAt.toISOString(),
                finished_at: latestRun.finishedAt
                  ? latestRun.finishedAt.toISOString()
                  : null,
              }
            : null,
        },
      };
    },
  }),

  getProjectVersion: defineAction({
    readOnly: true,
    description: "读取本项目指定文案版本的完整正文和版本信息。getProject 使用 include_history_body=false 时可按需加载历史正文。",
    request: z.object({project_id:z.number().int().positive(),version_id:z.number().int().positive()}),
    response: versionOutSchema,
    async handler(ctx,args) {
      const v=schema.projectVersions;
      const [row]=await ctx.db<typeof schema>().select().from(v).where(and(eq(v.projectId,args.project_id),eq(v.id,args.version_id)));
      if (!row) throw new Error("找不到本项目的指定文案版本");
      return {id:row.id,version_no:row.versionNo,script:row.script,change_reason:row.changeReason,
        source_version_no:row.sourceVersionNo,created_at:row.createdAt.toISOString()};
    },
  }),

  saveVersion: defineAction({
    description: "为项目保存新版本。修改原因必填，历史版本保留，可同时登记新正文选段的 Skill 和设计资源。",
    request: z.object({
      project_id: z.number().int().positive(),
      script: z.string(),
      change_reason: z.string(),
      expected_version_id: z.number().int().positive().nullable().optional(),
      selection_references: textSelectionReferencesSchema.optional(),
    }),
    response: z.object({ version_no: z.number() }),
    async handler(ctx, args) {
      return audited(
        ctx,
        {
          module: "version",
          action: "保存新版本",
          targetType: "version",
          targetId: args.project_id,
        },
        async () => {
          if (!args.script.trim()) throw new Error("文案不能为空");
          if (!args.change_reason.trim()) {
            throw new Error("保存版本必须填写修改原因");
          }
          const selected = args.selection_references;
          const association = selected && { start: selected.start, end: selected.end,
            references: resolveTextReferences(ctx, selected.references) };
          return appendProjectVersion(ctx, args.project_id, args.script, args.change_reason, null, args.expected_version_id, association);
        },
        () => null,
      );
    },
  }),

  restoreVersion: defineAction({
    description:
      "把某个历史版本恢复为新版本：复制其文案生成新版本，并在修改原因中注明来源版本号。",
    request: z.object({
      project_id: z.number().int().positive(),
      version_id: z.number().int().positive(),
      expected_version_id: z.number().int().positive().nullable().optional(),
    }),
    response: z.object({ version_no: z.number() }),
    async handler(ctx, args) {
      return audited(
        ctx,
        {
          module: "version",
          action: "恢复历史版本",
          targetType: "version",
          targetId: args.project_id,
        },
        async () => {
          const db = ctx.db<typeof schema>();
          const [v] = await db
            .select()
            .from(schema.projectVersions)
            .where(eq(schema.projectVersions.id, args.version_id))
            .limit(1);
          if (!v || v.projectId !== args.project_id) {
            throw new Error("要恢复的版本不存在或不属于该项目");
          }
          return appendProjectVersion(ctx, args.project_id, v.script, `恢复自 v${v.versionNo}`, v.versionNo, args.expected_version_id);
        },
        () => null,
      );
    },
  }),
} satisfies ActionsModule;
