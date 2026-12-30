import {stageMetadataSchema} from "../../../shared/resource-stage-guidance";
import { designResourceKindSchema } from "../../../shared/design-resource-kind";
import { ne, like } from "drizzle-orm";
// 设计资料库管理：新增、编辑、删除资料目录里的条目。
// - 本地设计资料（library/guides/design-assets/catalog.json）：可新增、编辑、删除，可上传海报、源码包和附件；
// 目录文件仍是资料的真源，写入保留原有排版（紧凑或两格缩进）。
// 并发保护：编辑、删除须带上读取时的条目原样（expected），与当前条目逐字比较，不一致即拒绝。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, lstatSync, readFileSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { isLocalSoundFile, isLocalModelFile, isProjectCache, resourceInScope } from "../../../shared/design-resources.mjs";
import type { AnnotationDesignResource } from "../../../shared/annotation-resources";
import { designSystemsDir } from "./lib/design-unit-lookup";
import { loadDesignRegistry, invalidateDesignRegistry } from "../design-registry";
import { readMergedDesignCatalog, writeCatalogState } from "../../../runtime/catalog-state";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { collectPinnedModelRefs } from "../../../shared/story-stage";
import { inspectGlbBuffer } from "../../../shared/glb-inspect.mjs";
import { stableStringify } from "./lib/hash";
import { parsedAnnotationResources } from "./lib/run";

type Entry = Record<string, unknown> & { id: string };
interface Catalog { data: Record<string, unknown> & { resources: Entry[] }; staticResources?: Entry[]; compact: boolean; file: string }

const CATALOGS = {
  "design-assets": { dir: "guides/design-assets", label: "本地设计资料" },
} as const;
type CatalogName = keyof typeof CATALOGS;
type Role = "poster" | "archive" | "file";

const catalogSchema = z.literal("design-assets");
const idSchema = z.string().trim().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/, "标识只能使用小写字母、数字、点、下划线和连字符，以字母或数字开头，最长 80 个字符");

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).default("");
const routeRefs = z.array(z.strictObject({
  system_id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/),
  id: z.string().regex(/^recipes\/[a-z0-9][a-z0-9._-]{0,151}$/),
})).max(8);

const entryInputSchema = z.object({
  kind: designResourceKindSchema,
  user_stacks: z.array(z.strictObject({
    system_id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/),
    id: z.string().regex(/^recipes\/[a-z0-9][a-z0-9._-]{0,151}$/),
    role: z.enum(["main","branch"]),
  })).max(40).optional().describe("仅供本机编辑面板写入。AI 调用时省略，保留用户指定的技术栈。"),
  tech_routes: routeRefs.optional().describe("AI 风格专项路线快捷索引。填技术路线配方的 system_id、id，省略保留，空数组解除。公共技术栈由路线引用。"),
  stage_guidance: stageMetadataSchema.nullable().optional().describe("可选阶段方法与适用分类；省略保留，null 清除。"),
  reverse_skill: z.object({ kind: z.enum(["visual","script"]), signature: z.string().regex(/^[a-f0-9]{64}$/) }).optional(),
  storage: z.enum(["project_cache", "long_term"]).optional().describe("工程产出存为 project_cache，资料库长期文件用 long_term。两类均能引用，编辑省略则保留。"),
  project_id: z.number().int().positive().optional().describe("从工程保存可复用资源时传来源项目编号，默认归入工程文件资料。"),
  complete_workflow: z.boolean().optional().describe("作为完整工作流供用户显式指定，不参加单场景自动匹配。省略时保留原设置。"),
  title: text(160),
  summary: text(2000),
  keywords: z.array(text(60)).max(40).default([]),
  author: optionalText(200),
  source: optionalText(500),
  guide: optionalText(500),
  keep: optionalText(1000),
  replace: optionalText(1000),
  note: optionalText(1000),
});
const fileInputSchema = z.object({
  role: z.enum(["poster", "archive", "file"]),
  name: text(160),
  label: optionalText(80),
  data_base64: z.string().min(1).max(15_000_000),
});
const expectedSchema = z.record(z.string(), z.unknown());

