import { ImaginationPanel } from "./projects/ImaginationPanel";
import CreativePathBoard, {BrainIcon} from "./projects/CreativePathBoard";
import { ReverseMindMap } from "./projects/ReversePackage";
// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api, requestImagination, requestFirstDraft } from "../api";
import { findScriptStyle, SCRIPT_STYLE_PRESETS, type ScriptStyleId } from "../../../shared/script-styles";
import { Chip, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Project, RUN_STATUS_LABEL, type RunStatus, RunStatusBadge, TextArea, TextInput, useInvalidate } from "../app/shared";
import { ColorSchemesSection } from "./ColorSchemes";
import { DesignStackPanel } from "./projects/DesignStackPanel";
import { FilmTypePanel } from "./projects/FilmTypePanel";
import { useMutation, useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./projects/project-kind.css";
import { RouteDecisionCard } from "../RouteDecisionCard";
import { readRouteTrack, writeRouteTrack, type RouteTrack } from "../route-track";

export const ProjectTextEditor = lazy(() => import("../ProjectTextEditor"));
const SCRIPT_STYLE_OPTIONS = [
  { id: "", label: "不指定", description: "" },
  ...SCRIPT_STYLE_PRESETS,
] as const;

function projectKind(project:Pick<Project,"project_mode"|"creative_path_status">) {
  return project.project_mode==="reverse" ? "reverse" : project.creative_path_status ? "path" : "ordinary";
}
function ProjectKindMark({project}:{project:Pick<Project,"project_mode"|"creative_path_status">}) {
  const kind=projectKind(project);
  return <span className="project-kind-mark" data-project-kind={kind}>
    {kind==="path"?"推理板项目":kind==="reverse"?"逆向项目":"普通项目"}
    {project.creative_path_status==="waiting"&&<> · 待启动</>}
  </span>;
}

function ProjectPopup({ title, children }: { title: string; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return <>
    <button type="button" className="app-button" aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>{title}</button>
    <dialog ref={dialog} aria-labelledby={titleId} className="project-popup" closedby="any">
      <header>
        <h1 id={titleId}>{title}</h1>
        <form method="dialog"><button className="app-button" aria-label={`关闭${title}`}>关闭</button></form>
      </header>
      <div className="project-popup-body">{children}</div>
    </dialog>
  </>;
}

export function ProjectDetail({
  projectId,
  onBack,
  onReference,
}: {
  projectId: number;
  onBack: () => void;
  onReference: (id: number) => void;
}) {
  const invalidate = useInvalidate();
  const detail = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.getProject({ id: projectId, include_history_body: false }),
  });
  const project = detail.data?.project ?? null;
  const [routeTrack, setRouteTrack] = useState<RouteTrack>(() => readRouteTrack(projectId));
  const versions = detail.data?.versions ?? [];
  const brief=useQuery({
    queryKey:["creative-path-brief",projectId],
    queryFn:()=>api.getCreativePathBrief({project_id:projectId}),
    enabled:!!project?.creative_path_status,
  });

  const [panel,setPanel] = useState("项目信息");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [metaDirty, setMetaDirty] = useState(false);
  useEffect(() => {
    if (project && !metaDirty) {
      setName(project.name);
      setGoal(project.goal);
    }
  }, [project, metaDirty]);

  const [msg, setMsg] = useState("");

  const updateMeta = useMutation({
    mutationFn: async () =>
      await api.updateProject({ id: projectId, name: name.trim(), goal }),
    onSuccess: () => {
      setMetaDirty(false);
      setMsg("项目信息已保存");
      invalidate();
    },
  });
  if (detail.isPending) return <p style={{ color: "var(--dim)" }}>加载中…</p>;
  if (!project) return <EmptyNote>项目不存在或已被删除。</EmptyNote>;
  const reverse = project.project_mode === "reverse";
  const scriptStyle = findScriptStyle(project.script_style ?? "");
  const metadata = <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="项目名称">
            <TextInput
              aria-label="项目名称"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setMetaDirty(true);
                setMsg("");
              }}
            />
          </Field>
          <Field label={reverse?"分析目标":"创作目标"}>
            <TextInput
              aria-label={reverse?"分析目标":"创作目标"}
              value={goal}
              onChange={(e) => {
                setGoal(e.target.value);
                setMetaDirty(true);
                setMsg("");
              }}
            />
          </Field>
        </div>
        <div className="mt-3">
          <PrimaryButton
            disabled={!name.trim() || updateMeta.isPending}
            onClick={() => updateMeta.mutate()}
          >
            保存项目信息
          </PrimaryButton>
          {updateMeta.isError && <p role="alert">{updateMeta.error.message}</p>}
          {msg ? <p role="status" className="mt-2 text-sm">{msg}</p> : null}
        </div>
  </>;

  return (
    <div className="project-desk">
      {!reverse ? <RouteDecisionCard value={routeTrack} onChange={track => { setRouteTrack(track); writeRouteTrack(projectId, track); }} /> : null}
      <div className="project-desk-heading project-kind-heading" data-project-kind={projectKind(project)}>
        <div className="project-kind-title"><h2>{project.name}</h2><ProjectKindMark project={project}/></div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="app-button" aria-label="返回全部项目" title="返回全部项目" onClick={onBack}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path fill="currentColor" d="M2 8 13 1v14Z"/></svg></button>
          {reverse ? <PrimaryButton onClick={() => onReference(projectId)}>在工作台逆向</PrimaryButton> : <>
            {project.creative_path_status!=="waiting" && <a className="app-button" href={`?module=overview&project=${projectId}`}>协作甘特图</a>}
            <ProjectPopup title="项目信息">
              {metadata}
              <div className="project-info-section">
                <FilmTypePanel projectId={projectId} current={project.film_type} />
              </div>
              <details className="project-info-section">
                <summary>执行单（{detail.data?.runs.counts.total ?? 0}）</summary>
                {detail.data && detail.data.runs.counts.total > 0 ? (
                  <div>
                    <div className="flex flex-wrap gap-1.5">
                      {(Object.keys(RUN_STATUS_LABEL) as RunStatus[]).map((s) => (
                        <Chip key={s}>
                          {RUN_STATUS_LABEL[s]} {detail.data.runs.counts[s]}
                        </Chip>
                      ))}
                      <Chip accent>共 {detail.data.runs.counts.total} 张</Chip>
                    </div>
                    {detail.data.runs.latest ? (
                      <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                        <span style={{ color: "var(--dim)" }}>最近一张：</span>
                        <span className="font-semibold">
                          {detail.data.runs.latest.title}
                        </span>
                        <RunStatusBadge status={detail.data.runs.latest.status} />
                        <span style={{ color: "var(--dim)" }}>
                          {fmtDate(detail.data.runs.latest.created_at)}
                        </span>
                        {detail.data.runs.latest.summary ? (
                          <span className="w-full whitespace-pre-wrap" style={{ color: "var(--dim)" }}>
                            {detail.data.runs.latest.summary}
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm" style={{ color: "var(--dim)" }}>
                    还没有制作任务。可在视觉规划里点「创建制作任务」。
                  </p>
                )}
              </details>
            </ProjectPopup>
            {project.creative_path_status&&<ProjectPopup title="创作指引">
              {brief.error?<p role="alert">{brief.error.message}</p>:brief.data?<div className="space-y-3">
                <p>项目 #{projectId} · {brief.data.status==="waiting"?"等待你让 AI 开始":"已按指引启动"}</p>
                <p>对 AI 说：「按创作指引完成《{project.name}》的项目创建（#{projectId}）。」</p>
                {brief.data.board.cards.filter(card=>card.body.trim()).map(card=><div key={card.id}>
                  <h3 className="font-semibold">{card.title}</h3>
                  <p className="whitespace-pre-wrap break-words">{card.body}</p>
                </div>)}
              </div>:<p role="status">正在读取创作指引…</p>}
            </ProjectPopup>}
            <ProjectPopup title="设计系统">
              <DesignStackPanel projectId={projectId} />
            </ProjectPopup>
            <ColorSchemesSection projectId={projectId} compact />
          </>}
        </div>
      </div>
      {reverse && <nav className="project-jumps" aria-label="逆向工程分区">
        {["项目信息","原片文稿"].map(name=>
          <button key={name} type="button" aria-pressed={panel===name} onClick={()=>setPanel(name)}>{name}</button>)}
      </nav>}

      <div hidden={reverse && panel!=="原片文稿"}>
      {!reverse && project.creative_path_status!=="waiting" && <ImaginationPanel key={projectId} id={projectId} disabled={metaDirty}/>}
      {!reverse && scriptStyle ? (
        <p className="mb-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold">文稿风格 · {scriptStyle.label}</span>
          <span style={{ color: "var(--dim)" }}>{scriptStyle.description}</span>
        </p>
      ) : null}
      <div data-project-section="文案与版本" tabIndex={-1}>
      <Suspense fallback={<p role="status">正在打开文案编辑…</p>}>
        <ProjectTextEditor projectName={project.name} reference={reverse} title={reverse?"原片文稿":"文案与版本"} key={`${projectId}:${project.created_at}`} projectId={projectId} projectKey={project.created_at} versions={versions} scriptStyle={scriptStyle?.id ?? ""} />
      </Suspense>
      </div>

      </div>
      {reverse && <div hidden={panel!=="项目信息"} data-project-section="项目信息" tabIndex={-1}
        className="rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <ReverseMindMap projectId={projectId} active={panel==="项目信息"}/>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm">编辑项目名称与分析目标</summary>
          <div className="mt-3">{metadata}</div>
        </details>
      </div>}
    </div>
  );
}

export function ProjectsModule({
  openId,
  setOpenId,
  headerActions,
  onOpenDesign,
  onReference,
}: {
  openId: number | null;
  setOpenId: (id: number | null) => void;
  headerActions: HTMLDivElement | null;
  onOpenDesign: (id: number) => void;
  onReference: (id: number) => void;
}) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  // 展开/收起状态仍然是本组件自己的，不用提升到 App.tsx；只有按钮本身的渲染位置
  // 通过 headerActions 容器挂到顶栏那一行。
  const [showNew, setShowNew] = useState(false);
  const [routeTrack, setRouteTrack] = useState<RouteTrack>("lightweight");
  const [pathOpen,setPathOpen]=useState(false);
  const [viewGroup,setViewGroup]=useState<number|null>(null);
  const savedBoard=useQuery({
    queryKey:["creative-path-group",viewGroup],
    queryFn:()=>api.getCreativePathGroup({group_id:viewGroup!}),
    enabled:viewGroup!==null,
  });
  const [projectMode,setProjectMode]=useState<"production"|"reverse">("production");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [script, setScript] = useState("");
  const [creativeIntent,setCreativeIntent]=useState("");
  const [imagineFirst,setImagineFirst]=useState(true);
  const [imagining,setImagining]=useState(false);
  const [scriptStyleId, setScriptStyleId] = useState<ScriptStyleId>("");
  const scriptStyleFieldId = useId();
  const newProjectForm=useRef<HTMLFormElement>(null);
  const draftRequest = useRef<AbortController | null>(null);
  const [draftPending, setDraftPending] = useState(false);
  const [useDefaultSkill, setUseDefaultSkill] = useState(true);
  const [draftNotice, setDraftNotice] = useState<{ error: boolean; text: string } | null>(null);
  useEffect(() => () => draftRequest.current?.abort(), []);
  function cancelDraft() {
    draftRequest.current?.abort();
    draftRequest.current = null;
    setDraftPending(false);
    setImagining(false);
  }
  async function generateDraft(onlyImagine=false) {
    if (draftRequest.current || (!onlyImagine && script.trim()) || !goal.trim()) return;
    const controller = new AbortController();
    draftRequest.current = controller;
    setDraftPending(true);
    setDraftNotice(null);
    try {
      let intent=creativeIntent.trim();
      if(onlyImagine || (!intent && imagineFirst)){
        setImagining(true);
        intent=await requestImagination({title:name.trim()||Array.from(goal.trim()).slice(0,32).join(""),goal},controller.signal);
        if(controller.signal.aborted)return;
        setCreativeIntent(intent);
        setImagining(false);
        if(onlyImagine)return;
      }
      const result = await requestFirstDraft({ title: name.trim()||Array.from(goal.trim()).slice(0,32).join(""), goal, ...(intent && {creative_intent:intent}),style: scriptStyleId, use_default: useDefaultSkill }, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.script) {
        setDraftNotice({ error: true, text: result.notice ?? "未能生成初稿，请重试。" });
        return;
      }
      setScript(result.script);
      setDraftNotice({ error: false, text: result.skill_reference
        ? `已用「${result.skill_reference.name}」生成初稿。可以编辑，创建项目时才保存为 v1。`
        : "已生成初稿。可以编辑，创建项目时才保存为 v1。" });
    } catch (error) {
      if (!controller.signal.aborted) setDraftNotice({ error: true, text: error instanceof Error ? error.message : "初稿生成失败" });
    } finally {
      if (draftRequest.current === controller) cancelDraft();
    }
  }
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const create = useMutation({
    mutationFn: (_openDesign: boolean) =>
      api.createProject({ name: name.trim(), goal, keyword_hints:false, script:projectMode==="reverse"?"":script,
        ...(projectMode==="reverse"?{project_mode:"reverse" as const}:{script_style:scriptStyleId,...(creativeIntent.trim() && {creative_intent:creativeIntent.trim()})}) }),
    onSuccess: async (r, openDesign) => {
      if(projectMode==="reverse") await list.refetch();
      setShowNew(false);
      setProjectMode("production");
      setName("");
      setGoal("");
      setScript("");
      setCreativeIntent("");
      setImagineFirst(true);
      setScriptStyleId("");
      setUseDefaultSkill(true);
      setDraftNotice(null);
      invalidate();
      if(projectMode==="reverse"){onReference(r.id);return;}
      writeRouteTrack(r.id, routeTrack);
      setOpenId(r.id);
      if (openDesign) onOpenDesign(r.id);
      else if (routeTrack === "full-studio") {
        window.history.pushState(null, "", `?module=design&designView=story&project=${r.id}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }
    },
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteProject({ id }),
    onSuccess: (_r, id) => {
      if (openId === id) setOpenId(null);
      setConfirmDelete(null);
      invalidate();
    },
  });

  if (openId !== null) {
    return (
      <ProjectDetail
        key={openId}
        projectId={openId}
        onBack={() => setOpenId(null)}
        onReference={onReference}
      />
    );
  }

  const projects: Project[] = list.data?.projects ?? [];
  const groupTitles=new Map((list.data?.creative_path_groups??[]).map(group=>[group.id,group.name]));
  const visitedGroups=new Set<number>();
  const renderProject=(p:Project)=>(
    <div
      key={p.id}
      className="rounded-lg border p-4 project-kind-card"
      data-project-kind={projectKind(p)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="project-kind-title">
            <p className="font-display text-lg font-bold">{p.name}</p><ProjectKindMark project={p}/>
          </div>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
            {p.creative_path_status==="waiting" ? "已绑定创作指引" : p.goal || "（未写创作目标）"}
          </p>

        </div>
        <div className="flex flex-wrap gap-2">
          {p.project_mode==="reverse" && <PrimaryButton onClick={()=>onReference(p.id)}>在工作台逆向</PrimaryButton>}
          {p.project_mode==="reverse" ? <GhostButton onClick={()=>setOpenId(p.id)}>项目信息</GhostButton>
            : <PrimaryButton onClick={() => setOpenId(p.id)}>打开</PrimaryButton>}
          {confirmDelete === p.id ? (
            <>
              <GhostButton danger onClick={() => del.mutate(p.id)}>
                确认删除
              </GhostButton>
              <GhostButton onClick={() => setConfirmDelete(null)}>
                取消
              </GhostButton>
            </>
          ) : (
            <GhostButton danger onClick={() => setConfirmDelete(p.id)}>
              删除
            </GhostButton>
          )}
        </div>
      </div>
          <p className="project-card-meta font-mono2 text-xs" style={{ color: "var(--dim)" }}>
            {p.version_count} 个版本 · 最新{" "}
            {p.latest_version_no ? `v${p.latest_version_no}` : "—"} · 更新于{" "}
            {fmtDate(p.updated_at)}
          </p>
      {confirmDelete === p.id ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
          将连同全部版本、场景与评价一并删除，不可恢复。
        </p>
      ) : null}
    </div>
  );
  return (
    <div>
      {/* 视觉上不再重复显示“创作项目”（顶栏子选项本身已经是这个文字），但页面语义
         标题（heading 角色）必须保留——屏幕阅读器和既有测试都依赖它判断当前在哪个
         页面，所以用 sr-only 只隐藏视觉呈现，不去掉语义结构。
         “新建项目”按钮通过 createPortal 挂到顶栏右侧的操作区容器（headerActions，
         来自 App.tsx 里 ModuleNavigation 的 actionsRef），和下面分栏文字横向对齐，
         展开/收起状态仍留在本组件自己管理。 */}
      <h2 className="sr-only">创作项目</h2>
      {headerActions ? createPortal(
        <span className="new-project-action project-entry-split" role="group" aria-label="新建项目入口">
          <button type="button" className="project-entry-create app-primary-solid rounded-md px-4 py-2 text-sm" aria-expanded={showNew}
            aria-label={showNew?"收起":"＋ 新建项目"}
            onClick={() => { if (showNew) cancelDraft(); setShowNew(!showNew); }}>
            <span className="project-entry-label">
              {!showNew&&<span className="project-entry-plus" aria-hidden="true">＋</span>}
              {showNew?"收起":"新建项目"}
            </span>
          </button>
          <button type="button" className="project-entry-brain app-primary-solid" aria-label="打开创作路径" title="打开创作路径"
            aria-haspopup="dialog" disabled={create.isPending} onClick={()=>{
              if(draftRequest.current)cancelDraft();
              setPathOpen(true);
            }}><BrainIcon/></button>
        </span>,
        headerActions,
      ) : null}

      {viewGroup!==null && savedBoard.data && <CreativePathBoard key={viewGroup} snapshot={savedBoard.data.board} onClose={()=>setViewGroup(null)}/>}
      {viewGroup!==null && savedBoard.error && <p role="alert">读取推理板失败：{savedBoard.error.message}
        <button type="button" className="app-button" onClick={()=>setViewGroup(null)}>关闭提示</button></p>}
      {pathOpen && <CreativePathBoard onClose={()=>setPathOpen(false)} onShell={(id,members)=>{
        setPathOpen(false);setShowNew(false);invalidate();if(members===1)setOpenId(id);
      }} onTransfer={draft=>{
        setPathOpen(false);setProjectMode("production");setImagineFirst(false);setShowNew(true);
        setName(current=>current.trim()?current:draft.name);
        setGoal(current=>current.trim()?current:draft.goal);
        setScript(current=>current.trim()?current:draft.script);
        requestAnimationFrame(()=>newProjectForm.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus());
      }}/>}
      {showNew ? (
        <form
          ref={newProjectForm}
          method="post"
          className="mb-6 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!create.isPending && !draftRequest.current) {
              const submitter = (event.nativeEvent as SubmitEvent).submitter;
              create.mutate(submitter?.getAttribute("value") === "design");
            }
          }}
        >
          {projectMode==="production" ? <RouteDecisionCard value={routeTrack} onChange={setRouteTrack} disabled={draftPending||create.isPending} /> : null}
          <fieldset className="mb-3 flex flex-wrap gap-3">
            <legend className="mb-1 text-sm font-semibold">项目入口</legend>
            <label className="flex items-center gap-2"><input name="project_mode" type="radio" checked={projectMode==="production"} onChange={()=>setProjectMode("production")} disabled={draftPending||create.isPending}/>常规制作</label>
            <label className="flex items-center gap-2"><input name="project_mode" type="radio" checked={projectMode==="reverse"} onChange={()=>setProjectMode("reverse")} disabled={draftPending||create.isPending}/>视频逆向工程</label>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={projectMode==="reverse"?"分析目标":"想做什么？"}>
              <TextInput aria-label={projectMode==="reverse"?"新项目分析目标":"新项目创作目标"}
                disabled={draftPending} name="goal" placeholder={projectMode==="reverse"?"希望拆解哪段画面？":"例如，锤子落下，烧红的铁块留下压痕"}
                value={goal} onChange={e=>setGoal(e.target.value)}/>
            </Field>
            <Field label="项目名称（可选）">
              <TextInput aria-label="新项目名称" disabled={draftPending} name="name"
                placeholder="留空取目标开头" value={name} onChange={e=>setName(e.target.value)}/>
            </Field>
          </div>
          {projectMode==="production" ? <>
          <details className="mt-3 text-sm" open={!!script||!!creativeIntent||draftPending||undefined}>
            <summary className="cursor-pointer font-semibold">构思、文稿和风格（可选）</summary>
          <section className="my-3 rounded-lg border p-3 text-sm" style={{background:"var(--surface2)",borderColor:"var(--border)"}}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <strong>想象池 · 创作意图</strong>
              <button type="button" className="app-button" disabled={create.isPending || (!imagining && (draftPending || !goal.trim()))}
                onClick={()=>imagining?cancelDraft():void generateDraft(true)}>{imagining?"取消构思":creativeIntent.trim()?"换个构思":"AI 自由构思"}</button>
            </div>
            <TextArea aria-label="新项目创作意图" rows={3} maxLength={8000} value={creativeIntent} disabled={draftPending || create.isPending}
              onChange={e=>setCreativeIntent(e.target.value)} placeholder="想让观众看到、听到或感受到什么？留空也可以先建项目。"/>
            {creativeIntent.trim()?<p style={{color:"var(--dim)"}}>写初稿和创建项目时将采用这段构思。可直接修改或清空。</p>:
              <label className="inline-flex items-center gap-2"><input type="checkbox" checked={imagineFirst} disabled={draftPending}
                onChange={e=>setImagineFirst(e.target.checked)}/>AI 写初稿前先自由构思</label>}
            {draftNotice?.error && <p role="alert">{draftNotice.text}</p>}
          </section>
          <fieldset className="mt-3">
            <legend className="mb-1 text-sm" style={{ color: "var(--dim)" }}>文稿风格（可选）</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {SCRIPT_STYLE_OPTIONS.map((style) => {
                const id = `${scriptStyleFieldId}-${style.id || "none"}`;
                const labelId = `${id}-label`;
                const descriptionId = `${id}-description`;
                return (
                  <div key={style.id} className="relative rounded-md border" style={{
                    background: "var(--surface2)",
                    borderColor: scriptStyleId === style.id ? "var(--accent)" : "var(--border)",
                  }}>
                    <input
                      id={id}
                      className="absolute left-3 top-4 accent-[var(--accent)]"
                      type="radio"
                      name="script_style"
                      disabled={draftPending}
                      value={style.id}
                      checked={scriptStyleId === style.id}
                      aria-labelledby={labelId}
                      aria-describedby={style.description ? descriptionId : undefined}
                      onChange={() => setScriptStyleId(style.id)}
                    />
                    <label htmlFor={id} className="flex min-h-12 cursor-pointer flex-col justify-center py-2 pl-9 pr-3">
                      <span id={labelId} className="text-sm font-medium">{style.label}</span>
                      {style.description ? <span id={descriptionId} className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
                        {style.description}
                      </span> : null}
                    </label>
                  </div>
                );
              })}
            </div>
          </fieldset>
          <div className="mt-3">
            <Field label="原文案（将成为 v1）">
              <TextArea
                aria-label="新项目原文案"
                      disabled={draftPending}
                name="script"
                rows={6}
                value={script}
                onChange={(e) => setScript(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" className="app-button" onClick={() => draftPending ? cancelDraft() : void generateDraft()}
              disabled={!draftPending && (!goal.trim() || !!script.trim() || create.isPending)}>
              {draftPending ? "取消生成" : "AI 写初稿"}
            </button>
            <label className="inline-flex items-center gap-2 text-sm" style={{ color: "var(--dim)" }}>
              <input type="checkbox" checked={useDefaultSkill} disabled={draftPending}
                onChange={event => setUseDefaultSkill(event.target.checked)} />
              使用默认改写 Skill
            </label>
          </div>
          {draftPending ? <p role="status" className="text-sm">正在写初稿…</p> : null}
          {draftNotice && !draftNotice.error ? <p role="status" className="text-sm">{draftNotice.text}</p> : null}
          </details>
          </> : <p className="mt-3 text-sm">创建后可在工作台导入原片、划分片段并标注分析重点。</p>}
          <div className="mt-3">
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="app-button is-primary" disabled={create.isPending || draftPending || (!name.trim()&&!goal.trim())}>
                {create.isPending ? "正在创建…" : projectMode==="reverse" ? "创建并进入逆向工程" : "创建项目"}
              </button>
              {projectMode==="production" && <button type="submit" name="destination" value="design" aria-haspopup="dialog" className="app-button" disabled={create.isPending || draftPending || (!name.trim()&&!goal.trim())}>
                创建并打开设计画布
              </button>}
            </div>
            {create.isError ? <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
              创建失败：{create.error.message}
            </p> : null}
          </div>
        </form>
      ) : null}

      {list.isPending ? (
        <p style={{ color: "var(--dim)" }}>加载中…</p>
      ) : projects.length === 0 ? (
        <EmptyNote>还没有项目。点「新建项目」开始第一个创作。</EmptyNote>
      ) : (
        <div className="space-y-3">
          {projects.map(p=>{
            const groupId=p.creative_path_group_id;
            const title=groupId===undefined?undefined:groupTitles.get(groupId);
            if(groupId===undefined||!title)return renderProject(p);
            if(visitedGroups.has(groupId))return null;
            visitedGroups.add(groupId);
            const members=projects.filter(project=>project.creative_path_group_id===groupId)
              .sort((a,b)=>Number(b.project_mode==="reverse")-Number(a.project_mode==="reverse"));
            return <section className="creative-project-cluster" aria-label={`推理板「${title}」的关联项目`} key={`group-${groupId}`}>
              <header className="creative-cluster-root project-kind-card rounded-lg border p-4" data-project-kind="path" data-board-root>
                <div className="min-w-0">
                  <div className="project-kind-title">
                    <h3 className="font-display text-lg font-bold">{title}</h3>
                    <span className="project-kind-mark" data-project-kind="path">推理板</span>
                  </div>
                  <p className="mt-1 text-sm" style={{color:"var(--dim)"}}>关联项目的初始创作指引</p>
                </div>
                <button type="button" className="app-button is-primary" aria-haspopup="dialog"
                  disabled={viewGroup===groupId&&savedBoard.isFetching} onClick={()=>{setPathOpen(false);setViewGroup(groupId);}}>
                  {viewGroup===groupId&&savedBoard.isFetching?"正在打开…":"查看推理板"}
                </button>
              </header>
              <ul className="creative-cluster-branches">
                {members.map(project=><li key={project.id} data-branch-role={project.project_mode==="reverse"?"reverse":"creative"}>{renderProject(project)}</li>)}
              </ul>
            </section>;
          })}
        </div>
      )}
    </div>
  );
}
