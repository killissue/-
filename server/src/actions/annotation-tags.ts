// 批注分类标签（审查池 V0.2）：给问题类或优势类批注打上问题指纹、特征标签，供立案与趋势审查归并。
// 标签单独成表、整体替换；批注本身（原文、画面定位、要求版本）不变。
import { asc, eq, inArray } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { annotationTagListSchema, annotationTagSchema } from "../../../shared/annotation-tags";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";

const positive = z.number().int().positive();

export const annotationTagActions = {
  setAnnotationTags: defineAction({
    description: "给一条批注设置分类标签（整体替换，传空数组即清除），用于归纳问题指纹（如 edge_aliasing）或优势特征。批注原文与画面定位不变。",
    request: z.object({ annotation_id: positive, tags: annotationTagListSchema }),
    response: z.object({ tags: z.array(z.string()) }),
    async handler(ctx, args) {
      return audited(ctx, { module: "annotation", action: "设置批注标签", targetType: "annotation", targetId: args.annotation_id }, async () => {
        const db = ctx.db<typeof schema>();
        const [annotation] = await db.select({ id: schema.annotations.id }).from(schema.annotations).where(eq(schema.annotations.id, args.annotation_id)).limit(1);
        if (!annotation) throw new BusinessError(`批注 #${args.annotation_id} 不存在`);
        const tags = [...new Set(args.tags)];
        if (!tags.length) await db.delete(schema.annotationTags).where(eq(schema.annotationTags.annotationId, args.annotation_id));
        else {
          const values = { tagsJson: JSON.stringify(tags), updatedAt: new Date().toISOString() };
          await db.insert(schema.annotationTags).values({ annotationId: args.annotation_id, ...values })
            .onConflictDoUpdate({ target: schema.annotationTags.annotationId, set: values });
        }
        ctx.invalidateQueries();
        return { tags };
      }, result => ({ detail: result.tags.length ? result.tags.join("、") : "清除标签" }));
    },
  }),

  listAnnotationTags: defineAction({
    readOnly: true,
    description: "查询批注分类标签：可按执行单或标签筛选，返回每条批注的标签，并按标签汇总涉及的批注数和执行单数（同一指纹在多张执行单中重复出现，是立案或趋势审查的信号）。汇总只统计筛选后的批注。只读。",
    request: z.object({ run_id: positive.optional(), tag: annotationTagSchema.optional() }),
    response: z.object({
      annotations: z.array(z.object({ annotation_id: positive, run_id: positive, kind: z.string(), tags: z.array(z.string()) })),
      summary: z.array(z.object({ tag: z.string(), annotation_count: z.number().int(), run_count: z.number().int() })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.annotationTags).orderBy(asc(schema.annotationTags.annotationId));
      const ids = rows.map(row => row.annotationId);
      const annotations = ids.length
        ? await db.select({ id: schema.annotations.id, runId: schema.annotations.runId, kind: schema.annotations.kind }).from(schema.annotations).where(inArray(schema.annotations.id, ids))
        : [];
      const byId = new Map(annotations.map(row => [row.id, row]));
      const items = rows.flatMap(row => {
        const annotation = byId.get(row.annotationId);
        if (!annotation) return [];
        const tags = annotationTagListSchema.parse(JSON.parse(row.tagsJson));
        if (args.run_id && annotation.runId !== args.run_id) return [];
        if (args.tag && !tags.includes(args.tag)) return [];
        return [{ annotation_id: annotation.id, run_id: annotation.runId, kind: annotation.kind, tags }];
      });
      const totals = new Map<string, { annotations: Set<number>; runs: Set<number> }>();
      for (const item of items) for (const tag of item.tags) {
        const entry = totals.get(tag) ?? { annotations: new Set<number>(), runs: new Set<number>() };
        entry.annotations.add(item.annotation_id);
        entry.runs.add(item.run_id);
        totals.set(tag, entry);
      }
      const summary = [...totals].map(([tag, entry]) => ({ tag, annotation_count: entry.annotations.size, run_count: entry.runs.size }))
        .sort((a, b) => b.run_count - a.run_count || b.annotation_count - a.annotation_count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
      return { annotations: items, summary };
    },
  }),
} satisfies ActionsModule;
