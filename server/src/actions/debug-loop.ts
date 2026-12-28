import {compactCreativeReference} from "../../../shared/creative-reference-brief.mjs";
import {deliverySummary,frozenDelivery} from "../../../shared/production-handoff";
import { frozenPath, pathSummarySchema } from "../../../shared/creative-path-work-order";
import { creativeIntent, creativeRequirements } from "../../../shared/project-imagination";
import { frozenTells } from "./lib/continuity";
import { masterReview, hasMasterReview } from "../../../shared/master-review.mjs";
import { masterReviewSchema } from "../../../shared/master-review-schema";
// 双模式第二、三阶段（docs/reviews/双模式创作执行机制_V0.2_原稿.md §4、§5、§10）：
// - 调试闭环：受控修改的前后对照（只改了指定属性吗？保留的参数被动过吗？）与回退；
// - 极速闭环：按执行策略给出可用与被拦下的单元、不可省略的底线检查、增量范围；记录尝试，连续失败时升级。
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { standardBodySchema } from "../../../shared/design-unit";
import { attemptState, runModeLabels, runModeSchema, runPolicySchema, standardOverrideSchema } from "../../../shared/run-mode";
import { audited, BusinessError } from "./lib/audit";
import { compareSnapshot, readChangeSnapshot, restoreSnapshot } from "./lib/change-snapshot";
import { findDesignUnit, loadDesignUnits } from "./lib/design-unit-lookup";
import { stableStringify } from "./lib/hash";
import { directionSchema } from "./lib/visual-intent";
import { asRecord } from "./lib/parse";
import { getRunRow, parseRunBatches, runPurpose } from "./lib/run";
import { buildPackObject } from "./lib/task-pack";
import { processingOrder } from "../../../shared/processing-priority";
import { parseRunSteps } from "../../../shared/execution";
import { assertFresh, nextTimestamp, readChange, readIntent, writeChange } from "./intent";
import { loadRecord, saveRecord } from "./run-mode";
import { describeSelfChecks, evaluateSelfChecks, visualInput } from "./lib/self-check";

const positive = z.number().int().positive();
const unique = <T,>(items: T[]) => [...new Set(items)];
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const fileSchema = z.object({
  path: z.string(), status: z.enum(["unchanged", "modified", "created", "deleted"]),
  before_sha256: z.string().nullable(), after_sha256: z.string().nullable(),
  added_lines: z.number().int(), removed_lines: z.number().int(), diff: z.string(), restorable: z.boolean(),
});

