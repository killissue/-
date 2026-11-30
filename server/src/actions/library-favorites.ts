import { eq } from "drizzle-orm";
import { defineAction, type ActionsModule, type Ctx, z } from "../../../runtime/actions";
import { designResourceIdSchema } from "../../../shared/annotation-resources";
import * as schema from "../schema";
import { resolveAnnotationResources } from "./design-library";
import { audited, BusinessError } from "./lib/audit";

const key = "library_favorites";
const capabilityId = z.number().int().positive();
const favoritesSchema = z.object({
  resource_ids: z.array(designResourceIdSchema),
  capability_ids: z.array(capabilityId),
});

export async function readLibraryFavorites(ctx: Ctx) {
  const [row] = await ctx.db<typeof schema>().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, key));
  try {
    const result = favoritesSchema.safeParse(JSON.parse(row?.value ?? "null"));
    if (result.success) return result.data;
  } catch { /* 兼容缺失或无效的历史设置。 */ }
  return { resource_ids: [] as string[], capability_ids: [] as number[] };
}

export const libraryFavoriteActions = {
  getLibraryFavorites: defineAction({
    description: "读取本机收藏的设计资料 ID 和能力登记 ID（含 Skill），与审片媒体收藏独立。只读。",
    request: z.object({}), response: favoritesSchema,
    handler: readLibraryFavorites,
  }),
  setLibraryFavorite: defineAction({
    description: "设置或取消一项设计资料或能力（含 Skill）的收藏。不调用资源，不改变使用记录。",
    request: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("resource"), id: designResourceIdSchema, favorite: z.boolean() }),
      z.object({ kind: z.literal("capability"), id: capabilityId, favorite: z.boolean() }),
    ]),
    response: favoritesSchema,
    async handler(ctx, args) {
      return audited(ctx, { module: "library", action: args.favorite ? "收藏库条目" : "取消收藏库条目", targetType: args.kind, targetLabel: String(args.id) }, async () => {
        const db = ctx.db<typeof schema>();
        const current = await readLibraryFavorites(ctx);
        if (args.kind === "resource") {
          const ids = new Set(current.resource_ids);
          if (args.favorite) {
            resolveAnnotationResources(ctx.paths.library, [args.id]);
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
        ctx.invalidateQueries(["library-favorites", "capabilities", "step-capabilities", "logs"]);
        return current;
      });
    },
  }),
} satisfies ActionsModule;
