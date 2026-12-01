// 由 RunsModule.tsx 原样迁出（前端二次拆分，2026-11-23），逻辑未改。
import { OutputReference } from "../../OutputReference";
import { api, runProductionTool } from "../../api";
import { type Annotation, ANNOTATION_KIND_LABEL, ANNOTATION_STATUS_LABEL, Badge, Chip, Field, fmtDate, GhostButton, PrimaryButton, type Run, type RunBatch, TextInput, useInvalidate } from "../../app/shared";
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

export function RunCollab({ run }: { run: Run }) {
  const invalidate = useInvalidate();
  const canCollab = run.status === "claimed" || run.status === "running";
  const anns = useQuery({
    queryKey: ["annotations", run.id],
    queryFn: () => api.listAnnotations({ run_id: run.id }),
  });
  const annList: Annotation[] = anns.data?.annotations ?? [];
  const openAnns = annList.filter((a) => a.status === "open");
  const addressedAnns = annList.filter((a) => a.status === "addressed");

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
  const [preserveVideoSpecs, setPreserveVideoSpecs] = useState(true);
  const [preserveAudio, setPreserveAudio] = useState(true);
  const canPrepare = (item: Annotation) => !item.audio_anchor && item.kind !== "keep" && (item.anchor
    ? /\.(mp4|webm)$/i.test(item.anchor.output_ref)
    : !!item.address && !!run.batches.find(batch => batch.id === item.batch_id)?.outputs
      .some(output => output.label === item.output_label && /\.(mp4|webm)$/i.test(output.ref)));
  const hasVideoRevision = openAnns.some(item => bResponds.includes(item.id) && canPrepare(item));
  type RevisionPlan = { ref: string; req_version: number; discussion_head?: number; previous_batch_id: string };
  const revisionKey = `director.revision-plans.${run.id}`;
  const [revisionPlans, setRevisionPlans] = useState<Record<string, RevisionPlan>>(() => {
    try { return JSON.parse(sessionStorage.getItem(revisionKey) || "{}") ?? {}; }
    catch { return {}; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(revisionKey, JSON.stringify(revisionPlans)); }
    catch { /* 返工计划仍可从当前面板打开。 */ }
  }, [revisionKey, revisionPlans]);
  const prepareRevision = useMutation({
    mutationFn: (annotation_id: number) => runProductionTool<RevisionPlan & { annotation_id: number }>(
      "prepare-video-revision", { run_id: run.id, annotation_id }),
    onSuccess: result => {
      setBErr("");
      setRevisionPlans(plans => ({ ...plans, [result.annotation_id]: result }));
    },
    onError: error => setBErr(error.message),
  });
  const addBatch = useMutation({
    mutationFn: async () => {
      const batch = {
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
        expected_previous_batch_id: run.batches.at(-1)?.id ?? null,
      };
      return runProductionTool<{ batch_id: string; batch_count: number }>("publish-verified-video", {
        batch, revision_plans: Object.fromEntries(bResponds.flatMap(id => revisionPlans[id] ? [[id, revisionPlans[id].ref]] : [])),
        ...(hasVideoRevision ? { revision_policy: { preserve_video_specs: preserveVideoSpecs, preserve_audio: preserveAudio } } : {}),
      });
    },
    onSuccess: (r) => {
      setBErr("");
      setBMsg(
        `已追加批次 ${r.batch_id}（本单第 ${r.batch_count} 批）${bResponds.length > 0 ? `，已回应 ${bResponds.length} 条批注` : ""}。`,
      );
      setBNote("");
      setBOutputs([{ label: "", ref: "" }]);
      setBCovers("");
      setRevisionPlans(plans => Object.fromEntries(Object.entries(plans).filter(([id]) => !bResponds.includes(Number(id)))));
      setBResponds([]);
      setBResponseVersions({});
      setPreserveVideoSpecs(true);
      setPreserveAudio(true);
      invalidate();
    },
    onError: (e) => setBErr(String(e)),
  });
  const bOutputsValid =
    bOutputs.some((o) => o.label.trim() && o.ref.trim()) &&
    bOutputs.every((o) => (o.label.trim() ? !!o.ref.trim() : !o.ref.trim()));

  return (
    <div
      className="mt-4 rounded-md border p-3"
      style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold">分批交付</p>
        {openAnns.filter((a) => a.blocking).length > 0 ? (
          <Badge tone="danger">待处理批注 {openAnns.filter((a) => a.blocking).length}</Badge>
        ) : null}
        {openAnns.filter((a) => !a.blocking).length > 0 ? (
          <Badge>预置强调 {openAnns.filter((a) => !a.blocking).length}（不阻断）</Badge>
        ) : null}
        {addressedAnns.length > 0 ? (
          <Badge tone="accent">{ANNOTATION_STATUS_LABEL.addressed} {addressedAnns.length}</Badge>
        ) : null}
        <Badge>共 {run.batches.length} 批 · {annList.length} 条批注</Badge>
      </div>
      <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
        追加交付时可选中已回应的批注。在审片的「批注与跟进」查看和编辑批注。
      </p>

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
                  回应批注（交付后，勾选的批注会转为「{ANNOTATION_STATUS_LABEL.addressed}」）
                </span>
                <ul className="space-y-1">
                  {openAnns.map((a) => {
                    const revisionPlan = revisionPlans[a.id];
                    const currentHead = a.comments.reduce((head,c)=>c.kind==="note" && c.req_version===a.req_version ? Math.max(head,c.id) : head,0);
                    const stale = revisionPlan && (revisionPlan.req_version !== a.req_version ||
                      revisionPlan.previous_batch_id !== run.batches.at(-1)?.id || (revisionPlan.discussion_head ?? 0) !== currentHead);
                    return (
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
                      {canPrepare(a) ? <div className="flex flex-wrap items-center gap-2">
                        <GhostButton disabled={prepareRevision.isPending || addBatch.isPending} onClick={() => prepareRevision.mutate(a.id)}>
                          {stale ? "重新准备返工" : "准备返工"}
                        </GhostButton>
                        {revisionPlan ? <OutputReference label={stale ? "旧返工计划" : "已锁定 · 返工计划"} reference={revisionPlan.ref} /> : null}
                      </div> : null}
                    </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            {hasVideoRevision ? <fieldset className="flex flex-wrap gap-3">
              <legend>本批返工保留项</legend>
              <label className="flex items-center gap-2"><input type="checkbox" checked={preserveVideoSpecs}
                onChange={event => setPreserveVideoSpecs(event.target.checked)} />保留原画面规格</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={preserveAudio}
                onChange={event => setPreserveAudio(event.target.checked)} />保留原音轨</label>
            </fieldset> : null}
            <div>
              <PrimaryButton
                disabled={!bOutputsValid || addBatch.isPending || prepareRevision.isPending}
                onClick={() => addBatch.mutate()}
              >
                {addBatch.isPending ? "正在校验并交付…" : "追加这一批"}
              </PrimaryButton>
            </div>
            {addBatch.isPending || prepareRevision.isPending ? <p role="status" className="text-sm">
              {prepareRevision.isPending ? "正在核对批注原件…" : "正在核对产物并登记批次…"}
            </p> : null}
            {bMsg ? (
              <p role="status" className="text-sm" style={{ color: "var(--ok)" }}>
                {bMsg}
              </p>
            ) : null}
            {bErr ? (
              <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>
                {bErr}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
