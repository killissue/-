import { z } from "zod";
import { parsePackRef } from "./design-resources.mjs";

export const packKindSchema = z.enum(["model", "character", "image", "sound", "guide"]);
export const packIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/);
export const packVersionSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/);
export const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
export const packAssetPathSchema = z.string().min(1).max(240).refine(
  path => !path.startsWith("/") && !path.includes("\\") && path.split("/").every(part => part && part !== "." && part !== ".."),
  "包内路径无效",
);

export const packFileSchema = z.strictObject({
  path: packAssetPathSchema,
  bytes: z.number().int().nonnegative(),
  sha256: sha256Schema,
  asset: z.string().min(1).max(160).optional(),
});

export const packRegistrySchema = z.strictObject({
  allowed_hosts: z.array(z.string().min(1).max(253)).max(32).optional(),
});

export const packUriSchema = z.string().min(1).max(2000).refine(uri => {
  if (uri === "local" || uri.startsWith("local:")) return true;
  if (/^https?:\/\//i.test(uri)) return true;
  return !uri.startsWith("/") && !uri.includes("\\") && !uri.includes("://")
    && uri.split("/").every(part => part && part !== "." && part !== "..");
}, "资源包地址无效");

export const packManifestSchema = z.strictObject({
  pack_id: packIdSchema,
  version: packVersionSchema,
  kind: packKindSchema,
  bytes: z.number().int().positive(),
  sha256: sha256Schema,
  files: z.array(packFileSchema).min(1).max(256),
  uri: packUriSchema,
  registry: packRegistrySchema.optional(),
  resource_ids: z.array(packIdSchema).max(64).optional(),
  local_refs: z.array(z.string().min(1).max(500)).max(64).optional(),
  archive: z.boolean().optional(),
});

export const packCatalogSchema = z.strictObject({
  format: z.literal("forma-pack-catalog@1"),
  packs: z.array(packManifestSchema).max(2000),
});

export const packStateSchema = z.enum(["available", "downloading", "installed", "broken"]);

export const missingPackSchema = z.strictObject({
  pack_id: packIdSchema,
  version: packVersionSchema,
  bytes: z.number().int().positive(),
  kind: packKindSchema,
  state: packStateSchema,
  download: z.strictObject({
    action: z.literal("ensurePack"),
    pack_id: packIdSchema,
    version: packVersionSchema,
  }),
});

export type PackKind = z.infer<typeof packKindSchema>;
export type PackManifest = z.infer<typeof packManifestSchema>;
export type PackCatalog = z.infer<typeof packCatalogSchema>;
export type PackState = z.infer<typeof packStateSchema>;
export type MissingPack = z.infer<typeof missingPackSchema>;

export function packCacheKey(pack: Pick<PackManifest, "pack_id" | "sha256">): string {
  return `${pack.pack_id}@${pack.sha256.slice(0, 12)}`;
}

export function packLogicalRef(pack_id: string, version: string, asset: string): string {
  return `pack:${pack_id}@${version}/${asset}`;
}

export function parseLogicalPackRef(ref: string) {
  return parsePackRef(ref);
}

export function missingPackInfo(pack: PackManifest, state: PackState = "available"): MissingPack {
  return {
    pack_id: pack.pack_id,
    version: pack.version,
    bytes: pack.bytes,
    kind: pack.kind,
    state,
    download: { action: "ensurePack", pack_id: pack.pack_id, version: pack.version },
  };
}

export function isLocalOnlyPackUri(uri: string): boolean {
  return uri === "local" || uri.startsWith("local:");
}

export function isAbsolutePackUri(uri: string): boolean {
  return /^https?:\/\//i.test(uri);
}

export function packArchiveName(pack: Pick<PackManifest, "uri" | "pack_id" | "sha256">): string {
  if (isLocalOnlyPackUri(pack.uri) || isAbsolutePackUri(pack.uri)) {
    const fromUri = pack.uri.split("/").pop();
    if (fromUri && fromUri !== pack.uri && !isAbsolutePackUri(fromUri)) return fromUri;
    return `${pack.pack_id}@${pack.sha256.slice(0, 12)}.zip`;
  }
  return pack.uri.split("/").pop() || pack.uri;
}
