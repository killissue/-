// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { Badge, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Project, type Receipt, RECEIPT_BY_LABEL, RECEIPT_VERIFIED_LABEL, type Recipe3d, type Run, RUN_STATUS_LABEL, type RunStatus, SectionTitle, Select, TextArea, TextInput, useInvalidate } from "../app/shared";
import { type StudioTool } from "../review/ReviewWorkspace";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { RunCard } from "./runs/RunCard";

// 兼容原导出：RunCollab、RunCard 与批次覆盖工具已迁到 ./runs/
export { batchCoverageBadge, type CheckRowForm, coverageInfo, RunCollab } from "./runs/RunCollab";
export { RunCard } from "./runs/RunCard";

export function RunsModule({
  focus, embedded = false, onTool, runId, onSelectRun, visible = true,
}: {
  focus?: { runId: number; nonce: number } | null; embedded?: boolean;
  onTool?: (tool: StudioTool, projectId: number) => void;
  runId: number | null; onSelectRun: (id: number | null, replace?: boolean) => void; visible?: boolean;
}) {
  const invalidate = useInvalidate();
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];
  const [projectFilter, setProjectFilter] = useState<number | "all">("all");
  const [statusFilter, setStatusFilter] = useState<RunStatus | "all">("all");
  const runs = useQuery({
    queryKey: ["runs", projectFilter, statusFilter],
    queryFn: () =>
      api.listRuns({
        ...(projectFilter !== "all" ? { project_id: projectFilter } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      }),
    enabled: visible,
  });
  const runList: Run[] = runs.data?.runs ?? [];
  const activeRun = runId ? runList.find(run => run.id === runId) : runList.find(run=>run.purpose==="production") ?? runList[0];
  useEffect(() => { if (focus) { setProjectFilter("all"); setStatusFilter("all"); } }, [focus]);
  useEffect(() => { if (visible && !runs.isPending && !runId && activeRun) onSelectRun(activeRun.id, true); }, [visible, runs.isPending, runId, activeRun?.id, onSelectRun]);

  // ----- 时刻验证收据 -----
  const [rcProjectId, setRcProjectId] = useState<number>(0);
  useEffect(() => {
    if (rcProjectId === 0 && projectList.length > 0) {
      setRcProjectId(projectList[0]?.id ?? 0);
    }
  }, [projectList, rcProjectId]);
  const addrBook = useQuery({
    queryKey: ["addresses", rcProjectId],
    queryFn: () => api.listProjectAddresses({ project_id: rcProjectId }),
    enabled: rcProjectId > 0,
  });
  const momentOptions: string[] = addrBook.data?.moments ?? [];
  const receipts = useQuery({
    queryKey: ["receipts", rcProjectId],
    queryFn: () =>
      api.listReceipts(rcProjectId > 0 ? { project_id: rcProjectId } : {}),
  });
  const receiptList: Receipt[] = receipts.data?.receipts ?? [];
  const rcRecipes = useQuery({
    queryKey: ["recipes3d", rcProjectId],
    queryFn: () => api.listRecipes3d({ project_id: rcProjectId }),
    enabled: rcProjectId > 0,
  });
  const rcRecipeList: Recipe3d[] = rcRecipes.data?.recipes ?? [];
  const [rcRecipeId, setRcRecipeId] = useState<number | "">("");
  const [rcMoment, setRcMoment] = useState("");
  const [rcBy, setRcBy] = useState<Receipt["executed_by"]>("ai");
  const [rcNote, setRcNote] = useState("");
  const [rcVerified, setRcVerified] =
    useState<Receipt["verified"]>("unverified");
  const [rcErr, setRcErr] = useState("");
  const addReceipt = useMutation({
    mutationFn: async () =>
      await api.addReceipt({
        project_id: rcProjectId,
        moment: rcMoment.trim(),
        executed_by: rcBy,
        note: rcNote.trim(),
        verified: rcVerified,
        recipe_id: rcRecipeId === "" ? null : rcRecipeId,
      }),
    onSuccess: () => {
      setRcMoment("");
      setRcNote("");
      setRcRecipeId("");
      setRcErr("");
      invalidate();
    },
    onError: (e) => setRcErr(String(e)),
  });
  const delReceipt = useMutation({
    mutationFn: async (id: number) => await api.deleteReceipt({ id }),
    onSuccess: () => invalidate(),
  });

  return (
    <div className="runs-module">
      {!embedded ? <SectionTitle>执行与审片</SectionTitle> : null}
      <p className="runs-intro mb-5 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        先查看交付画面，在具体帧或画面位置留下批注。新批次回应后可并排对照、继续跟进并确认结果。执行验收和结单操作收在各单的高级区。
      </p>

      <div className="runs-selector-row mb-5 grid gap-3 sm:grid-cols-2">
        <Field label="当前执行单"><Select aria-label="当前审片执行单" value={activeRun?.id ?? ""} onChange={event => onSelectRun(Number(event.target.value))}>{!activeRun ? <option value="">选择执行单</option> : null}{runList.map(run => <option key={run.id} value={run.id}>{run.title}</option>)}</Select></Field>
        <Field label="按项目筛选">
          <Select
            aria-label="执行单按项目筛选"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(
                e.target.value === "all" ? "all" : Number(e.target.value),
              ); onSelectRun(null, true);
            }}
          >
            <option value="all">全部项目</option>
            {projectList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="按状态筛选">
          <Select
            aria-label="执行单按状态筛选"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value as RunStatus | "all"); onSelectRun(null, true); }}
          >
            <option value="all">全部状态</option>
            {(Object.keys(RUN_STATUS_LABEL) as RunStatus[]).map((s) => (
              <option key={s} value={s}>
                {RUN_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {focus && runList.some((r) => r.id === focus.runId) ? (
        <p className="runs-focus-note mb-3 text-sm" style={{ color: "var(--accent)" }}>
          已定位到建议指向的执行单 #{focus.runId}（见下方卡片的协同批注区）。
        </p>
      ) : null}

      {runs.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : runList.length === 0 ? (
        <EmptyNote>
          还没有执行单。去「视觉规划」选一个项目，点「生成执行单」，它的任务包快照会出现在这里等待领取。
        </EmptyNote>
      ) : (
        <div className="space-y-3">
          {activeRun ? <RunCard key={activeRun.id} run={activeRun} visible={visible} onTool={onTool} /> : <EmptyNote>执行单 #{runId} 不存在或已被筛选隐藏。<button type="button" className="app-button" onClick={() => onSelectRun(null, true)}>查看当前列表</button></EmptyNote>}
        </div>
      )}

      <details className="runs-receipts"><summary>时刻验证收据与执行证据</summary>
      <p className="mb-4 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        记录某个场景时刻（如 hook.lineSettled）被实际执行过一条：谁执行的、做了什么、验证过没有。
        这些收据会汇总进该项目之后生成的任务包 receipts 段，任务包从此是「计划 + 已执行证据」。
      </p>

      <div
        className="mb-5 rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="所属项目">
            <Select
              aria-label="收据所属项目"
              value={rcProjectId}
              onChange={(e) => {
                setRcProjectId(Number(e.target.value));
                setRcRecipeId("");
              }}
            >
              {projectList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="关联三维配方（可选）" hint="该项目的三维配方，可不关联">
            <Select
              aria-label="收据关联三维配方"
              value={rcRecipeId}
              onChange={(e) =>
                setRcRecipeId(
                  e.target.value === "" ? "" : Number(e.target.value),
                )
              }
            >
              <option value="">— 不关联配方 —</option>
              {rcRecipeList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="场景时刻（必填）" hint="可下拉选取该项目的时刻标记，也可手填">
            <TextInput
              aria-label="收据场景时刻"
              placeholder="如 hook.lineSettled"
              value={rcMoment}
              onChange={(e) => setRcMoment(e.target.value)}
            />
            <div className="mt-2">
              <Select
                aria-label="从时刻标记中选取"
                value=""
                onChange={(e) => {
                  if (e.target.value) setRcMoment(e.target.value);
                }}
              >
                <option value="">— 从时刻标记中选取 —</option>
                {momentOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>
          </Field>
          <Field label="执行方">
            <Select
              aria-label="收据执行方"
              value={rcBy}
              onChange={(e) => setRcBy(e.target.value as Receipt["executed_by"])}
            >
              <option value="ai">AI 执行</option>
              <option value="human">人工执行</option>
              <option value="tool">其他工具</option>
            </Select>
          </Field>
          <Field label="验证状态">
            <Select
              aria-label="收据验证状态"
              value={rcVerified}
              onChange={(e) =>
                setRcVerified(e.target.value as Receipt["verified"])
              }
            >
              <option value="passed">✓ 验证通过</option>
              <option value="failed">✗ 验证未通过</option>
              <option value="unverified">未验证</option>
            </Select>
          </Field>
        </div>
        <div className="mt-3">
          <Field label="说明">
            <TextArea
              aria-label="收据说明"
              rows={2}
              placeholder="如：按任务包渲染了该时刻的检查帧，与规划一致"
              value={rcNote}
              onChange={(e) => setRcNote(e.target.value)}
            />
          </Field>
        </div>
        {rcErr ? (
          <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
            {rcErr}
          </p>
        ) : null}
        <div className="mt-3">
          <PrimaryButton
            disabled={rcProjectId === 0 || !rcMoment.trim() || addReceipt.isPending}
            onClick={() => addReceipt.mutate()}
          >
            登记收据
          </PrimaryButton>
        </div>
      </div>

      {receipts.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : receiptList.length === 0 ? (
        <EmptyNote>这个项目还没有时刻验证收据。</EmptyNote>
      ) : (
        <div className="space-y-2">
          {receiptList.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center gap-2 rounded-lg border px-4 py-3"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <span className="font-mono2 font-bold" style={{ color: "var(--accent)" }}>
                {r.moment}
              </span>
              <Badge
                tone={
                  r.verified === "passed"
                    ? "ok"
                    : r.verified === "failed"
                      ? "danger"
                      : "dim"
                }
              >
                {RECEIPT_VERIFIED_LABEL[r.verified]}
              </Badge>
              {r.drift ? <Badge tone="danger">漂移 · 证据基于旧版配方</Badge> : null}
              <Badge>{r.executor_text || RECEIPT_BY_LABEL[r.executed_by]}</Badge>
              <Badge>{r.project_name}</Badge>
              {r.recipe_title ? (
                <Badge tone="accent">配方：{r.recipe_title}</Badge>
              ) : null}
              {r.note ? <span className="min-w-0 text-sm">{r.note}</span> : null}
              {r.tool_chain ? (
                <span className="font-mono2 min-w-0 text-xs" style={{ color: "var(--dim)" }}>
                  工具链：{r.tool_chain}
                </span>
              ) : null}
              {r.outputs.length > 0 ? (
                <span className="font-mono2 w-full text-xs" style={{ color: "var(--dim)" }}>
                  产物：{r.outputs.map((o) => `${o.label} → ${o.ref}`).join("；")}
                </span>
              ) : null}
              <span className="text-xs" style={{ color: "var(--dim)" }}>
                {fmtDate(r.created_at)}
              </span>
              <span className="ml-auto">
                <GhostButton danger onClick={() => delReceipt.mutate(r.id)}>
                  删除
                </GhostButton>
              </span>
            </div>
          ))}
        </div>
      )}
      </details>
    </div>
  );
}
