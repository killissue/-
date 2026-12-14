// 由 App.tsx 迁出（前端拆分第 2 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { Badge, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Project, type Review, type Run, ScoreDots, SectionTitle, Select, TextArea, TextInput, useInvalidate } from "../app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

export function ScorePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
        {label}（1–5）
      </span>
      <div className="flex gap-1.5" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${label} ${n} 分`}
            onClick={() => onChange(n)}
            className="font-mono2 h-10 w-10 rounded-md border text-base"
            style={{
              borderColor: value === n ? "var(--accent)" : "var(--border)",
              background: value === n ? "var(--accent)" : "var(--surface2)",
              color: value === n ? "#1a1408" : "var(--text)",
            }}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ReviewsModule({
  prefill,
}: {
  prefill: { project_id: number; scene_label: string; moment?: string; nonce: number } | null;
}) {
  const invalidate = useInvalidate();
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];
  const [filter, setFilter] = useState<number | "all">("all");
  const reviews = useQuery({
    queryKey: ["reviews", filter],
    queryFn: () =>
      api.listReviews(filter === "all" ? {} : { project_id: filter }),
  });
  const reviewList: Review[] = reviews.data?.reviews ?? [];

  const [showForm, setShowForm] = useState(false);
  const [projectId, setProjectId] = useState<number>(0);
  const [sceneLabel, setSceneLabel] = useState("");
  const [rated, setRated] = useState(false);
  const [applyNext, setApplyNext] = useState(true);
  const scenes = useQuery({
    queryKey: ["scenes", projectId],
    queryFn: () => api.listScenes({ project_id: projectId }),
    enabled: showForm && projectId > 0,
  });
  const matches = (scenes.data?.scenes ?? []).filter(s => s.title === sceneLabel.trim() || s.slug === sceneLabel.trim());
  const [moment, setMoment] = useState("");
  const [criterion, setCriterion] = useState("");
  const [resolveState, setResolveState] = useState<{
    expr: string;
    ok: boolean;
    text: string;
  } | null>(null);
  const [sv, setSv] = useState(3);
  const [se, setSe] = useState(3);
  const [sg, setSg] = useState(3);
  const [problem, setProblem] = useState("");
  const [change, setChange] = useState("");
  const [keep, setKeep] = useState("");
  // 锚定图引用行（label + ref，整表可为空；半填行提交时由服务端点名拒绝）
  const [shots, setShots] = useState<{ label: string; ref: string }[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (projectId === 0 && projectList.length > 0) {
      setProjectId(projectList[0]?.id ?? 0);
    }
  }, [projectList, projectId]);

  // 从「对比」模块跳入写评价：预填项目与场景并展开表单
  useEffect(() => {
    if (!prefill) return;
    setProjectId(prefill.project_id);
    setFilter(prefill.project_id);
    setSceneLabel(prefill.scene_label);
    setMoment(prefill.moment ?? "");
    setShowForm(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce]);

  // 时刻地址解析（服务端按该项目规划数据计算）
  const resolve = useMutation({
    mutationFn: async (expr: string) =>
      await api.resolveMoment({ project_id: projectId, expr }),
    onSuccess: (r, expr) =>
      setResolveState({ expr, ok: true, text: r.description }),
    onError: (e, expr) =>
      setResolveState({ expr, ok: false, text: String(e) }),
  });

  // 联动视觉规划：所选项目的地址与时刻标记供「时刻地址」选取
  const addrBook = useQuery({
    queryKey: ["addresses", projectId],
    queryFn: () => api.listProjectAddresses({ project_id: projectId }),
    enabled: showForm && projectId > 0,
  });
  const addrOptions: string[] = addrBook.data?.addresses ?? [];
  const momentOptions: string[] = addrBook.data?.moments ?? [];

  // 可选关联：本项目已完成的执行单（收据）
  const [runId, setRunId] = useState<number | "">("");
  const doneRuns = useQuery({
    queryKey: ["runs", projectId, "done"],
    queryFn: () => api.listRuns({ project_id: projectId, status: "done", purpose: "production" }),
    enabled: showForm && projectId > 0,
  });
  const doneRunList: Run[] = doneRuns.data?.runs ?? [];

  const create = useMutation({
    mutationFn: async () =>
      await api.createReview({
        project_id: projectId,
        run_id: runId === "" ? null : runId,
        scene_label: sceneLabel.trim(),
        moment: moment.trim(),
        criterion: criterion.trim(),
        apply_next: applyNext && matches.length === 1,
        ...(rated ? { score_visual: sv, score_expression: se, score_engineering: sg } : {}),
        problem: problem.trim(),
        change_needed: change.trim(),
        keep: keep.trim(),
        shots: shots.filter((s) => s.label.trim() || s.ref.trim()),
      }),
    onSuccess: () => {
      setFilter(projectId);
      setShowForm(false);
      setSv(3); setSe(3); setSg(3);
      setRated(false);
      setApplyNext(true);
      setSceneLabel("");
      setMoment("");
      setCriterion("");
      setResolveState(null);
      setRunId("");
      setProblem("");
      setChange("");
      setKeep("");
      setShots([]);
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteReview({ id }),
    onSuccess: () => invalidate(),
  });

  const canSubmit =
    projectId > 0 &&
    sceneLabel.trim() &&
    change.trim() &&
    (!rated || (problem.trim() && keep.trim())) &&
    !scenes.isLoading &&
    shots.every(
      (s) =>
        (s.label.trim() !== "" && s.ref.trim() !== "") ||
        (s.label.trim() === "" && s.ref.trim() === ""),
    );

  return (
    <div>
      <SectionTitle
        right={
          <PrimaryButton onClick={() => setShowForm(!showForm)}>
            {showForm ? "收起" : "＋ 写评价"}
          </PrimaryButton>
        }
      >
        {showForm ? "记录修改要求" : "评价记录"}
      </SectionTitle>

      {showForm ? (
        <div
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--accent-dim)" }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="所属项目">
              <Select
                aria-label="评价所属项目"
                value={projectId}
                onChange={(e) => {
                  setResolveState(null);
                  setSceneLabel("");
                  setMoment("");
                  setProjectId(Number(e.target.value));
                  setRunId("");
                }}
              >
                {projectList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="场景（必填）" hint={matches[0]?.title}>
              <TextInput
                aria-label="评价场景"
                placeholder="选择场景或输入标题" list="review-scenes"
                value={sceneLabel}
                onChange={(e) => setSceneLabel(e.target.value)}
              />
              <datalist id="review-scenes">{scenes.data?.scenes.map(scene =>
                <option key={scene.id} value={scene.slug}>{scene.title}</option>)}</datalist>
            </Field>
            <Field label="时刻地址" hint="可从该项目的地址/标记选取，也可手填">
              <TextInput
                aria-label="评价时刻地址"
                placeholder="如 hook.lineSettled 或 hook.ruleIn+6"
                value={moment}
                onChange={(e) => setMoment(e.target.value)}
              />
              <details className="mt-2">
                <summary className="cursor-pointer">选择或验证时刻</summary>
                <Select
                  aria-label="从地址与标记中选取时刻"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setMoment(e.target.value);
                  }}
                >
                  <option value="">— 从地址 / 标记中选取 —</option>
                  {momentOptions.length > 0 ? (
                    <optgroup label="时刻标记（派生 + 自定义）">
                      {momentOptions.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </optgroup>
                  ) : null}
                  {addrOptions.length > 0 ? (
                    <optgroup label="地址（场景 / 图层）">
                      {addrOptions.map((a) => (
                        <option key={a} value={a}>{a}</option>
                      ))}
                    </optgroup>
                  ) : null}
                </Select>
                <GhostButton
                  ariaLabel="解析时刻地址"
                  disabled={projectId <= 0 || !moment.trim() || resolve.isPending}
                  onClick={() => resolve.mutate(moment.trim())}
                >
                  {resolve.isPending ? "解析中…" : "解析"}
                </GhostButton>
              </details>
              {resolveState && resolveState.expr === moment.trim() ? (
                <p
                  className="mt-2 font-mono2 text-xs leading-relaxed"
                  style={{
                    color: resolveState.ok ? "var(--ok)" : "var(--danger)",
                  }}
                >
                  {resolveState.ok ? "解析：" : ""}
                  {resolveState.text}
                </p>
              ) : null}
            </Field>
          </div>
          <div className="mt-4 grid gap-3">
            <Field label="需要修改（必填）">
              <TextArea aria-label="评价需要修改" rows={2} placeholder="例如，降低光核亮度 17%，保持暗蓝背景" value={change} onChange={(e) => setChange(e.target.value)} />
            </Field>
            <label><input type="checkbox" checked={applyNext && matches.length === 1}
              disabled={matches.length !== 1} onChange={e => setApplyNext(e.target.checked)} /> 带入下一张画面制作单
              <small> · {matches.length !== 1 ? "选择唯一场景后可用，当前仅存档" : applyNext ? "仅一次，结单前需回应批注" : "仅存档"}</small>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={rated ? "问题在哪（必填）" : "问题在哪（可选）"}>
                <TextArea aria-label="评价问题" rows={2} value={problem} onChange={(e) => setProblem(e.target.value)} />
              </Field>
              <Field label={rated ? "必须保留（必填）" : "必须保留（可选）"}>
                <TextArea aria-label="评价必须保留" rows={2} value={keep} onChange={(e) => setKeep(e.target.value)} />
              </Field>
            </div>
            <label><input type="checkbox" checked={rated} onChange={e => setRated(e.target.checked)} /> 添加三项评分</label>
            {rated && <div className="flex flex-wrap gap-6">
              <ScorePicker label="视觉" value={sv} onChange={setSv} />
              <ScorePicker label="表达" value={se} onChange={setSe} />
              <ScorePicker label="工程" value={sg} onChange={setSg} />
            </div>}
          </div>
          <details className="mt-4">
            <summary className="cursor-pointer">关联执行单、评价标准和锚定图{shots.length ? " · " + shots.length + " 张" : ""}</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="关联已完成的执行单（可选）">
                <Select
                  aria-label="关联已完成的执行单"
                  value={runId}
                  onChange={(e) =>
                    setRunId(e.target.value === "" ? "" : Number(e.target.value))
                  }
                >
                  <option value="">不关联</option>
                  {doneRunList.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="评价标准（可选）"
                hint="场景在某个对比中时，保存时自动取该对比的标准"
              >
                <TextInput
                  aria-label="评价标准"
                  placeholder="如 第一次尝试最好的版本"
                  value={criterion}
                  onChange={(e) => setCriterion(e.target.value)}
                />
              </Field>
            </div>
            <div className="mt-4">
              <p className="text-sm font-semibold">
                锚定图（可选）
                <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                  引用式锚定：填截图的标签与工作区相对路径 / 文件名，不上传图片本身
                </span>
              </p>
              {shots.length > 0 ? (
                <div className="mt-2 space-y-2">
                  {shots.map((s, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2">
                      <div className="min-w-36 flex-1">
                        <TextInput
                          aria-label={`锚定图 ${i + 1} 标签`}
                          placeholder="标签，如 三机位审核图"
                          value={s.label}
                          onChange={(e) =>
                            setShots((prev) =>
                              prev.map((p, j) =>
                                j === i ? { ...p, label: e.target.value } : p,
                              ),
                            )
                          }
                        />
                      </div>
                      <div className="min-w-52 flex-[2]">
                        <TextInput
                          aria-label={`锚定图 ${i + 1} 引用路径`}
                          placeholder="引用路径，如 viz3d-run/e2e/review.png"
                          value={s.ref}
                          onChange={(e) =>
                            setShots((prev) =>
                              prev.map((p, j) =>
                                j === i ? { ...p, ref: e.target.value } : p,
                              ),
                            )
                          }
                        />
                      </div>
                      <GhostButton
                        danger
                        ariaLabel={`删除锚定图 ${i + 1}`}
                        onClick={() =>
                          setShots((prev) => prev.filter((_, j) => j !== i))
                        }
                      >
                        删除
                      </GhostButton>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="mt-2">
                <GhostButton
                  ariaLabel="添加锚定图"
                  onClick={() => setShots((prev) => [...prev, { label: "", ref: "" }])}
                >
                  ＋ 添加锚定图
                </GhostButton>
              </div>
            </div>
          </details>
          {err ? (
            <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
          ) : null}
          <div className="mt-4">
            <PrimaryButton disabled={!canSubmit || create.isPending} onClick={() => create.mutate()}>
              提交评价
            </PrimaryButton>
          </div>
        </div>
      ) : null}

      <div className="mb-5 max-w-sm">
        <Field label="按项目筛选">
          <Select
            aria-label="评价按项目筛选"
            value={filter}
            onChange={(e) =>
              setFilter(e.target.value === "all" ? "all" : Number(e.target.value))
            }
          >
            <option value="all">全部项目</option>
            {projectList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {reviews.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : reviewList.length === 0 ? (
        <EmptyNote>还没有评价记录。看完一版产物后，把问题、改动与保留项记到这里。</EmptyNote>
      ) : (
        <div className="space-y-3">
          {reviewList.map((r) => (
            <div
              key={r.id}
              className="rounded-lg border p-4"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-mono2 font-bold" style={{ color: "var(--accent)" }}>
                  {r.scene_label}
                </span>
                {r.moment ? (
                  <span className="font-mono2" style={{ color: "var(--dim)" }}>
                    {r.moment}
                  </span>
                ) : null}
                <Badge>{r.project_name}</Badge>
                {r.criterion ? (
                  <Badge tone="accent">标准：{r.criterion}</Badge>
                ) : null}
                {r.run_title ? (
                  <Badge tone="ok">关联执行单 · {r.run_title}</Badge>
                ) : null}
                <span style={{ color: "var(--dim)" }}>{fmtDate(r.created_at)}</span>
              </div>
              {r.next_scene_id && <Badge tone="ok">待带入下一单</Badge>}
              {r.score_visual > 0 && <div className="mt-2 flex flex-wrap gap-4 text-sm">
                <ScoreDots label="视觉" value={r.score_visual} />
                <ScoreDots label="表达" value={r.score_expression} />
                <ScoreDots label="工程" value={r.score_engineering} />
              </div>}
              {r.moment_resolved ? (
                <p
                  className="mt-2 font-mono2 text-xs leading-relaxed"
                  style={{ color: "var(--dim)" }}
                >
                  时刻解析：{r.moment_resolved.description}
                </p>
              ) : null}
              <dl className="mt-3 space-y-1.5 text-sm">
                <div className="flex gap-2">
                  <dt className="shrink-0 font-semibold" style={{ color: "var(--danger)" }}>问题</dt>
                  <dd className="whitespace-pre-wrap">{r.problem || "未填写"}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="shrink-0 font-semibold" style={{ color: "var(--accent)" }}>修改</dt>
                  <dd className="whitespace-pre-wrap">{r.change_needed}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="shrink-0 font-semibold" style={{ color: "var(--ok)" }}>保留</dt>
                  <dd className="whitespace-pre-wrap">{r.keep || "未填写"}</dd>
                </div>
              </dl>
              {r.shots.length > 0 ? (
                <div className="mt-3">
                  <p className="text-xs font-semibold" style={{ color: "var(--dim)" }}>
                    锚定图
                  </p>
                  <ul className="mt-1 space-y-1">
                    {r.shots.map((s, i) => (
                      <li key={i} className="font-mono2 text-xs leading-relaxed">
                        <span>{s.label}</span>
                        <span className="ml-2" style={{ color: "var(--dim)" }}>
                          {s.ref}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="mt-3">
                <GhostButton danger onClick={() => del.mutate(r.id)}>
                  删除
                </GhostButton>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
