// 执行单的调试 / 极速模式面板（双模式第一阶段）：当前模式与策略、检查点、切换记录。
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
        {plan.notes.map(note => <p key={note}>· {note}</p>)}
        {plan.units.usable.length ? <p>可用：{plan.units.usable.map(unit => `${unit.id}@${unit.version}（${unit.note}）`).join("、")}</p> : null}
        {plan.units.blocked.length ? <p>拦下：{plan.units.blocked.map(unit => `${unit.id}@${unit.version}（${unit.reason}）`).join("、")}</p> : null}
        {plan.review_pending.length ? <p>待复核：{plan.review_pending.map(item => `${item.unit_id}（案件 ${item.case_ids.map(id => `#${id}`).join("、")}）`).join("、")}</p> : null}
        <p>不可省略的底线检查：{plan.baseline_checks.map(check => check.title).join("、") || "无"}；任务包检查 {plan.run_checks} 条</p>
        {plan.changed_scenes.length ? <p>与当前规划相比：{plan.changed_scenes.map(scene => `${scene.id}（${({ added: "新增", changed: "改动", removed: "删除" } as const)[scene.kind]}）`).join("、")}</p> : null}
        {plan.steps.filter(step => step.consecutive_failures > 0).map(step => <p key={step.step_key}>{step.title}：连续失败 {step.consecutive_failures} 次，剩余自动重试 {step.retries_left} 次{step.escalate ? "，需要升级" : ""}</p>)}
      </div>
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
      <div className="mt-2 flex flex-wrap gap-1.5">
        {Object.entries(policyText).map(([key, labels]) => <Chip key={key}>{labels[String(state.policy[key as keyof typeof state.policy])]}</Chip>)}
        <Chip>失败自动重试 {state.policy.max_auto_retries} 次</Chip>
        <Chip>底线检查始终执行</Chip>
      </div>
      {blockers.length ? <ul className="mt-2 text-xs" style={{ color: "var(--dim)" }}>{blockers.map(item => <li key={item}>暂不能切换：{item}</li>)}</ul> : null}
      {drift.length ? <ul className="mt-2 text-xs" style={{ color: "var(--danger, #c0392b)" }}>{drift.map(item => <li key={item}>检查点之后：{item}</li>)}</ul> : null}
      {!finished ? <div className="mt-3 grid gap-2">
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
      <ExecutionPlan run={run} />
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
