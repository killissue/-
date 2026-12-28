// 设计系统综合体第 3 期：自建、派生、编辑设计系统；单元的吸纳、修改、删除与状态流转。
// - 上游（vendored）设计系统只读：不能编辑、删除，也不能往里加单元；可以派生。
// - 只有目录里的 unit.json 单元能改；资料目录投影的单元在设计资料库里管理，能力表单元在能力模块管理。
// - 并发保护：设计系统带 expected_hash（清单哈希），单元带 expected_hash（内容哈希）；与当前不一致即拒绝。
// - 写入后重新扫描注册表；扫描发现本次写入引入的问题时恢复原文件并报错。
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { validateSkillRetest } from "./skill-release";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import {
  parseUnitUseRef, productionReadySchema, SYSTEM_SCHEMA, systemDisplaySchema, systemIdSchema, systemManifestSchema, UNIT_SCHEMA, unitEvidenceSchema,
  unitIdSchema, unitManifestBaseSchema, unitManifestSchema, unitStatusSchema, type SystemManifest, type UnitManifest,
} from "../../../shared/design-unit";
import { type DesignRegistry, extendsChain, getDesignRegistry, loadArchivedUnits, type RegistrySystem, type RegistryUnit, UNIT_VERSIONS_DIR } from "../design-registry";
import { designStackRecordSchema } from "../../../shared/design-stack";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { designSystemsDir, unitReviewWarnings } from "./lib/design-unit-lookup";
import { parseRunBatches } from "./lib/run";
import { readDesignSketch } from "../design-space";
import { canvasStyleDraft,saveSketchStyleRequest } from "./lib/canvas-style";
import { STYLE_FAMILIES } from "../../../shared/style-tree";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const label = (max: number) => z.string().trim().min(1).max(max);

export const unitDraftSchema = unitManifestBaseSchema.omit({ schema: true, status: true, production_ready: true, status_history: true });
const unitFileSchema = z.object({
  path: z.string().trim().min(1).max(300),
  data_base64: z.string().max(15_000_000),
});
const systemPatchSchema = z.object({
  name: label(120).optional(),
  description: z.string().max(2000).optional(),
  version: z.string().max(40).optional(),
  extends: z.array(systemIdSchema).max(20).optional(),
  exclude: z.array(unitIdSchema).max(200).optional(),
  display: systemDisplaySchema.partial().optional(),
});
const systemResultSchema = z.object({ id: z.string(), manifest_hash: z.string(), issues: z.array(z.string()) });
const unitResultSchema = z.object({ id: z.string(), system_id: z.string(), version: z.string(), status: unitStatusSchema, content_hash: z.string(), issues: z.array(z.string()) });
const canvasStyleResultSchema=unitResultSchema.extend({ref:z.string(),family:z.enum(STYLE_FAMILIES),classification_source:z.enum(["explicit","observed"]),reused:z.boolean(),source_revision:z.number().int().positive(),note:z.string()});

function inside(base: string, full: string): boolean {
  const rel = relative(base, full);
  return Boolean(rel) && !rel.startsWith("..") && !isAbsolute(rel);
}

function semver(version: string): number[] {
  const core = version.split(/[-+]/)[0]!.split(".").map(Number);
  return core.length === 3 && core.every(Number.isInteger) ? core : [0, 0, 0];
}
function newer(next: string, prev: string): boolean {
  const a = semver(next), b = semver(prev);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
}

function writeAtomic(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, text, "utf8");
  renameSync(temporary, file);
}
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

function registryOf(ctx: Ctx, refresh = false): DesignRegistry {
  return getDesignRegistry(refresh, designSystemsDir(ctx));
}

function editableSystem(registry: DesignRegistry, id: string): RegistrySystem {
  const system = registry.systems.find(item => item.id === id);
  if (!system) throw new BusinessError(`设计系统「${id}」不存在`);
  if (system.origin === "vendored") throw new BusinessError(`「${system.name}」是上游设计系统，只读；需要修改请先派生一套`);
  return system;
}

function readSystemManifest(dir: string): { manifest: SystemManifest; raw: Record<string, unknown>; text: string } {
  const text = readFileSync(resolve(dir, "system.json"), "utf8");
  const raw = JSON.parse(text) as Record<string, unknown>;
  return { manifest: systemManifestSchema.parse(raw), raw, text };
}

// 写入后重新扫描：本次写入引入了新问题（与写入前相比）时调用 restore 并报错。
function rescanOrRestore(ctx: Ctx, before: DesignRegistry, mentions: string[], restore: () => void): DesignRegistry {
  const after = registryOf(ctx, true);
  const old = new Set(before.issues);
  const introduced = after.issues.filter(issue => !old.has(issue) && mentions.some(word => issue.includes(word)));
  const cycles = after.issues.filter(issue => !old.has(issue) && issue.includes("循环"));
  const problems = [...new Set([...introduced, ...cycles])];
  if (problems.length) {
    restore();
    registryOf(ctx, true);
    throw new BusinessError(`写入后扫描发现问题，已恢复：${problems.join("；")}`);
  }
  afterWrite(ctx);
  return after;
}

