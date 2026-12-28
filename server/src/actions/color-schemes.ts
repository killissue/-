// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import { and, asc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { normalizeProjectPalette, projectPalettePresetIdSchema, projectPalettePresets } from "../../../shared/project-palette";
import * as schema from "../schema";
import { audited } from "./lib/audit";
import { colorSchemeImportRequest, colorSchemeOut, colorSchemeOutSchema, insertColorScheme, resolveColorSchemeInput, selectPaletteRow } from "./lib/color";
import { deletePaletteStats, rankPickerItems, readPickerStats } from "./lib/picker-stats";
import { okResponse } from "./lib/parse";

export const colorSchemeActions = {
  listColorSchemes: defineAction({
    readOnly: true,
    description:
      "列出本项目色板及选中状态，收藏优先、同组按使用次数降序，同分按 id 正序。新版色板含 palette，旧色板继续返回原有明暗角色表。",
    request: z.object({ project_id: z.number().int().positive() }),
    response: z.object({ schemes: z.array(colorSchemeOutSchema) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.colorSchemes)
        .where(eq(schema.colorSchemes.projectId, args.project_id))
        .orderBy(asc(schema.colorSchemes.id));
      return { schemes: rankPickerItems(rows.map(colorSchemeOut), readPickerStats(db).palette) };
    },
  }),

  importColorScheme: defineAction({
    description: "导入新版色板 {version:1,name,colors,order?,stops?,preview?}（scheme 或 scheme_json）。兼容旧版 seed/variant/light/dark，也可像以前一样使用旧版顶层字段。只保存，不自动选中。",
    request: colorSchemeImportRequest,
    response: z.object({
      id: z.number(),
      seed: z.string(),
      variant: z.string(),
    }),
    async handler(ctx, args) {
      let logDetail = "";
      return audited(
        ctx,
        {
          module: "colorscheme",
          action: "导入配色方案",
          targetType: "colorscheme",
          targetLabel: args.seed ?? "",
        },
        async () => {
          const input = resolveColorSchemeInput(args);
          const r = await insertColorScheme(ctx, args.project_id, input);
          logDetail = `色板 #${r.id} 已存入项目 #${args.project_id}`;
          return r;
        },
        (r) => ({ targetId: r.id, targetLabel: r.seed, detail: logDetail }),
      );
    },
  }),

  createColorScheme: defineAction({
    description: "导入项目色板的同义入口，与 importColorScheme 使用同一校验和存储规则。",
    request: colorSchemeImportRequest,
    response: z.object({
      id: z.number(),
      seed: z.string(),
      variant: z.string(),
    }),
    async handler(ctx, args) {
      let logDetail = "";
      return audited(
        ctx,
        {
          module: "colorscheme",
          action: "导入配色方案",
          targetType: "colorscheme",
          targetLabel: args.seed ?? "",
        },
        async () => {
          const input = resolveColorSchemeInput(args);
          const r = await insertColorScheme(ctx, args.project_id, input);
          logDetail = `色板 #${r.id} 已存入项目 #${args.project_id}`;
          return r;
        },
        (r) => ({ targetId: r.id, targetLabel: r.seed, detail: logDetail }),
      );
    },
  }),

  selectColorScheme: defineAction({
    description: "为项目指定一套色板；id 为 null 恢复未指定。只影响此后生成的任务包，不改历史执行单或工作台主题。",
    request: z.object({ project_id: z.number().int().positive(), id: z.number().int().positive().nullable() }),
    response: okResponse,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      return audited(ctx, { module: "colorscheme", action: "选取项目色板", targetType: "project", targetId: args.project_id }, async () => {
        const [project] = await db.select({ id: schema.projects.id }).from(schema.projects)
          .where(eq(schema.projects.id, args.project_id)).limit(1);
        if (!project) throw new Error("项目不存在");
        db.transaction(tx => selectPaletteRow(tx, args.project_id, args.id));
        ctx.invalidateQueries();
        return { ok: true as const };
      }, () => ({ detail: args.id === null ? "已取消指定" : `项目色板 #${args.id}` }));
    },
  }),

  deleteColorScheme: defineAction({
    description: "删除一条项目配色方案记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "colorscheme",
          action: "删除配色方案",
          targetType: "colorscheme",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.colorSchemes)
            .where(eq(schema.colorSchemes.id, args.id))
            .limit(1);
          label = old?.seed ?? "";
          await db.batch([deletePaletteStats(db, [args.id]),
            db.delete(schema.colorSchemes).where(eq(schema.colorSchemes.id, args.id))]);
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),
} satisfies ActionsModule;

export const palettePresetActions = {
  selectPalettePreset: defineAction({
    description: "在当前项目保存并指定一套内置色板。相同预置色板在一个事务内复用现有项目记录，重复确认同一套不会重复保存或增加切换次数。",
    request: z.object({ project_id: z.number().int().positive(), preset_id: projectPalettePresetIdSchema }),
    response: z.object({ id: z.number().int().positive() }),
    async handler(ctx, args) {
      const palette = normalizeProjectPalette(projectPalettePresets[args.preset_id]);
      return audited(ctx, { module: "colorscheme", action: "选取预置色板", targetType: "project", targetId: args.project_id, targetLabel: palette.name }, async () => {
        const db = ctx.db<typeof schema>();
        const { projects, colorSchemes } = schema;
        const paletteJson = JSON.stringify(palette);
        const id = db.transaction(tx => {
          if (!tx.select({ id: projects.id }).from(projects).where(eq(projects.id, args.project_id)).get()) {
            throw new Error("项目不存在");
          }
          const existing = tx.select({ id: colorSchemes.id }).from(colorSchemes)
            .where(and(eq(colorSchemes.projectId, args.project_id), eq(colorSchemes.paletteJson, paletteJson)))
            .orderBy(asc(colorSchemes.id)).get();
          const selected = existing?.id ?? tx.insert(colorSchemes).values({
            projectId: args.project_id, seed: palette.colors.background!, variant: "", paletteJson,
          }).returning({ id: colorSchemes.id }).get()?.id;
          if (!selected) throw new Error("预置色板无法保存");
          selectPaletteRow(tx, args.project_id, selected);
          return selected;
        });
        ctx.invalidateQueries();
        return { id };
      }, result => ({ detail: `${palette.name} · 项目色板 #${result.id}` }));
    },
  }),
} satisfies ActionsModule;
