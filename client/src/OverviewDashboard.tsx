import {SemanticManagementPanel} from "./SemanticManagementPanel";
import {acceptanceBlocker,deliveryOutputs} from "./review/delivery-state";
import {CreativeChainPanel} from "./CreativeChainPanel";
import { Collaboration } from "./Collaboration";
import type { HumanTaskFocus } from "../../shared/human-tasks";
import { mediaFormat } from "../../shared/media";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from "react";
import { CAPABILITIES_LABEL } from "./SectionNavigation";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { motionHandoff } from "../../shared/motion-handoff";
import { RECENT_RUN_PICKER_LIMIT, goalSummary, groupStatus, runWorkflow, type RunStep, type StepStatus } from "../../shared/execution";
import { FREE_HYPOTHESIS_ID, findingLabels, poolLabels, stepPools, type RunPool } from "../../shared/design-pools";
import { mediaHref } from "./review/model";
import { runIntentLabels, type RunIntent } from "../../shared/run-mode";
import { usePreferenceMutation, usePreferences } from "./preferences";
import { DeliveryChecks } from "./review/DeliveryChecks";
import { StepCapabilities } from "./StepCapabilities";
import { compareProcessingPriority, processingOrder, type ProcessingStage } from "../../shared/processing-priority";

const statusLabels: Record<StepStatus, string> = {
  pending: "待开始", running: "正在执行", completed: "已完成", waiting: "等待确认", failed: "执行遇阻",
};
const clock = (value: string | null) => value ? new Date(value).toLocaleTimeString("zh-CN", { hour12: false }) : "—";

const poolDetailId = (runId: number, key: string, pool: RunPool["activation"]["pool"]) => `goal-pool-${runId}-${key}-${pool}`;

type ProcessingRun = ApiResponse<typeof api, "listRuns">["runs"][number];
type ProjectIndex = ApiResponse<typeof api, "getIndex">["groups"][number]["entities"][number];
type ProcessingItem = { stage: ProcessingStage; title: string; detail: string; href: string; blocking?: boolean };

function ProcessingPriority({ projects, runs }: { projects: ProjectIndex[]; runs: ProcessingRun[] }) {
  const latest = new Map<number, ProcessingRun>();
  const queue: ProcessingItem[] = [];
  for (const run of runs) {
    if (!latest.has(run.project_id) && run.purpose === "production") latest.set(run.project_id, run);
    const href = `?module=runs&run=${run.id}`;
    const active = run.status === "claimed" || run.status === "running";
    if (active && run.blocking_annotation_count > 0) {
      queue.push({ stage: "annotation", blocking: true, title: run.title, detail: `${run.blocking_annotation_count} 条批注阻断结单`, href });
    } else if (run.addressed_annotation_count > 0) {
      queue.push({ stage: "annotation", title: run.title, detail: `${run.addressed_annotation_count} 条批注回应待确认`, href });
    }
    if (active || run.status === "pending") {
      const workflow = run.workflow ?? runWorkflow(run.status, run.steps, run.blocking_annotation_count,
        run.addressed_annotation_count, run.batches.at(-1), run.failure_reason);
      queue.push({ stage: "run", title: run.title, detail: run.status === "pending" ? "待领取" : workflow.label, href });
    }
  }
  for (const project of projects) {
    const run = latest.get(Number(project.ref));
    if (!run) queue.push({ stage: "manuscript", title: project.name, detail: "核对文稿，准备视觉规划", href: `?module=projects&project=${project.ref}` });
    else if (run.drift === "drifted") queue.push({ stage: "scene", title: project.name, detail: "规划有更新，核对场景和转场", href: `?module=plan&project=${project.ref}` });
  }
  queue.sort(compareProcessingPriority);
  return <details className="dashboard-card processing-priority">
    <summary>全局处理优先级</summary>
    <ol className="processing-stages">
      {processingOrder.map(item => <li key={item.id}><strong>{item.label}</strong><span>{item.instruction}</span></li>)}
    </ol>
    <h3>当前待处理</h3>
    {queue.length ? <ol className="processing-queue">
      {queue.map(item => <li key={`${item.stage}:${item.href}`}>
        <span>{processingOrder.find(stage => stage.id === item.stage)?.label}{item.blocking ? " · 阻断" : ""}</span>
        <a href={item.href}>{item.title}</a><small>{item.detail}</small>
      </li>)}
    </ol> : <p className="settings-note">当前没有待处理项。</p>}
  </details>;
}

