// 由 App.tsx 迁出（前端拆分第 2 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { Badge, type Comparison, type ComparisonSceneCol, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Project, type Scene, ScoreDots, SectionTitle, Select, TextInput, useInvalidate } from "../app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

export function ComparisonsModule({
  onWriteReview, projectId,
}: {
  onWriteReview: (projectId: number, sceneLabel: string) => void;
  projectId?: number | null;
}) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["comparisons"],
    queryFn: () => api.listComparisons({}),
  });
  const comparisons: Comparison[] = list.data?.comparisons ?? [];
  const [selectedId, setSelectedId] = useState<number | null>(null);
  useEffect(() => {
    if (comparisons.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (
      selectedId === null ||
      !comparisons.some((c) => c.id === selectedId)
    ) {
      setSelectedId(comparisons[0]?.id ?? null);
    }
  }, [comparisons, selectedId]);
  const detail = useQuery({
    queryKey: ["comparison", selectedId],
    queryFn: () => api.getComparison({ id: selectedId ?? 0 }),
    enabled: selectedId !== null,
  });
  const comp = detail.data?.comparison ?? null;
  const columns: ComparisonSceneCol[] = detail.data?.scenes ?? [];

  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];

  // ----- 新建对比表单 -----
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [criterion, setCriterion] = useState("");
  const [pickProjectId, setPickProjectId] = useState(projectId ?? 0);
  const [picked, setPicked] = useState<{ id: number; label: string }[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (pickProjectId === 0 && projectList.length > 0) {
      setPickProjectId(projectList[0]?.id ?? 0);
    }
  }, [projectList, pickProjectId]);
  const pickScenes = useQuery({
    queryKey: ["scenes", pickProjectId],
    queryFn: () => api.listScenes({ project_id: pickProjectId }),
    enabled: pickProjectId > 0,
  });
  const pickSceneList: Scene[] = pickScenes.data?.scenes ?? [];
  const pickProjectName =
    projectList.find((p) => p.id === pickProjectId)?.name ?? "";

  const create = useMutation({
    mutationFn: async () =>
      await api.createComparison({
        name: name.trim(),
        criterion: criterion.trim(),
        scene_ids: picked.map((p) => p.id),
      }),
    onSuccess: (r) => {
      setSelectedId(r.id);
      setShowCreate(false);
      setName("");
      setCriterion("");
      setPicked([]);
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });

  // ----- 详情页追加场景 -----
  const [addProjectId, setAddProjectId] = useState(projectId ?? 0);
  const [addSceneId, setAddSceneId] = useState(0);
  useEffect(() => {
    if (addProjectId === 0 && projectList.length > 0) {
      setAddProjectId(projectList[0]?.id ?? 0);
    }
  }, [projectList, addProjectId]);
  const addScenes = useQuery({
    queryKey: ["scenes", addProjectId],
    queryFn: () => api.listScenes({ project_id: addProjectId }),
    enabled: addProjectId > 0,
  });
  const addSceneList: Scene[] = addScenes.data?.scenes ?? [];
  useEffect(() => {
    if (addSceneList.length > 0) {
      const first = addSceneList[0];
      if (first && !addSceneList.some((s) => s.id === addSceneId)) {
        setAddSceneId(first.id);
      }
    }
  }, [addSceneList, addSceneId]);
  const addScene = useMutation({
    mutationFn: async () =>
      await api.addComparisonScene({
        comparison_id: selectedId ?? 0,
        scene_id: addSceneId,
      }),
    onSuccess: () => invalidate(),
    onError: (e) => setErr(String(e)),
  });
  const removeScene = useMutation({
    mutationFn: async (linkId: number) =>
      await api.removeComparisonScene({ link_id: linkId }),
    onSuccess: () => invalidate(),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const delComparison = useMutation({
    mutationFn: async () => await api.deleteComparison({ id: selectedId ?? 0 }),
    onSuccess: () => {
      setConfirmDelete(false);
      setSelectedId(null);
      invalidate();
    },
  });

  return (
    <div>
      <SectionTitle
        right={
          <PrimaryButton onClick={() => setShowCreate(!showCreate)}>
            {showCreate ? "收起" : "＋ 新建对比"}
          </PrimaryButton>
        }
      >
        方案对比
      </SectionTitle>

      {showCreate ? (
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="对比名称（可选）" hint="留空自动生成「对比 N」">
              <TextInput
                aria-label="对比名称"
                placeholder="如 开场三版对比"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="评价标准 criterion（可选）" hint="如 第一次尝试最好的版本 / 最稳定的版本">
              <TextInput
                aria-label="对比评价标准"
                placeholder="这组对比按什么标准评"
                value={criterion}
                onChange={(e) => setCriterion(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="从项目里选场景" hint="可切换项目跨项目选，顺序即列序">
              <Select
                aria-label="选场景的项目"
                value={pickProjectId}
                onChange={(e) => setPickProjectId(Number(e.target.value))}
              >
                {projectList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
                已选 {picked.length} 个场景
              </span>
              <div className="flex flex-wrap gap-1.5">
                {picked.length === 0 ? (
                  <span className="text-sm" style={{ color: "var(--dim)" }}>
                    还没选场景（也可以先建空对比，之后再加）
                  </span>
                ) : (
                  picked.map((p, i) => (
                    <button
                      key={`${p.id}-${i}`}
                      type="button"
                      aria-label={`移除已选场景 ${p.label}`}
                      onClick={() =>
                        setPicked(picked.filter((_, j) => j !== i))
                      }
                      className="rounded-full border px-2 py-0.5 text-xs"
                      style={{ borderColor: "var(--accent-dim)", color: "var(--text)" }}
                    >
                      {i + 1}. {p.label} ✕
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
          <div className="mt-3 space-y-1.5">
            {pickSceneList.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                这个项目还没有场景。
              </p>
            ) : (
              pickSceneList.map((s) => {
                const on = picked.some((p) => p.id === s.id);
                return (
                  <label
                    key={s.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    style={{
                      borderColor: on ? "var(--accent-dim)" : "var(--border)",
                      background: "var(--surface2)",
                    }}
                  >
                    <input
                      type="checkbox"
                      aria-label={`选择场景 ${s.title}`}
                      checked={on}
                      onChange={() =>
                        setPicked(
                          on
                            ? picked.filter((p) => p.id !== s.id)
                            : [
                                ...picked,
                                {
                                  id: s.id,
                                  label: `${pickProjectName} · ${s.title}（${s.slug}）`,
                                },
                              ],
                        )
                      }
                    />
                    <span className="font-semibold">{s.title}</span>
                    <span className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                      {s.slug}
                    </span>
                    <span className="text-xs" style={{ color: "var(--dim)" }}>
                      {s.dur_seconds !== null
                        ? `${s.dur_seconds}s`
                        : "时长未设定"}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          {err ? (
            <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
          ) : null}
          <div className="mt-4">
            <PrimaryButton
              disabled={create.isPending}
              onClick={() => create.mutate()}
            >
              建对比
            </PrimaryButton>
          </div>
        </div>
      ) : null}

      {list.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : comparisons.length === 0 ? (
        <EmptyNote>
          还没有对比。把几个版本的场景（可以跨项目）拉到一起横向比较，再逐列写评价——评价标准在建对比时定。
        </EmptyNote>
      ) : (
        <>
          <div
            className="mb-5 flex flex-wrap gap-2"
            role="group"
            aria-label="选择对比"
          >
            {comparisons.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={selectedId === c.id}
                onClick={() => {
                  setSelectedId(c.id);
                  setConfirmDelete(false);
                }}
                className="rounded-full border px-4 py-1.5 text-sm"
                style={{
                  borderColor:
                    selectedId === c.id ? "var(--accent)" : "var(--border)",
                  color: selectedId === c.id ? "var(--accent)" : "var(--text)",
                  background:
                    selectedId === c.id ? "var(--surface2)" : "transparent",
                }}
              >
                {c.name}（{c.scene_count} 场）
              </button>
            ))}
          </div>

          {comp ? (
            <div>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <h3 className="font-display text-xl font-bold">{comp.name}</h3>
                {comp.criterion ? (
                  <Badge tone="accent">评价标准：{comp.criterion}</Badge>
                ) : (
                  <Badge>未定评价标准</Badge>
                )}
                <span className="text-sm" style={{ color: "var(--dim)" }}>
                  建于 {fmtDate(comp.created_at)}
                </span>
                {!confirmDelete ? (
                  <GhostButton danger onClick={() => setConfirmDelete(true)}>
                    删除对比
                  </GhostButton>
                ) : (
                  <>
                    <span className="text-sm" style={{ color: "var(--danger)" }}>
                      确认删除这个对比？（场景本身不删）
                    </span>
                    <GhostButton danger
                      disabled={delComparison.isPending}
                      onClick={() => delComparison.mutate()}
                    >
                      确认删除
                    </GhostButton>
                    <GhostButton onClick={() => setConfirmDelete(false)}>
                      取消
                    </GhostButton>
                  </>
                )}
              </div>

              {columns.length === 0 ? (
                <EmptyNote>这个对比里还没有场景。用下方「加入场景」添加。</EmptyNote>
              ) : (
                <div
                  className="grid gap-3"
                  style={{
                    gridTemplateColumns:
                      "repeat(auto-fit, minmax(230px, 1fr))",
                  }}
                >
                  {columns.map((col) => (
                    <div
                      key={col.link_id}
                      className="flex flex-col rounded-lg border p-4"
                      style={{
                        background: "var(--surface)",
                        borderColor: "var(--border)",
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{col.scene_title}</span>
                        <Badge>{col.project_name}</Badge>
                      </div>
                      <p
                        className="mt-1 font-mono2 text-xs"
                        style={{ color: "var(--dim)" }}
                      >
                        {col.scene_slug} ·{" "}
                        {col.dur_seconds !== null
                          ? `${col.dur_seconds}s（${col.dur_frames} 帧）`
                          : "时长未设定"}
                      </p>
                      {col.latest_review ? (
                        <div className="mt-3">
                          <div className="flex items-baseline gap-2">
                            <span
                              className="font-mono2 text-3xl font-bold"
                              style={{ color: "var(--accent)" }}
                            >
                              {col.latest_review.avg}
                            </span>
                            <span className="text-sm" style={{ color: "var(--dim)" }}>
                              最近一次评分均值
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                            <ScoreDots label="视觉" value={col.latest_review.score_visual} />
                            <ScoreDots label="表达" value={col.latest_review.score_expression} />
                            <ScoreDots label="工程" value={col.latest_review.score_engineering} />
                          </div>
                          <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>
                            {fmtDate(col.latest_review.created_at)}
                          </p>
                          {col.latest_review.first_shot ? (
                            <p
                              className="mt-1 font-mono2 text-xs leading-relaxed"
                              style={{ color: "var(--dim)" }}
                            >
                              锚定图：{col.latest_review.first_shot.label} ·{" "}
                              {col.latest_review.first_shot.ref}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>
                          暂无评分
                        </p>
                      )}
                      <div className="mt-auto flex gap-2 pt-4">
                        <PrimaryButton
                          onClick={() =>
                            onWriteReview(col.project_id, col.scene_slug)
                          }
                        >
                          写评价
                        </PrimaryButton>
                        <GhostButton
                          danger
                          ariaLabel={`从对比中移除场景 ${col.scene_title}`}
                          onClick={() => removeScene.mutate(col.link_id)}
                        >
                          移除
                        </GhostButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div
                className="mt-5 rounded-lg border p-4"
                style={{ background: "var(--surface)", borderColor: "var(--border)" }}
              >
                <p className="mb-3 text-sm font-semibold">加入场景（可重复加同一场景）</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="项目">
                    <Select
                      aria-label="加入场景的项目"
                      value={addProjectId}
                      onChange={(e) => setAddProjectId(Number(e.target.value))}
                    >
                      {projectList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="场景">
                    <Select
                      aria-label="要加入的场景"
                      value={addSceneId}
                      onChange={(e) => setAddSceneId(Number(e.target.value))}
                    >
                      {addSceneList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}（{s.slug}）
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex items-end">
                    <PrimaryButton
                      disabled={
                        addProjectId <= 0 || addSceneId <= 0 || addScene.isPending
                      }
                      onClick={() => addScene.mutate()}
                    >
                      加入
                    </PrimaryButton>
                  </div>
                </div>
                {err ? (
                  <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
                ) : null}
              </div>
            </div>
          ) : detail.isPending ? (
            <p style={{ color: "var(--dim)" }}>加载中…</p>
          ) : null}
        </>
      )}
    </div>
  );
}
