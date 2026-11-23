// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { OutputReference } from "../OutputReference";
import { api } from "../api";
import { type Annotation, ANNOTATION_KIND_LABEL, ANNOTATION_STATUS_LABEL, Badge, type Capability, Chip, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Project, type Receipt, RECEIPT_BY_LABEL, RECEIPT_VERIFIED_LABEL, type Recipe3d, type Run, RUN_STATUS_LABEL, type RunBatch, type RunStatus, RunStatusBadge, SectionTitle, Select, TextArea, TextInput, useInvalidate } from "../app/shared";
import { ReviewWorkspace, type StudioTool } from "../review/ReviewWorkspace";
import { IntentPanel } from "./runs/IntentPanel";
import { RunModePanel } from "./runs/RunModePanel";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

export type CheckRowForm = { result: "pass" | "fail"; note: string };

// 批次覆盖派生徽标（纯展示，不存数据）：同一执行单内，较晚批次的 covers 与较早批次交叠时——
// 较早批次的 covers 被后续批次完全覆盖 →「已被 #N 替代」；部分交叠 →「部分被覆盖（#N）」。
// #N 为覆盖它的最近（最晚）一个有交叠的后续批次序号（时间线序号，从 1 起）。
// 视频按段链式生产时，重渲前段会让旧批次失效，时间线靠这个徽标一眼分清现行版本。
export function coverageInfo(
  batches: RunBatch[],
  idx: number,
): { kind: "full" | "partial"; by: number } | null {
  const me = batches[idx];
  if (!me || me.covers.length === 0) return null;
  const mine = new Set(me.covers);
  const covered = new Set<string>();
  let nearest = -1;
  for (let j = idx + 1; j < batches.length; j++) {
    const b = batches[j];
    if (!b) continue;
    let hit = false;
    for (const c of b.covers) {
      if (mine.has(c)) {
        covered.add(c);
        hit = true;
      }
    }
    if (hit) nearest = j;
  }
  if (covered.size === 0 || nearest < 0) return null;
  return { kind: covered.size >= mine.size ? "full" : "partial", by: nearest };
}

export function batchCoverageBadge(batches: RunBatch[], idx: number): string | null {
  const info = coverageInfo(batches, idx);
  if (!info) return null;
  if (info.kind === "full") return `已被 #${info.by + 1} 替代`;
  return `部分被覆盖（#${info.by + 1}）`;
}