const EXTENSIONS: Record<Role, readonly string[]> = {
  poster: ["png", "jpg", "jpeg", "webp", "gif", "svg"],
  archive: ["zip"],
  file: ["png", "jpg", "jpeg", "webp", "gif", "svg", "mp4", "webm", "zip", "md", "json", "html", "txt", "wav", "mp3", "m4a", "ogg", "opus", "flac", "glb"],
};
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const OPTIONAL_KEYS = ["author", "source", "guide", "keep", "replace", "note"] as const;

function inside(base: string, full: string): boolean {
  const rel = relative(base, full);
  return Boolean(rel) && !rel.startsWith("..") && !isAbsolute(rel);
}

function readCatalog(library: string, name: CatalogName, dataDir?: string): Catalog {
  const file = resolve(library, CATALOGS[name].dir, "catalog.json");
  if (!existsSync(file)) throw new BusinessError(`${CATALOGS[name].label}的目录文件不存在`);
  const merged = readMergedDesignCatalog<Entry>(library, dataDir);
  return { data: merged.data, staticResources: merged.staticResources, compact: merged.compact, file: merged.file };
}

export function installedStyleGuides(library: string, dataDir?: string) {
  const ids = new Set<string>();
  if (!existsSync(resolve(library, CATALOGS["design-assets"].dir, "catalog.json"))) return ids;
  for (const entry of readCatalog(library, "design-assets", dataDir).data.resources) {
    if (entry["reverse_skill"] && entry["guide"] === "/guides/design-assets/" + entry.id + "/methods.md") ids.add(entry.id);
  }
  return ids;
}

// Single scoped directory reader for annotations and recommendation. No binary scans.
export function designResourceRecords(library:string,scope?:{projectId?:number},dataDir?:string) {
  if (!existsSync(resolve(library, CATALOGS["design-assets"].dir, "catalog.json"))) return [];
  return readCatalog(library,"design-assets",dataDir).data.resources.filter(entry=>!scope||resourceInScope(entry,scope.projectId));
}

export function availableDesignResources(library: string, scope?: { projectId?: number }, dataDir?: string): Map<string, AnnotationDesignResource> {
  const items = new Map<string, AnnotationDesignResource>();
  for (const entry of designResourceRecords(library,scope,dataDir)) {
    const title = entry["title"];
    if (typeof title === "string" && title.trim()) items.set(entry.id, { id: entry.id, title: title.trim() });
  }
  return items;
}

// A scene may reuse its earlier snapshot even after the source was removed.
export function resolveSoundResources(library: string, ids: string[], previous: AnnotationDesignResource[], dataDir?: string) {
  const keep = new Set(previous.map(item=>item.id));
  const added = ids.filter(id=>!keep.has(id));
  if (added.length) {
    const sounds = new Set(readCatalog(library,"design-assets",dataDir).data.resources
      .filter(entry=>entry["kind"]==="sound" && Array.isArray(entry["files"]) && entry["files"]
        .some(file=>typeof file?.ref==="string" && isLocalSoundFile(file.ref)))
      .map(entry=>entry.id));
    if(added.some(id=>!sounds.has(id))) throw new BusinessError("请选择声音采样库中的本地音频。");
  }
  return resolveAnnotationResources(library,ids,previous,dataDir);
}

export function resolveAnnotationResources(library: string, ids: string[], previous: AnnotationDesignResource[] = [], dataDir?: string): AnnotationDesignResource[] {
  const known = new Map(previous.map(item => [item.id, item]));
  const unique = [...new Set(ids)];
  if (unique.some(id => !known.has(id))) {
    for (const [id, entry] of availableDesignResources(library, undefined, dataDir)) if (!known.has(id)) known.set(id, entry);
  }
  return unique.map(id => {
    const entry = known.get(id);
    if (!entry) throw new BusinessError(`设计资料「${id}」不存在，请刷新资料目录后重新选择`);
    return entry;
  });
}

