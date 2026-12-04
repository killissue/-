// 意图面板（意图内核 P0 的界面入口，随双模式第一阶段加入）：项目的意图契约、不变量与可调项，
// 以及本执行单的受控修改。确认契约、批准或驳回修改是用户决定，AI 只起草和回报。
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import { Badge, fmtDate, GhostButton, PrimaryButton, TextInput, type Run } from "../../app/shared";

const intentStatus: Record<string, string> = { proposed: "待确认", confirmed: "已确认", superseded: "已替代", rejected: "已驳回" };
const changeStatus: Record<string, string> = { planned: "已登记", needs_approval: "待确认", verified: "已通过", failed: "失败", cancelled: "已取消" };

function IntentDetail({ id }: { id: number }) {
  const query = useQuery({ queryKey: ["intent-contract", id], queryFn: () => api.getIntentContract({ id }) });
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: (decision: "confirm" | "reject") => api.confirmIntentContract({ id, expected_updated_at: query.data!.contract.updated_at, decision, note: note.trim() }),
    onSuccess: () => void query.refetch(),
  });
  if (query.isPending) return <p className="text-xs" style={{ color: "var(--dim)" }}>正在读取…</p>;
  if (query.isError) return <p role="alert" className="text-xs">{query.error.message}</p>;
  const { contract, index_state } = query.data;
  return (
    <div className="mt-2 grid gap-1 text-xs">
      <p>{contract.purpose}</p>
      <p className="font-bold">不变量（本次任务必须保持）</p>
      <ul>{contract.invariants.map(item => <li key={item.id}>· {item.text}<span style={{ color: "var(--dim)" }}>（{item.id}）</span></li>)}</ul>
      {contract.adjustable.length ? <>
        <p className="font-bold">可调项</p>
        <ul>{contract.adjustable.map(item => <li key={item.key}>· {item.key}{item.description ? `（${item.description}）` : ""}：{item.value || "未设"}</li>)}</ul>
      </> : null}
      {contract.index.files.length ? <p style={{ color: "var(--dim)" }}>
        源码索引：{contract.index.files.map(file => `${file.role} ${file.path}`).join("、")}
        {index_state.stale.length || index_state.missing.length ? <Badge tone="danger">索引过期 {index_state.stale.length + index_state.missing.length} 个文件</Badge> : null}
      </p> : null}
      {contract.status === "proposed" ? <div className="mt-1 flex flex-wrap items-center gap-2">
        <TextInput aria-label="确认说明" placeholder="说明（可选）" value={note} maxLength={1000} onChange={event => setNote(event.target.value)} />
        <PrimaryButton disabled={decide.isPending} onClick={() => decide.mutate("confirm")}>确认契约</PrimaryButton>
        <GhostButton danger disabled={decide.isPending} onClick={() => decide.mutate("reject")}>驳回</GhostButton>
      </div> : null}
      {decide.error ? <p role="alert">{decide.error.message}</p> : null}
      <details>
        <summary className="cursor-pointer">变更记录（{contract.history.length}）</summary>
        <ul style={{ color: "var(--dim)" }}>{[...contract.history].reverse().map((item, index) => <li key={item.at + index}>
          {fmtDate(item.at)} · {item.kind}{item.note ? ` · ${item.note}` : ""}
          {Object.keys(item.changes).length ? ` · ${Object.entries(item.changes).map(([key, value]) => `${key}: ${value.from} → ${value.to}`).join("；")}` : ""}
        </li>)}</ul>
      </details>
    </div>
  );
}

function ChangeCompare({ id }: { id: number }) {
  const query = useQuery({ queryKey: ["change-compare", id], queryFn: () => api.compareChange({ id }) });
  if (query.isPending) return <p style={{ color: "var(--dim)" }}>正在对照…</p>;
  if (query.isError) return <p role="alert">{query.error.message}</p>;
  const data = query.data;
  const changed = data.files.filter(file => file.status !== "unchanged");
  return (
    <div className="mt-1 grid gap-1">
      <p style={{ color: "var(--dim)" }}>修改前快照 {fmtDate(data.snapshot_at)} · 改动 {changed.length} / {data.files.length} 个文件{data.reverted ? ` · 已于 ${fmtDate(data.reverted.at)} 回退` : ""}</p>
      {data.other_controls_touched.length ? <p style={{ color: "var(--danger, #c0392b)" }}>⚠ 差异里出现了本次不该改的参数：{data.other_controls_touched.map(item => `${item.key}（${item.file}）`).join("、")}</p> : null}
      {data.unreported_files.length ? <p style={{ color: "var(--danger, #c0392b)" }}>⚠ 实际改了但没回报：{data.unreported_files.join("、")}</p> : null}
      {data.claimed_unchanged.length ? <p style={{ color: "var(--danger, #c0392b)" }}>⚠ 回报改了但实际没变：{data.claimed_unchanged.join("、")}</p> : null}
      {changed.map(file => <details key={file.path}>
        <summary className="cursor-pointer">{file.path} · {({ modified: "修改", created: "新建", deleted: "删除", unchanged: "未变" } as const)[file.status]} · +{file.added_lines} −{file.removed_lines}</summary>
        <pre className="font-mono2 max-h-64 overflow-auto whitespace-pre-wrap text-xs">{file.diff}</pre>
      </details>)}
    </div>
  );
}

