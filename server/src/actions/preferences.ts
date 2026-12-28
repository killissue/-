// 由 server/src/actions.ts 原样迁出（拆分第 1 步，2026-11-22），逻辑未改。
import { eq } from "drizzle-orm";
import { defineAction, z, type ActionsModule } from "../../../runtime/actions";
import * as schema from "../schema";
import { DEFAULT_PREFERENCES, parsePreferences, preferencesSchema } from "../../../shared/preferences";
import { manuscriptSkill } from "../../../shared/skill-kind";
import { audited } from "./lib/audit";

export const preferenceActions = {
  getPreferences: defineAction({
    readOnly: true,
    description: "读取本机工作台设置：主题、密度、默认入口、审片静音/速度、标记与已解决批注的默认显示。",
    request: z.object({}), response: z.object({ preferences: preferencesSchema }),
    async handler(ctx) { const db = ctx.db<typeof schema>(); const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "app_preferences")); return { preferences: parsePreferences(row?.value) }; },
  }),
  updatePreferences: defineAction({
    description: "按字段更新设置，持久化到本机数据库，不改动项目内容。",
    request: z.object({ patch: preferencesSchema.partial() }), response: z.object({ preferences: preferencesSchema }),
    async handler(ctx, args) {
      return audited(ctx, { module: "system", action: "修改设置", targetType: "settings" }, async () => {
        const db = ctx.db<typeof schema>(); const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "app_preferences"));
        const slug = args.patch.default_rewrite_skill;
        if (slug) {
          const [skill] = await db.select({ kind: schema.capabilities.kind }).from(schema.capabilities).where(eq(schema.capabilities.slug, slug));
          if (!skill || !manuscriptSkill({kind:skill.kind,slug})) throw new Error("只能将已登记的 Skill 设为文案改写默认项");
        }
        const preferences = preferencesSchema.parse({ ...parsePreferences(row?.value), ...args.patch });
        await db.insert(schema.settings).values({ key: "app_preferences", value: JSON.stringify(preferences) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify(preferences) } });
        ctx.invalidateQueries(); return { preferences };
      }, () => ({ detail: `更新设置：${Object.keys(args.patch).join("、")}` }));
    },
  }),
  resetPreferences: defineAction({
    description: "恢复本机偏好默认值，不删除项目、批注或日志。",
    request: z.object({}), response: z.object({ preferences: preferencesSchema }),
    async handler(ctx) {
      return audited(ctx, { module: "system", action: "恢复默认设置", targetType: "settings" }, async () => {
        const db = ctx.db<typeof schema>(); await db.delete(schema.settings).where(eq(schema.settings.key, "app_preferences")); ctx.invalidateQueries(); return { preferences: { ...DEFAULT_PREFERENCES } };
      });
    },
  }),
} satisfies ActionsModule;