function writeCatalog(ctx: Ctx, catalog: Catalog) {
  if (catalog.staticResources) {
    writeCatalogState(ctx.paths.data, catalog.staticResources, catalog.data.resources);
    invalidateDesignRegistry(designSystemsDir(ctx));
    return;
  }
  const body = JSON.stringify(catalog.data, null, catalog.compact ? undefined : 2) + "\n";
  const temporary = `${catalog.file}.${process.pid}.tmp`;
  writeFileSync(temporary, body, "utf8");
  renameSync(temporary, catalog.file);
  invalidateDesignRegistry(designSystemsDir(ctx));
}

// 与静态路由一致，使用解码后的本地路径判定共享文件，而不是比对 URL 文本。
function localFile(library: string, url: string): string | null {
  if (!url.startsWith("/guides/")) return null;
  try {
    const pathname = new URL(url, "http://localhost").pathname;
    if (!pathname.startsWith("/guides/")) return null;
    const base = resolve(library, "guides");
    const full = resolve(base, decodeURIComponent(pathname.slice("/guides/".length)));
    return inside(base, full) ? full : null;
  } catch { return null; }
}

function entryRefs(entry: Entry, keys = ["poster", "archive", "preview"]): string[] {
  const refs: string[] = [];
  for (const key of keys) {
    const value = entry[key];
    if (typeof value === "string") refs.push(value);
  }
  if (Array.isArray(entry["files"])) {
    for (const file of entry["files"] as unknown[]) {
      const ref = (file as { ref?: unknown } | null)?.ref;
      if (typeof ref === "string") refs.push(ref);
    }
  }
  return refs;
}

function pathKey(path: string): string {
  return process.platform === "win32" ? path.toLowerCase() : path;
}

// 使用已经读过的本地目录，保留其他条目仍引用的文件。
function retainedFiles(library: string, catalog: Catalog): Set<string> {
  const refs = new Set<string>([pathKey(catalog.file)]);
  for (const entry of catalog.data.resources) {
    for (const url of entryRefs(entry, ["poster", "archive", "preview", "guide", "source", "original"])) {
      const full = localFile(library, url);
      if (!full) continue;
      refs.add(pathKey(full));
      if (existsSync(full)) refs.add(pathKey(realpathSync(full)));
    }
  }
  return refs;
}

function pathPresent(path:string) {
  try { lstatSync(path); return true; } catch(error) { if((error as NodeJS.ErrnoException).code==="ENOENT") return false; throw error; }
}

function ownedPath(base: string, full: string): boolean {
  if (!inside(base, full) || !existsSync(full)) return false;
  // 不通过目录链接删除目标文件。
  return pathKey(resolve(realpathSync(base), relative(base, full))) === pathKey(realpathSync(full));
}

function cleanOwnedFiles(library: string, owner: string, urls: string[], retained: Set<string> | null) {
  const removed: string[] = [];
  const parents = new Set<string>();
  if (!retained) return { removed, parents };
  for (const url of new Set(urls)) {
    const full = localFile(library, url);
    if (!full || retained.has(pathKey(full)) || !ownedPath(owner, full)
      || retained.has(pathKey(realpathSync(full))) || !lstatSync(full).isFile()) continue;
    unlinkSync(full);
    removed.push(url);
    for (let parent = dirname(full); inside(owner, parent); parent = dirname(parent)) parents.add(parent);
  }
  return { removed, parents };
}

function removeEmptyFolder(folder: string): boolean {
  if (!existsSync(folder) || !lstatSync(folder).isDirectory()) return false;
  try { rmdirSync(folder); return true; }
  catch (error) {
    if (["ENOTEMPTY", "EEXIST", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
    throw error;
  }
}

function safeName(name: string, role: Role): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
  if (!EXTENSIONS[role].includes(ext)) throw new BusinessError(`不支持的文件类型「${base}」，${role === "poster" ? "海报" : role === "archive" ? "源码包" : "附件"}允许：${EXTENSIONS[role].join("、")}`);
  const stem = base.slice(0, dot).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "").replace(/-+$/, "") || role;
  return `${stem}.${ext}`;
}

function findEntry(catalog: Catalog, id: string, expected: Record<string, unknown>) {
  const index = catalog.data.resources.findIndex(entry => entry.id === id);
  if (index < 0) throw new BusinessError(`资料「${id}」不存在，可能已被删除，请刷新后再操作`);
  const current = catalog.data.resources[index]!;
  if (stableStringify(current) !== stableStringify(expected)) throw new BusinessError(`资料「${id}」已被修改，请刷新后再操作`);
  return { index, current };
}