export const debugLoopActions = {
  compareChange: defineAction({
    readOnly: true,
    description: "调试闭环：把受控修改登记时保存的修改前快照与允许修改的文件现状逐个对照，给出每个文件的状态（未变 / 修改 / 新建 / 删除）、增删行数和差异。绑定了意图契约时，列出差异里出现的、本次不该改的可调参数（other_controls_touched），用来检查是否只改了指定属性；已回报结果时，列出实际改了却没回报的文件和回报了却没改的文件。只读。",
    request: z.object({ id: positive }),
    response: z.object({
      change_id: positive, snapshot_at: z.string(), files: z.array(fileSchema),
      change_keys_touched: z.array(z.string()),
      other_controls_touched: z.array(z.object({ key: z.string(), file: z.string(), lines: z.array(z.string()) })),
      unreported_files: z.array(z.string()), claimed_unchanged: z.array(z.string()),
      reverted: z.object({ at: z.string(), note: z.string() }).nullable(),
    }),
    async handler(ctx, args) {
      const record = await readChange(ctx, args.id);
      const manifest = readChangeSnapshot(ctx, record);
      const files = compareSnapshot(ctx, manifest);
      const changeKeys = Object.keys(record.change);
      let controls: string[] = [];
      if (record.intent_id) {
        try {
          const intent = await readIntent(ctx, record.intent_id);
          controls = unique([...intent.index.controls, ...intent.adjustable.map(item => item.key)]);
        } catch { controls = []; }
      }
      const others = controls.filter(key => !changeKeys.includes(key));
      const touched = changeKeys.filter(key => files.some(file => file.changed_lines.some(line => line.includes(key))));
      const otherTouched = files.flatMap(file => others.flatMap(key => {
        const hit = file.changed_lines.filter(line => line.includes(key)).slice(0, 10);
        return hit.length ? [{ key, file: file.path, lines: hit.map(line => line.slice(0, 300)) }] : [];
      }));
      const changed = files.filter(file => file.status !== "unchanged").map(file => file.path);
      const reported = record.result?.files_changed ?? null;
      return {
        change_id: record.id, snapshot_at: manifest.taken_at,
        files: files.map(file => ({ path: file.path, status: file.status, before_sha256: file.before_sha256, after_sha256: file.after_sha256,
          added_lines: file.added_lines, removed_lines: file.removed_lines, diff: file.diff, restorable: file.restorable })),
        change_keys_touched: touched, other_controls_touched: otherTouched,
        unreported_files: reported ? changed.filter(path => !reported.includes(path)) : [],
        claimed_unchanged: reported ? reported.filter(path => manifest.files.some(file => file.path === path) && !changed.includes(path)) : [],
        reverted: manifest.reverted ? { at: manifest.reverted.at, note: manifest.reverted.note } : null,
      };
    },
  }),

  revertChange: defineAction({
    description: "调试闭环：把受控修改允许修改的文件恢复到登记修改时的快照（修改前不存在的文件删除）。只用于尚未回报（planned，回退后为已取消）、待确认（needs_approval，回退后为失败）或已失败（failed）的修改；已通过的修改不能回退，需要撤销请另登记一次受控修改。每个修改只能回退一次；修改前过大只记了哈希的文件不能回退。只在用户明确同意后调用。",
    request: z.object({ id: positive, expected_updated_at: z.iso.datetime(), note: z.string().trim().min(1).max(1000) }),
    response: z.object({ status: z.string(), restored: z.array(z.string()), deleted: z.array(z.string()), overwritten: z.array(z.string()), updated_at: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "change", action: "回退受控修改", targetType: "change", targetId: args.id }, async () => {
        const record = await readChange(ctx, args.id);
        assertFresh(record.updated_at, args.expected_updated_at, `受控修改 #${record.id} `);
        if (!["planned", "needs_approval", "failed"].includes(record.status)) {
          throw new BusinessError(`受控修改 #${record.id} 当前为 ${record.status}，${record.status === "verified" ? "已通过的修改不能回退，需要撤销请另登记一次受控修改" : "不能回退"}`);
        }
        const manifest = readChangeSnapshot(ctx, record);
        if (manifest.reverted) throw new BusinessError(`受控修改 #${record.id} 已在 ${manifest.reverted.at} 回退过`);
        const at = nextTimestamp(record.updated_at);
        const result = restoreSnapshot(ctx, manifest, args.note, at);
        const status = record.status === "planned" ? "cancelled" as const : "failed" as const;
        await writeChange(ctx, { ...record, status, approval_reasons: [...record.approval_reasons, `已回退：${args.note}`].slice(-60), updated_at: at });
        ctx.invalidateQueries();
        return { status, ...result, updated_at: at };
      }, result => ({ detail: `→ ${result.status} · 恢复 ${result.restored.length} 个、删除 ${result.deleted.length} 个文件` }));
    },
  }),

  getRunExecutionPlan: defineAction({
    readOnly: true,
    description: "按执行单当前的执行模式与策略给出执行计划：任务包冻结的设计系统栈里命中的单元哪些可用、哪些被拦下（工作模式默认只用已验证单元，优先生产就绪；已废弃的一律不用；预训练可用未验证单元并标注风险），其中正被审查池复核的单元；两种模式都不能省略的底线标准（来自冻结栈里各层的 baseline 判断标准）；任务包里的检查数；与当前规划相比改动过的场景（增量范围）；各小目标的连续失败次数、剩余自动重试次数和是否该升级。只读。",
    request: z.object({ run_id: positive }),
    response: z.object({
      mode: runModeSchema, policy: runPolicySchema,
      master_review: masterReviewSchema.optional(),
      creative_intent:creativeIntent.optional(),
      delivery:deliverySummary.optional(),
      creative_path_snapshot:pathSummarySchema.optional(),
      creative_requirements:creativeRequirements.optional(),
      visual_direction: directionSchema.optional(),
      units: z.object({
        usable: z.array(z.object({ id: z.string(), system_id: z.string(), version: z.string(), status: z.string(), production_ready: z.boolean(), note: z.string() })),
        blocked: z.array(z.object({ id: z.string(), system_id: z.string(), version: z.string(), status: z.string(), reason: z.string() })),
      }),
      review_pending: z.array(z.object({ unit_id: z.string(), system_id: z.string(), case_ids: z.array(positive) })),
      baseline_checks: z.array(z.object({ unit_id: z.string(), title: z.string(), question: z.string(), baseline_type: z.string(), override_policy: z.string() })),
      // 惯性标准（可推翻但要留记录）与收尾检查（只提示），以及本执行单已有的推翻记录
      reflex_checks: z.array(z.object({ unit_id: z.string(), title: z.string(), question: z.string(), overridden: z.boolean() })),
      finish_checks: z.array(z.object({ unit_id: z.string(), title: z.string(), question: z.string() })),
      overrides: z.array(standardOverrideSchema),
      run_checks: z.number().int().nonnegative(),
      changed_scenes: z.array(z.object({ id: z.string(), kind: z.enum(["added", "changed", "removed"]) })),
      steps: z.array(z.object({ step_key: z.string(), title: z.string(), status: z.string(), consecutive_failures: z.number().int(), retries_left: z.number().int(), escalate: z.boolean() })),
      notes: z.array(z.string()),
      self_check: z.unknown().optional(),
    }),
    async handler(ctx, args) {
      const run = await getRunRow(ctx, args.run_id);
      const { record } = await loadRecord(ctx, run);
      const notes = [
        `全局处理优先级：${processingOrder.map(item => item.label).join(" → ")}。`,
        processingOrder[5].instruction,
      ];
      let pack: Record<string, unknown> | null = null;
      try { pack = asRecord(JSON.parse(run.taskPackJson)); } catch { pack = null; }
      const stack = asRecord(pack?.["designStack"]);
      const verifiedOnly = record.policy.reuse === "verified_only";
      const usable: { id: string; system_id: string; version: string; status: string; production_ready: boolean; note: string }[] = [];
      const blocked: { id: string; system_id: string; version: string; status: string; reason: string }[] = [];
      for (const raw of list(stack?.["selected_units"])) {
        const item = asRecord(raw);
        if (!item || typeof item["id"] !== "string") continue;
        const base = { id: item["id"], system_id: String(item["system_id"] ?? ""), version: String(item["version"] ?? ""), status: String(item["status"] ?? "") };
        const ready = item["production_ready"] === true;
        if (base.status === "deprecated") blocked.push({ ...base, reason: "已废弃" });
        else if (base.status !== "verified" && verifiedOnly) blocked.push({ ...base, reason: `未验证，当前策略不引用；可切换到${runModeLabels.debug}或先验收升级` });
        else usable.push({ ...base, production_ready: ready, note: base.status === "verified" ? (ready ? "生产就绪" : "已验证") : "未验证，使用时标注风险" });
      }
      usable.sort((a, b) => Number(b.production_ready) - Number(a.production_ready));
      if (!stack) notes.push("任务包没有冻结设计系统栈（项目未启用栈），单元按任务包其余段落使用");
      if (blocked.length && verifiedOnly) notes.push(`有 ${blocked.length} 个命中的单元未验证或已废弃，本模式不引用`);

      const reviewPending = list(stack?.["review_pending"]).flatMap(raw => {
        const item = asRecord(raw);
        return item && typeof item["unit_id"] === "string" && Array.isArray(item["case_ids"])
          ? [{ unit_id: item["unit_id"], system_id: String(item["system_id"] ?? ""), case_ids: list(item["case_ids"]).filter((id): id is number => typeof id === "number" && id > 0) }] : [];
      });

      const layers = list(stack?.["layers"]).flatMap(raw => {
        const id = asRecord(raw)?.["system_id"];
        return typeof id === "string" ? [id] : [];
      });
      const systems = new Set(layers.length ? layers : ["core"]);
      const { units } = await loadDesignUnits(ctx);
      const standardsInStack = units.filter(unit => unit.kind === "standard" && unit.status !== "deprecated" && systems.has(unit.system_id))
        .flatMap(unit => { const body = standardBodySchema.safeParse(unit.body); return body.success ? [{ unit, body: body.data }] : []; })
        .sort((a, b) => a.unit.id.localeCompare(b.unit.id));
      const overriddenIds = new Set(record.overrides.map(item => item.unit_id));
      // Legacy runs keep the original full checklist. New runs only surface
      // findings from their own frozen plan, plus explicit override records.
      const intent=creativeIntent.safeParse(pack?.creative_intent).data;
      const requirements=creativeRequirements.safeParse(pack?.creative_requirements).data;
      const direction = directionSchema.safeParse(pack?.visual_direction).data;
      const findings = new Map(frozenTells(pack).map(t => [t.unit_id, t]));
      const reflex = standardsInStack.flatMap(({unit, body}) => {
        if (body.class !== "reflex") return [];
        const finding = findings.get(unit.id);
        const overridden = overriddenIds.has(unit.id);
        if (direction && !finding && !overridden) return [];
        return [{ unit_id: unit.id, title: direction && finding ? finding.title : unit.name,
          question: direction && finding ? finding.evidence : body.question, overridden }];
      });
      const finish = standardsInStack.filter(item => item.body.class === "finish").map(item => ({ unit_id: item.unit.id, title: item.unit.name, question: item.body.question }));
      const baseline = units.flatMap(unit => {
        if (unit.kind !== "standard" || unit.status === "deprecated" || !systems.has(unit.system_id)) return [];
        const body = standardBodySchema.safeParse(unit.body);
        if (!body.success || body.data.class !== "baseline") return [];
        return [{ unit_id: unit.id, title: unit.name, question: body.data.question, baseline_type: body.data.baseline_type ?? "", override_policy: body.data.override_policy }];
      }).sort((a, b) => a.unit_id.localeCompare(b.unit_id));

      const changedScenes: { id: string; kind: "added" | "changed" | "removed" }[] = [];
      if (pack && Array.isArray(pack["scenes"]) && runPurpose(run.taskPackJson) === "production") {
        try {
          const current = await buildPackObject(ctx, run.projectId);
          if (hasMasterReview(pack) && pack["voice_version_id"] === undefined) {
            const previous = asRecord(pack.project);
            const live = asRecord(current.project);
            if (pack.fps !== current.fps) notes.push("编辑帧率已变，请按新时间轴复查全部镜头、字幕与声音。");
            if (previous?.script !== live?.script) notes.push("文稿已变，请复核旁白与镜头对应关系。");
            if (previous?.goal !== live?.goal) notes.push("项目目标已变，先核对冻结意图再决定是否继续。");
            if (stableStringify(pack.stage_style) !== stableStringify(current.stage_style))
              notes.push("阶段风格已变，核对新要求与执行单保留的旧版本。");
            const timing = (scenes: unknown[]) => scenes.map(item => [asRecord(item)?.id, asRecord(item)?.dur]);
            if (stableStringify(timing(pack.scenes as unknown[])) !== stableStringify(timing(current.scenes)))
              notes.push("镜头顺序或时长已变，请复查后续切点、动作衔接与声画同步。");
          }
          const map = (scenes: unknown[]) => new Map(scenes.flatMap(raw => {
            const scene = asRecord(raw);
            return scene && typeof scene["id"] === "string" ? [[scene["id"], stableStringify(scene)] as [string, string]] : [];
          }));
          const before = map(pack["scenes"] as unknown[]);
          const after = map(current.scenes);
          for (const [id, text] of after) {
            if (!before.has(id)) changedScenes.push({ id, kind: "added" });
            else if (before.get(id) !== text) changedScenes.push({ id, kind: "changed" });
          }
          for (const id of before.keys()) if (!after.has(id)) changedScenes.push({ id, kind: "removed" });
        } catch { notes.push("当前规划读取失败，无法计算增量范围"); }
      }

      const allSteps = parseRunSteps(run.stepsJson);
      const steps = allSteps.filter(step => !allSteps.some(child => child.parent_key === step.key)).map(step => ({
        step_key: step.key, title: step.title, status: step.status, ...attemptState(record.attempts, step.key, record.policy.max_auto_retries),
      }));
      const escalated = steps.filter(step => step.escalate).map(step => step.step_key);
      if (escalated.length) notes.push(record.mode === "production"
        ? `小目标 ${escalated.join("、")} 连续失败已超过自动重试次数：保留现场，记录检查点后建议切换到${runModeLabels.debug}定位原因`
        : `小目标 ${escalated.join("、")} 失败：先用受控修改的对照定位原因，必要时回退`);
      return {
        ...(intent && {creative_intent:compactCreativeReference(intent,"context --run "+run.id+" --full")}),
        ...frozenPath(pack),...frozenDelivery(pack),
        ...(requirements && {creative_requirements:compactCreativeReference(requirements,"context --run "+run.id+" --full")}),
        ...masterReview(pack, parseRunBatches(run.batchesJson).at(-1), undefined, run.status, escalated.length > 0),
        mode: record.mode, policy: record.policy, units: { usable, blocked }, review_pending: reviewPending, baseline_checks: baseline,
        ...(direction && pack?.voice_version_id === undefined && { visual_direction: direction }),
        reflex_checks: reflex, finish_checks: finish, overrides: record.overrides,
        run_checks: list(pack?.["checks"]).length, changed_scenes: changedScenes, steps, notes,
        ...(pack?.["self_check"] ? {self_check:await describeSelfChecks(ctx,args.run_id,run.taskPackJson)} : {}),
      };
    },
  }),

  recordRunAttempt: defineAction({
    description: "记录小目标的一次执行尝试（success / fail）及说明、证据。返回该小目标从最近一次成功之后的连续失败次数、剩余自动重试次数，以及是否应当升级：工作模式连续失败超过自动重试次数时，应保留现场、记录检查点并建议用户切换到预训练；预训练默认不自动重试，失败时定位原因。不改变小目标状态。",
    request: z.object({
      run_id: positive, step_key: z.string().trim().min(1).max(64), result: z.enum(["success", "fail"]),
      note: z.string().trim().min(1).max(1000), evidence: z.string().trim().max(2000).default(""),
    }),
    response: z.object({ consecutive_failures: z.number().int(), retries_left: z.number().int(), escalate: z.boolean(), suggestion: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "runmode", action: "记录执行尝试", targetType: "run", targetId: args.run_id }, async () => {
        const run = await getRunRow(ctx, args.run_id);
        if (run.status === "done" || run.status === "failed") throw new BusinessError(`执行单已${run.status === "done" ? "完成" : "失败"}，不能再记录尝试`);
        const target = parseRunSteps(run.stepsJson).find(step => step.key === args.step_key);
        if (!target) throw new BusinessError(`执行单没有小目标「${args.step_key}」`);
        const { record, stored } = await loadRecord(ctx, run);
        if (hasMasterReview(asRecord(JSON.parse(run.taskPackJson))) && args.result === "fail" &&
            target.status === "completed")
          throw new BusinessError("已完成目标请先重新开始，再记录新的失败");
        const previous = record.updated_at;
        const at = nextTimestamp(previous);
        record.attempts = [...record.attempts, { at, step_key: args.step_key, mode: record.mode, result: args.result, note: args.note, evidence: args.evidence }].slice(-500);
        record.updated_at = at;
        await saveRecord(ctx, record, stored, previous);
        ctx.invalidateQueries(["run-mode", "runs", "logs"]);
        const state = attemptState(record.attempts, args.step_key, record.policy.max_auto_retries);
        const suggestion = args.result === "success" ? "已成功，连续失败计数清零"
          : !state.escalate ? `还可以自动重试 ${state.retries_left} 次`
          : record.mode === "production" ? `连续失败已超过自动重试次数：保留现场，记录检查点后建议用户切换到${runModeLabels.debug}定位原因，不要重新开执行单`
          : `${runModeLabels.debug}的重试次数已用完：用受控修改的对照定位原因，必要时回退后再试`;
        return { ...state, suggestion };
      }, result => ({ detail: `${args.step_key} · ${args.result}${result.escalate ? " · 需要升级" : ""}` }));
    },
  }),
} satisfies ActionsModule;

