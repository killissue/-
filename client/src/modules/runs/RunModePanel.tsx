import { JointDebugLoopPanel } from "./JointDebugLoopPanel";
// 执行单面板：当前模式与策略、检查点、切换记录。
// 切换只能在最新检查点上、且状态与检查点一致时进行；服务端会再次核对。
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { checkpointStageLabels, runModeLabels, type RunMode } from "../../../../shared/run-mode";
import { api } from "../../api";
import { Badge, Chip, fmtDate, GhostButton, PrimaryButton, Select, TextInput, type Run } from "../../app/shared";

type Stage = keyof typeof checkpointStageLabels;
const policyText: Record<string, Record<string, string>> = {
  approval: { at_checkpoints: "检查点暂停确认", major_changes: "仅重大变更确认" },
  inspection: { detailed: "深入诊断", incremental: "增量检查" },
  reuse: { allow_candidate: "可用未验证资源", verified_only: "只用已验证资源" },
  recording: { full: "完整记录", minimal: "最小留痕" },
};

function ExecutionPlan({ run }: { run: Run }) {
  const query = useQuery({ queryKey: ["run-mode", run.id, "plan"], queryFn: () => api.getRunExecutionPlan({ run_id: run.id }) });
  if (query.isPending) return null;
  if (query.isError) return <p role="alert" className="mt-2 text-xs">{query.error.message}</p>;
  const plan = query.data;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs">
        执行计划 · 可用单元 {plan.units.usable.length} · 拦下 {plan.units.blocked.length} · 底线检查 {plan.baseline_checks.length}
        {plan.changed_scenes.length ? ` · 改动场景 ${plan.changed_scenes.length}` : ""}
        {plan.steps.some(step => step.escalate) ? <> · <Badge tone="danger">需要升级</Badge></> : null}
      </summary>
      <div className="mt-1 grid gap-1 text-xs" style={{ color: "var(--dim)" }}>
        {plan.master_review && <div className="my-1 rounded border p-2" style={{borderColor:"var(--border)"}}>
          <strong>基础审查 · {plan.master_review.goal || "待明确目标"}</strong>
          <p>{plan.steps.some(step=>step.escalate) ? "先复测需要升级的小目标，并记录结果。" : plan.master_review.next}</p>
          <p>可复用单元 {plan.master_review.reusable} · 待核对 {plan.master_review.pending_count} 项</p>
          {plan.master_review.failed.length>0 && <p>未通过　{plan.master_review.failed.join("、")}</p>}
          {plan.master_review.pending.length>0 && <p>待核对　{plan.master_review.pending.join("、")}</p>}
        </div>}
        {plan.visual_direction && <details className="my-1">
          <summary className="cursor-pointer font-medium">本次风格试样 · 已随任务冻结</summary>
          <p>{plan.visual_direction.axes.map(a=>a.axis+" · "+a.values.join("、")).join("　")}</p>
          {plan.visual_direction.exclude.length>0 && <p>各场排除项　{plan.visual_direction.exclude.join("、")}</p>}
          <ol className="ml-4 list-decimal">{plan.visual_direction.trials.map(trial=><li key={trial}>{trial}</li>)}</ol>
          <p>逐项比较信息、审美、情绪、空间和叙事效果，允许保留原样。</p>
        </details>}
        {plan.visual_direction?.repeated.map(match=><p key={match.project_id}>与已完成项目 #{match.project_id} 的规划相似（{match.axes.join("、")}）。如无意沿用，可选一项做对照。</p>)}
        {plan.notes.map(note => <p key={note}>· {note}</p>)}
        {plan.units.usable.length ? <p>可用：{plan.units.usable.map(unit => `${unit.id}@${unit.version}（${unit.note}）`).join("、")}</p> : null}
        {plan.units.blocked.length ? <p>拦下：{plan.units.blocked.map(unit => `${unit.id}@${unit.version}（${unit.reason}）`).join("、")}</p> : null}
        {plan.review_pending.length ? <p>待复核：{plan.review_pending.map(item => `${item.unit_id}（案件 ${item.case_ids.map(id => `#${id}`).join("、")}）`).join("、")}</p> : null}
        <p>不可省略的底线检查：{plan.baseline_checks.map(check => check.title).join("、") || "无"}；任务包检查 {plan.run_checks} 条</p>
        {plan.reflex_checks.length ? <p>风格复核（可保留并记录理由）　{plan.reflex_checks.map(check => check.overridden ? `${check.title}（已推翻）` : check.title).join("、")}</p> : null}
        {plan.finish_checks.length ? <p>收尾检查（只提示）：{plan.finish_checks.map(check => check.title).join("、")}</p> : null}
        {plan.overrides.length ? <ul>{plan.overrides.map(item => <li key={item.at + item.unit_id}>推翻 {item.unit_id}{item.step_key ? `（${item.step_key}）` : ""} · {item.by === "user" ? "用户" : "AI"}：{item.reason}</li>)}</ul> : null}
        {plan.changed_scenes.length ? <p>与当前规划相比：{plan.changed_scenes.map(scene => `${scene.id}（${({ added: "新增", changed: "改动", removed: "删除" } as const)[scene.kind]}）`).join("、")}</p> : null}
        {plan.steps.filter(step => step.consecutive_failures > 0).map(step => <p key={step.step_key}>{step.title}：连续失败 {step.consecutive_failures} 次，剩余自动重试 {step.retries_left} 次{step.escalate ? "，需要升级" : ""}</p>)}
      </div>
    </details>
  );
}

function CapabilityProposals({ run }: { run: Run }) {
  const query = useQuery({ queryKey: ["capability-proposals", run.id], queryFn: () => api.listCapabilityProposals({ run_id: run.id }) });
  const [note, setNote] = useState("");
  const [promote, setPromote] = useState(false);
  const resolve = useMutation({
    mutationFn: (args: { id: number; updated_at: string; decision: "accept" | "reject"; isSkill?: boolean }) =>
      api.resolveCapabilityProposal({ id: args.id, expected_updated_at: args.updated_at, decision: args.decision, note: note.trim(), promote_verified: !args.isSkill && promote }),
    onSuccess: () => { setNote(""); void query.refetch(); },
  });
  const items = query.data?.proposals ?? [];
  if (!items.length) return null;
  const pending = items.filter(item => item.status === "proposed").length;
  return (
    <details className="mt-3" open={pending > 0 || undefined}>
      <summary className="cursor-pointer text-xs">能力沉淀建议（{items.length}）{pending ? <> · <Badge tone="accent">待你确认 {pending}</Badge></> : null}</summary>
      <ul className="mt-1 grid gap-2 text-xs">
        {items.map(item => <li key={item.id}>
          <p>#{item.id} {item.unit_name}（{item.unit_id}@{item.version}，{item.unit_kind}）→ {item.system_id} · {({ proposed: "待确认", accepted: "已入库", rejected: "已驳回" } as const)[item.status]}</p>
          <p style={{ color: "var(--dim)" }}>{item.purpose} · 证据：批次 {item.evidence.batch_ids.join("、") || "无"}，受控修改 {item.evidence.change_ids.map(id => `#${id}`).join("、") || "无"}{item.file_count ? ` · 附带文件 ${item.file_count} 个` : ""}</p>
          {item.accepted_unit ? <p style={{ color: "var(--dim)" }}>已入库为 {item.accepted_unit.system_id}/{item.accepted_unit.id}@{item.accepted_unit.version}（{item.accepted_unit.status}）</p> : null}
          {item.status === "proposed" ? <div className="mt-1 flex flex-wrap items-center gap-2">
            <TextInput aria-label="处理说明" placeholder="处理说明（必填）" value={note} maxLength={1000} onChange={event => setNote(event.target.value)} />
            {item.unit_kind === "skill" ? <span>先入库为候选；换镜头复测后才可分发。</span> :
              <label className="flex items-center gap-1"><input type="checkbox" checked={promote} onChange={event => setPromote(event.target.checked)} />同时升为已验证（需要已验收的批次）</label>}
            <PrimaryButton disabled={!note.trim() || resolve.isPending} onClick={() => resolve.mutate({ id: item.id, updated_at: item.updated_at, decision: "accept", isSkill: item.unit_kind === "skill" })}>入库</PrimaryButton>
            <GhostButton danger disabled={!note.trim() || resolve.isPending} onClick={() => resolve.mutate({ id: item.id, updated_at: item.updated_at, decision: "reject" })}>驳回</GhostButton>
          </div> : null}
        </li>)}
      </ul>
      {resolve.error ? <p role="alert" className="text-xs">{resolve.error.message}</p> : null}
    </details>
  );
}

export function RunModePanel({ run }: { run: Run }) {
  const query = useQuery({ queryKey: ["run-mode", run.id], queryFn: () => api.getRunMode({ run_id: run.id }) });
  const [stage, setStage] = useState<Stage>("manual");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [confirming, setConfirming] = useState(false);
  const done = () => { setErr(""); void query.refetch(); };
  const record = useMutation({
    mutationFn: () => api.recordRunCheckpoint({ run_id: run.id, stage, note: note.trim() }),
    onSuccess: () => { setNote(""); done(); },
    onError: e => setErr(String(e)),
  });
  const toggle = useMutation({
    mutationFn: (args: { mode: RunMode; checkpoint_id: string | null }) =>
      api.switchRunMode({ run_id: run.id, ...args, reason: reason.trim(), by: "user" }),
    onSuccess: () => { setReason(""); setConfirming(false); done(); },
    onError: e => { setConfirming(false); setErr(String(e)); },
  });
  if (query.isPending) return <p className="mt-3 text-xs" style={{ color: "var(--dim)" }}>正在读取执行模式…</p>;
  if (query.isError) return <p role="alert" className="mt-3 text-xs">{query.error.message}</p>;
  const { record: state, latest_checkpoint: latest, drift, blockers, can_switch } = query.data;
  const target: RunMode = state.mode === "debug" ? "production" : "debug";
  const finished = run.status === "done" || run.status === "failed";
  function onSwitch() {
    if (!reason.trim()) { setErr("请填写切换原因。"); return; }
    setErr("");
    setConfirming(true);
  }
  return (
    <details className="mt-4 rounded-md border p-3" style={{ borderColor: "var(--border)" }} open={state.mode === "debug" || undefined}>
      <summary className="cursor-pointer text-sm">
        执行模式：<Badge tone={state.mode === "debug" ? "accent" : "ok"}>{runModeLabels[state.mode]}</Badge>
        {latest ? <span className="ml-2 text-xs" style={{ color: "var(--dim)" }}>最新检查点 {latest.id} · {fmtDate(latest.at)}</span> : null}
      </summary>
      <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>
        {state.mode === "debug" ? "试制、复测资源并积累证据。" : "按制作流程完成交付，默认使用有验收证据的资源。"}两种模式都要通过底线检查。
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {Object.entries(policyText).map(([key, labels]) => <Chip key={key}>{labels[String(state.policy[key as keyof typeof state.policy])]}</Chip>)}
        <Chip>失败自动重试 {state.policy.max_auto_retries} 次</Chip>
      </div>
      {blockers.length ? <ul className="mt-2 text-xs" style={{ color: "var(--dim)" }}>{blockers.map(item => <li key={item}>暂不能切换：{item}</li>)}</ul> : null}
      {drift.length ? <ul className="mt-2 text-xs" style={{ color: "var(--danger, #c0392b)" }}>{drift.map(item => <li key={item}>检查点之后：{item}</li>)}</ul> : null}
      {!finished ? <div className="mt-3 grid gap-2">
        <p className="text-xs" style={{ color: "var(--dim)" }}>验收后是否归档试制与复测证据，按制作任务创建时的用途决定。</p>
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="检查点阶段" value={stage} onChange={event => setStage(event.target.value as Stage)}>
            {(Object.keys(checkpointStageLabels) as Stage[]).map(key => <option key={key} value={key}>{checkpointStageLabels[key]}</option>)}
          </Select>
          <TextInput aria-label="检查点说明" placeholder="检查点说明（可选）" value={note} maxLength={1000} onChange={event => setNote(event.target.value)} />
          <GhostButton disabled={record.isPending || blockers.length > 0} onClick={() => record.mutate()}>{record.isPending ? "正在记录…" : "记录检查点"}</GhostButton>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TextInput aria-label="切换原因" placeholder="切换原因" value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} />
          {confirming ? <>
            <span className="text-xs">如果有尚未保存的参数修改，请先保存或放弃。</span>
            <PrimaryButton disabled={toggle.isPending} onClick={() => toggle.mutate({ mode: target, checkpoint_id: latest?.id ?? null })}>
              {toggle.isPending ? "正在切换…" : `确认切换到${runModeLabels[target]}`}
            </PrimaryButton>
            <GhostButton disabled={toggle.isPending} onClick={() => setConfirming(false)}>取消</GhostButton>
          </> : <PrimaryButton disabled={!can_switch} onClick={onSwitch}>切换到{runModeLabels[target]}</PrimaryButton>}
        </div>
        {!can_switch && !blockers.length ? <p className="text-xs" style={{ color: "var(--dim)" }}>已开始执行的执行单需要先在当前状态记录检查点，才能切换。</p> : null}
      </div> : null}
      {err ? <p role="alert" className="mt-2 text-xs">{err}</p> : null}
      {state.mode==="debug"?<JointDebugLoopPanel key={run.id} runId={run.id} finished={finished}/>:null}
      <ExecutionPlan run={run} />
      <CapabilityProposals run={run} />
      {state.switches.length ? <div className="mt-3">
        <p className="text-xs font-bold">切换记录</p>
        <ul className="text-xs" style={{ color: "var(--dim)" }}>
          {[...state.switches].reverse().map(item => <li key={item.at}>
            {fmtDate(item.at)} · {runModeLabels[item.mode_from]} → {runModeLabels[item.mode_to]} · {item.checkpoint_id ?? "未开始执行"} · {item.by === "ai" ? "AI" : "用户"}：{item.reason}
            {item.risks.length ? <span>（风险：{item.risks.join("；")}）</span> : null}
          </li>)}
        </ul>
      </div> : null}
      {state.checkpoints.length ? <details className="mt-3">
        <summary className="cursor-pointer text-xs">检查点（{state.checkpoints.length}）</summary>
        <ul className="text-xs" style={{ color: "var(--dim)" }}>
          {[...state.checkpoints].reverse().map(item => <li key={item.id}>
            {item.id} · {fmtDate(item.at)} · {checkpointStageLabels[item.stage]} · {runModeLabels[item.mode]}
            {item.step_key ? ` · ${item.step_key}` : ""}{item.note ? ` · ${item.note}` : ""}
            {" · "}意图 {item.snapshot.intents.map(intent => `#${intent.id} v${intent.version}`).join("、") || "无"}
            {item.snapshot.unit_locks.length ? ` · 锁定单元 ${item.snapshot.unit_locks.map(unit => `${unit.unit_id}@${unit.version}`).join("、")}` : ""}
          </li>)}
        </ul>
      </details> : null}
    </details>
  );
}