function PoolOverview({ runId, steps, terminal, emptyText, onOpen }: {
  runId?: number;
  steps: RunStep[];
  terminal: boolean;
  emptyText: string;
  onOpen: (key: string, kind: RunPool["activation"]["pool"]) => void;
}) {
  const recent = steps.flatMap(step => stepPools(step).map(record => ({step, record})))
    .sort((a, b) => b.record.activation.at.localeCompare(a.record.activation.at));

  return <div className="dashboard-pools" role="group" aria-label="双池状态">
    {(["imagination", "review"] as const).map(kind => {
      const match = recent.find(item => item.record.activation.pool === kind);
      const { step, record } = match ?? {};
      if (!record || !step || runId === undefined) return <div key={kind} className="dashboard-pool" data-pool={kind}>
        <strong>{poolLabels[kind]}</strong><span>{emptyText}</span>
      </div>;

      const result = record.result;
      const state = result ? "reported" : step.status === "failed" ? "failed" : step.status === "running" && !terminal ? "active" : "recalled";
      const label = result?.pool === "imagination" ? `已记录 · ${result.hypotheses.length} 个假设`
        : result?.pool === "review" ? `已记录 · ${result.findings.length} 条发现`
        : !record.activation.elements.length ? "未命中 · 待记录"
        : `${state === "active" ? "处理中 · " : state === "failed" ? "执行遇阻 · " : ""}已召回 ${record.activation.elements.length} 项`;
      return <button key={kind} type="button" className="dashboard-pool" data-state={state} data-pool={kind} onClick={() => onOpen(step.key, kind)}>
        <strong>{poolLabels[kind]}</strong><span>{label}</span><span className="dashboard-pool-arrow" aria-hidden="true">↘</span>
      </button>;
    })}
  </div>;
}

// 全局入口：新建执行单的默认用途。
// 只决定之后新建的执行单，不改已建立的执行单、历史任务包和在途状态。
function RunIntentToggle() {
  const { preferences } = usePreferences();
  const mutation = usePreferenceMutation();
  const current = preferences.default_run_intent;
  return <div>
    <div className="run-intent-toggle" role="group" aria-label="新建执行单的默认用途">
      {(["work", "pretrain"] as RunIntent[]).map(intent => (
        <button key={intent} type="button" className="app-button"
          aria-pressed={current === intent} disabled={mutation.isPending || current === intent}
          onClick={() => mutation.mutate({ default_run_intent: intent })}>
          {runIntentLabels[intent]}
        </button>
      ))}
    </div>
  </div>;
}

function DebugSemanticPanel(){ const {preferences}=usePreferences(); return preferences.default_run_intent==="pretrain"?<SemanticManagementPanel/>:null; }

function PoolDetails({ id, record }: { id: string; record: RunPool }) {
  const { activation, result } = record;
  return <details className="goal-pool" id={id}>
    <summary><strong>{poolLabels[activation.pool]}</strong> · {result ? "已记录结果" : activation.elements.length ? "已召回，等待结果" : "未命中，等待结果"} · {activation.elements.length} 项</summary>
    <p>{activation.task}{activation.scene_id ? ` · ${activation.scene_id}` : ""}</p>
    <p>{activation.pool === "review" ? activation.batch ? `审查批次 ${activation.batch.id} · ` : "基于规划，仅记录预测风险 · " : ""}
      召回内容 {activation.prompt_chars} / {activation.prompt_budget_chars} 字符</p>
    {activation.elements.length ? <ul>{activation.elements.map(element =>
      <li key={element.id}><strong>{element.title}</strong> · 命中 {element.matches.join("、")}<br />{element.question}</li>
    )}</ul> : <p>当前任务没有命中的要素。</p>}
    {result ? <p><strong>AI 结论</strong> · {result.conclusion}</p> : null}
    {result?.pool === "imagination" && result.hypotheses.length ? <ul>{result.hypotheses.map((item, index) =>
      <li key={index}><strong>{item.element_id === FREE_HYPOTHESIS_ID && "自主假设 · "}{item.proposition}</strong><br />{item.mechanism}<br />预期效果 · {item.expected_effect}<br />检验 · {item.verify}<br />取舍 · {item.tradeoff}</li>
      )}</ul> : null}
    {result?.pool === "review" && result.findings.length ? <ul>{result.findings.map((item, index) =>
      <li key={index}><strong>{findingLabels[item.category]}</strong> · {item.claim}<br />处理 · {item.action}
        {item.evidence ? <><br />证据 · {activation.batch?.outputs.find(output => output.ref === item.evidence?.ref)?.label ?? item.evidence.ref}，{item.evidence.location}，{item.evidence.observation}</> : null}
      </li>
      )}</ul> : null}
  </details>;
}

