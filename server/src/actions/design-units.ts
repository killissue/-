// 设计系统综合体第 2 期：单元只读查询。来源与"待复核"警告的计算见 ./lib/design-unit-lookup。
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { designResourceKindSchema } from "../../../shared/design-resource-kind";
import { unitKindSchema, unitStatusSchema } from "../../../shared/design-unit";
import { filmTypeSchema } from "../../../shared/film-types";
import { loadStyleNodes } from "./lib/style-tree";
import { favoriteFirst } from "../../../shared/library-ranking.mjs";
import { findDesignUnit, loadDesignUnits, unitDetailSchema, unitSummarySchema } from "./lib/design-unit-lookup";

export const designUnitActions = {
  listDesignUnits: defineAction({
    readOnly: true,
    description: "检索设计系统里的单元（技能、工具、模板、算法、数据、指南、配方、经验、判断标准）。可按设计系统、单元类型、资源库原类型、状态、关键词和是否待复核筛选；resource_kind 为 null 时只查非设计资料单元，关键词须全部出现在 id、名称、描述、标签或触发词中。来源包括 unit.json、由指南和本地设计资料目录投影的单元，以及能力表（作为 core 的工具单元）。open_case_ids 列出引用该单元且未结案的审查池案件（待复核）。附带扫描发现的问题。只读。",
    request: z.object({
      system_id: z.string().trim().min(1).max(80).optional(),
      kind: unitKindSchema.optional(),
      resource_kind: designResourceKindSchema.nullable().optional(),
      status: unitStatusSchema.optional(),
      query: z.string().trim().max(200).default(""),
      under_review: z.boolean().optional(),
      // 只要适合该项目类型的单元：film_types 为空（不限）或包含它
      film_type: filmTypeSchema.optional(),
      limit: z.number().int().min(1).max(200).default(50),
      offset: z.number().int().nonnegative().default(0),
      refresh: z.boolean().default(false),
    }),
    response: z.object({ total: z.number().int().nonnegative(), issues: z.array(z.string()), units: z.array(unitSummarySchema.extend({favorite:z.literal(true).optional(),semantic_family:z.string().optional(),semantic_techniques:z.array(z.string()).optional()})) }),
    async handler(ctx, args) {
      const { registry, units, issues } = await loadDesignUnits(ctx, { refresh: args.refresh, systemId: args.system_id });
      const words = args.query.normalize("NFKC").toLowerCase().split(/\s+/u).filter(Boolean);
      const matched = units.filter(unit => {
        if (args.kind && unit.kind !== args.kind) return false;
        if (args.resource_kind !== undefined && (unit.resource_kind ?? null) !== args.resource_kind) return false;
        if (args.status && unit.status !== args.status) return false;
        if (args.under_review !== undefined && (unit.open_case_ids.length > 0) !== args.under_review) return false;
        if (args.film_type && unit.film_types.length && !unit.film_types.includes(args.film_type)) return false;
        if (!words.length) return true;
        const haystack = [unit.id, unit.name, unit.description, ...unit.tags, ...unit.triggers].join(" ").normalize("NFKC").toLowerCase();
        return words.every(word => haystack.includes(word));
      });
      const styles=matched.some(unit=>unit.kind==="style")?new Map(loadStyleNodes(ctx,registry).map(node=>[node.system_id+":"+node.ref,node])):new Map();
      const byFamily=new Map<string,typeof matched>();
      for(const unit of matched){const family=styles.get(unit.system_id+":"+unit.id)?.semantic.family;if(family)byFamily.set(family,[...(byFamily.get(family)??[]),unit]);}
      for(const [family,rows] of byFamily)byFamily.set(family,favoriteFirst(rows,unit=>!!styles.get(unit.system_id+":"+unit.id)?.favorite));
      const page=matched.map(unit=>{const family=styles.get(unit.system_id+":"+unit.id)?.semantic.family;return family?byFamily.get(family)!.shift()!:unit;}).slice(args.offset,args.offset+args.limit)
        .map(unit=>{
          const node=styles.get(unit.system_id+":"+unit.id);
          return node?{...unit,semantic_family:node.semantic.family,semantic_techniques:node.semantic.techniques,
            ...(node.favorite&&{favorite:true as const})}:unit;
        });
      return { total: matched.length, issues, units: page };
    },
  }),

  getDesignUnit: defineAction({
    readOnly: true,
    description: "按 id 读取一个设计单元的完整描述：来源与许可、检查项、关系、内容哈希、主文件位置、类型相关信息（判断标准的类别、适用条件、证据、例外政策、召回池），以及待复核警告（引用它且未结案的审查池案件）。同一 id 出现在多个设计系统时需指定 system_id。只读。",
    request: z.object({ id: z.string().trim().min(1).max(200), system_id: z.string().trim().min(1).max(80).optional() }),
    response: z.object({ unit: unitDetailSchema }),
    async handler(ctx, args) {
      return { unit: await findDesignUnit(ctx, args.id, args.system_id) };
    },
  }),
} satisfies ActionsModule;
