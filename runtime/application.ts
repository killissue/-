import { installBundledCapability } from "./bundled-capability";
import { installBundledAura } from "./bundled-aura";
import { installBundledHardlight } from "./bundled-hardlight";
import { installBundledLessons } from "./bundled-lessons";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Actions } from "../server/src/actions";
import type { ActionDefinition, Ctx, LocalDatabase } from "./actions";
import { openDatabase, openReadConnection } from "./database";
import * as schema from "../server/src/schema";
import type { z } from "zod";
import { changedDerivedScopes } from "./local-query-scopes";
import type { DerivedQueryScope } from "../shared/local-query-scopes";

// 只读动作：不写库、不写文件、不调用外部进程。参数合法时绕开写入队列，用只读连接直接执行；
// 执行中若尝试写库（只读连接报错）则自动改走写入队列。参数不合法时也走队列，以保留参数拒绝日志。
// 新增只读动作时加入此表；tests/runtime-read-bypass.test.ts 检查表内名字都是真实动作。
export const READ_ONLY_ACTIONS: ReadonlySet<string> = new Set([
  "getDeliveryBoard", "listSketches", "prepareCreativeTrial", "getDesignScriptComparison", "getDesignSpace", "getDesignPaperRevision", "getScriptRelationGraph", "listDesignSources", "listDesignRevisions", "getDesignCandidateContext", "getDesignContracts",
  "getLciDiagnostics", "getProjectTextReview", "getReviewInbox", "listHumanTasks", "getPreferences", "getLibraryFavorites", "getDesignResourceUsage", "getIndex", "getRunStepCapabilities", "matchCapabilityNeeds", "getCapabilityUsage",
  "listProjects", "listGuides", "recommendGuides", "listDesignSystems", "getProject", "getProjectVersion",
  "listScenes", "listColorSchemes", "listRuns", "getSketchRenderRequest", "listSketchRenders", "getRunBrief",
  "listSceneTransitions",
  "listSceneResourcePlans", "getStoryStage",
  "getRunFocus", "exportVerifiedSkill", "getRunRevisionPlan", "listAnnotations", "listReceipts", "listProjectAddresses", "listCapabilities",
  "listReviews", "resolveMoment", "listComparisons", "getComparison", "searchLessons", "getLesson", "listLessons",
  "listLogs", "listReviewCases", "getReviewCase", "listDesignUnits", "getDesignUnit",
  "listIntentContracts", "getIntentContract", "listChangeRequests", "listAnnotationTags", "getRunMode", "checkProjectContinuity", "listFilmTypes", "recommendForProject", "getCreativeBrief", "getDesignSystem", "getProjectDesignStack", "previewDesignStack", "checkRunDesignStack", "compareChange", "getRunExecutionPlan", "listUnitVersions", "listCapabilityProposals", "listDesignSystemCatalog", "getUnitManifest", "getDesignUnitUsage",
]);

export interface ApplicationOptions {
  // 测试用：写入队列中每个动作执行前先等待它，用来模拟耗时写入。
  writeGate?: () => Promise<void>;
  // 测试用：资料库目录（默认为项目下的 library/），设计资料管理动作在这里读写。
  libraryDir?: string;
  // 测试用：显式隔离实际媒体目录，避免测试之间修改进程级环境变量。
  deliverablesDir?: string;
}

function isReadOnlyViolation(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  return code === "SQLITE_READONLY" || /readonly database|query_only/i.test(message);
}