function afterWrite(ctx: Ctx) {
  ctx.invalidateQueries();
}

function systemResult(registry: DesignRegistry, id: string) {
  const system = registry.systems.find(item => item.id === id)!;
  return { id, manifest_hash: system.manifest_hash, issues: registry.issues.filter(issue => issue.startsWith(`${id}/`) || issue.startsWith(`${id}：`)) };
}

function findManifestUnit(registry: DesignRegistry, systemId: string, id: string): RegistryUnit {
  const unit = registry.units.find(item => item.system_id === systemId && item.manifest.id === id);
  if (!unit) {
    if (systemId === "core" && id.startsWith("tools/capability.")) throw new BusinessError("能力表单元请在能力模块里修改");
    throw new BusinessError(`设计系统「${systemId}」里没有单元「${id}」`);
  }
  if (unit.origin !== "manifest") throw new BusinessError(`单元「${id}」由资料目录投影生成，请在设计资料库里修改`);
  return unit;
}

function unitResult(registry: DesignRegistry, systemId: string, id: string) {
  const unit = registry.units.find(item => item.system_id === systemId && item.manifest.id === id)!;
  return { id, system_id: systemId, version: unit.manifest.version, status: unit.manifest.status, content_hash: unit.content_hash,
    issues: registry.issues.filter(issue => issue.includes(id)) };
}

function decodeFiles(unitDir: string, files: z.infer<typeof unitFileSchema>[]) {
  let total = 0;
  return files.map(file => {
    const rel = file.path.replaceAll("\\", "/").replace(/^\.\//, "");
    const full = resolve(unitDir, rel);
    if (!inside(unitDir, full) || rel.split("/").includes("..")) throw new BusinessError(`文件路径越出单元目录：${file.path}`);
    if (rel === "unit.json") throw new BusinessError("unit.json 由清单生成，不能直接上传");
    if (rel.split("/")[0] === UNIT_VERSIONS_DIR) throw new BusinessError(`${UNIT_VERSIONS_DIR}/ 存放历史版本，不能直接上传`);
    const bytes = Buffer.from(file.data_base64, "base64");
    total += bytes.length;
    if (total > MAX_UPLOAD_BYTES) throw new BusinessError("单元文件合计超过 10MB 上限");
    return { rel, full, bytes };
  });
}

// 把单元目录（不含历史版本）整体存为 .versions/<版本号>/；返回是否新建了这个归档（供失败时清理）。
function archiveUnitDir(unitDir: string, version: string, reason: string, at: string): { dir: string; created: boolean } {
  const target = resolve(unitDir, UNIT_VERSIONS_DIR, version);
  const created = !existsSync(target);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const name of readdirSync(unitDir)) {
    if (name === UNIT_VERSIONS_DIR) continue;
    cpSync(resolve(unitDir, name), resolve(target, name), { recursive: true });
  }
  writeFileSync(resolve(target, "archived.json"), json({ archived_at: at, reason }), "utf8");
  return { dir: target, created };
}

// 清空单元目录（保留历史版本），再把 source 目录的内容（不含 archived.json）拷回来。
function replaceUnitDir(unitDir: string, source: string) {
  for (const name of readdirSync(unitDir)) if (name !== UNIT_VERSIONS_DIR) rmSync(resolve(unitDir, name), { recursive: true, force: true });
  for (const name of readdirSync(source)) {
    if (name === "archived.json" || name === UNIT_VERSIONS_DIR) continue;
    cpSync(resolve(source, name), resolve(unitDir, name), { recursive: true });
  }
}

function unitDirOf(ctx: Ctx, registry: DesignRegistry, systemId: string, unit: RegistryUnit): string {
  const system = registry.systems.find(item => item.id === systemId)!;
  return resolve(designSystemsDir(ctx), system.dir, unit.dir.slice(system.dir.length + 1));
}

// 已验收（用户验收过）的交付批次才算状态升级证据。
async function checkEvidence(ctx: Ctx, evidence: z.infer<typeof unitEvidenceSchema>[]) {
  for (const item of evidence) {
    const [run] = await ctx.db<typeof schema>().select().from(schema.runs).where(eq(schema.runs.id, item.run_id)).limit(1);
    if (!run) throw new BusinessError(`执行单 #${item.run_id} 不存在`);
    const batch = parseRunBatches(run.batchesJson).find(entry => entry.id === item.batch_id);
    if (!batch) throw new BusinessError(`执行单 #${item.run_id} 没有批次「${item.batch_id}」`);
    if (!batch.reviewed_at) throw new BusinessError(`批次「${item.batch_id}」尚未经用户验收，不能作为证据`);
  }
}