export function RunCollab({
  run,
  prefill,
}: {
  run: Run;
  prefill?: { address: string; batchId: string; nonce: number } | null;
}) {
  const invalidate = useInvalidate();
  const canCollab = run.status === "claimed" || run.status === "running";
  const anns = useQuery({
    queryKey: ["annotations", run.id],
    queryFn: () => api.listAnnotations({ run_id: run.id }),
  });
  const annList: Annotation[] = anns.data?.annotations ?? [];
  const openAnns = annList.filter((a) => a.status === "open");
  const addressedAnns = annList.filter((a) => a.status === "addressed");
  const resolvedAnns = annList.filter((a) => a.status === "resolved");

  // ----- 追加批次表单 -----
  const [bNote, setBNote] = useState("");
  const [bOutputs, setBOutputs] = useState<{ label: string; ref: string }[]>([
    { label: "", ref: "" },
  ]);
  const [bCovers, setBCovers] = useState("");
  const [bResponds, setBResponds] = useState<number[]>([]);
  const [bResponseVersions, setBResponseVersions] = useState<Record<string, number>>({});
  const [bErr, setBErr] = useState("");
  const [bMsg, setBMsg] = useState("");
  const addBatch = useMutation({
    mutationFn: async () =>
      await api.addRunBatch({
        run_id: run.id,
        note: bNote.trim(),
        outputs: bOutputs
          .map((o) => ({ label: o.label.trim(), ref: o.ref.trim() }))
          .filter((o) => o.label || o.ref),
        covers: bCovers
          .split(/[,，、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        responds_to: bResponds,
        response_versions: bResponseVersions,
      }),
    onSuccess: (r) => {
      setBErr("");
      setBMsg(
        `已追加批次 ${r.batch_id}（本单第 ${r.batch_count} 批）${bResponds.length > 0 ? `，已回应 ${bResponds.length} 条批注` : ""}。`,
      );
      setBNote("");
      setBOutputs([{ label: "", ref: "" }]);
      setBCovers("");
      setBResponds([]);
      setBResponseVersions({});
      invalidate();
    },
    onError: (e) => setBErr(String(e)),
  });
  const bOutputsValid =
    bOutputs.some((o) => o.label.trim() && o.ref.trim()) &&
    bOutputs.every((o) => (o.label.trim() ? !!o.ref.trim() : !o.ref.trim()));

  // ----- 新建批注表单 -----
  const outputLabels = [
    ...new Set([
      ...run.batches.flatMap((b) => b.outputs.map((o) => o.label)),
      ...run.outputs.map((o) => o.label),
    ]),
  ].filter(Boolean);
  const [aBatch, setABatch] = useState("");
  const [aOutput, setAOutput] = useState("");
  const [aAddress, setAAddress] = useState("");
  const [aKind, setAKind] = useState<Annotation["kind"]>("problem");
  const [aText, setAText] = useState("");
  const [aPrompt, setAPrompt] = useState("");
  const [aSkill, setASkill] = useState("");
  const [aErr, setAErr] = useState("");
  const [aMsg, setAMsg] = useState("");
  // 时间线点选预填：把反查到的地址与批次带进表单
  useEffect(() => {
    if (!prefill) return;
    setAAddress(prefill.address);
    if (prefill.batchId) setABatch(prefill.batchId);
    setAMsg(`时间线已预填地址 ${prefill.address}，补上批注内容（可加提示词/着重技能）后提交。`);
  }, [prefill]);
  const caps = useQuery({
    queryKey: ["capabilities"],
    queryFn: () => api.listCapabilities({}),
  });
  const capList: Capability[] = caps.data?.capabilities ?? [];
  const createAnn = useMutation({
    mutationFn: async () =>
      await api.createAnnotation({
        project_id: run.project_id,
        run_id: run.id,
        batch_id: aBatch ? aBatch : null,
        output_label: aOutput,
        address: aAddress.trim(),
        kind: aKind,
        text: aText.trim(),
        prompt: aPrompt,
        skill_id: aSkill,
      }),
    onSuccess: () => {
      setAErr("");
      setAMsg("");
      setAText("");
      setAAddress("");
      setAPrompt("");
      setASkill("");
      invalidate();
    },
    onError: (e) => setAErr(String(e)),
  });
  const setStatus = useMutation({
    mutationFn: async (v: { id: number; action: "resolve" | "reopen"; reqVersion: number }) =>
      await api.setAnnotationStatus({ id: v.id, action: v.action, expected_req_version: v.reqVersion }),
    onSuccess: () => invalidate(),
    onError: (e) => setAErr(String(e)),
  });
  // ----- 修改要求（requestVersion）：改要求 → 版本递增、回 open -----
  const [editAnnId, setEditAnnId] = useState<number | null>(null);
  const [editAnnVersion, setEditAnnVersion] = useState(0);
  const [eText, setEText] = useState("");
  const [ePrompt, setEPrompt] = useState("");
  const [eSkill, setESkill] = useState("");
  const [eErr, setEErr] = useState("");
  const [eMsg, setEMsg] = useState("");
  const updateReq = useMutation({
    mutationFn: async () =>
      await api.updateAnnotationRequirement({
        id: editAnnId ?? 0,
        expected_req_version: editAnnVersion,
        text: eText,
        prompt: ePrompt,
        skill_id: eSkill,
      }),
    onSuccess: (r) => {
      setEErr("");
      setEMsg(`已更新要求到 v${r.req_version}，该批注已回到待处理（open），旧版本的处理/确认不算数。`);
      setEditAnnId(null);
      invalidate();
    },
    onError: (e) => setEErr(String(e)),
  });
  const startEditRequirement = (a: Annotation) => {
    setEditAnnId(a.id);
    setEditAnnVersion(a.req_version);
    setEText(a.text);
    setEPrompt(a.prompt);
    setESkill(a.skill_id);
    setEErr("");
    setEMsg("");
  };

  const groups: { status: Annotation["status"]; list: Annotation[] }[] = [
    { status: "open", list: openAnns },
    { status: "addressed", list: addressedAnns },
    { status: "resolved", list: resolvedAnns },
  ];

  return (
    <div
      className="mt-4 rounded-md border p-3"
      style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold">协同批注 · 分批交付与重渲回路</p>
        {openAnns.filter((a) => a.blocking).length > 0 ? (
          <Badge tone="danger">待处理批注 {openAnns.filter((a) => a.blocking).length}</Badge>
        ) : null}
        {openAnns.filter((a) => !a.blocking).length > 0 ? (
          <Badge>预置强调 {openAnns.filter((a) => !a.blocking).length}（不阻断）</Badge>
        ) : null}
        {addressedAnns.length > 0 ? (
          <Badge tone="accent">已重渲待确认 {addressedAnns.length}</Badge>
        ) : null}
        <Badge>共 {run.batches.length} 批 · {annList.length} 条批注</Badge>
      </div>
      <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
        AI 做完一部分就追加一批交付，人立刻对已交付的部分标记/批注；AI
        只按批注追加新批次重渲，不必等整单完成。还有未处理（open）批注时，执行单不能完成。
      </p>
      {eMsg ? (
        <p className="mt-2 text-sm" style={{ color: "var(--ok)" }}>
          {eMsg}
        </p>
      ) : null}
      {eErr && editAnnId === null ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
          {eErr}
        </p>
      ) : null}

      {/* 批次时间线 */}
      <p className="mt-3 mb-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
        批次时间线
      </p>
      {run.batches.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          还没有交付批次。
          {canCollab
            ? "用下方表单追加第一批——做完一部分就交付一批。"
            : "执行单领取后即可分批交付。"}
        </p>
      ) : (
        <ol className="space-y-2">
          {run.batches.map((b, i) => {
            const coverage = batchCoverageBadge(run.batches, i);
            return (
              <li
                key={b.id}
                className="rounded-md border px-3 py-2"
                style={{ borderColor: "var(--border)", background: "var(--surface)" }}
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">
                    #{i + 1} · {b.id}
                  </span>
                  <span style={{ color: "var(--dim)" }}>{fmtDate(b.at)}</span>
                  {coverage ? (
                    <Badge tone={coverage.startsWith("已被") ? "danger" : "accent"}>
                      {coverage}
                    </Badge>
                  ) : null}
                </div>
                {b.note ? (
                  <p className="mt-1 text-sm whitespace-pre-wrap">{b.note}</p>
                ) : null}
                {b.outputs.length > 0 ? (
                  <ul className="mt-1 space-y-0.5">
                    {b.outputs.map((o, j) => (
                      <li key={j} className="font-mono2 text-xs">
                        <OutputReference label={o.label} reference={o.ref} />
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {b.covers.map((c) => (
                    <Chip key={c}>覆盖：{c}</Chip>
                  ))}
                  {b.responds_to.map((id) => (
                    <Chip key={id} accent>
                      回应批注 #{id}
                    </Chip>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* 追加批次（分批交付 / 按批注重渲） */}
      {canCollab ? (
        <div
          className="mt-3 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface)" }}
        >
          <p className="text-sm font-semibold">追加批次（AI 分批交付 / 按批注重渲）</p>
          <div className="mt-2 grid gap-3">
            <Field label="批次说明 note（可选）" hint="如：按批注 #3 重渲 seg1">
              <TextInput
                aria-label={`执行单${run.id}批次说明`}
                value={bNote}
                onChange={(e) => setBNote(e.target.value)}
              />
            </Field>
            <div>
              <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                批次产物 outputs（至少一项：名称 + 引用/路径）
              </span>
              <div className="space-y-2">
                {bOutputs.map((o, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <div className="min-w-36 flex-1">
                      <TextInput
                        aria-label={`执行单${run.id}批次产物${i + 1}名称`}
                        placeholder="如 seg1 v2"
                        value={o.label}
                        onChange={(e) =>
                          setBOutputs((rows) =>
                            rows.map((x, j) =>
                              j === i ? { ...x, label: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="min-w-52 flex-[2]">
                      <TextInput
                        aria-label={`执行单${run.id}批次产物${i + 1}引用`}
                        placeholder="如 deliverables/seg1-v2.mp4"
                        value={o.ref}
                        onChange={(e) =>
                          setBOutputs((rows) =>
                            rows.map((x, j) =>
                              j === i ? { ...x, ref: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <GhostButton
                      danger
                      ariaLabel={`删除执行单${run.id}批次产物${i + 1}`}
                      onClick={() =>
                        setBOutputs((rows) => rows.filter((_, j) => j !== i))
                      }
                    >
                      删除
                    </GhostButton>
                  </div>
                ))}
                <GhostButton
                  onClick={() => setBOutputs((rows) => [...rows, { label: "", ref: "" }])}
                >
                  ＋ 加一项产物
                </GhostButton>
              </div>
            </div>
            <Field
              label="覆盖地址 covers（可选）"
              hint="逗号分隔，如 seg1, seg2 或 hook.lineIn；后续批次覆盖同一地址时，旧批次会标「已被替代/部分被覆盖」"
            >
              <TextInput
                aria-label={`执行单${run.id}批次覆盖地址`}
                placeholder="seg1, seg2"
                value={bCovers}
                onChange={(e) => setBCovers(e.target.value)}
              />
            </Field>
            {openAnns.length > 0 ? (
              <div>
                <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                  回应批注 respondsTo（勾选后这些批注自动转为「已重渲 · 待确认」）
                </span>
                <ul className="space-y-1">
                  {openAnns.map((a) => (
                    <li key={a.id}>
                      <label className="flex min-h-9 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          aria-label={`批次回应批注${a.id}`}
                          checked={bResponds.includes(a.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setBResponds((rows) =>
                              checked
                                ? [...rows, a.id]
                                : rows.filter((x) => x !== a.id),
                            );
                            setBResponseVersions((versions) => { const next = { ...versions }; if (checked) next[String(a.id)] = a.req_version; else delete next[String(a.id)]; return next; });
                          }}
                        />
                        <span>
                          #{a.id} [{ANNOTATION_KIND_LABEL[a.kind]}]
                          {a.req_version >= 2 ? `（要求 v${a.req_version}）` : ""} {a.text}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div>
              <PrimaryButton
                disabled={!bOutputsValid || addBatch.isPending}
                onClick={() => addBatch.mutate()}
              >
                追加这一批
              </PrimaryButton>
            </div>
            {bMsg ? (
              <p className="text-sm" style={{ color: "var(--ok)" }}>
                {bMsg}
              </p>
            ) : null}
            {bErr ? (
              <p className="text-sm" style={{ color: "var(--danger)" }}>
                {bErr}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 批注区：按状态分组 */}
      <p className="mt-4 mb-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>
        批注区
      </p>
      {anns.isPending ? (
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          加载批注中…
        </p>
      ) : annList.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          还没有批注。{canCollab ? "对已交付的批次有意见就直接在下方写一条，不用等整单做完。" : ""}
        </p>
      ) : (
        <div className="space-y-3">
          {groups.map((g) =>
            g.list.length > 0 ? (
              <div key={g.status}>
                <p className="mb-1 text-xs font-semibold" style={{ color: "var(--dim)" }}>
                  {ANNOTATION_STATUS_LABEL[g.status]}（{g.list.length}）
                </p>
                <ul className="space-y-2">
                  {g.list.map((a) => (
                    <li
                      key={a.id}
                      className="rounded-md border px-3 py-2"
                      style={{ borderColor: "var(--border)", background: "var(--surface)" }}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={
                            a.kind === "problem"
                              ? "danger"
                              : a.kind === "change"
                                ? "accent"
                                : "ok"
                          }
                        >
                          {ANNOTATION_KIND_LABEL[a.kind]}
                        </Badge>
                        {a.origin === "preset" ? (
                          <Badge tone={a.prompt ? "danger" : "dim"}>
                            {a.prompt ? "预置 · 指令" : "预置 · 强调"}
                            {a.source_mark ? `（标记 ${a.source_mark}）` : ""}
                          </Badge>
                        ) : null}
                        {a.status === "open" && !a.blocking ? (
                          <Badge>不阻断完成</Badge>
                        ) : null}
                        {a.req_version >= 2 ? (
                          <Badge tone="accent">要求 v{a.req_version}</Badge>
                        ) : null}
                        {a.handled_req_version < a.req_version &&
                        a.status !== "open" ? (
                          <Badge tone="danger">
                            已处理 v{a.handled_req_version} · 已过期
                          </Badge>
                        ) : null}
                        <span className="text-xs" style={{ color: "var(--dim)" }}>
                          #{a.id} · {fmtDate(a.created_at)}
                          {a.batch_id ? ` · 批次 ${a.batch_id}` : ""}
                          {a.output_label ? ` · 产物 ${a.output_label}` : ""}
                          {a.address ? ` · 地址 ${a.address}` : ""}
                        </span>
                      </div>
                      <p className="mt-1 text-sm whitespace-pre-wrap">{a.text}</p>
                      {a.prompt ? (
                        <div
                          className="mt-2 rounded-md border px-2.5 py-2"
                          style={{ borderColor: "var(--accent-dim)", background: "var(--surface2)" }}
                        >
                          <p className="text-xs font-semibold" style={{ color: "var(--accent)" }}>
                            ◆ 提示词 prompt（重渲指令）
                          </p>
                          <p className="mt-0.5 text-sm whitespace-pre-wrap">{a.prompt}</p>
                        </div>
                      ) : null}
                      {a.skill_id ? (
                        <p className="mt-2">
                          <Badge tone="accent">
                            着重技能：{a.skill_name ?? a.skill_id}（{a.skill_id}）
                          </Badge>
                        </p>
                      ) : null}
                      <p className="font-mono2 mt-1 text-xs" style={{ color: "var(--dim)" }}>
                        {a.addressed_at ? `重渲回应 ${fmtDate(a.addressed_at)}` : ""}
                        {a.resolved_at ? ` · 确认解决 ${fmtDate(a.resolved_at)}` : ""}
                      </p>
                      {a.status === "addressed" ? (
                        <div className="mt-2">
                          <GhostButton
                            ariaLabel={`确认批注${a.id}已解决`}
                            onClick={() => setStatus.mutate({ id: a.id, action: "resolve", reqVersion: a.req_version })}
                          >
                            确认已解决
                          </GhostButton>
                        </div>
                      ) : null}
                      {a.status === "resolved" ? (
                        <div className="mt-2">
                          <GhostButton
                            danger
                            ariaLabel={`重新打开批注${a.id}`}
                            onClick={() => setStatus.mutate({ id: a.id, action: "reopen", reqVersion: a.req_version })}
                          >
                            重新打开（没修好）
                          </GhostButton>
                        </div>
                      ) : null}
                      {canCollab ? (
                        <div className="mt-2">
                          <GhostButton
                            ariaLabel={`修改批注${a.id}要求`}
                            onClick={() =>
                              editAnnId === a.id
                                ? setEditAnnId(null)
                                : startEditRequirement(a)
                            }
                          >
                            {editAnnId === a.id ? "取消修改要求" : "修改要求"}
                          </GhostButton>
                        </div>
                      ) : null}
                      {canCollab && editAnnId === a.id ? (
                        <div
                          className="mt-2 rounded-md border p-3"
                          style={{
                            borderColor: "var(--accent-dim)",
                            background: "var(--surface2)",
                          }}
                        >
                          <p className="text-sm font-semibold">
                            修改要求（当前 v{a.req_version} → v{a.req_version + 1}）
                          </p>
                          <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
                            改动 text / prompt / 技能任一项并提交后，版本号递增、批注回到待处理，旧版本的处理与确认不算数；三项都不变会被拒绝。
                          </p>
                          <div className="mt-2 grid gap-3">
                            <Field label="批注内容 text">
                              <TextArea
                                aria-label={`批注${a.id}修改要求内容`}
                                rows={2}
                                value={eText}
                                onChange={(e) => setEText(e.target.value)}
                              />
                            </Field>
                            <Field label="提示词 prompt（可选）">
                              <TextArea
                                aria-label={`批注${a.id}修改要求提示词`}
                                rows={3}
                                value={ePrompt}
                                onChange={(e) => setEPrompt(e.target.value)}
                              />
                            </Field>
                            <Field label="着重技能 skill（可选）">
                              <Select
                                aria-label={`批注${a.id}修改要求着重技能`}
                                value={eSkill}
                                onChange={(e) => setESkill(e.target.value)}
                              >
                                <option value="">不指定技能</option>
                                {capList.map((c) => (
                                  <option key={c.slug} value={c.slug}>
                                    {c.name}（{c.slug}）
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <div className="flex flex-wrap gap-2">
                              <PrimaryButton
                                disabled={updateReq.isPending}
                                onClick={() => updateReq.mutate()}
                              >
                                提交新要求（v{a.req_version + 1}）
                              </PrimaryButton>
                            </div>
                            {eErr ? (
                              <p className="text-sm" style={{ color: "var(--danger)" }}>
                                {eErr}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
        </div>
      )}

      {/* 新建批注 */}
      {canCollab ? (
        <div
          className="mt-3 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface)" }}
        >
          <p className="text-sm font-semibold">新建批注（对已交付部分即时标记）</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="所在批次（可选）">
              <Select
                aria-label={`执行单${run.id}批注所在批次`}
                value={aBatch}
                onChange={(e) => setABatch(e.target.value)}
              >
                <option value="">不指定批次（针对整单）</option>
                {run.batches.map((b, i) => (
                  <option key={b.id} value={b.id}>
                    #{i + 1} · {b.id}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="针对产物（可选）" hint="从本单各批次产物里选">
              <Select
                aria-label={`执行单${run.id}批注针对产物`}
                value={aOutput}
                onChange={(e) => setAOutput(e.target.value)}
              >
                <option value="">不指定产物</option>
                {outputLabels.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="时刻地址 address（可选）" hint="如 hook.lineIn+6">
              <TextInput
                aria-label={`执行单${run.id}批注时刻地址`}
                value={aAddress}
                onChange={(e) => setAAddress(e.target.value)}
              />
            </Field>
            <Field label="类型 kind">
              <Select
                aria-label={`执行单${run.id}批注类型`}
                value={aKind}
                onChange={(e) => setAKind(e.target.value as Annotation["kind"])}
              >
                <option value="problem">问题 problem</option>
                <option value="change">修改 change</option>
                <option value="keep">保留 keep</option>
              </Select>
            </Field>
          </div>
          <div className="mt-3">
            <Field label="批注内容 text（必填）">
              <TextArea
                aria-label={`执行单${run.id}批注内容`}
                rows={2}
                value={aText}
                onChange={(e) => setAText(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field
              label="提示词 prompt（可选）"
              hint="像插入特效一样给这一帧加重渲指令；带 prompt 的批注在时间线上画 ◆ 标记"
            >
              <TextArea
                aria-label={`执行单${run.id}批注提示词`}
                rows={3}
                placeholder="如：光流改成金色细线，速度放慢一半"
                value={aPrompt}
                onChange={(e) => setAPrompt(e.target.value)}
              />
            </Field>
            <Field
              label="着重技能 skill（可选）"
              hint="从能力中心选一条；带技能的批注在时间线上画能力名标签"
            >
              <Select
                aria-label={`执行单${run.id}批注着重技能`}
                value={aSkill}
                onChange={(e) => setASkill(e.target.value)}
              >
                <option value="">不指定技能</option>
                {capList.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}（{c.slug}）
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {aMsg ? (
            <p className="mt-2 text-sm" style={{ color: "var(--accent)" }}>
              {aMsg}
            </p>
          ) : null}
          <div className="mt-3">
            <PrimaryButton
              disabled={!aText.trim() || createAnn.isPending}
              onClick={() => createAnn.mutate()}
            >
              提交批注
            </PrimaryButton>
          </div>
          {aErr ? (
            <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
              {aErr}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-xs" style={{ color: "var(--dim)" }}>
          {run.status === "pending"
            ? "执行单领取后即可批注已交付的批次。"
            : "本执行单已终结，批注只读为历史；新一轮请开新执行单继续协同。"}
        </p>
      )}
    </div>
  );
}

export function RunCard({ run, onTool, visible = true }: { run: Run; onTool?: (tool: StudioTool, projectId: number) => void; visible?: boolean }) {
  const invalidate = useInvalidate();
  const [showJson, setShowJson] = useState(false);
  const [err, setErr] = useState("");
  const [claimedBy, setClaimedBy] = useState("");
  const [summary, setSummary] = useState("");
  const [outputs, setOutputs] = useState<{ label: string; ref: string }[]>([
    { label: "", ref: "" },
  ]);
  const [checkRows, setCheckRows] = useState<Record<string, CheckRowForm>>(
    () =>
      Object.fromEntries(
        run.checks.map((c) => [c, { result: "pass" as const, note: "" }]),
      ),
  );
  const [failureReason, setFailureReason] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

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
        summary: summary.trim(),
        outputs: outputs
          .map((o) => ({ label: o.label.trim(), ref: o.ref.trim() }))
          .filter((o) => o.label && o.ref),
        check_results: run.checks.map((c) => ({
          check: c,
          result: checkRows[c]?.result ?? "pass",
          note: checkRows[c]?.note ?? "",
        })),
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
  const del = useMutation({
    mutationFn: async () => await api.deleteRun({ id: run.id }),
    onSuccess: () => invalidate(),
    onError: onErr,
  });

  const busy =
    claim.isPending || start.isPending || complete.isPending || fail.isPending;
  const outputsValid =
    outputs.some((o) => o.label.trim() && o.ref.trim()) &&
    outputs.every((o) => (o.label.trim() ? !!o.ref.trim() : !o.ref.trim()));

  return (
    <div
      id={`run-card-${run.id}`}
      className="run-editor-card rounded-lg border p-4"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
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

      <RunModePanel run={run} />
      <IntentPanel run={run} />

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

      {run.status === "pending" && run.batches.length === 0 ? <details className="mt-4 rounded-md border p-3" style={{borderColor:"var(--border)"}}><summary className="cursor-pointer text-sm">审片与批注（尚未交付媒体）</summary><ReviewWorkspace run={run} visible={visible} onTool={tool => onTool?.(tool, run.project_id)} /></details> : <ReviewWorkspace run={run} visible={visible} onTool={tool => onTool?.(tool, run.project_id)} />}
      <details className="mt-4 rounded-md border p-3" style={{ borderColor: "var(--border)" }}>
        <summary className="cursor-pointer text-sm" style={{ color: "var(--dim)" }}>批次交付与高级管理</summary>
        <RunCollab run={run} />
      </details>

      {run.status === "running" && run.blocking_annotation_count > 0 ? (
        <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
          还有 {run.blocking_annotation_count}{" "}
          条未处理批注（阻断型）：先在上方追加重渲批次回应它们，否则「完成并回写收据」会被服务端拒绝。
          {run.open_annotation_count > run.blocking_annotation_count
            ? `（另有 ${run.open_annotation_count - run.blocking_annotation_count} 条预置强调型批注不阻断完成）`
            : ""}
        </p>
      ) : null}

      {/* 状态推进区：不许跳步、不许回退，服务端同样校验 */}
      {run.status === "pending" ? (
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <div className="min-w-52 flex-1">
            <Field label="领取方 claimedBy（必填）" hint="如 Codex / 某位协作者 / 外部工具名">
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

      {run.status === "running" ? (
        <details className="mt-4 rounded-md border p-3" style={{borderColor:"var(--border)"}}><summary className="cursor-pointer text-sm" style={{color:"var(--dim)"}}>执行验收与结单（{run.checks.length} 项检查）</summary>
        <div
          className="mt-4 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
        >
          <p className="text-sm font-semibold">回写收据（完成时填写）</p>
          <div className="mt-3 grid gap-3">
            <Field label="执行摘要 summary（必填）">
              <TextArea
                aria-label={`执行单${run.id}执行摘要`}
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </Field>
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
                          value={checkRows[c]?.result ?? "pass"}
                          onChange={(e) =>
                            setCheckRows((rows) => ({
                              ...rows,
                              [c]: {
                                result: e.target.value as "pass" | "fail",
                                note: rows[c]?.note ?? "",
                              },
                            }))
                          }
                        >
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
                                result: rows[c]?.result ?? "pass",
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
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              disabled={!summary.trim() || !outputsValid || busy}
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
        {confirmDelete ? (
          <>
            <GhostButton danger onClick={() => del.mutate()}>
              确认删除执行单
            </GhostButton>
            <GhostButton onClick={() => setConfirmDelete(false)}>
              取消
            </GhostButton>
          </>
        ) : (
          <GhostButton danger onClick={() => setConfirmDelete(true)}>
            删除
          </GhostButton>
        )}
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
  );
}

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
