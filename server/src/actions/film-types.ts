import { creativeIntent, adoptedIntent, directionText } from "../../../shared/project-imagination";
// 项目类型与按类型推荐（借鉴 Leonxlnx/taste-skill：先判断是哪一类片子，再决定风格、标准和特效分寸）。
import { directionFor,terms as visualTerms } from "./lib/visual-intent";
import { asc, desc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { FILM_TYPES, filmTypeLabels, filmTypeSchema, findFilmType } from "../../../shared/film-types";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { buildCreativeBrief, briefSchema, classify, durationNote, itemSchema, LIMIT, notForSchema } from "./lib/creative-brief";
import { checkContinuity } from "./lib/continuity";
import { readProjectStack, resolveDesignStack, stackCorpus } from "./lib/design-stack";
import { loadDesignUnits, type UnitDetail } from "./lib/design-unit-lookup";
import { loadStyleNodes } from "./lib/style-tree";
import { favoriteFirst } from "../../../shared/library-ranking.mjs";
import { rankStylesBySemantic } from "../../../shared/style-tree";
import { readDiffusion } from "../../../shared/creative-chain";
import { ensureSceneSlugs } from "./lib/scene";
import { sceneActions } from "./scenes";
import { designResourceRecords } from "./design-library";

const positive = z.number().int().positive();
const filmDetails=z.object({
      id: filmTypeSchema, label: z.string(), description: z.string(), duration: z.tuple([z.number(), z.number()]),
      effects: z.enum(["restrained", "moderate", "rich"]), keywords: z.array(z.string()), standards: z.array(z.string()), guidance: z.array(z.string()),
      structure: z.array(z.object({ key: z.string(), title: z.string(), share: z.number(), intent: z.string() })), avoid: z.array(z.string()),
    });
const recommendationSchema=z.object({
  film_type:z.string(),
  type:z.object({label:z.string(),description:z.string(),duration:z.tuple([z.number(),z.number()]),effects:z.string(),guidance:z.array(z.string())}).nullable(),
  standards:z.array(z.object({id:z.string(),name:z.string(),class:z.string()})),
  styles:z.array(itemSchema),units:z.array(itemSchema),not_for:z.array(notForSchema),
  duration:z.object({total_seconds:z.number().nullable(),note:z.string()}),
});
type Recommendation=z.infer<typeof recommendationSchema>;
const compactItem=itemSchema.pick({id:true,system_id:true,name:true,status:true,matched_by:true,measure_targets:true});
const compactRecommendationSchema=z.object({
  view:z.literal("compact"),film_type:z.string(),styles:z.array(compactItem).max(2),units:z.array(compactItem).max(1),
  omitted:z.object({styles:z.number().int().nonnegative(),units:z.number().int().nonnegative(),standards:z.number().int().nonnegative(),not_for:z.number().int().nonnegative()}),
  read_more:z.object({action:z.literal("recommendForProject"),args:z.object({project_id:positive})}),
});
type CompactRecommendation=z.infer<typeof compactRecommendationSchema>;
function recommendationView(full:Recommendation,projectId:number,view:"full"|"compact",selected:boolean):Recommendation|CompactRecommendation{
  if(view==="full")return full;
  // Explicit choices are not re-ranked. Keep exact locators and the reason;
  // long guidance and further candidates remain in the existing full action.
  const style=(item:Recommendation["styles"][number])=>{
    const {id,system_id,name,status}=item;
    return {id,system_id,name,status,matched_by:item.matched_by.slice(0,item.measure_targets?.length?2:1),
      ...(item.measure_targets?.length?{measure_targets:item.measure_targets.slice(0,1)}:{})};
  };
  const styles=full.styles.slice(0,selected?1:2).map(style),units=full.units.slice(0,1).map(style);
  return {view:"compact",film_type:full.film_type,styles,units,
    omitted:{styles:full.styles.length-styles.length,units:full.units.length-units.length,standards:full.standards.length,not_for:full.not_for.length},
    read_more:{action:"recommendForProject",args:{project_id:projectId}}};
}
import {semanticActions,resolveCategory,projectCategoryKey} from "./lib/semantic-category";
import {categoryId} from "../../../shared/semantic-category";

export const filmTypeActions = {
  ...semanticActions,
  listFilmTypes: defineAction({
    readOnly: true,
    description: "只看名称传 view=names，按 id 可取单项。默认列出可选的项目类型（含创意短片等）：说明、常见总时长、特效分寸（restrained 克制 / moderate 适中 / rich 可以放开）、匹配关键词、建议优先核对的判断标准、制作要点、推荐的段落结构（各段占总时长的比例）和这一类要避免的做法。只读。",
    request: z.object({view:z.enum(["names","full"]).optional(),id:filmTypeSchema.optional()}),
    response:z.object({types:z.array(filmDetails).or(z.array(filmDetails.pick({id:true,label:true})))}),
    async handler(_,args) {
      const types=FILM_TYPES.filter(t=>!args.id||t.id===args.id);
      return {types:args.view==="names"?types.map(({id,label})=>({id,label})):types};
    },
  }),

  setProjectFilmType: defineAction({
    description: "设置项目类型（listFilmTypes 里的 id），传空字符串清空。类型写进任务包的 project.film_type，用于按类型推荐风格、标准和特效分寸；只是推荐，不限制使用其他单元。",
    request: z.object({ project_id: positive, film_type: z.union([filmTypeSchema, z.literal("")]), semantic_category:categoryId.optional() }),
    response: z.object({ film_type: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "project", action: "设置项目类型", targetType: "project", targetId: args.project_id }, async () => {
        const db = ctx.db<typeof schema>();
        const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
        if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
        const category=args.semantic_category?resolveCategory(ctx,args.semantic_category):undefined;
        if(category && category.base!==args.film_type)throw new BusinessError("基础片种与类别不一致");
        db.transaction(tx=>{
          tx.update(schema.projects).set({ filmType: args.film_type, updatedAt: new Date() }).where(eq(schema.projects.id, args.project_id)).run();
          const key=projectCategoryKey(args.project_id);
          tx.delete(schema.settings).where(eq(schema.settings.key,key)).run();
          if(category && category.id!==category.base)tx.insert(schema.settings).values({key,value:category.id}).run();
        });
        ctx.invalidateQueries();
        return { film_type: args.film_type };
      }, result => ({ detail: result.film_type ? `类型：${filmTypeLabels[result.film_type as keyof typeof filmTypeLabels]}` : "清空类型" }));
    },
  }),

  recommendForProject: defineAction({
    readOnly: true,
    description: "按项目类型推荐：类型说明、制作要点和特效分寸；建议优先核对的判断标准（只列资料库里存在的）；先核对片型适用范围，再按项目和分镜的正向风格线索排序，排除冲突材质；显式已选风格附手法和可选量尺建议，并关联真实可用的参考单元；风格和其他单元各最多 20 个，以及声明不适合该类型的单元；项目各场总时长与该类型常见时长的对照。未选类型时按目标和分镜正向线索少量推荐，不写入片型。AI 可传 view=compact，只读最相关风格、参考单元和完整入口。只读。",
    request: z.object({ project_id: positive, view:z.enum(["full","compact"]).default("full") }),
    response:z.union([recommendationSchema,compactRecommendationSchema]),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
      if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
      const type = findFilmType(project.filmType);
      const scenes = await db.select().from(schema.scenes).where(eq(schema.scenes.projectId, args.project_id))
        .orderBy(asc(schema.scenes.sortOrder), asc(schema.scenes.id));
      const frames = scenes.reduce((sum, scene) => sum + Math.max(0, scene.durFrames), 0);
      const total = frames > 0 && project.fps > 0 ? Math.round((frames / project.fps) * 10) / 10 : null;
      const direction = directionFor(directionText(project),scenes);
      // 语义风格树联动：扩散 style 格的 ref/关键词直接触发推荐，不必先定片型。
      const styleCell=(()=>{try{return readDiffusion(project.diffusionJson)?.fields.style;}catch{return undefined;}})();
      const styleNodes=(()=>{try{return loadStyleNodes(ctx);}catch{return [];}})();
      const selected=styleCell?.ref?styleNodes.find(node=>node.ref===styleCell.ref):undefined;
      const semanticStyles=(()=>{
        const query=[styleCell?.value??"",...(styleCell?.keywords??[])].join(" ");
        const ranked=rankStylesBySemantic(query,styleNodes);
        const rows=[
          ...(selected?[{node:selected,via:`扩散已选 ${selected.ref}（${selected.semantic.family}）`}]:[]),
          ...ranked.filter(row=>row.node.ref!==selected?.ref).map(row=>({node:row.node,via:row.via})),
          ...(selected?favoriteFirst(styleNodes.filter(node=>node.semantic.family===selected.semantic.family&&node.ref!==selected.ref),node=>!!node.favorite)
            .map(node=>({node,via:`同大类 ${selected.semantic.family} 备选`})):[]),
        ];
        const seen=new Set<string>();
        return rows.filter(row=>!seen.has(row.node.ref)&&seen.add(row.node.ref)).map(row=>({
          id:row.node.ref,system_id:row.node.system_id,kind:"style",name:row.node.name,version:row.node.version??"1.0.0",
          status:row.node.status,reason:"keyword" as const,...(row.node.favorite&&{favorite:true as const,favorite_resource_id:row.node.favorite_resource_id}),matched_by:[row.via,...row.node.semantic.techniques.slice(0,3)],
          ...(row.node.ref===selected?.ref&&row.node.semantic.measure_targets.length?{measure_targets:row.node.semantic.measure_targets.slice(0,4)}:{}),
        }));
      })();
      // When the visual direction alone matched existing styles, keep the
      // match strength/film applicability, and reorder only equal class slots.
      const styleKey=(item:Pick<z.infer<typeof itemSchema>,"system_id"|"id">)=>item.system_id+":"+item.id;
      const byRef=new Map(styleNodes.map(node=>[node.system_id+":"+node.ref,node]));
      function rankPickedStyles(picked:z.infer<typeof itemSchema>[]) {
        const rows=picked.filter(item=>item.kind==="style");
        const group=(item:z.infer<typeof itemSchema>)=>{
          const node=byRef.get(styleKey(item));
          return node?JSON.stringify([node.semantic.family,item.reason,[...item.matched_by].sort()]):"";
        };
        const groups=new Map<string,typeof rows>();
        for(const row of rows){const key=group(row);if(key)groups.set(key,[...(groups.get(key)??[]),row]);}
        for(const [key,items] of groups)groups.set(key,favoriteFirst(items,item=>!!byRef.get(styleKey(item))?.favorite));
        return rows.map(row=>{
          const item=groups.get(group(row))?.shift()??row;
          const node=byRef.get(styleKey(item));
          return node?.favorite?{...item,favorite:true as const,favorite_resource_id:node.favorite_resource_id}:item;
        });
      }
      // Only an explicit selected ref can bring its declared reference assets
      // along. Scope check uses the real catalog, not registry-wide projections.
      function linkedUnits(all:UnitDetail[],notFor:z.infer<typeof notForSchema>[]) {
        if(!selected?.semantic.resource_ids?.length)return [];
        const wanted=new Set(selected.semantic.resource_ids);
        const blocked=new Set(notFor.map(styleKey));
        const excluded=new Set(direction.exclude.filter(term=>!direction.axes.some(axis=>axis.values.includes(term))));
        const explicitlyExcluded=(u:UnitDetail)=>visualTerms([u.name,u.description,...u.tags,...u.triggers].join(" "))
          .some(axis=>axis.values.some(term=>excluded.has(term)));
        let available:Set<string>;
        try{available=new Set(designResourceRecords(ctx.paths.library,{projectId:args.project_id},ctx.paths.data).map(entry=>entry.id));}
        catch{return [];}
        return all.filter(unit=>unit.status!=="deprecated"&&unit.body.catalog==="design-assets"&&
          typeof unit.body.entry_id==="string"&&wanted.has(unit.body.entry_id)&&available.has(unit.body.entry_id)&&!blocked.has(styleKey(unit))&&!explicitlyExcluded(unit))
          .slice(0,3).map(unit=>({
            id:unit.id,system_id:unit.system_id,kind:unit.kind,name:unit.name,version:unit.version,status:unit.status,
            reason:"keyword" as const,matched_by:["已选风格 "+selected.name+"（"+selected.ref+"）关联参考"],
          }));
      }
      function recommendUnits(all:UnitDetail[],picked:z.infer<typeof itemSchema>[],notFor:z.infer<typeof notForSchema>[],limit:number) {
        const linked=linkedUnits(all,notFor),seen=new Set(linked.map(styleKey));
        return [...linked,...picked.filter(p=>p.kind!=="style"&&p.kind!=="standard"&&!seen.has(styleKey(p)))].slice(0,limit);
      }
      if (!type) {
        const all=direction.axes.length||selected?.semantic.resource_ids?.length?(await loadDesignUnits(ctx)).units:[];
        const {picked,notFor}=classify(all,undefined,direction);
        const styles=[...semanticStyles,...rankPickedStyles(picked).filter(p=>!semanticStyles.some(s=>s.id===p.id))].slice(0,5);
        const units=recommendUnits(all,picked,notFor,3);
        return recommendationView({film_type:"",type:null,standards:[],styles,units,not_for:[],
          duration:{total_seconds:total,note:styles.length||units.length?"按扩散风格/目标和分镜推荐，未设置片型":"暂未匹配。可补充材质、色彩或动作描述，片型可选。"}},args.project_id,args.view,!!selected);
      }
      const { units } = await loadDesignUnits(ctx);
      const { picked, notFor } = classify(units, type, direction);
      const review = new Set(checkContinuity(scenes, project.fps, type.id, project.goal).tells.map(t=>t.unit_id));
      const standards = type.standards.flatMap(id => {
        const unit = units.find(item => item.id === id && item.status !== "deprecated");
        return unit && (unit.body["class"]!=="reflex" || review.has(id)) ? [{ id: unit.id, name: unit.name, class: String(unit.body["class"] ?? "") }] : [];
      });
      const note = durationNote(type, total);
      return recommendationView({
        film_type: type.id,
        type: { label: type.label, description: type.description, duration: type.duration, effects: type.effects, guidance: [...direction.axes.map(a=>a.axis+" · "+a.values.join("、")), ...type.guidance] },
        standards,
        styles: [...semanticStyles.filter(item=>item.id===styleCell?.ref || !notFor.some(row=>row.id===item.id&&row.system_id===item.system_id)), ...rankPickedStyles(picked).filter(item => !semanticStyles.some(s => s.id === item.id))].slice(0, LIMIT),
        units: recommendUnits(units,picked,notFor,LIMIT),
        not_for: notFor.slice(0, LIMIT),
        duration: { total_seconds: total, note },
      },args.project_id,args.view,!!selected);
    },
  }),
  scaffoldScenesFromStructure: defineAction({
    description: "按项目类型推荐的段落结构生成空场景：每段一张场景卡，标题、地址 id 和意图取自结构，时长按各段比例分配 total_seconds（不填取该类型常见时长的中间值）。项目已有场景时需要 append 为 true，新场景接在后面，地址 id 重复时自动加序号。之后在视觉规划里补图层、镜头和衔接。",
    request: z.object({ project_id: positive, total_seconds: z.number().positive().max(3600).optional(), append: z.boolean().default(false) }),
    response: z.object({ created: z.array(z.object({ id: positive, slug: z.string(), title: z.string(), dur_frames: z.number().int() })) }),
    async handler(ctx, args) {
      return audited(ctx, { module: "scene", action: "按结构生成场景", targetType: "project", targetId: args.project_id }, async () => {
        const db = ctx.db<typeof schema>();
        const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
        if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
        const type = findFilmType(project.filmType);
        if (!type) throw new BusinessError("请先设项目类型，再按结构生成场景");
        if (!type.structure.length) throw new BusinessError(`「${type.label}」没有推荐的段落结构`);
        const existing = await ensureSceneSlugs(ctx, args.project_id);
        if (existing.length && !args.append) throw new BusinessError(`项目已有 ${existing.length} 个场景；要接在后面请传 append: true`);
        const total = args.total_seconds ?? (type.duration[0] + type.duration[1]) / 2;
        const used = new Set(existing.map(scene => scene.slug));
        const upsert = sceneActions.upsertScene;
        const created: { id: number; slug: string; title: string; dur_frames: number }[] = [];
        for (const beat of type.structure) {
          let slug = beat.key;
          for (let n = 2; used.has(slug); n++) slug = `${beat.key}-${n}`;
          used.add(slug);
          const dur = Math.max(1, Math.round(total * beat.share * project.fps));
          const { id } = await upsert.handler(ctx, upsert.request.parse({
            project_id: args.project_id, title: beat.title, slug, dur_frames: dur, intent: beat.intent,
            style: "", camera: "", motion: "", material: "", sound: "", keep: "", avoid: "", layers: [], marks: [], cues: [],
          }));
          created.push({ id, slug, title: beat.title, dur_frames: dur });
        }
        ctx.invalidateQueries();
        return { created };
      }, result => ({ detail: `${result.created.map(item => item.slug).join("、")}` }));
    },
  }),

  getCreativeBrief: defineAction({
    readOnly: true,
    description: "读取项目的创作简报：项目类型和说明、特效分寸、常见时长与现有总时长对照、制作要点、推荐的段落结构（每段建议秒数）与现有场景、影片风格（优先取设计系统栈，按项目意图推荐）、多维风格线索和可选对照试样、片型常见问题和明确排除项、交付前清单（底线标准、类型建议核对的标准、连贯与节奏提示、规划里的 AI 痕迹、收尾检查）。没设项目类型时 brief 为 null。设了类型的项目，任务包里也带同样的 brief。只读。",
    request: z.object({ project_id: positive }),
    response: z.object({ brief: briefSchema.nullable(), creative_intent:creativeIntent.optional() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.project_id)).limit(1);
      if (!project) throw new BusinessError(`项目 #${args.project_id} 不存在`);
      const intent=adoptedIntent(project.imaginationJson);
      const direction=intent ? {creative_intent:intent} : {};
      if (!findFilmType(project.filmType)) return { ...direction,brief: null };
      const scenes = await ensureSceneSlugs(ctx, args.project_id);
      const { units } = await loadDesignUnits(ctx);
      const stack = await readProjectStack(ctx, args.project_id);
      let stackStyles: { id: string; system_id: string }[] = [];
      if (stack) {
        const [latest] = await db.select().from(schema.projectVersions).where(eq(schema.projectVersions.projectId, args.project_id)).orderBy(desc(schema.projectVersions.versionNo)).limit(1);
        const resolved = await resolveDesignStack(ctx, stack.stack, stackCorpus(project, latest?.script ?? "", scenes));
        stackStyles = resolved.selected_units.filter(item => item.kind === "style").map(item => ({ id: item.id, system_id: item.system_id }));
      }
      return { ...direction,brief: buildCreativeBrief({ goal:directionText(project), filmType: project.filmType, fps: project.fps, scenes, units, stackStyles, continuity: checkContinuity(scenes, project.fps, project.filmType,project.goal) }) };
    },
  }),
} satisfies ActionsModule;