export const designAuthoringActions = {
  getDesignSystem: defineAction({
    readOnly: true,
    description: "读取一套设计系统的清单信息：来源（vendored / core / user / fork）、版本、继承、继承链（父系统在前）、排除的单元、派生来源、清单哈希（修改和删除时作 expected_hash）、自有单元 id，以及扫描发现的问题。只读。",
    request: z.object({ id: systemIdSchema, refresh: z.boolean().default(false) }),
    response: z.object({
      id: z.string(), name: z.string(), origin: z.enum(["vendored", "core", "user", "fork"]), version: z.string(),
      extends: z.array(z.string()), chain: z.array(z.string()), exclude: z.array(z.string()),
      forked_from: z.object({ id: z.string(), version: z.string() }).nullable(), editable: z.boolean(),
      manifest_hash: z.string(), unit_ids: z.array(z.string()), issues: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const registry = registryOf(ctx, args.refresh);
      const system = registry.systems.find(item => item.id === args.id);
      if (!system) throw new BusinessError(`设计系统「${args.id}」不存在`);
      let chain: string[];
      try { chain = extendsChain(registry, args.id); } catch { chain = []; }
      let forked: { id: string; version: string } | null = null;
      if (system.origin === "fork") forked = readSystemManifest(resolve(designSystemsDir(ctx), system.dir)).manifest.forked_from ?? null;
      return {
        id: system.id, name: system.name, origin: system.origin, version: system.version, extends: system.extends, chain, exclude: system.exclude,
        forked_from: forked, editable: system.origin !== "vendored", manifest_hash: system.manifest_hash, unit_ids: system.unit_ids,
        issues: systemResult(registry, system.id).issues,
      };
    },
  }),

  createDesignSystem: defineAction({
    description: "新建一套自建设计系统（origin user），写入 library/design-systems/<id>/system.json。extends 指定继承的设计系统（默认 core），可继承上游设计系统以使用其 Token 和 DESIGN.md。",
    request: z.object({
      id: systemIdSchema,
      name: label(120),
      description: z.string().max(2000).default(""),
      extends: z.array(systemIdSchema).max(20).default(["core"]),
      display: systemDisplaySchema.partial().default({}),
    }),
    response: systemResultSchema,
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "新建设计系统", targetType: "design_system", targetLabel: args.id }, async () => {
        const before = registryOf(ctx, true);
        const dir = resolve(designSystemsDir(ctx), args.id);
        if (before.systems.some(item => item.id === args.id) || existsSync(dir)) throw new BusinessError(`设计系统 id「${args.id}」已被使用`);
        for (const parent of args.extends) if (!before.systems.some(item => item.id === parent)) throw new BusinessError(`继承的设计系统「${parent}」不存在`);
        const manifest = systemManifestSchema.parse({
          schema: SYSTEM_SCHEMA, id: args.id, name: args.name, origin: "user", version: "0.1.0", description: args.description,
          extends: args.extends, units: [], source: { origin: "director-desk", attribution: "Forma 本地" },
          display: { category: "", color: "", font: "", badge: "", ...args.display },
        });
        writeAtomic(resolve(dir, "system.json"), json(manifest));
        const after = rescanOrRestore(ctx, before, [args.id], () => rmSync(dir, { recursive: true, force: true }));
        return systemResult(after, args.id);
      }, result => ({ detail: `${args.name}${result.issues.length ? ` · 问题 ${result.issues.length} 条` : ""}` }));
    },
  }),

  forkDesignSystem: defineAction({
    description: "从现有设计系统（上游、core 或自建）派生一套新的设计系统（origin fork）：新系统继承源系统，记录 forked_from 和源版本；之后在派生系统里新增同 id 单元即可覆盖源系统的单元，不改源系统。",
    request: z.object({ source_id: systemIdSchema, id: systemIdSchema, name: label(120), description: z.string().max(2000).default("") }),
    response: systemResultSchema,
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "派生设计系统", targetType: "design_system", targetLabel: args.id }, async () => {
        const before = registryOf(ctx, true);
        const source = before.systems.find(item => item.id === args.source_id);
        if (!source) throw new BusinessError(`源设计系统「${args.source_id}」不存在`);
        const dir = resolve(designSystemsDir(ctx), args.id);
        if (before.systems.some(item => item.id === args.id) || existsSync(dir)) throw new BusinessError(`设计系统 id「${args.id}」已被使用`);
        const manifest = systemManifestSchema.parse({
          schema: SYSTEM_SCHEMA, id: args.id, name: args.name, origin: "fork", version: "0.1.0",
          description: args.description || `派生自「${source.name}」`, extends: [source.id],
          forked_from: { id: source.id, version: source.version }, units: [],
          source: { origin: "director-desk", attribution: `派生自 ${source.name}` }, display: source.display,
        });
        writeAtomic(resolve(dir, "system.json"), json(manifest));
        const after = rescanOrRestore(ctx, before, [args.id], () => rmSync(dir, { recursive: true, force: true }));
        return systemResult(after, args.id);
      }, () => ({ detail: `${args.source_id} → ${args.id}` }));
    },
  }),

  updateDesignSystem: defineAction({
    description: "修改 core、自建或派生设计系统的清单：名称、描述、版本、继承（extends）、排除的单元（exclude）、展示信息。上游设计系统只读。expected_hash 为读取时的清单哈希。继承出现循环或引用不存在的系统时拒绝并恢复。",
    request: z.object({ id: systemIdSchema, expected_hash: z.string().min(1).max(80), patch: systemPatchSchema }),
    response: systemResultSchema,
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "修改设计系统", targetType: "design_system", targetLabel: args.id }, async () => {
        const before = registryOf(ctx, true);
        const system = editableSystem(before, args.id);
        if (system.manifest_hash !== args.expected_hash) throw new BusinessError(`设计系统「${args.id}」已被修改，请刷新后再操作`);
        const dir = resolve(designSystemsDir(ctx), system.dir);
        const { raw, text } = readSystemManifest(dir);
        const patch = args.patch;
        if (patch.version && !newer(patch.version, String(raw["version"]))) throw new BusinessError(`新版本号 ${patch.version} 应高于当前版本 ${String(raw["version"])}`);
        for (const parent of patch.extends ?? []) if (!before.systems.some(item => item.id === parent)) throw new BusinessError(`继承的设计系统「${parent}」不存在`);
        const next = {
          ...raw,
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.version !== undefined ? { version: patch.version } : {}),
          ...(patch.extends !== undefined ? { extends: patch.extends } : {}),
          ...(patch.exclude !== undefined ? { exclude: patch.exclude } : {}),
          ...(patch.display !== undefined ? { display: { ...((raw["display"] as Record<string, unknown> | undefined) ?? {}), ...patch.display } } : {}),
        };
        systemManifestSchema.parse(next);
        writeAtomic(resolve(dir, "system.json"), json(next));
        const after = rescanOrRestore(ctx, before, [args.id], () => writeAtomic(resolve(dir, "system.json"), text));
        return systemResult(after, args.id);
      }, () => ({ detail: Object.keys(args.patch).join("、") || "无改动" }));
    },
  }),

  deleteDesignSystem: defineAction({
    description: "删除一套自建或派生设计系统（连同其目录和单元）。core 和上游设计系统不能删除；被其他设计系统继承或被项目选用时拒绝。expected_hash 为读取时的清单哈希。",
    request: z.object({ id: systemIdSchema, expected_hash: z.string().min(1).max(80) }),
    response: z.object({ removed_units: z.array(z.string()) }),
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "删除设计系统", targetType: "design_system", targetLabel: args.id }, async () => {
        const before = registryOf(ctx, true);
        const system = editableSystem(before, args.id);
        if (system.origin === "core") throw new BusinessError("core 是所有设计系统的公共底层，不能删除");
        if (system.manifest_hash !== args.expected_hash) throw new BusinessError(`设计系统「${args.id}」已被修改，请刷新后再操作`);
        const children = before.systems.filter(item => item.extends.includes(args.id)).map(item => item.id);
        if (children.length) throw new BusinessError(`设计系统「${args.id}」被 ${children.join("、")} 继承，请先修改它们的继承`);
        const projects = await ctx.db<typeof schema>().select({ id: schema.projects.id, name: schema.projects.name }).from(schema.projects).where(eq(schema.projects.designSystemId, args.id));
        if (projects.length) throw new BusinessError(`设计系统「${args.id}」正被项目使用：${projects.map(item => item.name).join("、")}`);
        const stacks = (await ctx.db<typeof schema>().select().from(schema.projectDesignStacks)).map(row => designStackRecordSchema.parse(JSON.parse(row.recordJson)));
        const using = stacks.filter(record => record.stack.entries.some(entry => entry.system_id === args.id) ||
          Object.values(record.stack.pins.units).includes(args.id) || Object.values(record.stack.pins.tokens).includes(args.id));
        if (using.length) throw new BusinessError(`设计系统「${args.id}」在项目 ${using.map(record => `#${record.project_id}`).join("、")} 的设计系统栈里，请先从栈中移除`);
        rmSync(resolve(designSystemsDir(ctx), system.dir), { recursive: true, force: true });
        registryOf(ctx, true);
        afterWrite(ctx);
        return { removed_units: system.unit_ids };
      }, result => ({ detail: `删除单元 ${result.removed_units.length} 个` }));
    },
  }),

  intakeUnit: defineAction({
    description: "把一个新单元吸纳进 core、自建或派生设计系统：写入 units/<id>/unit.json 和附带文件（相对单元目录，合计不超过 10MB），并登记到 system.json。必须写明来源许可（source.license）和来源或署名，许可不明的拒绝入库。新单元状态为 candidate，有已验收的交付批次后用 setUnitStatus 升为 verified。写入后扫描发现问题（如 io 指向的文件不存在）时恢复并报错。",
    request: z.object({ system_id: systemIdSchema, unit: unitDraftSchema, files: z.array(unitFileSchema).max(40).default([]), reason: z.string().trim().max(1000).default("") }),
    response: unitResultSchema,
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "吸纳单元", targetType: "design_unit", targetLabel: `${args.system_id}/${args.unit.id}` }, async () => {
        const before = registryOf(ctx, true);
        const system = editableSystem(before, args.system_id);
        if (!args.unit.source.license.trim()) throw new BusinessError("请写明来源许可（source.license）；许可不明的资源不能入库，自制内容可写「自制」");
        if (!args.unit.source.origin.trim() && !args.unit.source.attribution.trim()) throw new BusinessError("请写明来源（source.origin）或署名（source.attribution）");
        if (system.unit_ids.includes(args.unit.id)) throw new BusinessError(`设计系统「${args.system_id}」里已有单元「${args.unit.id}」`);
        const now = new Date().toISOString();
        const manifest: UnitManifest = unitManifestSchema.parse({
          ...args.unit, schema: UNIT_SCHEMA, status: "candidate",
          status_history: [{ at: now, kind: "intake", from: null, to: "candidate", reason: args.reason || "吸纳入库", evidence: [], version: args.unit.version }],
        });
        const systemDir = resolve(designSystemsDir(ctx), system.dir);
        const unitRel = `units/${manifest.id}`;
        const unitDir = resolve(systemDir, unitRel);
        if (!inside(systemDir, unitDir)) throw new BusinessError("单元目录越界");
        if (existsSync(unitDir)) throw new BusinessError(`单元目录 ${unitRel} 已存在`);
        const files = decodeFiles(unitDir, args.files);
        const { raw, text } = readSystemManifest(systemDir);
        for (const file of files) { mkdirSync(dirname(file.full), { recursive: true }); writeFileSync(file.full, file.bytes); }
        writeAtomic(resolve(unitDir, "unit.json"), json(manifest));
        const units = Array.isArray(raw["units"]) ? (raw["units"] as string[]) : [];
        writeAtomic(resolve(systemDir, "system.json"), json({ ...raw, units: [...units, unitRel] }));
        const after = rescanOrRestore(ctx, before, [args.system_id, manifest.id], () => {
          writeAtomic(resolve(systemDir, "system.json"), text);
          rmSync(unitDir, { recursive: true, force: true });
        });
        return unitResult(after, args.system_id, manifest.id);
      }, result => ({ detail: `${args.unit.name} ${result.version}${args.files.length ? ` · 文件 ${args.files.length} 个` : ""}` }));
    },
  }),

  saveSketchAsStyle: defineAction({
    description:"把指定已保存稿纸版本及其已有脚本/参数一键保存为本地候选风格（candidate），并立即挂到现有语义风格树。须明确提供名称与风格本质，family 可指定或根据画布原语给候选。无需附件上传或先建执行单；不自动选给项目、不复制引用媒体、不升格已验证。相同原件版本重复保存返回原单元。仅在用户明确要求把画布保存成风格时使用。",
    request:saveSketchStyleRequest,response:canvasStyleResultSchema,
    async handler(ctx,args):Promise<z.output<typeof canvasStyleResultSchema>>{
      const saved=await readDesignSketch(ctx,args.project_id,args.sketch_id,args.design_revision);
      if(!saved.sketch.keyframes.some(frame=>frame.shapes.length))throw new BusinessError("空白稿纸没有风格依据；先保存至少一个画布元素");
      const prepared=canvasStyleDraft(saved.sketch,args);
      const before=registryOf(ctx,true);
      editableSystem(before,args.system_id);
      const matching=before.units.filter(unit=>unit.manifest.id===prepared.id);
      if(matching.some(unit=>unit.system_id!==args.system_id))throw new BusinessError("这份稿纸版本已存在于其他设计系统（"+matching.map(u=>u.system_id).join("、")+"），不再创建重复风格 ref");
      const existing=matching.find(unit=>unit.system_id===args.system_id);
      const result=(unit:z.output<typeof unitResultSchema>,reused:boolean)=>({...unit,ref:prepared.id,family:prepared.family,classification_source:prepared.classification_source,reused,source_revision:args.design_revision,
        note:"已登记在语义风格树；当前 "+unit.status+"，本动作不升级状态，不自动修改项目。用 getProjectDiffusion / getDesignUnit 按 ref 选择。"});
      if(existing){
        const m=existing.manifest;
        const origin=m.body?.canvas_source as {sha256?:unknown}|undefined;
        if(origin?.sha256!==prepared.source.sha256)throw new BusinessError("风格标识已被其他单元占用，请核对原件");
        const savedFamily=(m.body?.semantic as {family?:unknown}|undefined)?.family;
        if(m.name!==args.name || (m.body?.essence as string[]|undefined)?.[0]!==args.essence|| savedFamily!==prepared.family)
          throw new BusinessError("该稿纸版本已有风格「"+m.name+"」，如需更改请用 updateUnit 保存新版本");
        return result(unitResult(before,args.system_id,prepared.id),true);
      }
      const intake=designAuthoringActions.intakeUnit;
      const created=await intake.handler(ctx,intake.request.parse({system_id:args.system_id,unit:prepared.unit,
        files:[{path:"canvas.json",data_base64:Buffer.from(prepared.snapshot,"utf8").toString("base64")}],
        reason:"从本地稿纸候选入库：项目 #"+args.project_id+" / "+args.sketch_id+" / 修订 "+args.design_revision}));
      return result(created,false);
    },
  }),

  updateUnit: defineAction({
    description: "修改设计系统里的一个 unit.json 单元（不含资料目录投影和能力表单元）：用新的清单整体替换，可附带新增或覆盖的文件。版本号必须提高；旧版本整目录存为历史版本（listUnitVersions 可查，项目可指定引用，rollbackUnit 可回退）。已验证的单元内容改动后退回 candidate 并去掉生产就绪标记，需要重新验收；状态记录保留。expected_hash 为读取时的内容哈希。",
    request: z.object({
      system_id: systemIdSchema, expected_hash: z.string().min(1).max(80), unit: unitDraftSchema,
      files: z.array(unitFileSchema).max(40).default([]), reason: z.string().trim().min(1).max(1000),
    }),
    response: unitResultSchema,
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "修改单元", targetType: "design_unit", targetLabel: `${args.system_id}/${args.unit.id}` }, async () => {
        const before = registryOf(ctx, true);
        editableSystem(before, args.system_id);
        const current = findManifestUnit(before, args.system_id, args.unit.id);
        if (current.content_hash !== args.expected_hash) throw new BusinessError(`单元「${args.unit.id}」已被修改，请刷新后再操作`);
        if (args.unit.kind !== current.manifest.kind) throw new BusinessError("不能改变单元类型；请吸纳为新单元");
        if (!newer(args.unit.version, current.manifest.version)) throw new BusinessError(`新版本号 ${args.unit.version} 应高于当前版本 ${current.manifest.version}`);
        if (!args.unit.source.license.trim()) throw new BusinessError("请写明来源许可（source.license）");
        const now = new Date().toISOString();
        const old = current.manifest;
        const demoted = old.status === "verified";
        const history = [...(old.status_history ?? []), {
          at: now, kind: "updated" as const, from: old.status, to: demoted ? "candidate" as const : old.status,
          reason: demoted ? `${args.reason}（内容已修改，需重新验收）` : args.reason, evidence: [], version: args.unit.version,
        }].slice(-200);
        const manifest = unitManifestSchema.parse({ ...args.unit, schema: UNIT_SCHEMA, status: demoted ? "candidate" : old.status, status_history: history });
        const system = before.systems.find(item => item.id === args.system_id)!;
        const unitDir = resolve(designSystemsDir(ctx), system.dir, current.dir.slice(system.dir.length + 1));
        const unitFile = resolve(unitDir, "unit.json");
        if (!existsSync(unitFile)) throw new BusinessError(`找不到单元文件 ${current.ref}`);
        if (existsSync(resolve(unitDir, UNIT_VERSIONS_DIR, args.unit.version))) throw new BusinessError(`历史版本里已有 ${args.unit.version}，请用更高的版本号`);
        const files = decodeFiles(unitDir, args.files);
        const oldText = readFileSync(unitFile, "utf8");
        // 旧版本整目录存为历史版本，供项目指定版本引用和回退
        const archive = archiveUnitDir(unitDir, old.version, args.reason, now);
        const oldFiles = files.map(file => ({ ...file, previous: existsSync(file.full) ? readFileSync(file.full) : null }));
        for (const file of files) { mkdirSync(dirname(file.full), { recursive: true }); writeFileSync(file.full, file.bytes); }
        writeAtomic(unitFile, json(manifest));
        const after = rescanOrRestore(ctx, before, [args.system_id, manifest.id], () => {
          writeAtomic(unitFile, oldText);
          for (const file of oldFiles) {
            if (file.previous) writeFileSync(file.full, file.previous);
            else rmSync(file.full, { force: true });
          }
          if (archive.created) rmSync(archive.dir, { recursive: true, force: true });
        });
        return unitResult(after, args.system_id, manifest.id);
      }, result => ({ detail: `${result.version}${result.status === "candidate" ? " · 状态 candidate" : ""}` }));
    },
  }),

  removeUnit: defineAction({
    description: "从 core、自建或派生设计系统删除一个 unit.json 单元（连同单元目录），并从 system.json 移除。expected_hash 为读取时的内容哈希。同系统内其他单元在 relations 里引用它时，返回这些引用作为警告。",
    request: z.object({ system_id: systemIdSchema, id: unitIdSchema, expected_hash: z.string().min(1).max(80) }),
    response: z.object({ referenced_by: z.array(z.string()) }),
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "删除单元", targetType: "design_unit", targetLabel: `${args.system_id}/${args.id}` }, async () => {
        const before = registryOf(ctx, true);
        const system = editableSystem(before, args.system_id);
        const current = findManifestUnit(before, args.system_id, args.id);
        if (current.content_hash !== args.expected_hash) throw new BusinessError(`单元「${args.id}」已被修改，请刷新后再操作`);
        const systemDir = resolve(designSystemsDir(ctx), system.dir);
        const unitRel = current.dir.slice(system.dir.length + 1);
        const unitDir = resolve(systemDir, unitRel);
        if (!inside(systemDir, unitDir) || !existsSync(unitDir) || !statSync(unitDir).isDirectory()) throw new BusinessError(`找不到单元目录 ${unitRel}`);
        const { raw } = readSystemManifest(systemDir);
        const units = (Array.isArray(raw["units"]) ? (raw["units"] as string[]) : []).filter(item => item.replaceAll("\\", "/") !== unitRel);
        writeAtomic(resolve(systemDir, "system.json"), json({ ...raw, units }));
        rmSync(unitDir, { recursive: true, force: true });
        const referenced_by = before.units.filter(unit => unit.system_id === args.system_id && unit.manifest.id !== args.id &&
          Object.values(unit.manifest.relations).some(refs => refs.some(ref => parseUnitUseRef(ref).id === args.id))).map(unit => unit.manifest.id);
        registryOf(ctx, true);
        afterWrite(ctx);
        return { referenced_by };
      }, result => ({ detail: result.referenced_by.length ? `仍被引用：${result.referenced_by.join("、")}` : "" }));
    },
  }),

  setUnitStatus: defineAction({
    description: "单元状态流转与生产就绪标记（只限 unit.json 单元）：candidate → verified 需要已经用户验收的交付批次（run_id + batch_id）；Skill 还必须用另一镜头复测确切版本并回报实际使用；任何状态都可以转为 deprecated 或退回 candidate，需写原因。production_ready 只能加在 verified 单元上，须写齐适用条件、依赖版本、复现方式、最低验收和回退方式；传 null 取消标记。有未结审查池案件（待复核）的单元不能升为 verified 或标记生产就绪。状态变化写入 unit.json 的 status_history。expected_hash 为读取时的内容哈希。",
    request: z.object({
      system_id: systemIdSchema, id: unitIdSchema, expected_hash: z.string().min(1).max(80),
      status: unitStatusSchema, reason: label(1000),
      evidence: z.array(unitEvidenceSchema).max(20).default([]),
      production_ready: productionReadySchema.omit({ marked_at: true }).nullable().optional(),
    }),
    response: unitResultSchema.extend({ production_ready: z.boolean() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "变更单元状态", targetType: "design_unit", targetLabel: `${args.system_id}/${args.id}` }, async () => {
        const before = registryOf(ctx, true);
        editableSystem(before, args.system_id);
        const current = findManifestUnit(before, args.system_id, args.id);
        if (current.content_hash !== args.expected_hash) throw new BusinessError(`单元「${args.id}」已被修改，请刷新后再操作`);
        const old = current.manifest;
        const newSkillEvidence = args.status === "verified" && old.kind === "skill" &&
          (old.status !== "verified" || args.evidence.length > 0);
        const promoting = args.status === "verified" && old.status !== "verified";
        const marking = Boolean(args.production_ready);
        if (promoting && !args.evidence.length) throw new BusinessError("升为 verified 需要至少一个已验收的交付批次作证据");
        if (marking && args.status !== "verified") throw new BusinessError("只有已验证（verified）的单元才能标记为生产就绪");
        if (!promoting && !newSkillEvidence && !marking && args.status === old.status && args.production_ready === undefined) throw new BusinessError(`单元已经是 ${old.status}`);
        await checkEvidence(ctx, args.evidence);
        const skillHash = newSkillEvidence ? await validateSkillRetest(ctx, current, args.evidence) : undefined;
        if (promoting || newSkillEvidence || marking) {
          const open = (await unitReviewWarnings(ctx)).get(args.id) ?? [];
          if (open.length) throw new BusinessError(`单元有未结的审查池案件（${open.map(item => `#${item.case_id}`).join("、")}），结案后才能升级`);
        }
        const now = new Date().toISOString();
        const history = [...(old.status_history ?? [])];
        if (args.status !== old.status || newSkillEvidence) history.push({ at: now, kind: "status", from: old.status, to: args.status, reason: args.reason, evidence: args.evidence, version: old.version,
          ...(skillHash ? { skill_release_sha256: skillHash } : {}) });
        let productionReady = args.status === "verified" ? old.production_ready : undefined;
        if (args.production_ready === null && old.production_ready) {
          productionReady = undefined;
          history.push({ at: now, kind: "production_ready", from: old.status, to: args.status, reason: `取消生产就绪：${args.reason}`, evidence: [], version: old.version });
        } else if (args.production_ready) {
          productionReady = { ...args.production_ready, marked_at: now };
          history.push({ at: now, kind: "production_ready", from: old.status, to: args.status, reason: `标记生产就绪：${args.reason}`, evidence: args.evidence, version: old.version });
        } else if (old.production_ready && args.status !== "verified") {
          history.push({ at: now, kind: "production_ready", from: old.status, to: args.status, reason: "状态不再是 verified，自动取消生产就绪", evidence: [], version: old.version });
        }
        const rest: Record<string, unknown> = { ...old };
        delete rest["production_ready"];
        const manifest = unitManifestSchema.parse({ ...rest, status: args.status, ...(productionReady ? { production_ready: productionReady } : {}), status_history: history.slice(-200) });
        const system = before.systems.find(item => item.id === args.system_id)!;
        const unitFile = resolve(designSystemsDir(ctx), system.dir, current.dir.slice(system.dir.length + 1), "unit.json");
        const oldText = readFileSync(unitFile, "utf8");
        writeAtomic(unitFile, json(manifest));
        const after = rescanOrRestore(ctx, before, [args.system_id, args.id], () => writeAtomic(unitFile, oldText));
        return { ...unitResult(after, args.system_id, args.id), production_ready: Boolean(productionReady) };
      }, result => ({ detail: `→ ${result.status}${result.production_ready ? " · 生产就绪" : ""}${args.evidence.length ? ` · 证据 ${args.evidence.length} 批` : ""}` }));
    },
  }),
} satisfies ActionsModule;

