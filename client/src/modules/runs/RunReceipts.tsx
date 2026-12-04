import { api } from "../../api";
import { Badge, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Project, type Receipt, RECEIPT_BY_LABEL, RECEIPT_VERIFIED_LABEL, type Recipe3d, Select, TextArea, TextInput, useInvalidate } from "../../app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

export function RunReceipts({ projectId }: { projectId?: number }) {
  const invalidate = useInvalidate();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.listProjects({}) });
  const projectList: Project[] = projects.data?.projects ?? [];
  // ----- 画面时刻验证记录 -----
  const [rcProjectId, setRcProjectId] = useState<number>(projectId ?? 0);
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
    <section aria-label="画面时刻验证记录">
      <h3 className="mb-2 text-base font-semibold">画面时刻验证记录</h3>
      <p className="mb-4 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        记录具体画面时刻的执行者、依据和验证结果。后续制作任务会附上本项目的验证记录。
      </p>

      <div
        className="mb-5 rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="所属项目">
            <Select
              aria-label="验证记录所属项目"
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
              aria-label="验证记录关联三维配方"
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
              aria-label="验证记录场景时刻"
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
              aria-label="验证记录执行方"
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
              aria-label="验证记录状态"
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
              aria-label="验证记录说明"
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
            保存验证记录
          </PrimaryButton>
        </div>
      </div>

      {receipts.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : receiptList.length === 0 ? (
        <EmptyNote>这个项目还没有画面时刻验证记录。</EmptyNote>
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
    </section>
  );
}