export async function createApplication(root: string, dataDirectory = resolve(root, "data"), restore = true, options: ApplicationOptions = {}) {
  dataDirectory = resolve(dataDirectory);
  const database = openDatabase(dataDirectory, resolve(root, "drizzle"));
  const reader = openReadConnection(database.databasePath);
  const restoredMarker = resolve(dataDirectory, "initialized.json");
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<(keys: string[] | undefined, derived: DerivedQueryScope[], eventId: string) => void>();

  async function execute(name: string, args: unknown, readOnly = false) {
    if (!Object.hasOwn(Actions, name)) throw new Error(`未知动作：${name}`);
    // 已恢复的数据不再被旧平台的启动预置逻辑改写。
    if (name === "seedPresets" && existsSync(restoredMarker)) return { data: { seeded: false }, invalidated: false };
    const action = Actions[name as keyof typeof Actions] as ActionDefinition;
    if (name === "importAll" && (database.raw.query("SELECT count(*) AS n FROM projects").get() as { n: number }).n > 0) backup();
    let invalidated = false;
    let fullInvalidation = false;
    const keys = new Set<string>();
    const ctx: Ctx = {
      paths: { root, data:dataDirectory, deliverables:options.deliverablesDir?resolve(options.deliverablesDir):resolve(root,process.env.DIRECTOR_DELIVERABLES_DIR || "deliverables"), library:options.libraryDir ? resolve(options.libraryDir) : resolve(root, "library") },
      db: <T extends Record<string, unknown>>() => (readOnly ? reader.db : database.db) as unknown as LocalDatabase<T>,
      invalidateQueries(scopes) {
        invalidated = true;
        if (!scopes?.length) fullInvalidation = true;
        else for (const scope of scopes) keys.add(scope);
      },
    };
    const data = action.response.parse(await action.handler(ctx, action.request.parse(args)));
    if (name === "importAll") await reconcileLocalCapabilities();
    const invalidationKeys = fullInvalidation || !keys.size ? undefined : [...keys];
    if (!invalidated) return { data, invalidated };
    const derived = changedDerivedScopes(name, keys);
    const eventId = crypto.randomUUID();
    for (const listener of listeners) listener(invalidationKeys, derived, eventId);
    return { data, invalidated, ...(invalidationKeys ? { invalidation_keys:invalidationKeys } : {}),
      derived_invalidation_keys: derived, invalidation_event_id: eventId };
  }

  // 能力对账（把原执行环境的能力记录改成本机口径）只在导入数据后，或本机还没对账过时运行一次；
  // 对账过的数据目录留下 capabilities-reconciled.json，之后启动不再查询能力表。
  const reconciledMarker = resolve(dataDirectory, "capabilities-reconciled.json");
  const RECONCILE_VERSION = 4;
  function reconciledAlready(): boolean {
    try { return (JSON.parse(readFileSync(reconciledMarker, "utf8")) as { version?: number }).version === RECONCILE_VERSION; }
    catch { return false; }
  }

  async function reconcileLocalCapabilities() {
    await reconcileCapabilityRecords();
    writeFileSync(reconciledMarker, JSON.stringify({ version: RECONCILE_VERSION, reconciled_at: new Date().toISOString() }, null, 2));
  }

  async function reconcileCapabilityRecords() {
    const current = (await execute("listCapabilities", {})).data as z.output<typeof Actions.listCapabilities.response>;
    const mark = "【Codex 本地部署】";
    const retired = (c: typeof current.capabilities[number]) => c.slug === "material-color-utilities"
      || (c.slug === "piper-voice" && (c.name.includes("小雅") || c.notes.includes("zh_CN-xiao_ya-medium")))
      || (c.slug === "open-design-design-systems" && c.version === "59e4f2a" && c.description.includes("152 套"))
      || (c.slug === "open-design" && c.version === "59e4f2a" && c.status === "registered-manual"
        && c.notes.includes("V0.1 仅登记，执行由 Muse 在任务中手动完成"));
    const pending = current.capabilities.filter(c => retired(c)
      || (c.slug === "muse-file-distribution" && !c.notes.includes(mark)));
    if (!pending.length) return;
    backup();
    const deliveryPath = resolve(root, "deliverables");
    if (!existsSync(deliveryPath)) mkdirSync(deliveryPath, { recursive: true });
    for (const capability of pending) {
      if (retired(capability)) {
        // 只回收已退役的预置登记；不动用户自行接通的工具、项目色板或冻结任务包。
        await execute("deleteCapability", { id: capability.id });
      } else if (capability.slug === "muse-file-distribution") {
        await execute("upsertCapability", {
          ...capability, name: "本地文件交付", description: "Codex 将产物保存到本地 deliverables/ 目录，通过本地工作台打开或下载，文件长期保存在这台电脑。",
          version: "local-1", repo_url: "", kind: "file-contract", license: "产物按项目自身许可", attribution: "用户本地工作区",
          interfaces: [{ face: "file", note: "写入 deliverables/；浏览器通过 /deliverables/<文件名> 读取，服务只监听本机回环地址。" }],
          inputs: "项目产物文件", outputs: "本地文件路径与本机预览链接", checks: ["文件实际存在于 deliverables/", "本地 HTTP 链接可读取且内容一致"],
          triggers: ["交付", "文件", "成片", "下载"], status: "wired", notes: `${mark} 已接通本地文件交付。保留历史 slug 以兼容旧引用；原记录保存在 handover/ 导出快照。`,
        });
      }
    }
  }

  function enqueue(name: string, args: unknown) {
    const pending = queue.then(async () => {
      await options.writeGate?.();
      return execute(name, args);
    });
    queue = pending.catch(() => undefined);
    return pending;
  }

  function call(name: string, args: unknown = {}) {
    if (READ_ONLY_ACTIONS.has(name) && Object.hasOwn(Actions, name)) {
      const action = Actions[name as keyof typeof Actions] as ActionDefinition;
      if ((action.publicRequest ?? action.request).safeParse(args).success) {
        return execute(name, args, true).catch(error => {
          if (isReadOnlyViolation(error)) return enqueue(name, args);
          throw error;
        });
      }
    }
    return enqueue(name, args);
  }

  // 初始化在服务启动时完成，旧数据目录也只需补一次预置记录。
  if (restore && !existsSync(restoredMarker)) {
    await call("seedPresets", {});
    writeFileSync(restoredMarker, JSON.stringify({ initialized_at: new Date().toISOString(), imported_from: "presets" }, null, 2));
  }
  if (restore && !reconciledAlready()) await reconcileLocalCapabilities();
  if (restore) {
    try { await installBundledLessons(root, dataDirectory, call); }
    catch (error) { console.warn("内置经验包尚未导入，下次启动会重试：", error); }
    for (const slug of ["rewrite-video-draft", "the-master-prompt", "forma-motion", "forma-svg", "finn-light-rhythm", "finn-qhd"] as const) {
      try { await installBundledCapability(slug, root, dataDirectory, call); }
      catch (error) { console.warn(slug, "尚未登记，下次启动会重试", error); }
    }
    try { await installBundledAura(root, dataDirectory, call); }
    catch (error) { console.warn("Aura Clash UI 尚未登记，下次启动会重试：", error); }
    try { await installBundledHardlight(root, dataDirectory, call); }
    catch (error) { console.warn("硬边投光尚未登记，下次启动会重试：", error); }
  }

  function backup() {
    const backupDirectory = resolve(dataDirectory, "backups");
    if (!existsSync(backupDirectory)) mkdirSync(backupDirectory, { recursive: true });
    const filename = `director-desk-${new Date().toISOString().replace(/[:.]/g, "-")}.db`;
    database.raw.query("VACUUM INTO ?").run(resolve(backupDirectory, filename));
    return { filename, path: resolve(backupDirectory, filename) };
  }

  return { ...database, reader, call, listeners, backup, actions: Actions, schema };
}
