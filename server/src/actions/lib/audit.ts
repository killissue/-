// 由 server/src/actions.ts 原样迁出（拆分第 1 步，2026-11-22），逻辑未改。
import {CanvasWriteError,canvasSubmittedIds} from "../../../../shared/canvas-write-error";
import { desc, eq, lte } from "drizzle-orm";
import { type ActionDefinition, type Ctx, z } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { clampLogCap, LOG_CAP_DEFAULT } from "../../../../shared/log-cap";

export type LogResult = "success" | "rejected" | "failed";

// 业务拒绝（参数合法但不满足业务规则，如"案件已结案"）。audited() 据此记为 rejected。
// 尚未改用 BusinessError 的旧代码仍按"错误信息含中文即业务拒绝"的旧口径判断，逐步迁移后再退役该口径。
export class BusinessError extends Error {
  override name = "BusinessError";
}

export function classifyError(error: unknown): LogResult {
  if (error instanceof BusinessError) return "rejected";
  const message = error instanceof Error ? error.message : String(error);
  return /[一-鿿]/.test(message) ? "rejected" : "failed";
}

export interface LogMeta {
  module: string;
  action: string;
  targetType?: string;
  targetId?: number | null;
  targetLabel?: string;
  detail?: string;
}

export async function getLogCap(ctx: Ctx): Promise<number> {
  try {
    const db = ctx.db<typeof schema>();
    const [row] = await db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, "log_cap"))
      .limit(1);
    const n = row ? Number.parseInt(row.value, 10) : Number.NaN;
    if (Number.isNaN(n)) return LOG_CAP_DEFAULT;
    return clampLogCap(n);
  } catch {
    return LOG_CAP_DEFAULT;
  }
}

export async function pruneLogs(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const cap = await getLogCap(ctx);
  const [edge] = await db.select({ id: schema.opLogs.id }).from(schema.opLogs)
    .orderBy(desc(schema.opLogs.id)).offset(cap).limit(1);
  if (edge) await db.delete(schema.opLogs).where(lte(schema.opLogs.id, edge.id));
}

export async function logOp(ctx: Ctx, meta: LogMeta, result: LogResult): Promise<void> {
  try {
    const db = ctx.db<typeof schema>();
    await db.insert(schema.opLogs).values({
      module: meta.module,
      action: meta.action,
      targetType: meta.targetType ?? "",
      targetId: meta.targetId ?? null,
      targetLabel: meta.targetLabel ?? "",
      result,
      detail: (meta.detail ?? "").slice(0, 4000),
    });
    await pruneLogs(ctx);
  } catch {
    // 日志失败不阻断主操作
  }
}

// 包裹一个写操作/关键动作：成功 → success 日志（refine 可按返回值补对象 id 与详情）；
// 抛错 → 中文业务校验错误标 rejected、其余标 failed，原因原文入 detail，然后原样抛出
export async function audited<T>(
  ctx: Ctx,
  base: LogMeta,
  fn: () => Promise<T>,
  refine?: (r: T) => Partial<LogMeta> | null,
): Promise<T> {
  try {
    const r = await fn();
    const details = refine?.(r);
    if (details !== null) await logOp(ctx, { ...base, ...details }, "success");
    return r;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const result = classifyError(e);
    await logOp(ctx, { ...base, detail: msg }, result);
    throw e;
  }
}

// 日志详情里的单值呈现：字符串直用、其余 JSON 化，超过 120 字截断
export function truncVal(v: unknown): string {
  if (v === null || v === undefined) return "（空）";
  const s = typeof v === "string" ? v : (JSON.stringify(v) ?? String(v));
  return s.length > 120 ? `${s.slice(0, 120)}…` : s;
}

// 字段级变更摘要：只列真正变了的字段，label：from → to
export function diffSummary(
  oldR: Record<string, unknown>,
  newR: Record<string, unknown>,
  fields: [string, string][],
): string {
  const parts: string[] = [];
  for (const [key, label] of fields) {
    if (JSON.stringify(oldR[key] ?? null) !== JSON.stringify(newR[key] ?? null)) {
      parts.push(`${label}：${truncVal(oldR[key])} → ${truncVal(newR[key])}`);
    }
  }
  return parts.join("；");
}