function DecisionForm({ runId, stepKey }: { runId: number; stepKey: string }) {
  const query = useQueryClient();
  const save = useMutation({
    mutationFn: (decision: { choice: string; reason: string; next: string }) => api.recordRunDecision({ run_id: runId, key: stepKey, decision: { source: "user", ...decision } }),
    onSuccess: () => query.invalidateQueries({ queryKey: ["runs"] }),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    save.mutate({ choice: String(data.get("choice")), reason: String(data.get("reason")), next: String(data.get("next")) }, { onSuccess: () => form.reset() });
  }
  return <details className="goal-decision-form"><summary>记录你的决定</summary>
    <form onSubmit={submit}>
      <label>已确认的决定<input name="choice" required maxLength={600} /></label>
      <label>理由<input name="reason" required maxLength={600} /></label>
      <label>接手时要做的事<input name="next" maxLength={600} /></label>
      <button type="submit" className="app-button is-primary" disabled={save.isPending}>保存决定</button>
      {save.isError ? <p role="alert">{String(save.error)}</p> : null}
    </form>
  </details>;
}

const useLabel = (kind: "skill" | "capability") => kind === "skill" ? "Skill" : "能力";

const contactLabels = { blocked:"等动作触地帧", ready:"触地帧已就绪", stale:"触地帧已变 · 待重做", applied:"已按触地帧对齐" } as const;

function TaskDecomposition({ steps, onSelect }: { steps: RunStep[]; onSelect: (key: string) => void }) {
  const byKey = new Map(steps.map(step => [step.key, step]));
  const decisions = steps.filter(step => step.decisions?.length);
  const handoffs = steps.flatMap(target => {
    if (!target.motion_step_key) return [];
    const source = byKey.get(target.motion_step_key);
    const link = source ? motionHandoff(target, [source, target]) : undefined;
    return source && link ? [{ source, target, link }] : [];
  });
  return <details className="goal-decomposition">
    <summary><strong>拆解依据与交接</strong><span>{decisions.length} 个节点有决定 · {handoffs.length} 条已登记交接</span></summary>
    <p>导图连线表示任务分组，不代表执行顺序。下方只显示已记录的决定和交接，不推测其他依赖。</p>
    {decisions.length ? <ul aria-label="有决定的小目标">{decisions.map(step => {
      const decision = step.decisions!.at(-1)!;
      return <li key={step.key} className="goal-decomposition-record">
        <button type="button" onClick={() => onSelect(step.key)}>{step.title} ↘</button>
        <span>{decision.source === "user" ? "用户已确认" : "AI 已记录"} · {decision.choice}</span>
        <p>理由：{decision.reason}</p>
        {decision.next ? <p>接手动作：{decision.next}</p> : null}
      </li>;
    })}</ul> : <p>还没有记录拆解决定。</p>}
    {handoffs.length ? <ul aria-label="已登记的任务交接">{handoffs.map(({ source, target, link }) => <li key={target.key} className="goal-decomposition-record">
      <div className="goal-decomposition-edge">
        <button type="button" onClick={() => onSelect(source.key)}>{source.title}</button>
        <span aria-label="交给">→</span>
        <button type="button" onClick={() => onSelect(target.key)}>{target.title}</button>
      </div>
      <p>交接内容：触地帧 · {contactLabels[link.state]}</p>
    </li>)}</ul> : null}
  </details>;
}

const branchColors = ["#2b8878", "#ba7050", "#8b77c6", "#547fae", "#819148", "#ad6184"];

function GoalMindNode({ step, steps, terminal, activeKey, onSelect, showDecomposition, branchIndex }: {
  branchIndex?: number;
  step: RunStep; steps: RunStep[]; terminal: boolean; activeKey: string | undefined; onSelect: (key: string) => void; showDecomposition: boolean;
}) {
  const children = steps.filter(child => child.parent_key === step.key);
  const status = groupStatus(step, steps);
  const historical = terminal && (status === "running" || status === "waiting");
  const uses = step.usage ?? [];
  const latestUses = uses.slice(-2);
  const contact = motionHandoff(step, steps);
  const branchStyle = branchIndex === undefined ? undefined : {
    "--branch-tone": branchColors[branchIndex] ?? `oklch(61% 0.11 ${(branchIndex * 137.508) % 360})`,
  } as CSSProperties;
  return <li className="goal-map-branch" data-goal={step.key} style={branchStyle}>
    <button type="button" className="goal-map-node" data-group={children.length > 0 || undefined} data-status={historical ? "pending" : status}
      aria-current={!children.length && status === "running" && !terminal ? "step" : undefined}
      aria-controls="goal-map-inspector" aria-pressed={activeKey === step.key} onClick={() => onSelect(step.key)}>
      <span className="goal-map-state"><span aria-hidden="true">{status === "completed" ? "✓" : status === "failed" ? "!" : status === "waiting" ? "‖" : status === "running" && !terminal ? "→" : "○"}</span> {statusLabels[status]}{historical ? "（最后记录）" : ""}</span>
      <strong>{step.title}</strong>
      {children.length ? <small>{children.length} 个子目标</small> : step.tool ? <small>{step.tool}</small> : null}
      {contact ? <small>{contactLabels[contact.state]}</small> : null}
      {showDecomposition && step.decisions?.length ? <small className="goal-decision-marker">有决定 · {step.decisions.length}</small> : null}
      {latestUses.length ? <span className="goal-map-uses" aria-label="已记录使用">
        {latestUses.map(item => <span className="goal-use-badge" data-kind={item.kind} key={`${item.kind}:${item.slug}:${item.version}`} title={`${useLabel(item.kind)} · ${item.name}${item.version ? ` · ${item.version}` : ""}`}>
          <b>{useLabel(item.kind)}</b><span>{item.name}</span>
        </span>)}
        {uses.length > latestUses.length ? <span className="goal-use-more" aria-label={`另有 ${uses.length - latestUses.length} 项使用记录`}>+{uses.length - latestUses.length}</span> : null}
      </span> : null}
    </button>
    {children.length ? <ol className="goal-map-children">{children.map(child =>
      <GoalMindNode key={child.key} step={child} steps={steps} terminal={terminal} activeKey={activeKey} onSelect={onSelect} showDecomposition={showDecomposition} />)}</ol> : null}
  </li>;
}

function GoalInspector({ step, steps, runId, terminal, panel, onBack }: {
  step: RunStep; steps: RunStep[]; runId: number; terminal: boolean; panel: RefObject<HTMLDivElement | null>; onBack: () => void;
}) {
  const leaf = !steps.some(child => child.parent_key === step.key);
  const status = groupStatus(step, steps);
  const historical = terminal && (status === "running" || status === "waiting");
  const latest = step.updates.at(-1);
  const contact = motionHandoff(step, steps);
  const contactData = contact?.input ?? (!contact ? step.motion_contacts : undefined);
  const attention = status === "failed" || status === "waiting";
  return <div id="goal-map-inspector" ref={panel} tabIndex={-1} className="goal-inspector" role="region" aria-label="选中节点的详情">
    <div className="goal-inspector-heading">
      <div><span className="page-eyebrow">节点详情</span><h3>{step.title}</h3></div>
      <div><span>{statusLabels[status]}{historical ? "（最后记录）" : ""}</span><button type="button" onClick={onBack}>↖ 返回导图节点</button></div>
    </div>
    {contact || contactData ? <details className="goal-use-details">
      <summary>{contact ? contactLabels[contact.state] : "已记录触地帧"}{contactData ? ` · ${contactData.points.length} 个点` : ""}</summary>
      {contact ? <p>动作来源：{steps.find(other => other.key === contact.source_key)?.title ?? contact.source_key}</p> : null}
      {contactData ? <><p>镜头：{contactData.scene_id} · {contactData.fps} fps · 全片帧号</p>
        <ul>{contactData.points.map(point => <li key={point.id}>{point.id} · 第 {point.frame} 帧</li>)}</ul></> : null}
    </details> : null}
    {step.tool ? <p className="goal-tool">工具 · {step.tool}</p> : null}
    {step.note || (attention && latest?.note) ? <p className="goal-result">{step.note || latest?.note}</p> : null}
    {attention && latest?.evidence ? <p className="goal-evidence"><strong>最近一条证据：</strong>{latest.evidence}</p> : null}
    {step.usage?.length ? <details className="goal-use-details" key={`usage:${step.key}`}><summary>已记录使用 · {step.usage.length} 项</summary>
      <ul>{step.usage.map((item, index) => <li key={`${item.kind}:${item.slug}:${item.version}:${item.at}:${index}`}>
        {useLabel(item.kind)} · {item.name} <small>{item.slug}{item.version ? ` · ${item.version}` : ""} · {clock(item.at)}</small>
        {item.evidence ? <p className="goal-evidence">{item.evidence}</p> : null}
      </li>)}</ul>
    </details> : null}
      {!terminal && leaf ? <StepCapabilities key={`${runId}:${step.key}`} runId={runId} step={step} /> : null}
      {stepPools(step).map(record => <PoolDetails key={record.activation.pool} id={poolDetailId(runId, step.key, record.activation.pool)} record={record} />)}
      {step.updates.length || step.omitted_updates || step.decisions?.length || (!terminal && leaf) ? <details className="goal-updates" key={`updates:${step.key}`}>
        <summary>操作明细{step.updates.length || step.omitted_updates ? ` · ${step.updates.length + step.omitted_updates} 次更新` : ""}{step.decisions?.length ? ` · ${step.decisions.length} 项决定` : ""}</summary>
        {step.omitted_updates > 0 ? <p className="goal-evidence">保留最近 {step.updates.length} 次；另有 {step.omitted_updates} 次较早更新已滚动省略。</p> : null}
        {step.updates.length ? <ol>{step.updates.map((update, i) => <li key={`${update.at}-${i}`}>
          <div><time dateTime={update.at}>{clock(update.at)}</time><b>{statusLabels[update.status]}</b><span>{update.tool}</span></div>
          <p>{update.note}</p>
          {update.progress ? <p>{update.progress.done} / {update.progress.total} {update.progress.unit}</p> : null}
          {update.evidence ? <p className="goal-evidence">结果：{update.evidence}</p> : null}
        </li>)}</ol> : null}
        {step.decisions?.length ? <ul className="goal-decisions">{step.decisions.map((decision, index) => <li key={`${decision.at}-${index}`}>
          <div><time dateTime={decision.at}>{clock(decision.at)}</time><b>{decision.source === "user" ? "用户已确认" : "AI 决定"}</b></div>
          <p><strong>{decision.choice}</strong></p><p>{decision.reason}</p>
          {decision.lesson_ids.length ? <p>采用经验 {decision.lesson_ids.map(id => `#${id}`).join("、")}</p> : null}
          {decision.next ? <p>接手动作 · {decision.next}</p> : null}
        </li>)}</ul> : null}
        {!terminal && leaf ? <DecisionForm runId={runId} stepKey={step.key} /> : null}
      </details> : null}
  </div>;
}

function AnnotationQueue({runs, kind}: {runs: ProcessingRun[]; kind: "pending" | "awaiting"}) {
  const pending = kind === "pending";
  const relevant = runs.filter(run => pending
    ? (run.status === "running" || run.status === "claimed") && run.blocking_annotation_count
    : run.addressed_annotation_count);
  return <section className="annotation-queue" aria-label={pending ? "待处理批注" : "待确认批注"}>
    {relevant.length ? relevant.map(run => <RunNotes key={run.id} run={run} pending={pending} />)
      : <p>暂无{pending ? "待处理" : "待确认"}批注</p>}
    <a href="?module=mailbox">查看批注信箱 ↗</a>
  </section>;
}

function RunNotes({run, pending}: {run: ProcessingRun; pending: boolean}) {
  const result = useQuery({queryKey:["annotations",run.id],queryFn:() => api.listAnnotations({run_id:run.id})});
  const notes = result.data?.annotations.filter(note => pending ? note.blocking : note.status === "addressed");
  return <div>
    <strong>{run.project_name} · {run.title}</strong>
    {result.isPending ? "读取中…" : notes?.length ? notes.map(note =>
      <a key={note.id} href={`?module=runs&run=${run.id}&annotation=${note.id}`}>{note.text || note.prompt || "打开批注"} ↗</a>)
      : <a href={`?module=runs&run=${run.id}`}>打开执行单 ↗</a>}
  </div>;
}

export function OverviewDashboard({ onNavigate, onProject, onRun, projectId, resolvingProject, runId, onSelectRun, humanFocus }: {
  humanFocus?: HumanTaskFocus | null;
  onNavigate: (key: "projects" | "runs" | "plan" | "capabilities" | "lessons") => void;
  onProject: (id: number) => void;
  onRun: (id: number,batchId?:string) => void;
  projectId: number | null;
  resolvingProject: boolean;
  runId: number | null;
  onSelectRun: (id: number | null, replace?: boolean) => void;
}) {
  const projectList=useQuery({queryKey:["projects"],queryFn:()=>api.listProjects({})});
  const project=projectList.data?.projects.find(p=>p.id===projectId);
  const index = useQuery({ queryKey: ["index"], queryFn: () => api.getIndex({}) });
  const runs = useQuery({
    queryKey: ["runs", "dashboard", projectId],
    queryFn: () => api.listRuns({ view: "dashboard", ...(projectId === null ? {} : { project_id: projectId }) }),
    refetchInterval: 15_000,
    gcTime: 0,
  });
  const [queue,setQueue] = useState<"pending"|"awaiting"|null>(null);
  const [now, setNow] = useState(Date.now());
  const [nodeChoice, setNodeChoice] = useState<{ runId: number; key: string; pool: false | RunPool["activation"]["pool"] }>();
  const inspector = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const task = humanFocus?.task;
    if (task?.kind === "step" && task.step_key) setNodeChoice({ runId: task.run_id, key: task.step_key, pool: false });
  }, [humanFocus]);
  const groups = index.data?.groups ?? [];
  const projects = groups.find(group => group.key === "projects");
  const count = (key: string) => groups.find(group => group.key === key)?.count ?? 0;
  const allRuns = runs.data?.runs ?? [];
  const projectRuns = allRuns.filter(run => run.project_id === projectId);
  const recentRuns = projectRuns.slice(0, RECENT_RUN_PICKER_LIMIT);
  const productionRuns = recentRuns.filter(run => run.purpose === "production");
  const defaultRuns = productionRuns.length ? productionRuns : recentRuns;
  const goalRuns = defaultRuns.filter(run => run.steps.length);
  const activeRuns = goalRuns.filter(run => run.status === "running" || run.status === "claimed");
  const preferred = activeRuns.find(run => run.steps.some(step => step.status === "running")) ?? activeRuns[0] ?? goalRuns[0] ?? defaultRuns[0];
  const pick = runId === null ? undefined : recentRuns.find(run => run.id === runId);
  const historicalRunId = runId !== null && !pick && !!runs.data && projectId !== null ? runId : null;
  const historic = useQuery({
    queryKey: ["runs", "by-id", historicalRunId],
    queryFn: historicalRunId === null ? skipToken : () => api.listRuns({ run_id: historicalRunId }),
    refetchInterval: 15_000,
    gcTime: 0,
  });
  const historicRun = historic.data?.runs[0];
  const selected = runId === null ? preferred : pick ?? (historicRun?.project_id === projectId ? historicRun : undefined);
  const modeRunId = selected?.id;
  const executionMode = useQuery({
    queryKey: ["run-mode", modeRunId],
    enabled: modeRunId !== undefined && Boolean(selected?.steps.length),
    queryFn: () => api.getRunMode({ run_id: modeRunId! }),
    select: value => value.record.mode,
  });
  const showDecomposition = executionMode.isSuccess && executionMode.data === "debug";
  useEffect(() => { if (!runId && selected) onSelectRun(selected.id, true); }, [runId, selected?.id, onSelectRun]);
  const summary = goalSummary(selected?.steps ?? []);
  const terminal = selected?.status === "failed" || selected?.status === "done";
  const current = terminal ? undefined : summary.current;
  const steps = selected?.steps ?? [];
  const rootSteps = steps.filter(step => !step.parent_key);
  const focusedStep = (nodeChoice?.runId === selected?.id ? steps.find(step => step.key === nodeChoice?.key) : undefined)
    ?? current ?? steps.find(step => step.status === "waiting" || step.status === "failed") ?? rootSteps[0];
  function selectNode(key: string, pool: false | RunPool["activation"]["pool"] = false) {
    if (selected) setNodeChoice({ runId: selected.id, key, pool });
  }
  useEffect(() => {
    if (!nodeChoice || nodeChoice.runId !== selected?.id || nodeChoice.key !== focusedStep?.key) return;
    const pool = nodeChoice.pool ? document.getElementById(poolDetailId(nodeChoice.runId, nodeChoice.key, nodeChoice.pool)) : null;
    if (pool instanceof HTMLDetailsElement) {
      pool.open = true;
      pool.querySelector("summary")?.focus({ preventScroll: true });
      pool.scrollIntoView({ block: "nearest" });
    } else {
      inspector.current?.focus({ preventScroll: true });
      inspector.current?.scrollIntoView({ block: "nearest" });
    }
  }, [nodeChoice, selected?.id, focusedStep?.key]);
  useEffect(() => {
    if (!current) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [current?.key, current?.updated_at]);
  const latestUpdate = selected?.steps.map(step => step.updated_at).filter((at): at is string => !!at).sort().at(-1);
  const stale = current?.updated_at && now - Date.parse(current.updated_at) > 120_000;
  const finished = summary.total > 0 && summary.complete === summary.total;
  const pending = allRuns.filter(run => run.status === "running" || run.status === "claimed").reduce((sum, run) => sum + run.blocking_annotation_count, 0);
  const awaiting = allRuns.reduce((sum, run) => sum + run.addressed_annotation_count, 0);
  const outputs = selected ? deliveryOutputs(selected.batches,selected.outputs) : [];
  const video = outputs.find(output => {
    const format = mediaFormat(output.ref.split(/[?#]/)[0] ?? "");
    return format?.kind === "video" && format.preview;
  });
  const preview = outputs.find(output => /index\.html(?:\?|$)/i.test(output.ref));
  const poster = outputs.find(output => /poster\.(png|webp|jpg)(?:\?|$)/i.test(output.ref));
  const videoUrl = video ? mediaHref(video.ref, window.location.origin) : null;
  const previewUrl = preview ? mediaHref(preview.ref, window.location.origin) : null;
  const posterUrl = poster ? mediaHref(poster.ref, window.location.origin) : null;
  const latestBatch = selected?.batches.at(-1);
  const workflow = selected ? selected.workflow ?? runWorkflow(selected.status, selected.steps, selected.blocking_annotation_count,
    selected.addressed_annotation_count, latestBatch, selected.failure_reason) : undefined;
  const blocker=selected&&latestBatch?acceptanceBlocker(selected,latestBatch):null;
  const owner=workflow?.actor==="user"?"需要你处理":workflow?.actor==="ai"?"AI 制作进度":"执行结果";
  const toolProgress = current?.progress;
  const requiredChecks = selected && selected.check_scope === "run" ? selected.checks : [];

  return <div className="dashboard dashboard-focus">
    <header className="page-heading dashboard-heading">
      <div><h1>今天</h1></div>
      <span className="dashboard-connection"><span className="service-dot" />本地工作台</span>
    </header>
    <details className="dashboard-ledger" open>
      <summary>制作账本 · AI 进度与执行记录</summary>
      <PoolOverview runId={selected?.id} steps={steps} terminal={terminal} onOpen={(key, kind) => selectNode(key, kind)}
        emptyText={selected ? "尚未调用" : (runs.isPending || resolvingProject || (historicalRunId !== null && historic.isPending)) ? "读取中" : runs.isError || historic.isError ? "读取失败" : "暂无执行单"} />

    {index.isError || (selected && (runs.isError || historic.isError)) ? <p role="alert" className="settings-error">工作台数据读取失败，请刷新重试。</p> : null}
    <div className="dashboard-stats" aria-label="工作台摘要">
      <button type="button" onClick={() => onNavigate("projects")}><strong>{index.isPending ? "—" : count("projects")}</strong> 个项目</button>
      <button type="button" aria-expanded={queue==="pending"} onClick={() => setQueue(queue==="pending" ? null : "pending")}><strong>{pending}</strong> 条待处理批注</button>
      <button type="button" aria-expanded={queue==="awaiting"} onClick={() => setQueue(queue==="awaiting" ? null : "awaiting")}><strong>{awaiting}</strong> 条待确认批注</button>
    </div>
    {queue && <AnnotationQueue runs={allRuns} kind={queue} />}
    {projectId!==null&&project?.project_mode!=="reverse"&&<CreativeChainPanel key={projectId+":"+(selected?.id??"draft")} projectId={projectId} runId={selected?.id}/>}
    {project && !resolvingProject && project.project_mode!=="reverse" && project.creative_path_status!=="waiting" &&
      <Collaboration key={project.id} id={project.id} runId={selected?.id} steps={steps} terminal={terminal} video={videoUrl} onStep={selectNode}/>}
    <section className="execution-panel" aria-labelledby="execution-title">
      <div className="execution-heading"><div><h2 id="execution-title">AI 工作流程</h2></div>
        {projectRuns.length > 1 ? <label className="execution-switch">查看任务<select aria-label="当前AI进度执行单" value={selected?.id ?? ""} onChange={event => onSelectRun(Number(event.target.value))}>{!selected ? <option value="" disabled>选择执行单</option> : null}{selected && !recentRuns.some(run => run.id === selected.id) ? <option hidden value={selected.id}>{selected.title}（历史）</option> : null}{recentRuns.map(run => <option value={run.id} key={run.id}>{run.title}</option>)}</select></label> : null}
      </div>
      {selected ? <>
        <div className="execution-project"><button type="button" onClick={() => onProject(selected.project_id)}>{selected.project_name} ↗</button><span>{selected.claimed_by || "AI"} · 执行单 #{selected.id}</span></div>
        <div className={`execution-current ${current ? "is-working" : finished ? "is-finished" : ""}`}>
          <div role="status"><span className="execution-owner" data-owner={workflow?.actor}>{owner}</span><strong>{workflow?.label}</strong>{current ? <span>使用工具 · {current.tool}</span> : null}</div>
          {toolProgress ? <div className="execution-progress"><span>{toolProgress.done} / {toolProgress.total} {toolProgress.unit}</span><progress aria-label="当前工具进度" value={toolProgress.done} max={toolProgress.total} /></div> : null}
          {summary.total ? <div className="execution-progress"><span><b>{summary.complete}</b> / {summary.total} 小目标完成</span><progress aria-label="小目标完成进度" value={summary.complete} max={summary.total} /></div> : null}
        </div>
        {stale ? <p className="execution-stale" role="status">当前目标超过 2 分钟没有更新；保留最后状态，等待 AI 回报新进度。</p> : null}
        <div className={`execution-body ${latestBatch || videoUrl || previewUrl ? "has-preview" : ""}`}>
          <div className="goal-map-stack">
            <section className="goal-map" data-spread={rootSteps.length > 0 && rootSteps.length <= 4 || undefined} aria-labelledby="goal-map-title">
              <div className="goal-map-caption"><h3 id="goal-map-title">任务思维导图</h3><span>{steps.length ? showDecomposition ? "点选节点查看决定、工具和证据" : "点选节点查看工具与证据" : "等待拆分任务"}</span></div>
              <div className="goal-map-root">
                <svg aria-hidden="true" className="goal-map-root-mark" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="8" y="3" width="8" height="5" rx="1.3" /><path d="M12 8v4M5.5 15v-3h13v3" /><rect x="3" y="15" width="5" height="5" rx="1" /><rect x="16" y="15" width="5" height="5" rx="1" />
                </svg>
                <div><span>执行单 #{selected.id}</span><strong>{selected.title}</strong></div>
              </div>
              {steps.length ? <ol className="goal-map-trunks" aria-label="任务目标与子目标">
                {rootSteps.map((step, branchIndex) =>
                  <GoalMindNode key={step.key} step={step} steps={steps} terminal={terminal} activeKey={focusedStep?.key} onSelect={selectNode} showDecomposition={showDecomposition} branchIndex={branchIndex} />)}
              </ol> : <p className="settings-note">{terminal ? "这张执行单没有保存小目标记录。" : "执行单已创建。AI 拆分小目标后，操作和工具记录会在这里显示。"}</p>}
              {showDecomposition && steps.length ? <TaskDecomposition key={selected.id} steps={steps} onSelect={selectNode} /> : null}
            </section>
            {focusedStep ? <GoalInspector onBack={() => document.querySelector<HTMLButtonElement>('.goal-map-node[aria-pressed="true"]')?.focus()} key={`${selected.id}-${focusedStep.key}`} step={focusedStep} steps={steps} runId={selected.id} terminal={terminal} panel={inspector} /> : null}
          </div>
          {latestBatch || videoUrl || previewUrl ? <aside className="execution-delivery"><h3>最新交付</h3>
            {latestBatch&&<div className="execution-batch">批次 {latestBatch.id}
              <strong>{blocker??"请核对本批交付"}</strong>
            </div>}
            {videoUrl ? <video src={videoUrl} poster={posterUrl ?? undefined} width={1280} height={720} controls preload="metadata" /> : previewUrl && new URL(previewUrl).origin === window.location.origin ? <iframe title="视频交互预览" src={`${previewUrl}?embed=1`} loading="lazy" /> : null}
            <button type="button" className="app-button is-primary" onClick={() => onRun(selected.id,latestBatch?.id)}>打开审片与批注 ↗</button>
            {latestBatch ? <DeliveryChecks finalOutputs={selected.outputs} finishedAt={selected.finished_at} batch={latestBatch} required={requiredChecks} runStatus={selected.status} /> : null}
            {previewUrl ? <a href={previewUrl} target="_blank" rel="noreferrer">打开交互预览 ↗</a> : null}
          </aside> : null}
        </div>
        <footer className="execution-footer"><span>{latestUpdate ? `最近更新 ${clock(latestUpdate)}` : "AI 尚未开始执行"} · 状态随执行记录更新</span><button type="button" onClick={() => onRun(selected.id)}>查看执行单 ↗</button></footer>
      </> : <div className="execution-empty">
        {runs.isPending || resolvingProject || (historicalRunId !== null && historic.isPending) ? <strong role="status">正在读取任务…</strong> : runs.isError || historic.isError ? <>
          <strong role="alert">执行进度读取失败</strong><button type="button" className="app-button" onClick={() => {
            if (runs.isError) void runs.refetch();
            if (historic.isError && historicalRunId !== null) void historic.refetch();
          }}>重新读取</button>
          {projectRuns.length > 0 && <button type="button" className="app-button" onClick={() => onSelectRun(null, true)}>查看已有执行单</button>}
        </> : <>
          <strong>{runId ? `当前项目中找不到执行单 #${runId}` : "当前项目还没有执行单"}</strong>
          {projectRuns.length ? <button type="button" className="app-button" onClick={() => onSelectRun(null, true)}>查看已有执行单</button> : null}
        </>}
      </div>}
    </section>
    <div className="dashboard-top-actions"><RunIntentToggle /></div>
    <DebugSemanticPanel/>
    <ProcessingPriority projects={projects?.entities ?? []} runs={allRuns} />
    <div className="dashboard-compact-grid">
      <section className="dashboard-card"><div className="dashboard-card-heading"><h2>最近项目</h2><button type="button" onClick={() => onNavigate("projects")}>全部项目 ↗</button></div>
        <div className="compact-project-list">{projects?.entities.slice(0, 3).map(project => <button type="button" key={project.ref} onClick={() => onProject(Number(project.ref))}><span className="project-monogram" aria-hidden="true">{project.name.slice(0, 1)}</span><strong>{project.name}</strong><span aria-hidden="true">↗</span></button>)}{!index.isPending && !projects?.entities.length ? <p className="settings-note">暂无项目</p> : null}</div>
      </section>
      <section className="dashboard-card dashboard-shortcuts"><div className="dashboard-card-heading"><h2>创作工具</h2></div><div className="compact-shortcuts">
        <a href="?module=systems"><span className="shortcut-dot" data-cat="a" aria-hidden="true" />设计系统 <span aria-hidden="true">{count("designSystems")} ↗</span></a>
        <a href="?module=plan#plan-guides"><span className="shortcut-dot" data-cat="b" aria-hidden="true" />场景参考指南 <span aria-hidden="true">{count("guides")} ↗</span></a>
        <button type="button" onClick={() => onNavigate("capabilities")}><span className="shortcut-dot" data-cat="c" aria-hidden="true" />{CAPABILITIES_LABEL} <span>{count("capabilities")} ↗</span></button>
        <button type="button" onClick={() => onNavigate("lessons")}><span className="shortcut-dot" data-cat="d" aria-hidden="true" />经验沉淀 <span>{count("lessons")} ↗</span></button>
      </div></section>
    </div>
    </details>
  </div>;
}
