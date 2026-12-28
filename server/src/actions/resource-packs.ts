import { readFile, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { type Ctx, defineAction, z } from "../../../runtime/actions";
import { packIdSchema, packStateSchema, packVersionSchema, missingPackSchema, isLocalOnlyPackUri, packArchiveName } from "../../../shared/resource-pack";
import { packManagerFor } from "../../../runtime/pack-manager";
import { resolvePackDistribution, writePackDistributionOverride, resolvePackDownloadUrl } from "../../../runtime/pack-distribution";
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
  received_bytes: z.number().int().nonnegative().optional(),
});

const packDistributionSchema = z.strictObject({
  base_url: z.string().min(1),
  default_base_url: z.string().min(1),
  source: z.enum(["runtime", "settings", "env", "default"]),
  repository: z.string().min(1),
  release_tag: z.string().min(1),
  allowed_hosts: z.array(z.string().min(1)),
  packs: z.array(z.strictObject({
    pack_id: packIdSchema,
    version: packVersionSchema,
    archive: z.string().min(1),
    local_only: z.boolean(),
    remote_url: z.string().min(1).optional(),
    hint: z.string().min(1).optional(),
  })),
});

function manager(ctx: Ctx) {
  return packManagerFor(ctx.paths.library, ctx.paths.data);
}

async function readPackDistribution(ctx: Ctx) {
  const packs = manager(ctx);
  const distribution = await resolvePackDistribution({ dataDir: ctx.paths.data });
  const catalog = await packs.catalog();
  return {
    ...distribution,
    allowed_hosts: ["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"],
    packs: catalog.packs.map(pack => {
      const local_only = isLocalOnlyPackUri(pack.uri);
      let remote_url: string | undefined;
      try { remote_url = local_only ? undefined : resolvePackDownloadUrl(pack.uri, distribution.base_url); }
      catch { remote_url = undefined; }
      return {
        pack_id: pack.pack_id,
        version: pack.version,
        archive: packArchiveName(pack),
        local_only,
        ...(remote_url ? { remote_url } : {}),
        hint: local_only || !remote_url
          ? "该资源包没有可用的远程地址，请导入本地 zip。"
          : "若离线或下载失败，可导入与清单 SHA-256 一致的本地 zip。",
      };
    }),
  };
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
  getPackDistribution: defineAction({
    readOnly: true,
    description: "读取资源包下载源：默认 GitHub Releases、FORMA_PACK_BASE_URL 或本机镜像覆盖。清单只保存相对归档路径。",
    request: z.strictObject({}),
    response: packDistributionSchema,
    handler: async (ctx) => readPackDistribution(ctx),
  }),
  updatePackDistribution: defineAction({
    description: "覆盖本机资源包下载源，用于镜像或自定义 HTTPS 地址。传入空值则恢复环境变量或默认 GitHub Releases。",
    request: z.strictObject({
      base_url: z.string().max(2000).nullable(),
    }),
    response: packDistributionSchema,
    handler: async (ctx, args) => audited(ctx, { module: "library", action: "修改资源包下载源" }, async () => {
      try {
        await writePackDistributionOverride(ctx.paths.data, args.base_url);
        ctx.invalidateQueries(["resource-packs", "pack-distribution"]);
        return await readPackDistribution(ctx);
      } catch (error) {
        throw new BusinessError(error instanceof Error ? error.message : "资源包下载源无效");
      }
    }),
  }),
  ensurePack: defineAction({
    description: "按需下载并校验资源包。并发请求同一包会合并为一次下载；校验失败不会写入缓存。离线或没有远程地址时请改用 importPack。",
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
        const message = error instanceof Error ? error.message : "资源包安装失败";
        throw new BusinessError(message + "。可改为导入本地 zip。");
      }
    }),
  }),
  importPack: defineAction({
    description: "从本地 zip 导入资源包。沿用 Zip Slip、符号链接、扩展名、体积和 SHA-256 校验，不访问网络。",
    request: z.strictObject({
      pack_id: packIdSchema,
      version: packVersionSchema.optional(),
      archive_base64: z.string().min(1).max(90_000_000).optional(),
      archive_path: z.string().min(1).max(1000).optional(),
    }).refine(args => Boolean(args.archive_base64) !== Boolean(args.archive_path), "请提供本地 zip 内容或路径"),
    response: packStatusSchema,
    handler: async (ctx, args) => audited(ctx, { module: "library", action: "导入本地资源包", targetLabel: args.pack_id }, async () => {
      try {
        let bytes: Uint8Array;
        if (args.archive_base64) {
          bytes = Uint8Array.from(Buffer.from(args.archive_base64, "base64"));
        } else {
          const path = resolve(args.archive_path!);
          if (extname(path).toLowerCase() !== ".zip") throw new Error("只能导入 zip 资源包");
          const info = await stat(path);
          if (!info.isFile()) throw new Error("资源包路径无效");
          bytes = new Uint8Array(await readFile(path));
        }
        const status = await manager(ctx).importArchive(args.pack_id, bytes, args.version);
        ctx.invalidateQueries(["design-resource-catalog", "resource-packs"]);
        return status;
      } catch (error) {
        throw new BusinessError(error instanceof Error ? error.message : "资源包导入失败");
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