// 单元历史版本与回退（双模式第四阶段）。单独成组，排在动作表末尾，不改变已有动作的顺序。
export const unitVersionActions = {
  listUnitVersions: defineAction({
    readOnly: true,
    description: "列出一个 unit.json 单元的当前版本和历史版本（修改或回退时存下的旧版本）：版本号、状态、是否生产就绪、内容哈希、归档时间和原因、状态记录条数。项目设计系统栈可用 pins.versions 指定引用某个历史版本；rollbackUnit 可把单元回退到历史版本。只读。",
    request: z.object({ system_id: systemIdSchema, id: unitIdSchema }),
    response: z.object({
      current: z.object({ version: z.string(), status: unitStatusSchema, production_ready: z.boolean(), content_hash: z.string() }),
      archived: z.array(z.object({ version: z.string(), status: unitStatusSchema, production_ready: z.boolean(), content_hash: z.string(), archived_at: z.string(), reason: z.string() })),
    }),
    async handler(ctx, args) {
      const registry = registryOf(ctx);
      const current = findManifestUnit(registry, args.system_id, args.id);
      const archived = loadArchivedUnits(current, designSystemsDir(ctx)).map(item => ({
        version: item.manifest.version, status: item.manifest.status, production_ready: Boolean(item.manifest.production_ready),
        content_hash: item.content_hash, archived_at: item.archived_at, reason: item.archive_reason,
      })).sort((x, y) => (newer(x.version, y.version) ? -1 : newer(y.version, x.version) ? 1 : 0));
      return {
        current: { version: current.manifest.version, status: current.manifest.status, production_ready: Boolean(current.manifest.production_ready), content_hash: current.content_hash },
        archived,
      };
    },
  }),

  rollbackUnit: defineAction({
    description: "把 unit.json 单元回退到一个历史版本：当前版本先存为历史版本，再用历史版本的内容（清单和文件）替换当前单元。回退后的状态和生产就绪标记沿用该历史版本当时的值（已验收过的版本回退后仍是 verified），状态记录保留并追加一条回退记录。有未结审查池案件时，回退到 verified 版本会被拒绝。expected_hash 为读取时的内容哈希。只在用户同意后调用。",
    request: z.object({ system_id: systemIdSchema, id: unitIdSchema, expected_hash: z.string().min(1).max(80), version: z.string().min(1).max(60), reason: label(1000) }),
    response: unitResultSchema.extend({ production_ready: z.boolean(), archived_version: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "designsystem", action: "回退单元版本", targetType: "design_unit", targetLabel: `${args.system_id}/${args.id}` }, async () => {
        const before = registryOf(ctx, true);
        editableSystem(before, args.system_id);
        const current = findManifestUnit(before, args.system_id, args.id);
        if (current.content_hash !== args.expected_hash) throw new BusinessError(`单元「${args.id}」已被修改，请刷新后再操作`);
        if (args.version === current.manifest.version) throw new BusinessError(`单元已经是 ${args.version}`);
        const target = loadArchivedUnits(current, designSystemsDir(ctx)).find(item => item.manifest.version === args.version);
        if (!target) throw new BusinessError(`单元「${args.id}」没有历史版本 ${args.version}`);
        if (target.manifest.status === "verified") {
          const open = (await unitReviewWarnings(ctx)).get(args.id) ?? [];
          if (open.length) throw new BusinessError(`单元有未结的审查池案件（${open.map(item => `#${item.case_id}`).join("、")}），结案后才能回退到已验证版本`);
        }
        const now = new Date().toISOString();
        const unitDir = unitDirOf(ctx, before, args.system_id, current);
        const old = current.manifest;
        const archive = archiveUnitDir(unitDir, old.version, `回退到 ${args.version} 前的版本：${args.reason}`, now);
        const targetDir = resolve(designSystemsDir(ctx), target.dir);
        replaceUnitDir(unitDir, targetDir);
        const history = [...(old.status_history ?? []), {
          at: now, kind: "rollback" as const, from: old.status, to: target.manifest.status,
          reason: `从 ${old.version} 回退到 ${args.version}：${args.reason}`, evidence: [], version: args.version,
        }].slice(-200);
        writeAtomic(resolve(unitDir, "unit.json"), json(unitManifestSchema.parse({ ...target.manifest, status_history: history })));
        const after = rescanOrRestore(ctx, before, [args.system_id, args.id], () => {
          replaceUnitDir(unitDir, archive.dir);
          if (archive.created) rmSync(archive.dir, { recursive: true, force: true });
        });
        return { ...unitResult(after, args.system_id, args.id), production_ready: Boolean(target.manifest.production_ready), archived_version: old.version };
      }, result => ({ detail: `${result.archived_version} → ${result.version} · ${result.status}` }));
    },
  }),
} satisfies ActionsModule;
