import { type Ctx, defineAction, z } from "../../../runtime/actions";
import { packIdSchema, packStateSchema, packVersionSchema, missingPackSchema } from "../../../shared/resource-pack";
import { packManagerFor } from "../../../runtime/pack-manager";
import { audited, BusinessError } from "./lib/audit";

const packStatusSchema = z.strictObject({
  pack_id: packIdSchema,
  version: packVersionSchema,
  kind: z.enum(["model", "character", "image", "sound", "guide"]),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  state: packStateSchema,
  cache_key: z.string().min(1),
  files: z.array(z.strictObject({
    path: z.string(),
    bytes: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })),
  missing_pack: missingPackSchema.optional(),
});

function manager(ctx: Ctx) {
  return packManagerFor(ctx.paths.library, ctx.paths.data);
}

export const resourcePackActions = {
  listResourcePacks: defineAction({
    readOnly: true,
    description: "列出轻量资源包目录及本机缓存状态：available、downloading、installed 或 broken。缺失时附带 missing_pack 下载信息。",
    request: z.strictObject({
      pack_id: packIdSchema.optional(),
      resource_id: packIdSchema.optional(),
    }),
    response: z.strictObject({ packs: z.array(packStatusSchema) }),
    handler: async (ctx, args) => {
      const packs = manager(ctx);
      const listed = await packs.list();
      const filtered = listed.filter(pack => {
        if (args.pack_id && pack.pack_id !== args.pack_id) return false;
        if (!args.resource_id) return true;
        const manifest = packs.packForResource(args.resource_id);
        return manifest?.pack_id === pack.pack_id && manifest.version === pack.version;
      });
      return { packs: filtered };
    },
  }),
  ensurePack: defineAction({
    description: "按需下载并校验资源包。并发请求同一包会合并为一次下载；校验失败不会写入缓存。",
    request: z.strictObject({
      pack_id: packIdSchema,
      version: packVersionSchema.optional(),
    }),
    response: packStatusSchema,
    handler: async (ctx, args) => audited(ctx, { module: "library", action: "下载资源包", targetLabel: args.pack_id }, async () => {
      try {
        const status = await manager(ctx).ensure(args.pack_id, args.version);
        ctx.invalidateQueries(["design-resource-catalog", "resource-packs"]);
        return status;
      } catch (error) {
        throw new BusinessError(error instanceof Error ? error.message : "资源包安装失败");
      }
    }),
  }),
  cleanupResourcePacks: defineAction({
    description: "清理未被当前资源包目录引用的本机缓存，以及未完成的下载临时文件。",
    request: z.strictObject({}),
    response: z.strictObject({ removed: z.array(z.string()), kept: z.number().int().nonnegative() }),
    handler: async (ctx) => audited(ctx, { module: "library", action: "清理资源包缓存" }, async () => {
      const result = await manager(ctx).cleanup();
      ctx.invalidateQueries(["resource-packs"]);
      return result;
    }),
  }),
};
