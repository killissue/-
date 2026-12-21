import { batchCloseout } from "../../../../shared/run-closeout";
import type { SketchTimelineOpen } from "../../../../shared/design-sketch";
import type { HumanTaskFocus } from "../../../../shared/human-tasks";
// 由 RunsModule.tsx 原样迁出（前端二次拆分，2026-11-23），逻辑未改。
import { OutputReference } from "../../OutputReference";
import { api } from "../../api";
import { Badge, Chip, Field, fmtDate, GhostButton, PrimaryButton, type Run, RunStatusBadge, Select, TextArea, TextInput, useInvalidate } from "../../app/shared";
import { ReviewWorkspace, type StudioTool } from "../../review/ReviewWorkspace";
import { IntentPanel } from "./IntentPanel";
import { RunModePanel } from "./RunModePanel";
import { RunReceipts } from "./RunReceipts";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { type CheckRowForm, RunCollab } from "./RunCollab";

const controlSections = [
  { key: "mode", label: "执行模式" },
  { key: "intent", label: "意图控制" },
  { key: "delivery", label: "交付与管理" },
  { key: "receipts", label: "画面时刻验证记录" },
] as const;

export function RunCard({ run, onTool, onDelete, visible = true, actionHost, humanFocus }: {
  humanFocus?: HumanTaskFocus | null;
  run: Run; onTool?: (tool: StudioTool, projectId: number, initialFrame?: number, runId?: number, timelineOpen?: SketchTimelineOpen, reviewAt?: { scene_label: string; moment: string }) => void; visible?: boolean; actionHost?: HTMLElement | null;
  onDelete?: () => void;
}) {
  const invalidate = useInvalidate();
  const controlDialog = useRef<HTMLDialogElement>(null);
  const [controlsLoaded, setControlsLoaded] = useState(false);
  const [receiptsVisited, setReceiptsVisited] = useState(false);
  const [section, setSection] = useState<(typeof controlSections)[number]["key"]>("mode");
  const [showJson, setShowJson] = useState(false);
  const [err, setErr] = useState("");
  const [claimedBy, setClaimedBy] = useState("");
  const [handoffTo, setHandoffTo] = useState("");
  const [handoffReason, setHandoffReason] = useState("");
  const [oldProcessStopped, setOldProcessStopped] = useState(false);
  const [summary, setSummary] = useState("");
  const [outputs, setOutputs] = useState<{ label: string; ref: string }[]>([
    { label: "", ref: "" },
  ]);
  const [checkRows, setCheckRows] = useState<Record<string, Omit<CheckRowForm, "result"> & { result: "" | CheckRowForm["result"] }>>({});
  const [manualCloseout, setManualCloseout] = useState(false);
  const latestBatch = run.batches.at(-1);
  const closeout = batchCloseout(latestBatch, run.checks);
  const reuseBatch = !!latestBatch && closeout.outputs.length > 0 && !manualCloseout;
  const manualChecks = run.checks.flatMap(check => {
    const row = checkRows[check];
    return row?.result ? [{ check, result: row.result, note: row.note }] : [];
  });
  const [failureReason, setFailureReason] = useState("");

  const onErr = (e: unknown) => setErr(String(e));
  const claim = useMutation({
    mutationFn: async () =>
      await api.claimRun({ id: run.id, claimed_by: claimedBy.trim() }),
    onSuccess: () => {
      setErr("");
      invalidate();
    },
    onError: onErr,
  });
  const handoff = useMutation({
    mutationFn: () => api.handoffRun({ run_id: run.id, expected_claimed_by: run.claimed_by,
      expected_claimed_at: run.claimed_at!, claimed_by: handoffTo.trim(), reason: handoffReason.trim(),
      interrupt_running: oldProcessStopped }),
    onSuccess: () => { setErr(""); setHandoffTo(""); setHandoffReason(""); setOldProcessStopped(false); invalidate(); },
    onError: onErr,
  });
  const start = useMutation({
    mutationFn: async () => await api.startRun({ id: run.id }),
    onSuccess: () => {
      setErr("");
      invalidate();
    },
    onError: onErr,
  });
  const complete = useMutation({
    mutationFn: async () =>
      await api.completeRun({
        id: run.id,
        summary: summary.trim() || undefined,
        ...(reuseBatch ? { from_batch_id: latestBatch.id } : {
          outputs: outputs
            .map((o) => ({ label: o.label.trim(), ref: o.ref.trim() }))
            .filter((o) => o.label && o.ref),
          check_results: manualChecks,
        }),
      }),
    onSuccess: () => {
      setErr("");
      invalidate();
    },
    onError: onErr,
  });
  const fail = useMutation({
    mutationFn: async () =>
      await api.failRun({ id: run.id, failure_reason: failureReason.trim() }),
    onSuccess: () => {
      setErr("");
      invalidate();
    },
    onError: onErr,
  });
  const busy =
    claim.isPending || handoff.isPending || start.isPending || complete.isPending || fail.isPending;
  const outputsValid =
    outputs.some((o) => o.label.trim() && o.ref.trim()) &&
    outputs.every((o) => (o.label.trim() ? !!o.ref.trim() : !o.ref.trim()));
  useEffect(() => { if (!visible) controlDialog.current?.close(); }, [visible]);
  const handledFocus = useRef<number | null>(null);
  useEffect(() => {
    if (!visible || !humanFocus || handledFocus.current === humanFocus.nonce) return;
    const kind = humanFocus.task.kind;
    if (kind !== "intent" && kind !== "proposal") return;
    handledFocus.current = humanFocus.nonce;
    setControlsLoaded(true);
    setSection(kind === "intent" ? "intent" : "mode");
    controlDialog.current?.showModal();
  }, [visible, humanFocus]);
  const review = <ReviewWorkspace humanFocus={humanFocus} run={run} visible={visible} onTool={onTool ? (tool, initialFrame, timelineOpen, reviewAt) => onTool(tool, run.project_id, initialFrame, run.id, timelineOpen, reviewAt) : undefined} actionHost={actionHost}
    onExecutionControls={() => {
      setControlsLoaded(true);
      controlDialog.current?.showModal();
    }} />;

  return (
    <div
      id={`run-card-${run.id}`}
      className="run-editor-card rounded-lg border p-4"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      {run.status === "pending" && run.batches.length === 0 && actionHost ? <details className="rounded-md border p-3" style={{borderColor:"var(--border)"}}><summary className="cursor-pointer text-sm">审片与批注（尚未交付媒体）</summary>{review}</details> : review}

      <dialog className="studio-tool-dialog run-control-dialog" ref={controlDialog} aria-labelledby={`run-controls-${run.id}`}>
        <header>
          <div><p className="review-eyebrow">执行单 #{run.id}</p><h2 id={`run-controls-${run.id}`}>执行控制</h2></div>
          <form method="dialog"><button type="submit" autoFocus>返回审片 ×</button></form>
        </header>
        {controlsLoaded ? <div className="studio-tool-content">
          <div className="run-control-sections" role="group" aria-label="执行控制分区">
            {controlSections.map(item => <button type="button" key={item.key} className="app-button" aria-pressed={section === item.key}
              onClick={() => { setSection(item.key); if (item.key === "receipts") setReceiptsVisited(true); }}>{item.label}</button>)}
          </div>
          <div hidden={section !== "mode"}><RunModePanel run={run} /></div>
          <div hidden={section !== "intent"}><IntentPanel run={run} autoOpen={humanFocus?.task.kind === "intent"} /></div>
          {receiptsVisited ? <div hidden={section !== "receipts"}><RunReceipts projectId={run.project_id} /></div> : null}
          <div hidden={section !== "delivery"}>
      <details className="run-editor-facts"><summary>执行信息 · {run.scene_count} 个镜头 · {run.batches.length} 批交付</summary>
      <div className="run-editor-title flex flex-wrap items-center gap-2">
        <p className="font-display min-w-0 text-lg font-bold">{run.title}</p>
        <RunStatusBadge status={run.status} />
        <Badge>{run.project_name}</Badge>
        {run.blocking_annotation_count > 0 ? (
          <Badge tone="danger">未处理批注 {run.blocking_annotation_count}</Badge>
        ) : null}
        <span className="text-xs" style={{ color: "var(--dim)" }}>
          建于 {fmtDate(run.created_at)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <Chip accent>快照：{run.scene_count} 个场景</Chip>
        {run.drift === "drifted" ? (
          <Badge tone="danger">已漂移 · 规划已变更</Badge>
        ) : run.drift === "same" ? (
          <Chip>与当前规划一致</Chip>
        ) : null}
        <Chip>设计系统：{run.design_system_name ?? "未选"}</Chip>
        <Chip>checks {run.checks.length} 条</Chip>
        <Chip>交付批次 {run.batches.length} 批</Chip>
        {run.claimed_by ? <Chip>领取：{run.claimed_by}</Chip> : null}
      </div>

      <p className="font-mono2 mt-2 text-xs" style={{ color: "var(--dim)" }}>
        {run.claimed_at ? `领取 ${fmtDate(run.claimed_at)}` : ""}
        {run.started_at ? ` · 开始 ${fmtDate(run.started_at)}` : ""}
        {run.finished_at ? ` · 结束 ${fmtDate(run.finished_at)}` : ""}
      </p>
      </details>

      {run.status === "done" ? (
        <div className="mt-3 space-y-2 text-sm">
          <p>
            <span className="font-semibold" style={{ color: "var(--dim)" }}>
              执行摘要：
            </span>
            <span className="whitespace-pre-wrap">{run.summary}</span>
          </p>
          {run.outputs.length > 0 ? (
            <div>
              <p className="font-semibold" style={{ color: "var(--dim)" }}>
                产物
              </p>
              <ul className="mt-1 space-y-1">
                {run.outputs.map((o, i) => (
                  <li key={i} className="font-mono2 text-xs">
                    <OutputReference label={o.label} reference={o.ref} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {run.check_results.length > 0 ? (
            <div>
              <p className="font-semibold" style={{ color: "var(--dim)" }}>
                验收结果（{run.check_results.filter((c) => c.result === "pass").length}/
                {run.check_results.length} 通过）
              </p>
              <ul className="mt-1 space-y-1">
                {run.check_results.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-2 text-sm">
                    <Badge tone={c.result === "pass" ? "ok" : "danger"}>
                      {c.result === "pass" ? "✓ 通过" : "✗ 未通过"}
                    </Badge>
                    <span className="min-w-0">{c.check}</span>
                    {c.note ? (
                      <span style={{ color: "var(--dim)" }}>（{c.note}）</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {run.status === "failed" ? (
        <p className="mt-3 text-sm">
          <span className="font-semibold" style={{ color: "var(--danger)" }}>
            失败原因：
          </span>
          <span className="whitespace-pre-wrap">{run.failure_reason}</span>
        </p>
      ) : null}

      <details className="mt-4 rounded-md border p-3" style={{ borderColor: "var(--border)" }}>
        <summary className="cursor-pointer text-sm" style={{ color: "var(--dim)" }}>批次交付与高级管理</summary>
        <RunCollab key={run.id} run={run} />
      </details>

      {run.status === "running" && run.blocking_annotation_count > 0 ? (
        <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
          还有 {run.blocking_annotation_count}{" "}
          条未处理批注会阻止完成执行单。请先在上方追加交付批次回应。
          {run.open_annotation_count > run.blocking_annotation_count
            ? `（另有 ${run.open_annotation_count - run.blocking_annotation_count} 条预置强调型批注不阻断完成）`
            : ""}
        </p>
      ) : null}

      {/* 状态推进区：不许跳步、不许回退，服务端同样校验 */}
      {run.status === "pending" ? (
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <div className="min-w-52 flex-1">
            <Field label="领取方 claimed_by（必填）" hint="如 Codex / 某位协作者 / 外部工具名">
              <TextInput
                aria-label={`执行单${run.id}领取方`}
                value={claimedBy}
                onChange={(e) => setClaimedBy(e.target.value)}
              />
            </Field>
          </div>
          <PrimaryButton
            disabled={!claimedBy.trim() || busy}
            onClick={() => claim.mutate()}
          >
            领取
          </PrimaryButton>
        </div>
      ) : null}

      {run.status === "claimed" ? (
        <div className="mt-4">
          <PrimaryButton disabled={busy} onClick={() => start.mutate()}>
            开始执行
          </PrimaryButton>
        </div>
      ) : null}

      {run.claimed_at && run.claimed_by && (run.status === "claimed" || run.status === "running") ? (
        <details className="mt-4 rounded-md border p-3" style={{borderColor:"var(--border)"}}>
          <summary className="cursor-pointer text-sm">移交给另一位执行者</summary>
          <div className="mt-3 grid gap-3">
            <Field label="新执行者"><TextInput value={handoffTo} maxLength={120} onChange={e => setHandoffTo(e.target.value)} /></Field>
            <Field label="移交理由"><TextArea value={handoffReason} maxLength={500} onChange={e => setHandoffReason(e.target.value)} /></Field>
            {run.steps.some(step => step.status === "running") ? <label className="text-sm">
              <input type="checkbox" checked={oldProcessStopped} onChange={e => setOldProcessStopped(e.target.checked)} /> 旧执行进程已停止，保留进度并暂停当前小目标
            </label> : null}
            <PrimaryButton disabled={busy || !handoffReason.trim() || !handoffTo.trim() || handoffTo.trim() === run.claimed_by}
              onClick={() => handoff.mutate()}>确认移交</PrimaryButton>
          </div>
        </details>
      ) : null}

      {run.status === "running" ? (
        <details className="mt-4 rounded-md border p-3" style={{borderColor:"var(--border)"}}><summary className="cursor-pointer text-sm" style={{color:"var(--dim)"}}>执行验收与结单（{run.checks.length} 项检查）</summary>
        <div
          className="mt-4 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
        >
          <p className="text-sm font-semibold">结单收据</p>
          <div className="mt-3 grid gap-3">
            <Field label="补充说明（可选，留空自动生成摘要）">
              <TextArea
                aria-label={`执行单${run.id}执行摘要`}
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </Field>
            {latestBatch && closeout.outputs.length > 0 ? <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={manualCloseout} onChange={e => setManualCloseout(e.target.checked)} />
              手动选择产物和验收结果
            </label> : null}
            {reuseBatch ? <div className="space-y-1 text-sm">
              <p>复用最新批次：{closeout.outputs.map(o => o.label).join("、")}</p>
              <p>带依据的检查：{closeout.check_results.length}/{run.checks.length}</p>
              {closeout.missing.length ? <p role="status">请先在最新批次补齐检查依据：{closeout.missing.join("、")}</p> : null}
              {closeout.failed.length ? <p role="status">请先处理未通过项：{closeout.failed.join("、")}</p> : null}
            </div> : <>
            <div>
              <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                产物 outputs（至少一项：名称 + 引用/路径）
              </span>
              <div className="space-y-2">
                {outputs.map((o, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <div className="min-w-36 flex-1">
                      <TextInput
                        aria-label={`执行单${run.id}产物${i + 1}名称`}
                        placeholder="如 成片 v1"
                        value={o.label}
                        onChange={(e) =>
                          setOutputs((rows) =>
                            rows.map((x, j) =>
                              j === i ? { ...x, label: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="min-w-52 flex-[2]">
                      <TextInput
                        aria-label={`执行单${run.id}产物${i + 1}引用`}
                        placeholder="如 deliverables/film-v1.mp4"
                        value={o.ref}
                        onChange={(e) =>
                          setOutputs((rows) =>
                            rows.map((x, j) =>
                              j === i ? { ...x, ref: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <GhostButton
                      danger
                      ariaLabel={`删除执行单${run.id}产物${i + 1}`}
                      onClick={() =>
                        setOutputs((rows) => rows.filter((_, j) => j !== i))
                      }
                    >
                      删除
                    </GhostButton>
                  </div>
                ))}
                <GhostButton
                  onClick={() =>
                    setOutputs((rows) => [...rows, { label: "", ref: "" }])
                  }
                >
                  ＋ 加一项产物
                </GhostButton>
              </div>
            </div>
            <div>
              <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                验收结果 checkResults（须逐项覆盖快照全部 {run.checks.length} 条 checks，缺项会被服务端拒绝）
              </span>
              {run.checks.length === 0 ? (
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  这张执行单的快照里没有 checks，可直接完成。
                </p>
              ) : (
                <ul className="space-y-2">
                  {run.checks.map((c) => (
                    <li key={c} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 text-sm">{c}</span>
                      <div className="w-28 shrink-0">
                        <Select
                          aria-label={`验收项结果：${c}`}
                          value={checkRows[c]?.result ?? ""}
                          onChange={(e) =>
                            setCheckRows((rows) => ({
                              ...rows,
                              [c]: {
                                result: e.target.value as "" | "pass" | "fail",
                                note: rows[c]?.note ?? "",
                              },
                            }))
                          }
                        >
                          <option value="">请选择结果</option>
                          <option value="pass">✓ 通过</option>
                          <option value="fail">✗ 未通过</option>
                        </Select>
                      </div>
                      <div className="min-w-40 flex-1">
                        <TextInput
                          aria-label={`验收项备注：${c}`}
                          placeholder="备注（可选）"
                          value={checkRows[c]?.note ?? ""}
                          onChange={(e) =>
                            setCheckRows((rows) => ({
                              ...rows,
                              [c]: {
                                result: rows[c]?.result ?? "",
                                note: e.target.value,
                              },
                            }))
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            </>}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              disabled={busy || (reuseBatch ? !!(closeout.missing.length || closeout.failed.length) : !outputsValid || manualChecks.length !== run.checks.length)}
              onClick={() => complete.mutate()}
            >
              完成并回写收据
            </PrimaryButton>
          </div>
          <div
            className="mt-4 border-t pt-3"
            style={{ borderColor: "var(--border)" }}
          >
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-52 flex-1">
                <Field label="或标记失败：失败原因（必填）">
                  <TextInput
                    aria-label={`执行单${run.id}失败原因`}
                    value={failureReason}
                    onChange={(e) => setFailureReason(e.target.value)}
                  />
                </Field>
              </div>
              <GhostButton danger onClick={() => failureReason.trim() && fail.mutate()}>
                标记失败
              </GhostButton>
            </div>
          </div>
        </div>
        </details>
      ) : null}

      {err ? (
        <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
          {err}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <GhostButton onClick={() => setShowJson(!showJson)}>
          {showJson ? "收起任务包快照" : "查看任务包快照 JSON"}
        </GhostButton>
        {onDelete && <GhostButton danger onClick={onDelete}>删除执行单</GhostButton>}
      </div>
      {showJson ? (
        <pre
          className="font-mono2 mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-md p-3 text-xs"
          style={{ background: "var(--surface2)" }}
        >
          {(() => {
            try {
              return JSON.stringify(JSON.parse(run.task_pack_json), null, 2);
            } catch {
              return run.task_pack_json;
            }
          })()}
        </pre>
      ) : null}
          </div>
        </div> : null}
      </dialog>
    </div>
  );
}