// 所有版本都匹配后才改写一次目录，按剩余条目保护共享文件。
function retainStoryModelFiles(ctx:Ctx,retained:Set<string>){
  const db=ctx.db<typeof schema>();
  const refs=new Set<string>();
  // Only run this on actual GLB deletion; no scan on ordinary saves or retrieval.
  const rows=[
    ...db.select({json:schema.projectStoryStages.stageJson}).from(schema.projectStoryStages).where(like(schema.projectStoryStages.stageJson,'%"model"%')).all(),
    ...db.select({json:schema.scenes.directorReferenceJson}).from(schema.scenes).where(like(schema.scenes.directorReferenceJson,'%"model"%')).all(),
    ...db.select({json:schema.annotations.directorReferenceJson}).from(schema.annotations).where(like(schema.annotations.directorReferenceJson,'%"model"%')).all(),
    ...db.select({json:schema.annotationComments.directorReferenceJson}).from(schema.annotationComments).where(like(schema.annotationComments.directorReferenceJson,'%"model"%')).all(),
    ...db.select({json:schema.runs.taskPackJson}).from(schema.runs).where(like(schema.runs.taskPackJson,'%"model"%')).all(),
  ];
  for(const row of rows)try{collectPinnedModelRefs(JSON.parse(row.json),refs);}catch{/* Unreadable legacy data is handled by existing backup/repair; do not infer a path. */}
  for(const ref of refs){const path=localFile(ctx.paths.library,ref);if(path){retained.add(pathKey(path));if(existsSync(path))retained.add(pathKey(realpathSync(path)));}}
}
function deleteEntries(ctx: Ctx, catalog: Catalog, entries: Entry[], deleteFiles: boolean) {
  const library=ctx.paths.library;
  const targets = new Set(entries);
  catalog.data.resources = catalog.data.resources.filter(item => !targets.has(item));
  writeCatalog(ctx, catalog);
  const removed: string[] = [];
  if (!deleteFiles) return removed;
  const base = resolve(library, CATALOGS["design-assets"].dir);
  const retained = retainedFiles(library, catalog);
  if(entries.some(entry=>entryRefs(entry).some(isLocalModelFile)))retainStoryModelFiles(ctx,retained);
  for (const current of entries) {
    const owner = resolve(base, current.id);
    if (!ownedPath(library, base) || !ownedPath(base, owner)) continue;
    const cleanup = cleanOwnedFiles(library, owner, entryRefs(current), retained);
    removed.push(...cleanup.removed);
    for (const folder of [...cleanup.parents].sort((a, b) => b.length - a.length)) removeEmptyFolder(folder);
    if (removeEmptyFolder(owner)) removed.push("/guides/design-assets/" + current.id + "/");
  }
  return removed;
}

const entryRecordSchema = z.record(z.string(), z.unknown());