// 判断标准的推翻记录（惯性标准与 AI 痕迹审查）。单独成组，排在动作表末尾。
export const standardOverrideActions = {
  recordStandardOverride: defineAction({
    description: "在本执行单里有理由不照某条判断标准做时留下推翻记录：惯性标准（reflex，模型容易落入的默认套路）和收尾检查（finish）写明理由即可推翻；可例外的设计默认底线（override_policy explainable）同样可以；要求用户同意的标准（user-approved）只能由用户推翻（by user）；工程硬约束（override_policy none）不能推翻。记录随执行模式一起保存，执行计划里会标出已推翻的惯性标准。",
    request: z.object({
      run_id: positive, unit_id: z.string().trim().min(1).max(200), system_id: z.string().trim().min(1).max(80).optional(),
      step_key: z.string().trim().min(1).max(64).optional(), reason: z.string().trim().min(1).max(1000), by: z.enum(["user", "ai"]).default("ai"),
    }),
    response: z.object({ override: standardOverrideSchema, total: z.number().int() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "runmode", action: "推翻判断标准", targetType: "run", targetId: args.run_id }, async () => {
        const run = await getRunRow(ctx, args.run_id);
        if (run.status === "done" || run.status === "failed") throw new BusinessError(`执行单已${run.status === "done" ? "完成" : "失败"}，不能再记录推翻`);
        if (args.step_key && !parseRunSteps(run.stepsJson).some(step => step.key === args.step_key)) throw new BusinessError(`执行单没有小目标「${args.step_key}」`);
        const unit = await findDesignUnit(ctx, args.unit_id, args.system_id);
        if (unit.kind !== "standard") throw new BusinessError(`单元「${unit.id}」不是判断标准`);
        const body = standardBodySchema.safeParse(unit.body);
        if (!body.success) throw new BusinessError(`判断标准「${unit.id}」格式无效`);
        if (body.data.override_policy === "none") throw new BusinessError(`「${unit.name}」是工程硬约束，不能推翻`);
        if (body.data.override_policy === "user-approved" && args.by !== "user") throw new BusinessError(`「${unit.name}」需要用户同意才能推翻`);
        const { record, stored } = await loadRecord(ctx, run);
        const previous = record.updated_at;
        const at = nextTimestamp(previous);
        const override = { at, unit_id: unit.id, system_id: unit.system_id, class: body.data.class, step_key: args.step_key ?? null, reason: args.reason, by: args.by };
        record.overrides = [...record.overrides, override].slice(-200);
        record.updated_at = at;
        await saveRecord(ctx, record, stored, previous);
        ctx.invalidateQueries(["run-mode", "runs", "logs"]);
        return { override, total: record.overrides.length };
      }, result => ({ detail: `${result.override.unit_id}（${result.override.class}）· ${args.reason.slice(0, 80)}` }));
    },
  }),
} satisfies ActionsModule;

