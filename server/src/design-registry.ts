// 设计系统注册表：扫描 library/design-systems/，合成上游索引（registry.json）与
// core / 自建 / 派生设计系统（<id>/system.json）及其单元（unit.json）。
// 第 1 期只读：不写文件、不改任何业务数据。单元内容哈希取 unit.json 原文，供任务包冻结与漂移比较使用。
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import {
  systemManifestSchema, unitManifestSchema, vendoredIndexSchema,
  type SystemManifest, type UnitManifest, type VendoredSystem,
} from "../../shared/design-unit";

export const DESIGN_LIBRARY_DIR = resolve(import.meta.dir, "../../library/design-systems");

export interface RegistryUnit {
  system_id: string;
  dir: string;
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

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

function describeError(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues.map(issue => `${issue.path.join(".") || "（根）"}：${issue.message}`).join("；");
  return error instanceof Error ? error.message : String(error);
}

export function loadVendoredIndex(libraryDir = DESIGN_LIBRARY_DIR): VendoredSystem[] {
  return vendoredIndexSchema.parse(JSON.parse(readFileSync(resolve(libraryDir, "registry.json"), "utf8"))).systems;
}

export function loadDesignRegistry(libraryDir = DESIGN_LIBRARY_DIR): DesignRegistry {
  const issues: string[] = [];
  const vendored = loadVendoredIndex(libraryDir);
  const systems: RegistrySystem[] = vendored.map((entry): RegistrySystem => ({
    id: entry.id, name: entry.name, origin: "vendored", version: "", extends: ["core"], exclude: [], dir: entry.id,
    manifest_hash: sha256(JSON.stringify(entry)), unit_ids: [],
    display: { category: entry.category, color: entry.color, font: entry.font, badge: entry.badge }, vendored: entry,
  }));
  const seen = new Set(systems.map(system => system.id));
  const units: RegistryUnit[] = [];

  for (const name of readdirSync(libraryDir).sort()) {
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
      unitIds.push(unit.id);
      units.push({ system_id: name, dir: where, manifest: unit, content_hash: sha256(unitText) });
    }
    systems.push({
      id: manifest.id, name: manifest.name, origin: manifest.origin, version: manifest.version,
      extends: manifest.extends, exclude: manifest.exclude, dir: name, manifest_hash: sha256(text),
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