function ChangeRow({ change }: { change: { id: number; target: string; status: string; change_keys: string[]; approval_reasons: string[]; updated_at: string } }) {
  const [note, setNote] = useState("");
  const [comparing, setComparing] = useState(false);
  const [reverting, setReverting] = useState(false);
  const revert = useMutation({
    mutationFn: () => api.revertChange({ id: change.id, expected_updated_at: change.updated_at, note: note.trim() }),
    onSuccess: () => setReverting(false),
  });
  const canRevert = ["planned", "needs_approval", "failed"].includes(change.status);
  const resolve = useMutation({
    mutationFn: (decision: "approve" | "reject" | "cancel") => api.resolveChangeRequest({ id: change.id, expected_updated_at: change.updated_at, decision, note: note.trim() }),
  });
  return (
    <li className="mt-1">
      #{change.id} {change.target} · 改 {change.change_keys.join("、")} · <Badge tone={change.status === "verified" ? "ok" : change.status === "failed" ? "danger" : "dim"}>{changeStatus[change.status] ?? change.status}</Badge>
      {change.approval_reasons.length ? <span style={{ color: "var(--dim)" }}>（{change.approval_reasons.join("；")}）</span> : null}
      {change.status === "needs_approval" || change.status === "planned" || canRevert ? <div className="mt-1 flex flex-wrap items-center gap-2">
        <TextInput aria-label="处理说明" placeholder="处理说明（必填）" value={note} maxLength={1000} onChange={event => setNote(event.target.value)} />
        {change.status === "failed" ? null : change.status === "needs_approval" ? <>
          <PrimaryButton disabled={!note.trim() || resolve.isPending} onClick={() => resolve.mutate("approve")}>批准</PrimaryButton>
          <GhostButton danger disabled={!note.trim() || resolve.isPending} onClick={() => resolve.mutate("reject")}>驳回</GhostButton>
        </> : <GhostButton disabled={!note.trim() || resolve.isPending} onClick={() => resolve.mutate("cancel")}>取消修改</GhostButton>}
      </div> : null}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <GhostButton onClick={() => setComparing(!comparing)}>{comparing ? "收起对照" : "前后对照"}</GhostButton>
        {canRevert && !reverting ? <GhostButton danger onClick={() => setReverting(true)}>回退到修改前</GhostButton> : null}
        {reverting ? <>
          <span>回退会把允许修改的文件恢复成登记时的样子，新建的文件会删除。</span>
          <GhostButton danger disabled={!note.trim() || revert.isPending} onClick={() => revert.mutate()}>{revert.isPending ? "正在回退…" : "确认回退"}</GhostButton>
          <GhostButton onClick={() => setReverting(false)}>取消</GhostButton>
        </> : null}
      </div>
      {reverting && !note.trim() ? <p style={{ color: "var(--dim)" }}>请先在上面的说明框填写回退原因。</p> : null}
      {revert.error ? <p role="alert">{revert.error.message}</p> : null}
      {revert.data ? <p role="status">已回退：恢复 {revert.data.restored.length} 个文件，删除 {revert.data.deleted.length} 个新建文件</p> : null}
      {comparing ? <ChangeCompare id={change.id} /> : null}
      {resolve.error ? <p role="alert">{resolve.error.message}</p> : null}
    </li>
  );
}

export function IntentPanel({ run, autoOpen }: { run: Run; autoOpen?: boolean }) {
  const intents = useQuery({ queryKey: ["intent-contracts", run.project_id], queryFn: () => api.listIntentContracts({ project_id: run.project_id }) });
  const changes = useQuery({ queryKey: ["change-requests", run.id], queryFn: () => api.listChangeRequests({ run_id: run.id }) });
  const [open, setOpen] = useState<number | null>(null);
  const contracts = intents.data?.contracts ?? [];
  const pending = contracts.filter(item => item.status === "proposed").length + (changes.data?.changes.filter(item => item.status === "needs_approval").length ?? 0);
  return (
    <details open={autoOpen || undefined} className="mt-4 rounded-md border p-3" style={{ borderColor: "var(--border)" }}>
      <summary className="cursor-pointer text-sm">
        意图与受控修改 · {contracts.filter(item => item.status === "confirmed").length} 份已确认契约
        {pending ? <> · <Badge tone="accent">待你确认 {pending}</Badge></> : null}
      </summary>
      {intents.isError ? <p role="alert" className="text-xs">{intents.error.message}</p> : null}
      {!contracts.length && intents.isSuccess ? <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>这个项目还没有意图契约，AI 开始修改前会起草。</p> : null}
      <ul className="mt-2 text-xs">
        {contracts.map(item => <li key={item.id} className="mt-1">
          <button type="button" className="underline" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>
            #{item.id} {item.target} v{item.version}
          </button>{" "}
          <Badge tone={item.status === "confirmed" ? "ok" : item.status === "proposed" ? "accent" : "dim"}>{intentStatus[item.status] ?? item.status}</Badge>
          <span style={{ color: "var(--dim)" }}> · 不变量 {item.invariant_count} · 可调项 {item.adjustable_count}</span>
          {open === item.id ? <IntentDetail id={item.id} /> : null}
        </li>)}
      </ul>
      {changes.data?.changes.length ? <>
        <p className="mt-3 text-xs font-bold">本执行单的受控修改</p>
        <ul className="text-xs">{changes.data.changes.map(change => <ChangeRow key={change.id} change={change} />)}</ul>
      </> : null}
    </details>
  );
}
