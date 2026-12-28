import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const CATALOG_STATE_FILE = "catalog-state.json";
export const CATALOG_STATE_FORMAT = "forma-catalog-state@1";

export interface CatalogEntryLike {
  id: string;
}

export interface CatalogStateOverlay<T extends CatalogEntryLike = CatalogEntryLike> {
  format: typeof CATALOG_STATE_FORMAT;
  updated_at: string;
  upserts: Record<string, T>;
  deleted: string[];
}

export interface MergedCatalogResult<T extends CatalogEntryLike = CatalogEntryLike> {
  data: { resources: T[]; [key: string]: unknown };
  staticResources: T[];
  compact: boolean;
  file: string;
  stateFile: string | null;
}

function emptyState<T extends CatalogEntryLike>(): CatalogStateOverlay<T> {
  return {
    format: CATALOG_STATE_FORMAT,
    updated_at: "",
    upserts: {},
    deleted: [],
  };
}

const libraryDataDirs = new Map<string, string>();

export function registerCatalogDataDir(libraryDir: string, dataDir: string): void {
  libraryDataDirs.set(resolve(libraryDir), resolve(dataDir));
}

export function resolveCatalogDataDir(libraryDir: string, dataDir?: string): string | undefined {
  if (dataDir) return resolve(dataDir);
  return libraryDataDirs.get(resolve(libraryDir));
}

export function catalogStatePath(dataDir: string): string {
  return resolve(dataDir, CATALOG_STATE_FILE);
}

export function readCatalogState<T extends CatalogEntryLike = CatalogEntryLike>(dataDir?: string): CatalogStateOverlay<T> {
  if (!dataDir) return emptyState<T>();
  const file = catalogStatePath(dataDir);
  if (!existsSync(file)) return emptyState<T>();
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<CatalogStateOverlay<T>>;
    if (!parsed || typeof parsed !== "object") return emptyState<T>();
    const upserts = parsed.upserts && typeof parsed.upserts === "object" && !Array.isArray(parsed.upserts)
      ? (parsed.upserts as Record<string, T>)
      : {};
    const deleted = Array.isArray(parsed.deleted)
      ? parsed.deleted.filter((id): id is string => typeof id === "string" && id.length > 0)
      : [];
    return {
      format: CATALOG_STATE_FORMAT,
      updated_at: typeof parsed.updated_at === "string" ? parsed.updated_at : "",
      upserts,
      deleted,
    };
  } catch {
    return emptyState<T>();
  }
}

export function mergeCatalogResources<T extends CatalogEntryLike>(
  staticResources: readonly T[],
  state: CatalogStateOverlay<T>,
): T[] {
  const deletedSet = new Set(state.deleted);
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of staticResources) {
    if (deletedSet.has(item.id)) continue;
    const override = Object.prototype.hasOwnProperty.call(state.upserts, item.id)
      ? state.upserts[item.id]
      : undefined;
    merged.push(override ? structuredClone(override) : structuredClone(item));
    seen.add(item.id);
  }
  for (const [id, item] of Object.entries(state.upserts)) {
    if (seen.has(id) || deletedSet.has(id)) continue;
    merged.push(structuredClone(item));
  }
  return merged;
}

export function readMergedDesignCatalog<T extends CatalogEntryLike = CatalogEntryLike>(
  libraryDir: string,
  dataDir?: string,
): MergedCatalogResult<T> {
  const file = resolve(libraryDir, "guides/design-assets/catalog.json");
  const raw = readFileSync(file, "utf8");
  const parsed = JSON.parse(raw) as { resources: T[]; [key: string]: unknown };
  if (!parsed || !Array.isArray(parsed.resources)) {
    throw new Error("本地设计资料的目录格式无效");
  }
  const staticResources = parsed.resources;
  const effectiveDataDir = resolveCatalogDataDir(libraryDir, dataDir);
  const state = readCatalogState<T>(effectiveDataDir);
  const resources = mergeCatalogResources(staticResources, state);
  return {
    data: { ...parsed, resources },
    staticResources,
    compact: !raw.startsWith("{\n"),
    file,
    stateFile: effectiveDataDir ? catalogStatePath(effectiveDataDir) : null,
  };
}

export function writeCatalogState<T extends CatalogEntryLike>(
  dataDir: string,
  staticResources: readonly T[],
  nextResources: readonly T[],
): string {
  const staticMap = new Map<string, string>();
  for (const item of staticResources) {
    staticMap.set(item.id, JSON.stringify(item));
  }
  const nextIds = new Set<string>();
  const upserts: Record<string, T> = {};
  for (const item of nextResources) {
    nextIds.add(item.id);
    const staticSerialized = staticMap.get(item.id);
    if (staticSerialized === undefined || staticSerialized !== JSON.stringify(item)) {
      upserts[item.id] = item;
    }
  }
  const deleted: string[] = [];
  for (const id of staticMap.keys()) {
    if (!nextIds.has(id)) deleted.push(id);
  }
  const payload: CatalogStateOverlay<T> = {
    format: CATALOG_STATE_FORMAT,
    updated_at: new Date().toISOString(),
    upserts,
    deleted,
  };
  const target = catalogStatePath(dataDir);
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temp, JSON.stringify(payload, null, 2) + "\n", "utf8");
  renameSync(temp, target);
  return target;
}
