// 由 server/src/actions.ts 原样迁出（拆分第 2 组，2026-11-22），逻辑未改。
import { asc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import * as schema from "../schema";
import { favoriteFirst } from "../../../shared/library-ranking.mjs";
import { isBuiltInUnitKind } from "../../../shared/skill-kind";
import { readLibraryFavorites } from "./library-favorites";
import { audited, BusinessError, diffSummary } from "./lib/audit";
import { capabilityInput, capabilityOut, capOut, isRetiredStudioCapability, isRetiredPresetCapability } from "./lib/capability";
import { okResponse, parseStringArray } from "./lib/parse";
import { activeCapabilityRows, capabilityContractDiagnostic, currentCapabilityContracts } from "./lib/capability-match";

export const capabilityActions = {
  listCapabilities: defineAction({
    description: "列出能力注册表全部记录，可按关键词过滤（名称/触发词/简介）。",
    request: z.object({ query: z.string().default("") }),
    response: z.object({ capabilities: z.array(capabilityOut.extend({contract_diagnostic:z.string().optional()})) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = (await db.select().from(schema.capabilities).orderBy(asc(schema.capabilities.id)))
        .filter(row => !isRetiredStudioCapability(row));
      const q = args.query.trim().toLowerCase();
      const filtered = q
        ? rows.filter((r) => {
            const hay = [
              r.name,
              r.description,
              r.slug,
              ...parseStringArray(r.triggersJson),
            ]
              .join(" ")
              .toLowerCase();
            return hay.includes(q);
          })
        : rows;
      const favorites = new Set((await readLibraryFavorites(ctx)).capability_ids);
      const activeIds=new Set(activeCapabilityRows(rows).map(row=>row.id));
      return { capabilities: favoriteFirst(filtered, row => favorites.has(row.id)).map(row=>{
        const record=capOut(row);
        const active=activeIds.has(row.id);
        const diagnostic=capabilityContractDiagnostic(row,active);
        const result=diagnostic?{...record,contract_diagnostic:diagnostic}:record;
        if(!active)return result; // Keep ambiguous/retired raw records visible, but explicitly explain exclusion.
        const contracts=currentCapabilityContracts(row);
        // Report the same effective contract set as the planning matcher.
        // Raw capOut/exportAll still preserve the stored override.
        return contracts.length?{...result,contracts}:result;
      }) };
    },
  }),

  upsertCapability: defineAction({
    description: "新增或编辑一条能力注册记录（接口面可多选、状态如实标注）。",
    request: capabilityInput,
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      let logDetail = "";
      return audited(
        ctx,
        {
          module: "capability",
          action: args.id ? "更新能力" : "登记能力",
          targetType: "capability",
          targetId: args.id ?? null,
          targetLabel: args.name,
        },
        async () => {
          const kind = args.kind.trim().toLowerCase();
          if (isBuiltInUnitKind(kind)) {
            throw new BusinessError("内置 Skill 和资源请通过设计单元升格。");
          }
          const db = ctx.db<typeof schema>();
          const values = {
            slug: args.slug,
            name: args.name,
            description: args.description,
            version: args.version,
            repoUrl: args.repo_url,
            license: args.license,
            attribution: args.attribution,
            kind: args.kind,
            interfacesJson: JSON.stringify(args.interfaces),
            inputs: args.inputs,
            outputs: args.outputs,
            checksJson: JSON.stringify(args.checks),
            triggersJson: JSON.stringify(args.triggers),
            contractsJson: args.contracts === undefined ? null : JSON.stringify(args.contracts),
            status: args.status,
            notes: args.notes,
          };
          return db.transaction(tx => {
            const retired = (row:Parameters<typeof isRetiredPresetCapability>[0]&{repoUrl:string})=>isRetiredStudioCapability(row)||isRetiredPresetCapability(row);
            const sameSlug = tx.select().from(schema.capabilities).where(eq(schema.capabilities.slug,args.slug)).all().filter(row=>retired(row)===retired(values));
            if (!args.id && sameSlug.length) {
              const existing = sameSlug[0]!;
              if (sameSlug.length === 1 && Object.entries(values).every(([key,value]) =>
                  (key === "contractsJson" && args.contracts === undefined) || existing[key as keyof typeof existing] === value)) {
                logDetail = "相同能力已登记，保持原编号与历史引用";
                return {id:existing.id};
              }
              throw new BusinessError("能力 slug 已存在："+args.slug+"；记录 "+sameSlug.map(row=>"#"+row.id).join("、")+"。请读取后明确指定 id 编辑，不能重复登记。");
            }
            if (args.id) {
              if (sameSlug.some(row=>row.id!==args.id)) throw new BusinessError("能力 slug 冲突："+args.slug+"；请先明确解决重复记录，保留已有历史。");
              const [old] = tx
                .select()
                .from(schema.capabilities)
                .where(eq(schema.capabilities.id, args.id))
                .limit(1).all();
              if (!old) throw new BusinessError("能力记录不存在 #"+args.id);
              if (old && isBuiltInUnitKind(old.kind)) {
                throw new BusinessError("内置登记由原设计单元维护。");
              }
              tx
                .update(schema.capabilities)
                .set({ ...values, contractsJson: args.contracts === undefined && old?.slug === args.slug && old?.version === args.version && old?.repoUrl === args.repo_url
                  ? old.contractsJson : values.contractsJson, updatedAt: new Date() })
                .where(eq(schema.capabilities.id, args.id)).run();
              logDetail = old
                ? diffSummary(
                    {
                      name: old.name, slug: old.slug, status: old.status,
                      version: old.version, kind: old.kind,
                      description: old.description, inputs: old.inputs,
                      outputs: old.outputs, notes: old.notes,
                    },
                    {
                      name: args.name, slug: args.slug, status: args.status,
                      version: args.version, kind: args.kind,
                      description: args.description, inputs: args.inputs,
                      outputs: args.outputs, notes: args.notes,
                    },
                    [
                      ["name", "名称"], ["slug", "slug"], ["status", "状态"],
                      ["version", "版本"], ["kind", "类型"], ["description", "简介"],
                      ["inputs", "输入"], ["outputs", "输出"], ["notes", "备注"],
                    ],
                  ) || "无字段变化"
                : "原记录不存在，仅执行了更新";
              ctx.invalidateQueries();
              return { id: args.id };
            }
            const [row] = tx
              .insert(schema.capabilities)
              .values(values)
              .returning({ id: schema.capabilities.id }).all();
            if (!row) throw new Error("upsertCapability: insert returned no rows");
            logDetail = `状态：${args.status === "wired" ? "已接通" : "仅登记"}；接口面 ${args.interfaces.length} 个；验收法 ${args.checks.length} 条`;
            ctx.invalidateQueries();
            return { id: row.id };
          });
        },
        (r) => ({ targetId: r.id, detail: logDetail }),
      );
    },
  }),

  deleteCapability: defineAction({
    description: "删除一条能力注册记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "capability",
          action: "删除能力",
          targetType: "capability",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.capabilities)
            .where(eq(schema.capabilities.id, args.id))
            .limit(1);
          label = old?.name ?? "";
          await db
            .delete(schema.capabilities)
            .where(eq(schema.capabilities.id, args.id));
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),
} satisfies ActionsModule;