export const designLibraryActions = {
  saveDesignResource: defineAction({
    description: "新增或编辑设计资料库条目。expected 为 null 表示新增，只能新增到本地设计资料（design-assets）；编辑时 expected 须为读取时的条目原样，条目已被他人修改则拒绝。本地资料可上传海报（poster）、源码包（archive，自动记录 SHA-256）和附件（file），合计不超过 10MB；三维模型支持 model_ref 直接归档交付目录内 GLB（64 MiB），文件保存在 library/guides/design-assets/<标识>/；被替换的旧海报或源码包若不再被引用会一并删除。",
    request: z.object({
      catalog: catalogSchema,
      id: idSchema,
      expected: expectedSchema.nullable(),
      entry: entryInputSchema,
      model_ref: z.string().regex(/^deliverables\/(?:[^/\\?#:%]+\/)*[^/\\?#:%]+\.glb$/i).optional().describe("直接归档已生成的本机交付目录 GLB，最多64 MiB，不需要把模型数据放进 AI 上下文"),
      files: z.array(fileInputSchema).max(10).default([]),
    }),
    response: z.object({ id: z.string(), entry: entryRecordSchema, reused: z.boolean().optional(), removed_files: z.array(z.string()) }),
    async handler(ctx, args) {
      return audited(ctx, { module: "library", action: args.expected ? "编辑设计资料" : "新增设计资料", targetType: "design_resource", targetLabel: `${args.catalog}/${args.id}` }, async () => {
        const library = ctx.paths.library;
        const catalog = readCatalog(library, args.catalog, ctx.paths.data);
        const resources = catalog.data.resources;
        let index = -1;
        let current: Entry | null = null;
        if (args.expected === null) {
          const skill = args.entry.reverse_skill;
          if (skill) {
            const existing = resources.find(entry =>
              (entry["reverse_skill"] as typeof skill | undefined)?.signature === skill.signature);
            if (existing) return { id: existing.id, entry: existing, removed_files: [] as string[], reused: true };
            if (resources.some(entry => entry.id === args.id) ||
                existsSync(resolve(library, CATALOGS[args.catalog].dir, args.id))) {
              throw new BusinessError("同名资料或文件夹已存在，请在导出选项中更换 Skill 名称。");
            }
          }
          if (resources.some(entry => entry.id === args.id)) throw new BusinessError(`标识「${args.id}」已被本地设计资料使用`);
        } else {
          ({ index, current } = findEntry(catalog, args.id, args.expected));
        }
        function prepareUpload(file:{role:Role;name:string;label:string},bytes:Buffer){
          const name=safeName(file.name,file.role);
          if(file.role==="file"&&name.endsWith(".glb")){
            const metadata=inspectGlbBuffer(bytes),sha256=createHash("sha256").update(bytes).digest("hex");
            return {...file,name:"model-"+sha256+".glb",label:file.label||name,bytes,model:{...metadata,sha256,bytes:bytes.length}};
          }
          return {...file,name,bytes,model:undefined};
        }
        const uploads = args.files.map(file => prepareUpload(file,Buffer.from(file.data_base64,"base64")));
        if (uploads.some(file => !file.bytes.length)) throw new BusinessError("上传的文件为空");
        const total = uploads.reduce((sum, file) => sum + file.bytes.length, 0);
        if (total > MAX_UPLOAD_BYTES) throw new BusinessError(`上传文件合计 ${(total / 1048576).toFixed(1)}MB，超过 10MB 上限`);
        if(args.model_ref){
          if(args.entry.kind!=="model"||uploads.some(file=>file.model))throw new BusinessError("model_ref 只用于三维模型资料，不与 GLB 上传混用");
          const parts=args.model_ref.split("/").slice(1);
          if(parts.some(part=>part==="."||part===".."))throw new BusinessError("模型路径越界");
          const path=resolve(ctx.paths.deliverables,...parts);
          if(!ownedPath(ctx.paths.deliverables,path)||!lstatSync(path).isFile()||lstatSync(path).size>64*1024*1024)throw new BusinessError("找不到交付目录内的 GLB，或超过64 MiB");
          uploads.push(prepareUpload({role:"file",name:basename(path),label:basename(path)},readFileSync(path)));
        }
        if(new Set(uploads.map(file=>pathKey(file.name))).size!==uploads.length)throw new BusinessError("上传文件名重复，避免互相覆盖");
        const roles = uploads.filter(file => file.role !== "file").map(file => file.role);
        if (new Set(roles).size !== roles.length) throw new BusinessError("一次只能上传一张海报和一个源码包");

        const next: Entry = current ? { ...current } : { id: args.id, origin: "local-design" };
        if (!current && args.entry.reverse_skill) next["reverse_skill"] = args.entry.reverse_skill;
        if (args.entry.complete_workflow !== undefined) {
          if (args.entry.complete_workflow) next["complete_workflow"] = true;
          else delete next["complete_workflow"];
        }
        if(args.entry.stage_guidance!==undefined){if(args.entry.stage_guidance===null)delete next.stage_guidance;else next.stage_guidance=args.entry.stage_guidance;}
        if (args.entry.user_stacks !== undefined) {
          const refs = args.entry.user_stacks;
          if (!refs.length) delete next.user_stacks;
          else {
            const registry = loadDesignRegistry(designSystemsDir(ctx), true);
            const seen = new Set<string>();
            next.user_stacks = refs.map(ref => {
              const key = ref.system_id + ":" + ref.id;
              if (seen.has(key)) throw new BusinessError("技术栈重复：" + key);
              seen.add(key);
              const found = registry.units.filter(u => u.origin === "manifest" &&
                u.system_id === ref.system_id && u.manifest.id === ref.id);
              const stack = found.length === 1 ? found[0]?.manifest : undefined;
              const label = ref.role === "main" ? "主技术栈" : "分支技术栈";
              if (!stack || stack.kind !== "recipe" || stack.status === "deprecated" ||
                  !stack.tags.includes("forma-tech-v1") || !stack.tags.includes(label) ||
                  stack.tags.filter(t => ["主技术栈","分支技术栈","技术路线"].includes(t)).length !== 1)
                throw new BusinessError("技术栈已失效或类型不符，请重新选择：" + key);
              if (ref.role === "branch") {
                const validParent = registry.units.some(u => u.system_id === ref.system_id && u.origin === "manifest" &&
                  stack.relations.uses.includes(u.manifest.id) && u.manifest.kind === "recipe" &&
                  u.manifest.tags.includes("forma-tech-v1") && u.manifest.tags.includes("主技术栈") &&
                  u.manifest.status !== "deprecated");
                if (!validParent) throw new BusinessError(stack.name + " 没有可用的所属主栈，请先在设计系统中关联。");
              }
              return {...ref,name:stack.name,version:stack.version};
            });
          }
        }
        if (args.entry.tech_routes !== undefined) {
          const refs = args.entry.tech_routes;
          if (!refs.length) delete next.tech_routes;
          else {
            const registry = loadDesignRegistry(designSystemsDir(ctx), true);
            const seen = new Set<string>();
            for (const ref of refs) {
              const key = ref.system_id + ":" + ref.id;
              if (seen.has(key)) throw new BusinessError("技术路线重复：" + key);
              seen.add(key);
              const found = registry.units.filter(u => u.system_id === ref.system_id &&
                u.manifest.id === ref.id && u.origin === "manifest");
              const route = found.length === 1 ? found[0]?.manifest : undefined;
              if (!route || route.kind !== "recipe" || route.status === "deprecated" ||
                  !route.tags.includes("forma-tech-v1") || !route.tags.includes("技术路线") ||
                  route.tags.includes("主技术栈") || route.tags.includes("分支技术栈"))
                throw new BusinessError("需要已登记且未停用的风格专项路线：" + key);
              if (resources.some(item => item.id !== args.id &&
                Array.isArray(item.tech_routes) && item.tech_routes.some(r =>
                  r?.system_id === ref.system_id && r?.id === ref.id)))
                throw new BusinessError("该路线已有所属风格，请派生新路线并复用公共技术栈");
            }
            next.tech_routes = refs;
          }
        }
        next["kind"] = args.entry.kind;
        next["title"] = args.entry.title;
        next["summary"] = args.entry.summary;
        next["keywords"] = [...new Set(args.entry.keywords)];
        for (const key of OPTIONAL_KEYS) {
          const value = args.entry[key];
          if (value) next[key] = value;
          else delete next[key];
        }
        if (!next["source"]) next["source"] = "用户提供";

        if (args.entry.project_id !== undefined) next["project_id"] = args.entry.project_id;
        if (args.entry.storage) next["storage"] = args.entry.storage;
        else if (current && !current["storage"] && isProjectCache(current)) next["storage"] = "project_cache";
        else if (!next["storage"] && isProjectCache(next)) next["storage"] = "project_cache";

        if (args.entry.kind === "sound") {
          const refs = Array.isArray(next["files"]) ? next["files"].map(file => (file as {ref:string}).ref) : [];
          if (![...refs,...uploads.filter(file=>file.role==="file").map(file=>`/guides/design-assets/${args.id}/${file.name}`)]
            .some(ref=>typeof ref==="string" && isLocalSoundFile(ref)))
            throw new BusinessError("音效包至少需要一个可试听的本地音频附件");
        }

        if(args.entry.kind==="model") {
          const glbs=uploads.filter(file=>file.model);
          if(glbs.length>1)throw new BusinessError("每条模型资料保存一个 GLB 原件；其他模型请分开登记");
          const existing=Array.isArray(next["files"])?(next["files"] as {ref:string;label:string;model?:{sha256:string;bytes:number;meshes:number;nodes:number}}[]).filter(file=>isLocalModelFile(file.ref)):[];
          if(!glbs.length) {
            if(existing.length!==1)throw new BusinessError("三维模型必须含一个本地 GLB 原件");
            const path=localFile(library,existing[0]!.ref);
            if(!path||!existsSync(path)||!ownedPath(resolve(library,"guides"),path)||lstatSync(path).size>64*1024*1024)throw new BusinessError("模型原件缺失或越界");
            const bytes=readFileSync(path),metadata=inspectGlbBuffer(bytes),sha256=createHash("sha256").update(bytes).digest("hex");
            if(existing[0]!.model&&existing[0]!.model.sha256!==sha256)throw new BusinessError("模型原件已被修改，请重新归档");
            next["files"]=(next["files"] as typeof existing).map(file=>file.ref===existing[0]!.ref?{...file,model:{...metadata,sha256,bytes:bytes.length}}:file);
          } else if(Array.isArray(next["files"])) {
            // Prior immutable original stays on disk for already pinned references.
            next["files"]=(next["files"] as {ref:string}[]).filter(file=>!isLocalModelFile(file.ref));
          }
        }

        const directory = resolve(library, CATALOGS["design-assets"].dir, args.id);
        if (uploads.length && !inside(resolve(library, CATALOGS["design-assets"].dir), directory)) throw new BusinessError("资料目录越界");
        if(uploads.length) {
          const base=resolve(library,CATALOGS[args.catalog].dir);
          if(!ownedPath(library,base)||(pathPresent(directory)&&!ownedPath(base,directory)))throw new BusinessError("资料目录含异常链接");
          const others=retainedFiles(library,{...catalog,data:{...catalog.data,resources:resources.filter(entry=>entry!==current)}});
          for(const file of uploads){
            const dest=resolve(directory,file.name);
            if(pathPresent(dest)){
              if(!ownedPath(directory,dest)||!lstatSync(dest).isFile())throw new BusinessError("附件路径含异常链接");
              if((file.model||others.has(pathKey(dest)))&&!readFileSync(dest).equals(file.bytes))throw new BusinessError("此附件仍被其他资料引用，请换文件名，避免覆盖共享原件");
            }
          }
        }
        const replaced: string[] = [];
        const written: string[] = [];
        for (const file of uploads) {
          mkdirSync(directory, { recursive: true });
          const destination=resolve(directory,file.name);
          if(!existsSync(destination)||!readFileSync(destination).equals(file.bytes))writeFileSync(destination,file.bytes);
          const url = `/guides/design-assets/${args.id}/${file.name}`;
          written.push(url);
          if (file.role === "file") {
            const kept = Array.isArray(next["files"]) ? (next["files"] as { label: string; ref: string }[]).filter(item => item.ref !== url) : [];
            next["files"] = [...kept, { label: file.label || file.name, ref: url, ...(file.model&&{model:file.model}) }];
          } else {
            const old = next[file.role];
            if (typeof old === "string" && old !== url) replaced.push(old);
            next[file.role] = url;
            if (file.role === "archive") next["archiveSha256"] = createHash("sha256").update(file.bytes).digest("hex");
          }
        }

        if (index >= 0) resources[index] = next;
        else resources.push(next);
        writeCatalog(ctx, catalog);
        const { removed } = replaced.length && ownedPath(resolve(library, CATALOGS["design-assets"].dir), directory)
          ? cleanOwnedFiles(library, directory, replaced.filter(url => !written.includes(url)), retainedFiles(library, catalog))
          : { removed: [] as string[] };
        ctx.invalidateQueries();
        return { id: args.id, entry: next, removed_files: removed };
      }, result => ({ detail: `${args.entry.title}${args.files.length ? ` · 上传 ${args.files.length} 个文件` : ""}${result.removed_files.length ? ` · 删除旧文件 ${result.removed_files.length} 个` : ""}` }));
    },
  }),

  deleteDesignResource: defineAction({
    description: "从设计资料库删除一个条目。expected 须为读取时的条目原样。delete_files 为 true 时，只清理归该条目管理且不再被其他条目引用的本地附件；本地资料仅清理空目录，共享文件和未登记文件会保留。为 false 时只从目录移除，文件保留。",
    request: z.object({ catalog: catalogSchema, id: idSchema, expected: expectedSchema, delete_files: z.boolean().default(true) }),
    response: z.object({ removed_files: z.array(z.string()) }),
    async handler(ctx, args) {
      return audited(ctx, { module: "library", action: "删除设计资料", targetType: "design_resource", targetLabel: `${args.catalog}/${args.id}` }, async () => {
        const library = ctx.paths.library;
        const catalog = readCatalog(library, args.catalog, ctx.paths.data);
        const { current } = findEntry(catalog, args.id, args.expected);
        const removed_files = deleteEntries(ctx, catalog, [current], args.delete_files);
        ctx.invalidateQueries();
        return { removed_files };
      }, result => ({ detail: args.delete_files ? `删除文件 ${result.removed_files.length} 个` : "只移出目录，保留文件" }));
    },
  }),

  getDesignResourceUsage: defineAction({
    readOnly: true,
    description: "统计设计资料库里每条资源被审片批注（含批注的历史要求和留言）引用的次数，只读。用真实引用计数，不编造热度；没有被引用过的资源不出现在结果里。",
    request: z.object({}),
    response: z.object({ counts: z.record(z.string(), z.number().int()) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const counts: Record<string, number> = Object.create(null);
      const tally = (json: string) => {
        for (const resource of parsedAnnotationResources(json)) counts[resource.id] = (counts[resource.id] ?? 0) + 1;
      };
      for (const row of await db.select({ json: schema.annotations.designResourcesJson }).from(schema.annotations).where(ne(schema.annotations.designResourcesJson, "[]"))) tally(row.json);
      for (const row of await db.select({ json: schema.annotationComments.designResourcesJson }).from(schema.annotationComments).where(ne(schema.annotationComments.designResourcesJson, "[]"))) tally(row.json);
      return { counts };
    },
  }),
} satisfies ActionsModule;

export const designResourceManagementActions = {
  manageDesignResources: defineAction({
    description: "转正工程缓存为长期资料，或批量删除选定资料。转正只改保存分类，两类均可引用。删除默认只移出目录。任何条目已变更时整批取消。",
    request: z.object({
      items: z.array(z.object({ id: idSchema, expected: expectedSchema })).min(1).max(100),
      operation: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("promote") }),
        z.object({ kind: z.literal("delete"), delete_files: z.boolean().default(false) }),
      ]),
    }),
    response: z.object({ count: z.number().int(), removed_files: z.array(z.string()) }),
    async handler(ctx, { items, operation }) {
      const ids = items.map(item => item.id);
      return audited(ctx, { module: "library", action: operation.kind === "promote" ? "转正设计资料" : "批量删除设计资料",
        targetType: "design_resource", targetLabel: ids.join(", ").slice(0, 200) }, async () => {
        if (new Set(ids).size !== ids.length) throw new BusinessError("选择的资料重复");
        const library = ctx.paths.library;
        const catalog = readCatalog(library, "design-assets", ctx.paths.data);
        const entries = items.map(item => findEntry(catalog, item.id, item.expected).current);
        let removed_files: string[] = [];
        if (operation.kind === "promote") {
          if (!entries.every(isProjectCache)) throw new BusinessError("仅工程缓存可以转正，请刷新后重新选择");
          for (const entry of entries) entry["storage"] = "long_term";
          writeCatalog(ctx, catalog);
        } else {
          removed_files = deleteEntries(ctx, catalog, entries, operation.delete_files);
        }
        ctx.invalidateQueries();
        return { count: entries.length, removed_files };
      }, result => ({ detail: result.count + " 条资料，移除文件 " + result.removed_files.filter(ref => !ref.endsWith("/")).length + " 个" }));
    },
  }),
} satisfies ActionsModule;