// ---------- 参数层（zod）拒绝统一入日志 ----------
// 运行时在调用 handler 之前先用 request schema 校验参数：校验不过时 handler 根本不执行，
// audited() 无从记录——V1.0 收官验收的观察项正是这类拒绝（例：评价锚定图 shots[0].ref
// 缺失）在操作日志里追溯不到。解法（见文件末尾的包装）：给每个动作的 request 包一层
// 联合 schema——严格 schema 在前（合法参数走原路，解析输出与改前逐字一致），任意值
// 兜底在后（非法参数原样透传进 handler）；handler 入口先用严格 schema 复检，失败即经
// audited() 同一通道落一条 rejected 再原样抛出。detail 纪律与既有日志一致：只记字段
// 路径、错误原文与问题计数，绝不记提交全文。
// 防重复：参数被拒时原 handler 不执行，不会再产生 handler 层记录；参数合法时复检必过、
// 不产生参数层记录——同一请求全程至多一条 rejected。
// module/action 与各 handler 内 audited() 的映射同一张表（按动作名索引）；upsert 类动作
// 在 handler 层按新建/更新分名，参数层尚分不出（参数本身可能就是错的），合并记名。
// exportLogs / clearLogs 按既有口径自身不入日志，不在此表内。
export const PARAM_LOG_META: Record<string, LogMeta> = {
  createCreativePathShell: {module:"project",action:"创建待启动项目"},
  getCreativePathGroup: {module:"project",action:"查看推理板快照"},
  getCreativePathWorkOrder: {module:"project",action:"读取推理板开工单"},
  recordCreativePathOutput: {module:"project",action:"登记推理板产物"},
  getCreativePathBrief: {module:"project",action:"读取创作指引"},
  startCreativePathProject: {module:"project",action:"按创作指引启动项目"},
  operateCreativeDraft: {module:"project",action:"AI 操作创作草稿"},
  applyDesignSpace:{module:"design",action:"连续设计修订"},
  getStoryStage: {module:"剧情影棚",action:"读取场景"},
  saveStoryStage: {module:"剧情影棚",action:"保存场景"},
  buildStoryStageEnvironment: {module:"剧情影棚",action:"搭建布景"},
  patchStoryStage: {module:"剧情影棚",action:"定向修改场景"},
  getDeliveryBoard:{module:"project",action:"读取交付与验收"},
  listSketches:{module:"design",action:"列出画布草图"},
  prepareCreativeTrial:{module:"project",action:"准备同题试演"},
  getDesignPaperRevision: { module: "design", action: "读取设计稿原版本" },
  seedPresets: { module: "system", action: "写入预置数据" },
  listProjects: { module: "project", action: "查询项目列表" },
  saveProjectImagination: { module:"project", action:"项目想象池" },
  createProject: { module: "project", action: "新建项目" },
  updateProject: { module: "project", action: "更新项目" },
  getProjectTextReview: { module: "annotation", action: "查询文字批注" },
  importScriptTransition: { module: "annotation", action: "导入转场资源" },
  setScriptTransitionFavorite: { module: "annotation", action: "设置转场收藏" },
  changeScriptTransition: { module: "annotation", action: "调整段落转场" },
  createTextReviewNote: { module: "annotation", action: "新建文字批注" },
  updateTextReviewNote: { module: "annotation", action: "更新文字批注" },
  listGuides: { module: "guide", action: "查询指南" },
  recommendGuides: { module: "guide", action: "推荐参考指南" },
  listDesignSystems: { module: "system", action: "查询设计系统" },
  setProjectDesignSystem: { module: "project", action: "设置设计系统" },
  deleteProject: { module: "project", action: "删除项目" },
  getCollaborationBoard: {module:"project",action:"读取协作计划"},
  listCreativeTrials:{module:"project",action:"读取创作对照"},
  recordCreativeTrial:{module:"project",action:"登记创作对照"},
  removeCreativeTrial:{module:"project",action:"撤销创作对照"},
  getCollaborationContext: {module:"project",action:"读取节点交接"},
  changeCollaborationBoard: {module:"project",action:"编辑协作计划"},
  getProjectImagination: { module: "project", action: "读取项目想象池" },
  getProject: { module: "project", action: "读取项目详情" },
  saveVersion: { module: "version", action: "保存新版本" },
  restoreVersion: { module: "version", action: "恢复历史版本" },
  setSceneDirectorReference: { module: "scene", action: "保存分镜导演数据" },
  listScenes: { module: "scene", action: "查询场景" },
  listSceneResourcePlans: { module: "scene", action: "查询场景资源选用" },
  updateSceneResourcePlan: { module: "scene", action: "更新场景资源选用" },
  publishReviewVideoEdit: { module: "run", action: "另存审片剪辑" },
  listSceneTransitions: { module: "scene", action: "查询场景转场" },
  changeSceneTransition: { module: "scene", action: "调整场景转场" },
  setProjectFormats: { module: "project", action: "设置格式列表" },
  setProjectFps: { module: "project", action: "设置帧率" },
  syncProjectStoryboard: { module: "scene", action: "同步项目分镜" },
  importRunStoryboard: { module: "scene", action: "导入分镜表" },
  upsertScene: { module: "scene", action: "新建/更新场景" },
  attachSceneGuide: { module: "guide", action: "挂载场景指南" },
  detachSceneGuide: { module: "guide", action: "取消挂载场景指南" },
  deleteScene: { module: "scene", action: "删除场景" },
  listColorSchemes: { module: "colorscheme", action: "查询配色方案" },
  importColorScheme: { module: "colorscheme", action: "导入配色方案" },
  createColorScheme: { module: "colorscheme", action: "导入配色方案" },
  selectColorScheme: { module: "colorscheme", action: "选取项目色板" },
  selectPalettePreset: { module: "colorscheme", action: "选取预置色板" },
  deleteColorScheme: { module: "colorscheme", action: "删除配色方案" },
  buildTaskPack: { module: "taskpack", action: "生成任务包" },
  createRun: { module: "run", action: "生成执行单" },
  listRuns: { module: "run", action: "查询执行单" },
  planRunSteps: { module: "run", action: "拆分执行小目标" },
  reviewRunShotJudgment: { module: "run", action: "镜头判断查漏" },
  recordRunTechnicalProbe: { module: "run", action: "登记镜头技术试拍" },
  updateRunStep: { module: "run", action: "推进执行小目标" },
  recordRunDecision: { module: "run", action: "记录创作决定" },
  recordBatchChecks: { module: "run", action: "登记批次检查" },
  acceptRunBatch: { module: "run", action: "用户验收批次" },
  handoffRun: { module: "run", action: "移交执行单" },
  claimRun: { module: "run", action: "领取执行单" },
  startRun: { module: "run", action: "开始执行" },
  completeRun: { module: "run", action: "完成执行单" },
  failRun: { module: "run", action: "标记执行单失败" },
  deleteRun: { module: "run", action: "删除执行单" },
  addRunBatch: { module: "run", action: "追加交付批次" },
  listAnnotations: { module: "annotation", action: "查询批注" },
  getReviewInbox: { module: "annotation", action: "增量读取批注" },
  listHumanTasks: { module: "run", action: "查询人工待办" },
  createAnnotation: { module: "annotation", action: "新建批注" },
  addAnnotationComment: { module: "annotation", action: "跟进批注" },
  updateAnnotationRequirement: { module: "annotation", action: "修改批注要求" },
  setAnnotationStatus: { module: "annotation", action: "流转批注状态" },
  listReceipts: { module: "receipt", action: "查询时刻验证收据" },
  addReceipt: { module: "receipt", action: "登记时刻验证收据" },
  deleteReceipt: { module: "receipt", action: "删除时刻验证收据" },
  listProjectAddresses: { module: "scene", action: "查询项目地址" },
  listCapabilities: { module: "capability", action: "查询能力" },
  inspectResourceKeywords: {module:"capability",action:"检测资源词表"},
  getProjectDiffusion:{module:"project",action:"读取需求扩散"},
  updateProjectDiffusion:{module:"project",action:"保存需求扩散"},
  recordChainExpansion:{module:"run",action:"登记功能链拓展"},
  getChainReport:{module:"run",action:"读取功能链仪表"},
  matchCapabilityNeeds: { module: "capability", action: "匹配能力需求" },
  findCapabilityPaths: { module: "capability", action: "反向能力寻路" },
  getRunStepCapabilities: { module: "capability", action: "查询小目标能力" },
  recordRunStepCapability: { module: "run", action: "登记小目标能力" },
  getCapabilityUsage: { module: "capability", action: "查询能力使用统计" },
  upsertCapability: { module: "capability", action: "登记/更新能力" },
  deleteCapability: { module: "capability", action: "删除能力" },
  listReviews: { module: "review", action: "查询评价" },
  createReview: { module: "review", action: "新增评价" },
  deleteReview: { module: "review", action: "删除评价" },
  resolveMoment: { module: "review", action: "解析时刻地址" },
  listComparisons: { module: "comparison", action: "查询对比" },
  getComparison: { module: "comparison", action: "读取对比详情" },
  createComparison: { module: "comparison", action: "新建对比" },
  addComparisonScene: { module: "comparison", action: "对比加入场景" },
  removeComparisonScene: { module: "comparison", action: "对比移除场景" },
  deleteComparison: { module: "comparison", action: "删除对比" },
  listLessons: { module: "lesson", action: "查询经验" },
  searchLessons: { module: "lesson", action: "检索经验资源" },
  getLesson: { module: "lesson", action: "读取经验详情" },
  upsertLesson: { module: "lesson", action: "新增/更新经验" },
  setLessonStatus: { module: "lesson", action: "流转经验状态" },
  deleteLesson: { module: "lesson", action: "删除经验" },
  exportAll: { module: "data", action: "导出全量备份" },
  importAll: { module: "data", action: "导入全量备份" },
  listLogs: { module: "log", action: "查询日志" },
  setLogCap: { module: "log", action: "设置日志上限" },
  getIndex: { module: "system", action: "查询总览索引" },
  getPreferences: { module: "system", action: "读取设置" },
  updatePreferences: { module: "system", action: "修改设置" },
  resetPreferences: { module: "system", action: "恢复默认设置" },
  listReviewCases: { module: "reviewcase", action: "查询审查案件" },
  getReviewCase: { module: "reviewcase", action: "读取审查案件" },
  openReviewCase: { module: "reviewcase", action: "立案" },
  recordReviewFinding: { module: "reviewcase", action: "记录案件发现" },
  resolveReviewCase: { module: "reviewcase", action: "案件结案" },
  listDesignUnits: { module: "system", action: "查询设计单元" },
  getDesignUnit: { module: "system", action: "读取设计单元" },
  listIntentContracts: { module: "intent", action: "查询意图契约" },
  getIntentContract: { module: "intent", action: "读取意图契约" },
  draftIntentContract: { module: "intent", action: "起草意图契约" },
  confirmIntentContract: { module: "intent", action: "确认意图契约" },
  adjustIntentContract: { module: "intent", action: "调整意图契约" },
  listChangeRequests: { module: "change", action: "查询受控修改" },
  planChange: { module: "change", action: "登记受控修改" },
  recordChangeResult: { module: "change", action: "回报受控修改结果" },
  resolveChangeRequest: { module: "change", action: "处理受控修改" },
  proposeUnitRevision: { module: "reviewcase", action: "提出修订提案" },
  setAnnotationTags: { module: "annotation", action: "设置批注标签" },
  listAnnotationTags: { module: "annotation", action: "查询批注标签" },
  saveDesignResource: { module: "library", action: "保存设计资料" },
  manageDesignResources: { module: "library", action: "批量管理设计资料" },
  deleteDesignResource: { module: "library", action: "删除设计资料" },
  getLibraryFavorites: { module: "library", action: "查询资料与技能收藏" },
  setLibraryFavorite: { module: "library", action: "设置资料与技能收藏" },
  getDesignResourceUsage: { module: "library", action: "查询资料引用统计" },
  listResourcePacks: { module: "library", action: "查询资源包状态" },
  getPackDistribution: { module: "library", action: "查询资源包下载源" },
  updatePackDistribution: { module: "library", action: "修改资源包下载源" },
  ensurePack: { module: "library", action: "下载资源包" },
  importPack: { module: "library", action: "导入本地资源包" },
  cleanupResourcePacks: { module: "library", action: "清理资源包缓存" },
  getRunMode: { module: "runmode", action: "查询执行模式" },
  recordRunCheckpoint: { module: "runmode", action: "记录检查点" },
  switchRunMode: { module: "runmode", action: "切换执行模式" },
  getDesignSystem: { module: "designsystem", action: "查询设计系统" },
  createDesignSystem: { module: "designsystem", action: "新建设计系统" },
  forkDesignSystem: { module: "designsystem", action: "派生设计系统" },
  updateDesignSystem: { module: "designsystem", action: "修改设计系统" },
  deleteDesignSystem: { module: "designsystem", action: "删除设计系统" },
  intakeUnit: { module: "designsystem", action: "吸纳单元" },
  saveSketchAsStyle: {module:"designsystem",action:"将稿纸保存为候选风格"},
  auditReverseStyle: {module:"designsystem",action:"逆向审计环量差"},
  updateUnit: { module: "designsystem", action: "修改单元" },
  removeUnit: { module: "designsystem", action: "删除单元" },
  getScriptRelationGraph: { module: "design", action: "读取编导图谱" },
  runShotTrials: { module: "run", action: "启动镜头试演" },
  listShotTrials: { module: "run", action: "找回镜头试演" },
  getShotTrial: { module: "run", action: "查询镜头试演" },
  cancelShotTrial: { module: "run", action: "取消镜头试演" },
  adoptShotTrial: { module: "run", action: "采用镜头试演" },
  restoreShotRevision: { module: "run", action: "恢复镜头修订" },
  listShotRevisions: { module: "run", action: "查看镜头修订" },
  planShotChange: { module: "run", action: "预检镜头试改" },
  listShotControls: { module: "run", action: "读取镜头参数" },
  getRunFocus: { module: "run", action: "读取镜头交接" },
  exportVerifiedSkill: { module: "designsystem", action: "导出已验证 Skill" },
  promoteReusableUnit: { module: "intake", action: "升格长期复用" },
  setUnitStatus: { module: "designsystem", action: "变更单元状态" },
  listUnitVersions: { module: "designsystem", action: "查询单元版本" },
  rollbackUnit: { module: "designsystem", action: "回退单元版本" },
  getProjectDesignStack: { module: "project", action: "查询设计系统栈" },
  previewDesignStack: { module: "project", action: "预览设计系统栈" },
  setProjectDesignStack: { module: "project", action: "设置设计系统栈" },
  checkRunDesignStack: { module: "run", action: "核对冻结的设计系统栈" },
  compareChange: { module: "change", action: "对照受控修改" },
  revertChange: { module: "change", action: "回退受控修改" },
  getRunExecutionPlan: { module: "runmode", action: "查询执行计划" },
  runSelfCheck: { module: "runmode", action: "实测自检条目" },
  reviewRenderRelationAttempt: { module: "runmode", action: "复测镜头渲染关系" },
  recordRunAttempt: { module: "runmode", action: "记录执行尝试" },
  recordStandardOverride: { module: "runmode", action: "推翻判断标准" },
  checkProjectContinuity: { module: "scene", action: "检查规划连贯与节奏" },
  listFilmTypes: { module: "project", action: "查询项目类型" },
  setProjectFilmType: { module: "project", action: "设置项目类型" },
  recommendForProject: { module: "project", action: "按类型推荐" },
  scaffoldScenesFromStructure: { module: "scene", action: "按结构生成场景" },
  getCreativeBrief: { module: "project", action: "读取创作简报" },
  proposeCapability: { module: "intake", action: "提出能力沉淀建议" },
  listCapabilityProposals: { module: "intake", action: "查询能力沉淀建议" },
  resolveCapabilityProposal: { module: "intake", action: "处理能力沉淀建议" },
  listDesignSystemCatalog: { module: "designsystem", action: "查询设计系统目录" },
  getUnitManifest: { module: "designsystem", action: "读取单元清单" },
  getDesignUnitUsage: { module: "designsystem", action: "查询单元采用统计" },
  recordLciEvents: { module: "run", action: "登记工具调用事件" },
  getLciDiagnostics: { module: "run", action: "读取工具调用诊断" },
  getMusicAnalysis: { module: "music", action: "读取音乐分析" },
  getDesignScriptComparison: { module: "design", action: "对照设计文案" },
  getDesignSpace: { module: "design", action: "读取设计空间" },
  listDesignSources: { module: "design", action: "列出设计引用来源" },
  listDesignRevisions: { module: "design", action: "列出设计修订" },
  getDesignCandidateContext: { module: "design", action: "读取设计候选上下文" },
  getDesignContracts: { module: "design", action: "导出设计契约" },
  listCollections: { module: "collection", action: "检索收藏" },
  getCollection: { module: "collection", action: "读取收藏" },
  getCollectionMotion: { module: "collection", action: "读取收藏动作拆解" },
  probeCollectionMotion: { module: "collection", action: "探测收藏视频" },
  analyzeCollectionMotion: { module: "collection", action: "拆解收藏动作" },
  collectReviewMedia: { module: "collection", action: "收录审片媒体" },
  collectSketchShapes: { module: "collection", action: "收录草图元素" },
  updateCollection: { module: "collection", action: "更新收藏" },
  removeCollection: { module: "collection", action: "移除收藏" },
  getProjectVersion: { module: "version", action: "读取文案版本" },
  queueSketchRender: { module: "design", action: "排队草图渲染" },
  getSketchRenderRequest: { module: "design", action: "读取草图渲染请求" },
  listSketchRenders: { module: "design", action: "列出草图渲染" },
  getRunBrief: { module: "run", action: "读取执行单简报" },
  activateRunPool: { module: "run", action: "激活设计双池" },
  recordRunPoolResult: { module: "run", action: "记录设计双池结果" },
  getExternalVideoSettings: { module: "settings", action: "读取外部视频模型设置" },
  updateExternalVideoSettings: { module: "settings", action: "更新外部视频模型设置" },
  probeExternalVideoProvider: { module: "settings", action: "探测外部视频模型连通性" },
  submitExternalVideoJob: { module: "media-provider", action: "提交外部视频生成任务" },
  getExternalVideoJob: { module: "media-provider", action: "读取外部视频生成任务" },
  listExternalVideoJobs: { module: "media-provider", action: "列出外部视频生成任务" },
  cancelExternalVideoJob: { module: "media-provider", action: "取消外部视频生成任务" },
  getExternalAudioSettings: { module: "settings", action: "读取外部配音设置" },
  updateExternalAudioSettings: { module: "settings", action: "更新外部配音设置" },
  probeExternalAudioProvider: { module: "settings", action: "探测外部配音连通性" },
  generateExternalAudio: { module: "media-provider", action: "生成外部配音" },
  getExternalImageSettings: { module: "settings", action: "读取外部图片生成设置" },
  updateExternalImageSettings: { module: "settings", action: "更新外部图片生成设置" },
  probeExternalImageProvider: { module: "settings", action: "探测外部图片生成连通性" },
  generateExternalImage: { module: "media-provider", action: "生成外部图片" },
  getSemanticCatalog: { module: "system", action: "读取语义库" },
  listSemanticCategories: { module: "system", action: "列出语义类别" },
  saveSemanticCategory: { module: "system", action: "保存语义类别" },
  saveWritingSkill: { module: "system", action: "保存写稿技能" },
  setProjectSemanticCategory: { module: "project", action: "选择语义类别" },
  getProjectSemanticContext: { module: "project", action: "读取项目语义上下文" },
  composeGraphicLayout: { module: "design", action: "平面构成排版" },
  getRunRevisionPlan: { module: "run", action: "读取返工计划" },
  getProductSpec: { module: "产品规格", action: "读取规格" },
  saveProductSpec: { module: "产品规格", action: "保存规格" },
  compileProductSpec: { module: "产品规格", action: "编译工程图" },
};

