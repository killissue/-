// 设计系统注册表：合成默认上游索引、可选官方索引与
// core / 自建 / 派生设计系统（<id>/system.json）及其单元（unit.json）。
// 第 1 期只读：不写文件、不改任何业务数据。单元内容哈希取 unit.json 原文，供任务包冻结与漂移比较使用。
import { isRetiredDesignSystem } from "./retired-design-systems";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "zod";
import {
  filmStyleBodySchema, systemManifestSchema, unitManifestSchema, vendoredIndexSchema,
  type SystemManifest, type UnitManifest, type VendoredSystem,
} from "../../shared/design-unit";
import { catalogUnits } from "./design-catalogs";

export const DESIGN_LIBRARY_DIR = resolve(import.meta.dir, "../../library/design-systems");

export interface RegistryUnit {
  system_id: string;
  dir: string;
  // manifest = 目录里的 unit.json；catalog = 由资料目录投影生成
  origin: "manifest" | "catalog";
  // 主文件，项目相对路径
  ref: string;
  manifest: UnitManifest;
  content_hash: string;
}

export interface RegistrySystem {
  id: string;
  name: string;
  origin: SystemManifest["origin"];
  version: string;
  extends: string[];
  exclude: string[];
  dir: string;
  manifest_hash: string;
  unit_ids: string[];
  display: SystemManifest["display"];
  vendored?: VendoredSystem;
}

