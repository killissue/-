import { eq } from "drizzle-orm";
import { defineAction, type ActionsModule, type Ctx, z } from "../../../runtime/actions";
import { designResourceIdSchema } from "../../../shared/annotation-resources";
import { findGuide } from "../guides";
import { pickerStatsSchema, readPickerStats, setPickerFavorite } from "./lib/picker-stats";
import * as schema from "../schema";
import { resolveAnnotationResources } from "./design-library";
import { audited, BusinessError } from "./lib/audit";

export const libraryFavoritesKey = "library_favorites";
const key = libraryFavoritesKey;
export const libraryFavoritesBackupSchema = z.object({
  resource_ids: z.array(designResourceIdSchema),
  capability_slugs: z.array(z.string().min(1)),
});
const capabilityId = z.number().int().positive();
const favoritesSchema = z.object({
  resource_ids: z.array(designResourceIdSchema),
  capability_ids: z.array(capabilityId),
  picker_stats: pickerStatsSchema,
});

export function readFavoriteIds(ctx: Ctx) {
  const row = ctx.db<typeof schema>().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, key)).get();
  try {
    const result = favoritesSchema.omit({ picker_stats: true }).safeParse(JSON.parse(row?.value ?? "null"));
    if (result.success) return result.data;
  } catch { /* 兼容缺失或无效的历史设置。 */ }
  return { resource_ids: [] as string[], capability_ids: [] as number[] };
}

export async function readLibraryFavorites(ctx: Ctx) {
  return {...readFavoriteIds(ctx), picker_stats: readPickerStats(ctx.db<typeof schema>())};
}

export const libraryFavoriteActions = {
  getLibraryFavorites: defineAction({
    readOnly: true,
    description: "读取设计资料和能力收藏，以及参考指南、项目色板的收藏与已确认使用次数。与审片媒体收藏独立，只读。",
    request: z.object({}), response: favoritesSchema,
    handler: readLibraryFavorites,
  }),
  setLibraryFavorite: defineAction({
    description: "设置或取消设计资料、能力（含 Skill）、参考指南或项目色板的收藏。不调用资源，不改变使用记录。",
    request: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("resource"), id: designResourceIdSchema, favorite: z.boolean() }),
      z.object({ kind: z.literal("capability"), id: capabilityId, favorite: z.boolean() }),
      z.object({ kind: z.literal("guide"), id: z.string().min(1).max(240), favorite: z.boolean() }),
      z.object({ kind: z.literal("palette"), id: capabilityId, project_id: capabilityId, favorite: z.boolean() }),
    ]),
    response: favoritesSchema,
    async handler(ctx, args) {
      return audited(ctx, { module: "library", action: args.favorite ? "收藏库条目" : "取消收藏库条目", targetType: args.kind, targetLabel: String(args.id) }, async () => {
        const db = ctx.db<typeof schema>();
        if (args.kind === "guide" || args.kind === "palette") {
          db.transaction(tx => {
            if (args.kind === "guide") {
              if (!findGuide(args.id)) throw new BusinessError("参考指南不存在，请刷新列表。");
            } else {
              const row = tx.select().from(schema.colorSchemes).where(eq(schema.colorSchemes.id, args.id)).get();
              if (row?.projectId !== args.project_id) throw new BusinessError("色板不存在或不属于该项目。");
            }
            setPickerFavorite(tx, args.kind, args.id, args.favorite);
          });
          ctx.invalidateQueries(["library-favorites", "guides", "guide-recommendations", "colorSchemes", "logs"]);
          return readLibraryFavorites(ctx);
        }
        const { picker_stats: _, ...current } = await readLibraryFavorites(ctx);
        if (args.kind === "resource") {
          const ids = new Set(current.resource_ids);
          if (args.favorite) {
            resolveAnnotationResources(ctx.paths.library, [args.id], [], ctx.paths.data);
            ids.add(args.id);
          } else ids.delete(args.id);
          current.resource_ids = [...ids];
        } else {
          const ids = new Set(current.capability_ids);
          if (args.favorite) {
            const [row] = await db.select({ id: schema.capabilities.id }).from(schema.capabilities).where(eq(schema.capabilities.id, args.id));
            if (!row) throw new BusinessError("能力登记已移除，请刷新列表。");
            ids.add(args.id);
          } else ids.delete(args.id);
          current.capability_ids = [...ids];
        }
        const value = JSON.stringify(current);
        await db.insert(schema.settings).values({ key, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
        ctx.invalidateQueries(["library-favorites", "capabilities", "step-capabilities", "design-units", "project-diffusion", "film-type-recommend", "logs"]);
        return { ...current, picker_stats: readPickerStats(db) };
      });
    },
  }),
} satisfies ActionsModule;