// zod issue 路径 → 点分/下标文本（["shots",0,"ref"] → shots[0].ref）
export function formatIssuePath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${seg}]`;
    else out += out ? `.${String(seg)}` : String(seg);
  }
  return out || "（根）";
}

// Translate stock Zod issues, preserving specific author-written Chinese or
// business error messages. Never echo the value itself into the operation log.
const typeLabels:Record<string,string>={string:"字符串",number:"数字",int:"整数",boolean:"布尔值",object:"对象",array:"数组",undefined:"未填写",null:"null",bigint:"大整数"};
function friendlyIssue(issue:z.core.$ZodIssue):string{
  const original=issue.message;
  if(/[\p{Script=Han}]/u.test(original)||issue.code==="custom")return original;
  const standard=/^(?:Invalid input|Invalid option|Invalid value|Invalid string|Invalid key|Invalid element|Too small|Too big|Unrecognized key|Number must|Invalid number|Invalid format)/i;
  if(!standard.test(original))return original;
  switch(issue.code){
    case "invalid_type":{
      const received=/received (\w+)/.exec(original)?.[1]??"";
      return "期望"+(typeLabels[issue.expected]??issue.expected)+"，收到"+(typeLabels[received]??(received||"其他类型"))+"；请按此字段的类型填写";
    }
    case "too_small":return "期望"+(issue.origin==="string"?"字符数":issue.origin==="array"?"项数":"数值")+(issue.inclusive?"不少于 ":"大于 ")+String(issue.minimum)+"；请补足";
    case "too_big":return "期望"+(issue.origin==="string"?"字符数":issue.origin==="array"?"项数":"数值")+(issue.inclusive?"不超过 ":"小于 ")+String(issue.maximum)+"；请缩减";
    case "invalid_value":return "期望以下允许值之一："+issue.values.slice(0,8).map(v=>String(v)).join("、")+(issue.values.length>8?" 等（完整见动作参数定义）":"");
    case "unrecognized_keys":return "不支持字段 "+issue.keys.join("、")+"；请使用动作参数定义中的名称";
    case "invalid_union":return "参数不符合任一允许结构；请按动作参数定义填写";
    case "invalid_format":return "格式不符合 "+issue.format+"；请按动作参数定义填写";
    default:return "参数值不符合动作参数定义；请核对此字段";
  }
}

export function readableParameterIssues(issues:readonly z.core.$ZodIssue[]){
 return issues.slice(0,12).map(i=>formatIssuePath(i.path)+"："+friendlyIssue(i)).join("；")+(issues.length>12?"；其余 "+(issues.length-12)+" 项省略":"");
}
// 给一个动作包上参数层拒绝日志：request 换成「严格 schema ∪ 任意值兜底」，
// handler 入口复检——不过则经 audited() 落一条 rejected（detail = 字段路径 + 错误
// 原文 + 问题计数）后原样抛出，过则把严格解析结果交回原 handler。
export function withParamRejectLog<Req extends z.ZodType, Res extends z.ZodType>(
  name: string,
  def: ActionDefinition<Req, Res>,
): ActionDefinition<Req, Res> {
  const meta = PARAM_LOG_META[name];
  if (!meta) return def;
  const strict = def.request;
  const request = z.union([strict, z.unknown()]) as unknown as Req;
  return {
    ...def,
    request,
    handler: async (ctx, args) => {
      const reparsed = strict.safeParse(args);
      if (!reparsed.success) {
        const issues = reparsed.error.issues;
        const detail =
          `参数校验拒绝（共 ${issues.length} 个字段问题）：` +
          readableParameterIssues(issues);
        return audited(ctx, { ...meta }, async (): Promise<never> => {
          const raw=args as {operation?:{kind?:string};target?:string;intent?:string;edit?:{kind?:string}}|null;
          if((name==="applyDesignSpace"&&["sketch","sketch_draw"].includes(raw?.operation?.kind??""))||(name==="operateCreativeDraft"&&raw?.target==="canvas"&&raw?.intent==="apply")){
            throw new CanvasWriteError({code:"canvas_invalid_parameters",message_zh:detail,field:issues.slice(0,12).map(i=>formatIssuePath(i.path)),rejected:canvasSubmittedIds(args).length?canvasSubmittedIds(args):["本次画布提交"],fix_hint:"未写入任何元素；使用动作子 schema 核对字段、关键帧 ID 与目标后重试。"});
          }
          throw new Error(detail);
        });
      }
      return def.handler(ctx, reparsed.data);
    },
  };
}