export interface DesignRegistry {
  vendored: VendoredSystem[];
  systems: RegistrySystem[];
  units: RegistryUnit[];
  issues: string[];
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const fileHashPart = (key: string, file: string) => `${key}\0${sha256(readFileSync(file))}`;

function describeError(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues.map(issue => `${issue.path.join(".") || "（根）"}：${issue.message}`).join("；");
  return error instanceof Error ? error.message : String(error);
}

export function loadVendoredIndex(libraryDir = DESIGN_LIBRARY_DIR): VendoredSystem[] {
  const readIndex = (file: string) => vendoredIndexSchema.parse(JSON.parse(readFileSync(file, "utf8"))).systems;
  const bundled = readIndex(resolve(libraryDir, "registry.json"));
  const officialPath = resolve(libraryDir, "registry.official.json");
  const official = existsSync(officialPath) ? readIndex(officialPath).filter(entry => entry.badge === "official") : [];
  const entries = new Map([...official, ...bundled].map(entry => [entry.id, entry]));
  return [...entries.values()].filter(entry => !isRetiredDesignSystem(entry.id));
}

// 内容哈希 = unit.json 原文 + 所引用文件的 SHA-256。io、样片和本地证据相对单元目录。
function isWithin(base: string, file: string): boolean {
  const path = relative(base, file);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function unitContentHash(unitDir: string, unitText: string, unit: UnitManifest, projectRoot: string): { hash: string; problems: string[] } {
  const parts = [unitText];
  const problems: string[] = [];
  const referenced: [string, string][] = [];
  if (unit.io?.input) referenced.push(["io.input", resolve(unitDir, unit.io.input)]);
  if (unit.io?.output) referenced.push(["io.output", resolve(unitDir, unit.io.output)]);
  if (unit.runtime?.entry) referenced.push(["runtime.entry", resolve(projectRoot, unit.runtime.entry)]);
  if (unit.kind === "style") {
    const demo = filmStyleBodySchema.safeParse(unit.body ?? {}).data?.demo;
    if (demo?.film) referenced.push(["demo.film", resolve(unitDir, demo.film)]);
    for (const [index, still] of (demo?.stills ?? []).entries()) referenced.push([`demo.stills[${index}]`, resolve(unitDir, still)]);
  }
  for (const [key, file] of referenced) {
    const inside = relative(projectRoot, file);
    if (inside.startsWith("..") || /^[A-Za-z]:/.test(inside)) { problems.push(`${key} 越出项目目录`); continue; }
    if (!existsSync(file) || !statSync(file).isFile()) { problems.push(`${key} 指向的文件不存在（${inside.replaceAll("\\", "/")}）`); continue; }
    parts.push(fileHashPart(key, file));
  }
  for (const [index, evidence] of (unit.evidence ?? []).entries()) {
    if (evidence.kind === "url" || evidence.kind === "run-batch") continue;
    const key = `evidence[${index}].ref`;
    try {
      const file = realpathSync(resolve(unitDir, evidence.ref));
      if (!isWithin(realpathSync(unitDir), file) || !isWithin(realpathSync(projectRoot), file)) {
        problems.push(`${key} 越出单元或项目目录`);
      } else if (!statSync(file).isFile()) {
        problems.push(`${key} 未指向文件（${evidence.ref}）`);
      } else {
        parts.push(fileHashPart(key, file));
      }
    } catch {
      problems.push(`${key} 指向的文件无法读取（${evidence.ref}）`);
    }
  }
  return { hash: sha256(parts.join("\n")), problems };
}

// 单元的历史版本（双模式第四阶段）：修改或回退单元时，旧版本整目录存到 <单元目录>/.versions/<版本号>/，
// 不参与注册表扫描。这里按当前单元的 dir（<系统目录>/<单元相对目录>）读出各历史版本，内容哈希算法与当前版本相同。
export const UNIT_VERSIONS_DIR = ".versions";
export interface ArchivedUnit extends RegistryUnit { archived_at: string; archive_reason: string }
export function loadArchivedUnits(unit: RegistryUnit, libraryDir = DESIGN_LIBRARY_DIR): ArchivedUnit[] {
  const base = resolve(libraryDir, unit.dir, UNIT_VERSIONS_DIR);
  if (!existsSync(base)) return [];
  const projectRoot = resolve(libraryDir, "../..");
  const out: ArchivedUnit[] = [];
  for (const version of readdirSync(base).sort()) {
    const dir = resolve(base, version);
    const file = resolve(dir, "unit.json");
    if (!statSync(dir).isDirectory() || !existsSync(file)) continue;
    const text = readFileSync(file, "utf8");
    const parsed = unitManifestSchema.safeParse(JSON.parse(text));
    if (!parsed.success || parsed.data.id !== unit.manifest.id) continue;
    let meta: { archived_at?: string; reason?: string } = {};
    try { meta = JSON.parse(readFileSync(resolve(dir, "archived.json"), "utf8")); } catch { /* 旧归档没有说明 */ }
    const where = `${unit.dir}/${UNIT_VERSIONS_DIR}/${version}`;
    out.push({
      system_id: unit.system_id, dir: where, origin: "manifest", ref: `library/design-systems/${where}/unit.json`, manifest: parsed.data,
      content_hash: unitContentHash(dir, text, parsed.data, projectRoot).hash, archived_at: meta.archived_at ?? "", archive_reason: meta.reason ?? "",
    });
  }
  return out;
}

// For keyword discovery only: validate the very same registry/index and
// manifest metadata, without reading or hashing referenced images/archives.
// This projection must never replace the full evidence-bearing registry cache.
export function loadDesignRegistry(libraryDir = DESIGN_LIBRARY_DIR, metadataOnly = false): DesignRegistry {
  const issues: string[] = [];
  const vendored = loadVendoredIndex(libraryDir);
  const systems: RegistrySystem[] = vendored.map((entry): RegistrySystem => ({
    id: entry.id, name: entry.name, origin: "vendored", version: "", extends: ["core"], exclude: [], dir: entry.id,
    manifest_hash: sha256(JSON.stringify(entry)), unit_ids: [],
    display: { category: entry.category, color: entry.color, font: entry.font, badge: entry.badge }, vendored: entry,
  }));
  const seen = new Set(systems.map(system => system.id));
  const units: RegistryUnit[] = [];
  const projectRoot = resolve(libraryDir, "../..");

  for (const name of readdirSync(libraryDir).sort()) {
    if (isRetiredDesignSystem(name)) continue;
    const dir = resolve(libraryDir, name);
    const file = resolve(dir, "system.json");
    if (!statSync(dir).isDirectory() || !existsSync(file)) continue;
    const text = readFileSync(file, "utf8");
    let manifest: SystemManifest;
    try { manifest = systemManifestSchema.parse(JSON.parse(text)); }
    catch (error) { issues.push(`${name}/system.json：${describeError(error)}`); continue; }
    if (manifest.id !== name) { issues.push(`${name}/system.json：id「${manifest.id}」应与目录名一致`); continue; }
    if (seen.has(manifest.id)) { issues.push(`${name}/system.json：设计系统 id「${manifest.id}」重复`); continue; }
    seen.add(manifest.id);

    const unitIds: string[] = [];
    for (const unitDir of manifest.units) {
      const unitFile = resolve(dir, unitDir, "unit.json");
      const where = `${name}/${unitDir.replaceAll("\\", "/")}`;
      if (!existsSync(unitFile)) { issues.push(`${where}：缺少 unit.json`); continue; }
      const unitText = readFileSync(unitFile, "utf8");
      let unit: UnitManifest;
      try { unit = unitManifestSchema.parse(JSON.parse(unitText)); }
      catch (error) { issues.push(`${where}/unit.json：${describeError(error)}`); continue; }
      if (unitIds.includes(unit.id)) { issues.push(`${where}/unit.json：单元 id「${unit.id}」在 ${name} 内重复`); continue; }
      const hashed = metadataOnly ? {hash:sha256(unitText),problems:[]} : unitContentHash(resolve(dir, unitDir), unitText, unit, projectRoot);
      issues.push(...hashed.problems.map(problem => `${where}/unit.json：${problem}`));
      unitIds.push(unit.id);
      units.push({ system_id: name, dir: where, origin: "manifest", ref: `library/design-systems/${where}/unit.json`, manifest: unit, content_hash: hashed.hash });
    }
    for (const source of metadataOnly?[]:manifest.catalogs) {
      const projected = catalogUnits(source, resolve(libraryDir, ".."));
      issues.push(...projected.issues);
      for (const unit of projected.units) {
        if (unitIds.includes(unit.manifest.id)) { issues.push(`${name}：资料目录 ${source} 的单元 id「${unit.manifest.id}」与已有单元重复`); continue; }
        unitIds.push(unit.manifest.id);
        units.push({ system_id: name, dir: unit.ref, origin: "catalog", ref: unit.ref, manifest: unit.manifest, content_hash: unit.content_hash });
      }
    }
    systems.push({
      id: manifest.id, name: manifest.name, origin: manifest.origin, version: manifest.version,
      extends: manifest.extends.filter(id => !isRetiredDesignSystem(id)), exclude: manifest.exclude, dir: name, manifest_hash: sha256(text),
      unit_ids: unitIds, display: manifest.display,
    });
  }

  const byId = new Map(systems.map(system => [system.id, system]));
  for (const system of systems) {
    for (const parent of system.extends) if (!byId.has(parent)) issues.push(`${system.id}：extends 引用了不存在的设计系统「${parent}」`);
  }
  const reported = new Set<string>();
  for (const system of systems) {
    const path: string[] = [];
    const visit = (id: string): void => {
      if (path.includes(id)) {
        const cycle = [...path.slice(path.indexOf(id)), id].join(" → ");
        if (!reported.has(cycle)) { reported.add(cycle); issues.push(`设计系统继承出现循环：${cycle}`); }
        return;
      }
      const node = byId.get(id);
      if (!node) return;
      path.push(id);
      for (const parent of node.extends) visit(parent);
      path.pop();
    };
    visit(system.id);
  }
  return { vendored, systems, units, issues };
}

const cache = new Map<string, DesignRegistry>();

// 进程内缓存（按资料库目录）；资料文件变化后传 refresh = true 重新扫描。
// Writes invalidate only their own library. Rebuild lazily so a missing or
// malformed index cannot turn a completed file write into a reported failure.
export function invalidateDesignRegistry(libraryDir: string): void {
  cache.delete(resolve(libraryDir));
}

export function getDesignRegistry(refresh = false, libraryDir = DESIGN_LIBRARY_DIR): DesignRegistry {
  const key = resolve(libraryDir);
  let registry = cache.get(key);
  if (refresh || !registry) {
    registry = loadDesignRegistry(key);
    cache.set(key, registry);
  }
  return registry;
}

// 继承链：父系统在前、自身在后，去重；遇到不存在的系统或循环直接报错。
export function extendsChain(registry: DesignRegistry, id: string): string[] {
  const byId = new Map(registry.systems.map(system => [system.id, system]));
  const order: string[] = [];
  const visit = (current: string, path: string[]): void => {
    if (path.includes(current)) throw new Error(`设计系统继承出现循环：${[...path, current].join(" → ")}`);
    const node = byId.get(current);
    if (!node) throw new Error(`设计系统「${current}」不存在`);
    for (const parent of node.extends) visit(parent, [...path, current]);
    if (!order.includes(current)) order.push(current);
  };
  visit(id, []);
  return order;
}
