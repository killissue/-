// 由 App.tsx 迁出（前端拆分第 2 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { Badge, Chip, EmptyNote, Field, fmtDate, GhostButton, type Lesson, LESSON_STATUS_LABEL, type LessonStatus, PrimaryButton, Select, TextArea, TextInput, useInvalidate } from "../app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { createPortal } from "react-dom";
import { lessonFeedbackLimit, type LessonDraftResult } from "../../../shared/creative-suggestions";
import { apiFetch } from "../control-auth";

async function makeLessonDraft(feedback: string): Promise<LessonDraftResult> {
  const response = await apiFetch("/api/lesson-draft", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ feedback }),
    signal: AbortSignal.timeout(50_000),
  });
  const result = await response.json() as { ok: boolean; data?: LessonDraftResult; error?: string };
  if (!response.ok || !result.ok || !result.data) throw new Error(result.error || "未能提炼经验，请重试。");
  return result.data;
}

export function LessonsModule({ headerActions }: { headerActions: HTMLDivElement | null }) {
  const invalidate = useInvalidate();
  const [filter, setFilter] = useState<LessonStatus | "all">("all");
  const lessons = useQuery({
    queryKey: ["lessons", filter],
    queryFn: () => api.listLessons(filter === "all" ? {} : { status: filter }),
  });
  const lessonList: Lesson[] = lessons.data?.lessons ?? [];

  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [rule, setRule] = useState("");
  const [why, setWhy] = useState("");
  const [check, setCheck] = useState("");
  const [triggersText, setTriggersText] = useState("");
  const [status, setStatus] = useState<LessonStatus>("candidate");
  const [failReason, setFailReason] = useState("");
  const [source, setSource] = useState("");
  const [err, setErr] = useState("");
  const [actionLesson, setActionLesson] = useState<number | null>(null);
  const [deleteLesson, setDeleteLesson] = useState<number | null>(null);
  const [failDraft, setFailDraft] = useState<{ id: number; reason: string } | null>(null);
  const [feedback, setFeedback] = useState("");
  const generalize = useMutation({ mutationFn: makeLessonDraft });
  const generated = generalize.data?.draft;
  const staleDraft = Boolean(generated && generalize.variables !== feedback.trim());
  const resetFeedback = () => { setFeedback(""); generalize.reset(); };

  const upsert = useMutation({
    mutationFn: async () =>
      await api.upsertLesson({
        id: typeof editing === "number" ? editing : undefined,
        rule: rule.trim(),
        why: why.trim(),
        check_text: check.trim(),
        triggers: triggersText
          .split(/[、,，;；\s]+/)
          .map((t) => t.trim())
          .filter(Boolean),
        status,
        fail_reason: status === "failed" ? failReason.trim() : "",
        source_project: source.trim(),
      }),
    onSuccess: () => {
      setEditing(null);
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });
  const setSt = useMutation({
    mutationFn: async (args: { id: number; status: LessonStatus; fail_reason?: string }) =>
      await api.setLessonStatus({
        id: args.id,
        status: args.status,
        fail_reason: args.fail_reason ?? "",
      }),
    onSuccess: () => {
      setFailDraft(null);
      setActionLesson(null);
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteLesson({ id }),
    onSuccess: () => { setDeleteLesson(null); setActionLesson(null); setErr(""); invalidate(); },
    onError: e => setErr(String(e)),
  });

  const startEdit = (l: Lesson) => {
    setEditing(l.id);
    setActionLesson(null);
    setDeleteLesson(null);
    setFailDraft(null);
    setRule(l.rule);
    setWhy(l.why);
    setCheck(l.check_text);
    setTriggersText(l.triggers.join("、"));
    setStatus(l.status);
    setFailReason(l.fail_reason);
    setSource(l.source_project);
    setErr("");
    resetFeedback();
  };

  const tone = (s: LessonStatus): "dim" | "ok" | "danger" =>
    s === "verified" ? "ok" : s === "failed" ? "danger" : "dim";

  return (
    <div>
      {/* 视觉上不再重复显示“经验沉淀”（顶栏子选项本身已经是这个文字），但页面语义
         标题（heading 角色）必须保留，用 sr-only 只隐藏视觉呈现，不去掉语义结构。
         “记一条经验”按钮通过 createPortal 挂到顶栏右侧的操作区容器，和下面分栏文字
         横向对齐，点击逻辑（重置整套表单字段）原样保留在本组件里，没有提升到外层。 */}
      <h2 className="sr-only">经验沉淀</h2>
      {headerActions ? createPortal(
        <PrimaryButton
          onClick={() => {
            setEditing("new");
            setRule("");
            setWhy("");
            setCheck("");
            setTriggersText("");
            setStatus("candidate");
            setFailReason("");
            setSource("");
            setErr("");
            resetFeedback();
          }}
        >
          ＋ 记一条经验
        </PrimaryButton>,
        headerActions,
      ) : null}

      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="按状态筛选经验">
        {(["all", "candidate", "verified", "failed"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={filter === s}
            onClick={() => setFilter(s)}
            className="rounded-full border px-4 py-1.5 text-sm"
            style={{
              borderColor: filter === s ? "var(--accent)" : "var(--border)",
              color: filter === s ? "var(--accent)" : "var(--text)",
              background: filter === s ? "var(--surface2)" : "transparent",
            }}
          >
            {s === "all" ? "全部" : LESSON_STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {editing !== null ? (
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
        >
          <p className="font-display mb-3 text-lg font-bold">
            {editing === "new" ? "新经验" : "编辑经验"}
          </p>
          <div className="grid gap-3">
            <details className="rounded-md border p-3" style={{ borderColor: "var(--border)" }}>
              <summary className="cursor-pointer font-semibold">从反馈提炼可复用经验</summary>
              <div className="mt-3 grid gap-3">
                <Field label="原始反馈或案例" hint="可写画面问题、试过的调整和对照结果。生成时会将此段文字发送给 Codex。">
                  <TextArea aria-label="原始反馈或案例" rows={3} maxLength={lessonFeedbackLimit} value={feedback}
                    placeholder="例如这个画面希望陶瓷有更清楚的高光，目前还没有对照试拍。" onChange={event => setFeedback(event.target.value)} />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <GhostButton disabled={!feedback.trim() || generalize.isPending} onClick={() => generalize.mutate(feedback.trim())}>AI 提炼经验</GhostButton>
                  {generalize.isPending ? <progress aria-label="正在提炼经验" className="w-20" /> : null}
                </div>
                <p className="text-sm" style={{ color: "var(--dim)" }} role="status">{generalize.data?.notice ??
                  (staleDraft ? "案例文字已有更新，请重新提炼。" : generated ? "候选经验草稿已生成。" : "")}</p>
                {generalize.isError ? <p className="text-sm" role="alert" style={{ color: "var(--danger)" }}>{generalize.error.message}</p> : null}
                {generated ? <>
                  <dl className="grid gap-2 text-sm">
                    <div><dt className="font-semibold">可复用规则</dt><dd>{generated.rule}</dd></div>
                    <div><dt className="font-semibold">原因与证据</dt><dd>{generated.why}</dd></div>
                    <div><dt className="font-semibold">验收方法</dt><dd>{generated.check_text}</dd></div>
                    <div><dt className="font-semibold">触发词</dt><dd>{generated.triggers.join("、")}</dd></div>
                  </dl>
                  <div><GhostButton disabled={staleDraft || generalize.isPending || upsert.isPending} onClick={() => {
                    setRule(generated.rule);
                    setWhy(`${generated.why}\n\n案例反馈\n${generalize.variables}`);
                    setCheck(generated.check_text);
                    setTriggersText(generated.triggers.join("、"));
                    setStatus("candidate");
                  }}>带入经验表单</GhostButton></div>
                </> : null}
              </div>
            </details>
            <Field label="规则 Rule（必填）" hint="写遇到什么情况、先检查哪些变量、如何据此决定。">
              <TextArea aria-label="经验规则" rows={2} value={rule} onChange={(e) => setRule(e.target.value)} />
            </Field>
            <Field label="为什么 Why（必填）" hint="说明原因，并保留案例反馈或可核对的来源。">
              <TextArea aria-label="经验为什么" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} />
            </Field>
            <Field label="怎么验 Check（必填）" hint="写清对照条件、可观察结果和适用边界。">
              <TextArea aria-label="经验怎么验" rows={2} value={check} onChange={(e) => setCheck(e.target.value)} />
            </Field>
            <Field
              label="触发词 triggers"
              hint="用顿号 / 逗号分隔；生成任务包时以场景文本匹配——已验证命中自动带入包、失败命中作反模式警告、候选不带入"
            >
              <TextInput
                aria-label="经验触发词"
                placeholder="如 尾帧、拼接、视频段"
                value={triggersText}
                onChange={(e) => setTriggersText(e.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="状态">
                <Select aria-label="经验状态" value={status} onChange={(e) => setStatus(e.target.value as LessonStatus)}>
                  <option value="candidate">候选</option>
                  <option value="verified">已验证</option>
                  <option value="failed">失败</option>
                </Select>
              </Field>
              <Field label="来源项目">
                <TextInput aria-label="经验来源项目" value={source} onChange={(e) => setSource(e.target.value)} />
              </Field>
            </div>
            {status === "failed" ? (
              <Field label="失败原因（必填）">
                <TextArea aria-label="经验失败原因" rows={2} value={failReason} onChange={(e) => setFailReason(e.target.value)} />
              </Field>
            ) : null}
          </div>
          {err ? (
            <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
          ) : null}
          <div className="mt-4 flex gap-2">
            <PrimaryButton
              disabled={
                !rule.trim() || !why.trim() || !check.trim() ||
                (status === "failed" && !failReason.trim()) || upsert.isPending
              }
              onClick={() => upsert.mutate()}
            >
              保存经验
            </PrimaryButton>
            <GhostButton onClick={() => setEditing(null)}>取消</GhostButton>
          </div>
        </div>
      ) : null}

      {lessons.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : lessonList.length === 0 ? (
        <EmptyNote>这个状态下还没有经验条目。</EmptyNote>
      ) : (
        <div className="space-y-3">
          {lessonList.map((l) => (
            <div
              key={l.id}
              className="lesson-record rounded-lg border p-4"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={tone(l.status)}>{LESSON_STATUS_LABEL[l.status]}</Badge>
                {l.source_project ? <Badge>{l.source_project}</Badge> : null}
                <span className="text-xs" style={{ color: "var(--dim)" }}>
                  {fmtDate(l.created_at)}
                </span>
              </div>
              <dl className="mt-3 space-y-2 text-sm">
                <div>
                  <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--accent)" }}>RULE</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-base">{l.rule}</dd>
                </div>
                <div>
                  <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--dim)" }}>WHY</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap">{l.why}</dd>
                </div>
                <div>
                  <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--dim)" }}>CHECK</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap">{l.check_text}</dd>
                </div>
                {l.status === "failed" && l.fail_reason ? (
                  <div>
                    <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--danger)" }}>失败原因</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap">{l.fail_reason}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="font-mono2 text-xs font-bold" style={{ color: "var(--dim)" }}>触发词 TRIGGERS</dt>
                  <dd className="mt-1">
                    {l.triggers.length > 0 ? (
                      <span className="flex flex-wrap gap-1.5">
                        {l.triggers.map((t) => (
                          <Chip key={t}>{t}</Chip>
                        ))}
                      </span>
                    ) : (
                      <span style={{ color: "var(--dim)" }}>
                        未设置（不会被任务包自动带入）
                      </span>
                    )}
                  </dd>
                </div>
              </dl>

              {failDraft?.id === l.id ? (
                <div className="mt-3 rounded-md border p-3" style={{ borderColor: "var(--danger)", background: "var(--surface2)" }}>
                  <Field label="失败原因（必填）">
                    <TextArea
                      aria-label="转失败的原因"
                      rows={2}
                      value={failDraft.reason}
                      onChange={(e) => setFailDraft({ id: l.id, reason: e.target.value })}
                    />
                  </Field>
                  <div className="mt-2 flex gap-2">
                    <PrimaryButton
                      disabled={!failDraft.reason.trim() || setSt.isPending}
                      onClick={() => setSt.mutate({ id: l.id, status: "failed", fail_reason: failDraft.reason.trim() })}
                    >
                      确认转失败
                    </PrimaryButton>
                    <GhostButton onClick={() => setFailDraft(null)}>取消</GhostButton>
                  </div>
                </div>
              ) : (
                <div className="lesson-record-controls">
                  <GhostButton onClick={() => startEdit(l)}>编辑</GhostButton>
                  <details className="lesson-record-more" open={actionLesson===l.id} onToggle={event=>{
                    if(event.currentTarget.open) setActionLesson(l.id);
                    else {setActionLesson(previous=>previous===l.id?null:previous); setDeleteLesson(previous=>previous===l.id?null:previous);}
                  }}>
                    <summary className="app-button">更多操作</summary>
                    <div className="lesson-record-menu" role="group" aria-label="这条经验的状态和删除">
                      {l.status !== "candidate" ? <GhostButton disabled={setSt.isPending} onClick={() => setSt.mutate({ id: l.id, status: "candidate" })}>转候选</GhostButton> : null}
                      {l.status !== "verified" ? <GhostButton disabled={setSt.isPending} onClick={() => setSt.mutate({ id: l.id, status: "verified" })}>转已验证</GhostButton> : null}
                      {l.status !== "failed" ? <GhostButton danger onClick={() => setFailDraft({ id: l.id, reason: "" })}>转失败</GhostButton> : null}
                      {deleteLesson===l.id ? <div className="lesson-delete-confirm" role="group" aria-label="确认删除经验">
                        <span>删除这条经验？</span>
                        <GhostButton danger disabled={del.isPending} onClick={() => del.mutate(l.id)}>确认删除</GhostButton>
                        <GhostButton disabled={del.isPending} onClick={() => setDeleteLesson(null)}>取消</GhostButton>
                        {del.error?<p role="alert">{del.error.message}</p>:null}
                      </div> : <GhostButton danger onClick={() => {del.reset(); setDeleteLesson(l.id);}}>删除</GhostButton>}
                    </div>
                  </details>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