export const selfCheckActions = {
  runSelfCheck: defineAction({
    description: "对已冻结 news-v1 的活跃调试单, 实测当前MP4、编码前WAV和渲染遮罩观测；返回逐项结果、证据地址、针对失败项的修正范围和限轮状态。不是人工验收。成片修改后必须复测。",
    request: z.object({run_id:positive, video_ref:z.string().min(1).max(500), wav_ref:z.string().min(1).max(500).optional(), visual:visualInput.optional()}),
    response: z.object({status:z.enum(["awaiting","passed","revise","limit"]),round:z.number().int().positive(),
      ref:z.string(),video_sha256:z.string(),inputs:z.string(),evidence:z.string(),at:z.string(),
      findings:z.array(z.object({id:z.string(),result:z.enum(["pass","fail","missing"]),expected:z.unknown(),actual:z.unknown()})),
      next:z.array(z.string()).optional()}),
    async handler(ctx,args) {
      const run=await getRunRow(ctx,args.run_id);
      const {record}=await loadRecord(ctx,run);
      if(record.mode!=="debug"||(run.status!=="running"&&run.status!=="claimed"))
        throw Error("当前执行单不是活跃调试模式");
      const result=await evaluateSelfChecks(ctx,args.run_id,run.taskPackJson,args.video_ref,args.wav_ref,args.visual,async()=>{
        const current=await getRunRow(ctx,args.run_id);
        const state=(await loadRecord(ctx,current)).record;
        if(current.taskPackJson!==run.taskPackJson||state.mode!=="debug"||
          (current.status!=="running"&&current.status!=="claimed"))throw Error("自检期间执行单发生变化，未保存结果");
      });
      ctx.invalidateQueries(["runs","run-mode"]);
      return result;
    },
  }),

} satisfies ActionsModule;
