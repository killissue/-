// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import { and, asc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { normalizeProjectPalette, projectPalettePresetIdSchema, projectPalettePresets } from "../../../shared/project-palette";
import * as schema from "../schema";
import { audited } from "./lib/audit";
import { colorSchemeImportRequest, colorSchemeOut, colorSchemeOutSchema, insertColorScheme, resolveColorSchemeInput, selectPaletteRow } from "./lib/color";
import { recipeContentHash, recipeDiffSummary, recipeTableDiff } from "./lib/hash";
import { deletePaletteStats, rankPickerItems, readPickerStats } from "./lib/picker-stats";
import { okResponse } from "./lib/parse";
import { parseRecipeJson, recipe3dCountsSchema, recipe3dOut, recipe3dOutSchema, validateRecipe3d } from "./lib/recipe3d";

export const recipeActions = {
  listRecipes3d: defineAction({
    description:
      "列出某项目的全部三维配方记录（67js.scene）：含配方全文、content_hash（内容哈希，漂移检测用）、三表计数（geometries/materials/nodes）、校验状态与顶层未知字段警告，按创建时间正序。",
    request: z.object({ project_id: z.number().int().positive() }),
    response: z.object({ recipes: z.array(recipe3dOutSchema) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.recipes3d)
        .where(eq(schema.recipes3d.projectId, args.project_id))
        .orderBy(asc(schema.recipes3d.id));
      return { recipes: rows.map(recipe3dOut) };
    },
  }),

  upsertRecipe3d: defineAction({
    description:
      "新增或编辑一条三维配方（67js.scene）：保存时服务端按已核实契约校验——format 必须等于 67js.scene、schemaVersion 必须等于 1、三表必须是数组、表内 id 唯一且为非空字符串、nodes 的 parent/geometry/material 引用必须存在；不合格拒绝并逐条列出问题路径。顶层未知字段只警告不拦截。配方可经 recipe（JSON 对象）或 recipe_json（JSON 文本）传入。保存时服务端生成 content_hash（配方规范化 JSON 的 SHA-256）并随记录刷新；更新既有配方时按三表 id 集合比对新旧（新增/删除/修改计数），diff 摘要写入操作日志。",
    request: z.object({
      id: z.number().int().positive().optional(),
      project_id: z.number().int().positive(),
      title: z.string(),
      recipe: z.record(z.string(), z.unknown()).optional(),
      recipe_json: z.string().optional(),
    }),
    response: z.object({
      id: z.number(),
      counts: recipe3dCountsSchema,
      warnings: z.array(z.string()),
      content_hash: z.string(),
    }),
    async handler(ctx, args) {
      let logDetail = "";
      return audited(
        ctx,
        {
          module: "recipe3d",
          action: args.id ? "更新三维配方" : "新建三维配方",
          targetType: "recipe3d",
          targetId: args.id ?? null,
          targetLabel: args.title.trim(),
        },
        async () => {
          if (!args.title.trim()) throw new Error("三维配方标题不能为空");
          let recipe: unknown = args.recipe;
          if (args.recipe_json !== undefined) {
            try {
              recipe = JSON.parse(args.recipe_json) as unknown;
            } catch (e) {
              throw new Error(
                `配方 JSON 解析失败：${e instanceof Error ? e.message : String(e)}`,
              );
            }
          }
          if (recipe === undefined) {
            throw new Error("缺少配方内容：请传入 recipe（JSON 对象）或 recipe_json（JSON 文本）");
          }
          const v = validateRecipe3d(recipe);
          if (v.errors.length > 0) {
            throw new Error(
              `三维配方校验未通过（${v.errors.length} 项）：${v.errors.join("；")}`,
            );
          }
          const db = ctx.db<typeof schema>();
          const [proj] = await db
            .select()
            .from(schema.projects)
            .where(eq(schema.projects.id, args.project_id))
            .limit(1);
          if (!proj) throw new Error("项目不存在，无法保存三维配方");
          const recipeJson = JSON.stringify(recipe);
          const contentHash = recipeContentHash(recipe);
          logDetail = `三表计数：geometries ${v.counts.geometries}、materials ${v.counts.materials}、nodes ${v.counts.nodes}${v.warnings.length > 0 ? `；警告 ${v.warnings.length} 条：${v.warnings.join("；")}` : ""}`;
          if (args.id) {
            const [old] = await db
              .select()
              .from(schema.recipes3d)
              .where(eq(schema.recipes3d.id, args.id))
              .limit(1);
            if (!old) throw new Error(`三维配方 #${args.id} 不存在`);
            if (old.projectId !== args.project_id) {
              throw new Error("三维配方不属于这个项目");
            }
            // 最小变更审计：更新既有配方时按三表 id 集合比对新旧，diff 摘要入操作日志
            const diffs = recipeTableDiff(parseRecipeJson(old.recipeJson), recipe);
            logDetail += `；最小变更 diff：${recipeDiffSummary(diffs)}`;
            await db
              .update(schema.recipes3d)
              .set({
                title: args.title.trim(),
                recipeJson,
                contentHash,
                updatedAt: new Date(),
              })
              .where(eq(schema.recipes3d.id, args.id));
            ctx.invalidateQueries();
            return {
              id: args.id,
              counts: v.counts,
              warnings: v.warnings,
              content_hash: contentHash,
            };
          }
          const [row] = await db
            .insert(schema.recipes3d)
            .values({
              projectId: args.project_id,
              title: args.title.trim(),
              recipeJson,
              contentHash,
            })
            .returning({ id: schema.recipes3d.id });
          if (!row) throw new Error("upsertRecipe3d: insert returned no rows");
          ctx.invalidateQueries();
          return {
            id: row.id,
            counts: v.counts,
            warnings: v.warnings,
            content_hash: contentHash,
          };
        },
        (r) => ({ targetId: r.id, detail: logDetail }),
      );
    },
  }),

  deleteRecipe3d: defineAction({
    description: "删除一条三维配方记录（关联到它的时刻验证收据保留，仅解除配方关联）。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "recipe3d",
          action: "删除三维配方",
          targetType: "recipe3d",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.recipes3d)
            .where(eq(schema.recipes3d.id, args.id))
            .limit(1);
          label = old?.title ?? "";
          // 关联到本配方的收据保留、只解除关联（recipe_id 置空），不留悬空引用
          await db.batch([
            db
              .update(schema.executionReceipts)
              .set({ recipeId: null })
              .where(eq(schema.executionReceipts.recipeId, args.id)),
            db
              .delete(schema.recipes3d)
              .where(eq(schema.recipes3d.id, args.id)),
          ]);
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),

  // ----- 配色方案（项目级） -----

  listColorSchemes: defineAction({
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
