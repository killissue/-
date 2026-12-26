import {DirectorMap} from "../DirectorMap";
import {DeliveryPreview} from "../DeliveryBoard";
import type {Category} from "../../../shared/production-handoff";
import {SceneDirectorReference} from "./plan/SceneDirectorReference";
import { fixedRegionSchema } from "../../../shared/style-observation";
import { useRankedCapabilities } from "../library-favorites";
// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { useInlineEditor } from "../app/useInlineEditor";
import { ContinuityPanel } from "./plan/ContinuityPanel";
import { Badge, type Capability, Chip, copyText, downloadText, EmptyNote, Field, GhostButton, intOr, PrimaryButton, type Project, type Scene, Select, TextArea, TextInput, useInvalidate } from "../app/shared";
import { ProjectSpecs } from "./plan/ProjectSpecs";
import { AdvancedFold } from "./plan/AdvancedFold";
import { GuideAttach, GuideRemoveButton, SceneGuideDirectory } from "./plan/GuideAttach";
import { GuideIndexCards } from "./plan/GuideIndexCards";
import { SkillPicker } from "../SkillPicker";
import { useSceneTransitions } from "../SceneTransitionPicker";
import { useSceneGapLayout } from "./plan/useSceneGapLayout";
import { useSceneGuideDrop } from "./plan/useSceneGuideDrop";
import { useSceneResources } from "./plan/SceneResources";
import { clamp01, type Cue, type CueForm, emptyLayerForm, emptySceneForm, formToFormats, IN_PRESETS, type Layer, LAYER_TYPE_LABEL, layerAdvBadges, type LayerForm, layerFormMoments, layerToForm, type MarkForm, nextName, numOr, OUT_PRESETS, posOr, SCENE_FIELDS, type SceneFormState } from "./plan/scene-form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useRef, useState } from "react";
import "./plan/scene-cards.css";
import "./plan/plan-settings.css";

const startSkillNote = "本场景的 Skill 参考";
function isStartSkill(mark: MarkForm) {
  return /^scene-skill-\d+$/.test(mark.name) && mark.frame === "0" && mark.note === startSkillNote && !mark.prompt && !!mark.skillId;
}

type PlanFocus = { anchor: string; nonce: number } | null;
const defaultFormats = ["wide", "vertical"];

export function PlanModule({ projectId, setProjectId, focus }: {
  projectId: number | null;
  setProjectId: (id: number, replace?: boolean) => void;
  focus?: PlanFocus;
}) {
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];
  const project = projectId === null ? projectList[0] : projectList.find(item => item.id === projectId);
  useEffect(() => {
    if (projectId === null && project) setProjectId(project.id, true);
  }, [projectId, project, setProjectId]);

  return <div>
    {/* 视觉上不再重复显示“视觉规划”（顶栏子选项本身已经是这个文字），但页面语义
       标题（heading 角色）必须保留，用 sr-only 只隐藏视觉呈现，不去掉语义结构。 */}
    <h2 className="sr-only">视觉规划</h2>
    {projectList.length ? <div className="mb-5 w-full max-w-sm">
      <Field label="所属项目">
        <Select aria-label="规划所属项目" value={project?.id ?? ""}
          onChange={event => setProjectId(Number(event.target.value))}>
          {!project ? <option value="" disabled>请选择项目</option> : null}
          {projectList.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
      </Field>
    </div> : null}
    {project ? <ProjectPlan key={project.id} reverse={project.project_mode==="reverse"} activeId={project.id} focus={focus} /> : <>
      {!projects.isPending && <SceneGuideDirectory />}
      {projects.isPending ? <p role="status">正在读取项目…</p>
        : projects.isError ? <p role="alert">无法读取项目列表。</p>
        : projectId !== null ? <EmptyNote>该项目不存在或已删除，请选择一个项目。</EmptyNote>
        : <EmptyNote>先在「创作项目」里建一个项目，再为它做视觉规划。</EmptyNote>}
    </>}
  </div>;
}

function ReverseScenePreview({scene,projectId,fps}:{scene:Scene;projectId:number;fps:number}) {
  const media=useRef<HTMLVideoElement>(null);
  const [position,setPosition]=useState<number|null>(null);
  const invalidate=useInvalidate();
  const source=scene.carry.reverse_source!;
  const save=useMutation({
    mutationFn:async (second:number)=>{
      const current=(await api.listScenes({project_id:projectId})).scenes.find(row=>row.id===scene.id);
      if (!current || JSON.stringify(current.carry.reverse_source)!==JSON.stringify(source)) throw Error("片段已更新，请刷新后标记");
      return api.upsertScene({id:scene.id,project_id:projectId,marks:[...current.marks,{
        name:nextName("source-focus",new Set(current.marks.map(mark=>mark.name))),
        frame:Math.max(0,Math.min(current.dur_frames-1,Math.round((second-source.start)*fps))),
        note:"重点观察原片 "+second.toFixed(3)+"s",prompt:"",skillId:"",
        source_mark:{id:source.id,second,basis:"media"},
      }]});
    }, onSuccess:()=>invalidate(),
  });
  return <div className="mt-2 grid gap-2 rounded border p-2 text-sm">
    <p>原片 {source.start.toFixed(2)}–{source.end.toFixed(2)}s</p>
    <video ref={media} aria-label="参考片段预览" controls playsInline preload="metadata" className="w-full max-w-md"
      src={`/api/reverse-video/file?project=${projectId}&id=${source.id}#t=${source.start},${source.end}`}
      onSeeked={event=>setPosition(event.currentTarget.currentTime)}
      onTimeUpdate={event=>setPosition(event.currentTarget.currentTime)}
    />
    <div><GhostButton disabled={save.isPending || position===null || position<source.start || position>=source.end}
      onClick={()=>{const second=media.current?.currentTime;if(second!==undefined&&second>=source.start&&second<source.end)save.mutate(second);}}>
        标记原片此刻
      </GhostButton>
      <a className="app-button" href={`?module=runs&project=${projectId}&clip=${source.id}&scene=${scene.id}&second=${position!==null && position>=source.start && position<source.end ? position : source.start}`}>在原片上标注</a></div>
    {scene.marks.filter(m=>m.source_mark).map(m=>
      <a key={m.name} className="reverse-link" href={`?module=runs&project=${projectId}&clip=${source.id}&scene=${scene.id}&second=${m.source_mark!.second}`}>
        {m.source_mark!.roi?"▣":"◷"} {m.source_mark!.second.toFixed(2)}s · {m.note} {m.prompt && " — "+m.prompt}
      </a>)}
    {save.isSuccess && <p role="status">时刻已保存，点上方时间可回到工作台补充标注。</p>}
    {save.isError && <p role="alert">{save.error.message}</p>}
  </div>;
}

function ProjectPlan({ activeId, focus, reverse }: { activeId: number; focus?: PlanFocus; reverse:boolean }) {
  const invalidate = useInvalidate();
  const scenes = useQuery({
    queryKey: ["scenes", activeId],
    queryFn: () => api.listScenes({ project_id: activeId }),
  });
  useEffect(() => {
    if (!focus || scenes.isPending) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`plan-${focus.anchor}`);
      target?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focus, scenes.isPending]);
  const sceneList: Scene[] = scenes.data?.scenes ?? [];
  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    if(params.get("module")!=="plan"||params.get("project")!==String(activeId))return;
    const sceneId=Number(params.get("scene"));
    if(!Number.isSafeInteger(sceneId)||sceneId<=0||!sceneList.some(item=>item.id===sceneId))return;
    const card=document.querySelector<HTMLDetailsElement>(`.plan-scene-card[data-guide-scene="${sceneId}"]`);
    if(!card)return;
    card.open=true;
    const frame=requestAnimationFrame(()=>card.querySelector<HTMLElement>(".director-scene-ref")?.scrollIntoView({block:"center"}));
    return ()=>cancelAnimationFrame(frame);
  },[activeId,scenes.data]);
  const sceneResources = useSceneResources(activeId, !reverse && sceneList.length > 0);
  const sceneGrid = useSceneGapLayout(sceneList.map(scene => scene.id).join(","));
  const transitions = useSceneTransitions(activeId, sceneList);
  const fps = scenes.data?.fps ?? 30;
  // 能力列表（标记载荷的着重技能下拉用，与批注表单同口径：按 slug 引用）
  const planCaps = useQuery({
    queryKey: ["capabilities", ""], enabled:!reverse,
    queryFn: () => api.listCapabilities({}),
  });
  const planCapList: Capability[] = useRankedCapabilities(planCaps.data?.capabilities,!reverse);

  const [fpsDraft, setFpsDraft] = useState<string | null>(null);
  const fpsText = fpsDraft ?? String(fps);
  const formats = scenes.data?.formats ?? defaultFormats;

  const [fmtOpen, setFmtOpen] = useState<number | null>(null);

  const { editing, heading: editorHeading, open: openEditor, close: closeEditor } = useInlineEditor();
  const [form, setForm] = useState<SceneFormState>(emptySceneForm);
  const editBase = useRef<SceneFormState | null>(null);
  const sceneIndex = useRef<HTMLElement>(null);
  const sceneCopy = useRef<HTMLElement>(null);
  const sceneProperties = useRef<HTMLElement>(null);
  const [showCards, setShowCards] = useState(false);
  useEffect(() => setShowCards(false), [editing]);
  const [compactScenes, setCompactScenes] = useState(false);
  const [layerIndex, setLayerIndex] = useState(0);
  const [formErr, setFormErr] = useState("");
  // 渐进折叠状态（不持久化，默认收起）：每图层「高级时序」按下标、场景级「高级细项」一个开关
  const [layerAdvOpen, setLayerAdvOpen] = useState<Record<number, boolean>>({});
  const [detailOpen, setDetailOpen] = useState(false);
  const [pack, setPack] = useState("");
  const [copied, setCopied] = useState(false);
  // 任务包经验注入摘要（从生成的任务包 JSON 里解析 lessons / knownFailures 两段，透明展示带入了什么）
  const [packMatch, setPackMatch] = useState<{
    lessons: { id: number; rule: string; matchedBy: string[] }[];
    knownFailures: { id: number; rule: string; matchedBy: string[] }[];
  } | null>(null);

  const upsert = useMutation({
    mutationFn: async () => {
      const payload = (form: SceneFormState) => ({
        id: typeof editing === "number" ? editing : undefined,
        project_id: activeId,
        title: form.title.trim(),
        slug: form.slug.trim(),
        dur_frames: Math.max(0, intOr(form.durFrames, 0)),
        intent: form.intent,
        style: form.style,
        camera: form.camera,
        motion: form.motion,
        material: form.material,
        sound: form.sound,
        keep: form.keep,
        avoid: form.avoid,
        layers: form.layers.map((l) => ({
          id: l.id.trim(),
          type: l.type,
          content: l.content,
          at: { x: clamp01(numOr(l.x, 0.5)), y: clamp01(numOr(l.y, 0.5)) },
          in: l.inPreset
            ? {
                preset: l.inPreset,
                at: intOr(l.inAt, 0),
                dur: Math.max(0, intOr(l.inDur, 0)),
                stagger: l.staggerBy
                  ? {
                      by: l.staggerBy,
                      each: Math.max(0, intOr(l.staggerEach, 0)),
                      from: l.staggerFrom,
                    }
                  : null,
                spring: l.springOn
                  ? {
                      damping: posOr(l.springDamping, 14),
                      stiffness: posOr(l.springStiffness, 120),
                      mass: posOr(l.springMass, 1),
                    }
                  : null,
                unitCount:
                  l.unitCount.trim() === ""
                    ? null
                    : Math.max(0, intOr(l.unitCount, 0)),
              }
            : null,
          out: l.outPreset
            ? { preset: l.outPreset, at: intOr(l.outAt, 0), dur: Math.max(0, intOr(l.outDur, 0)) }
            : null,
          formats: formToFormats(l),
        })),
        marks: form.marks.map((m) => ({
          name: m.name.trim(),
          frame: intOr(m.frame, 0),
          note: m.note,
          prompt: m.prompt.trim(),
          skillId: m.skillId.trim(),
          ...(m.source_mark?.roi && {source_mark:m.source_mark}),
        })),
        cues: form.cues.map((c) => ({
          id: c.id.trim(),
          kind: c.kind,
          file: c.file,
          at: c.at.trim() || "0s",
          gain: Math.min(1, Math.max(0, numOr(c.gain, 0.8))),
          fadeOut: Math.max(0, numOr(c.fadeOut, 0)),
        })),
        guide_ids: form.guideIds,
        carry: { in: form.carryIn.trim(), out: form.carryOut.trim(), hold_frames: Math.max(0, intOr(form.holdFrames, 0)), performance_handoff: form.performanceHandoff },
      });
      const current = payload(form);
      const baseline = payload(typeof editing === "number" && editBase.current ? editBase.current : emptySceneForm);
      const delta = Object.fromEntries(Object.entries(current).filter(([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(baseline[key as keyof typeof baseline])));
      return api.upsertScene({ ...delta, id: current.id, project_id: current.project_id });
    },
    onSuccess: () => {
      closeEditor();
      setForm(emptySceneForm);
      setFormErr("");
      invalidate();
    },
    onError: (e) => setFormErr(String(e)),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteScene({ id }),
    onSuccess: () => invalidate(),
  });
  const guideChange = useMutation({
    mutationFn: ({ kind, sceneId, guideId }: { kind: "attach" | "detach"; sceneId: number; guideId: string; animateDrop?: boolean }) => {
      const args = { project_id: activeId, scene_id: sceneId, guide_id: guideId };
      return kind === "attach" ? api.attachSceneGuide(args) : api.detachSceneGuide(args);
    },
    onSuccess: async (_, { kind, sceneId, guideId }) => {
      if (editing === sceneId) {
        const guideIdsAfter = (ids: string[]) => kind === "detach" ? ids.filter(id => id !== guideId) : ids.includes(guideId) ? ids : [...ids, guideId];
        if (editBase.current) editBase.current = { ...editBase.current, guideIds: guideIdsAfter(editBase.current.guideIds) };
        setForm(current => {
          if (kind === "detach") return { ...current, guideIds: current.guideIds.filter(id => id !== guideId) };
          return current.guideIds.includes(guideId) ? current : { ...current, guideIds: [...current.guideIds, guideId] };
        });
      }
      await scenes.refetch();
    },
    onError: () => { void scenes.refetch(); },
  });
  const guideBusy = guideChange.isPending || upsert.isPending;
  const guideDrop = useSceneGuideDrop(transitions.area, sceneList, (sceneId, guideId, animateDrop) => {
    if (!guideBusy) guideChange.mutate({ kind: "attach", sceneId, guideId, animateDrop });
  });
  const gen = useMutation({
    mutationFn: async () => await api.buildTaskPack({ project_id: activeId }),
    onSuccess: (r) => {
      setPack(r.json);
      setCopied(false);
      try {
        const parsed: unknown = JSON.parse(r.json);
        const o =
          parsed && typeof parsed === "object"
            ? (parsed as Record<string, unknown>)
            : {};
        const pick = (v: unknown) =>
          (Array.isArray(v) ? v : []).flatMap((x) => {
            if (!x || typeof x !== "object") return [];
            const e = x as Record<string, unknown>;
            return [
              {
                id: typeof e.id === "number" ? e.id : 0,
                rule: typeof e.rule === "string" ? e.rule : "",
                matchedBy: (Array.isArray(e.matchedBy) ? e.matchedBy : []).filter(
                  (t): t is string => typeof t === "string",
                ),
              },
            ];
          });
        setPackMatch({
          lessons: pick(o.lessons),
          knownFailures: pick(o.knownFailures),
        });
      } catch {
        setPackMatch(null);
      }
    },
  });

  // 以当前任务包快照生成执行单（快照冻结，之后改规划不影响它）
  const [runTitle, setRunTitle] = useState("");
  const [skipReason, setSkipReason] = useState("");
  useEffect(() => setSkipReason(""), [activeId, sceneList.length]);
  const [requireReview, setRequireReview] = useState(false);
  const delivery=useQuery({queryKey:["delivery",activeId,"preview"],queryFn:()=>api.getDeliveryBoard({project_id:activeId}),enabled:!reverse});
  const base=delivery.data?.plan;
  const [edits,setEdits]=useState<{version:string;values:Record<string,Category>}>();
  const changed=!!edits&&edits.version!==base?.version;
  const choices=changed?{}:edits?.values??{};
  const handoff=base&&{...base,items:base.items.map(i=>({...i,category:choices[i.id]??i.category}))};
  const inherited=handoff?.items.filter(i=>i.category==="required").map(i=>i.check)??[];
  const [runChecks, setRunChecks] = useState("");
  const [watchRegion, setWatchRegion] = useState(false);
  const [windowFields, setWindowFields] = useState(["","","","","",""]);
  const [first, end, ...percent] = windowFields.map(Number);
  const region = fixedRegionSchema.safeParse({
    first_frame:first, end_frame:end, roi:percent.map(n=>n/100),
  });
  const invalidRegion = watchRegion && (!sceneList.length || windowFields.some(s=>!s.trim()) ||
    !region.success || region.data.end_frame - region.data.first_frame > 3000);
  const runCheckList = [...new Set(runChecks.split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
  const plannedFrames = sceneList.reduce((sum, scene) => sum + Math.max(0, scene.dur_frames), 0);
  const [newRun, setNewRun] = useState<{ id: number; title: string; projectId: number } | null>(null);
  const createRun = useMutation({
    onError:()=>{if(!reverse)void delivery.refetch();},
    mutationFn: async (projectId: number) =>
      await api.createRun({ project_id: projectId, title: runTitle,
        ...(!sceneList.length && {scene_skip_reason:skipReason.trim()}),
        acceptance_checks: runCheckList,
        ...(handoff&&(handoff.items.length||handoff.awaiting_confirmation)&&{delivery:{version:handoff.version,
          choices:Object.entries(choices).map(([id,category])=>({id,category}))}}),
        ...(requireReview && { require_batch_review: true }),
        ...(watchRegion && region.success && {fixed_region:region.data}) }),
    onSuccess: (r, projectId) => {
      setRunTitle("");
      setSkipReason("");
      setRunChecks("");setEdits(undefined);
      setRequireReview(false);
      setWatchRegion(false);
      setWindowFields(["","","","","",""]);
      setNewRun({ ...r, projectId });
      invalidate();
    },
  });

  const startEdit = (s: Scene, trigger: HTMLButtonElement) => {
    if (guideBusy) return;
    const baseline = editing === "new" ? emptySceneForm : editBase.current;
    if (editing !== null && editing !== s.id && JSON.stringify(form) !== JSON.stringify(baseline)
      && !window.confirm("切换场景会放弃未保存的修改，继续切换吗？")) return;
    if (!openEditor(s.id, trigger)) return;
    setLayerIndex(0);
    setFormErr("");
    setLayerAdvOpen({});
    setDetailOpen(false);
    const draft: SceneFormState = {
      title: s.title,
      slug: s.slug,
      durFrames: String(s.dur_frames),
      intent: s.intent,
      style: s.style,
      camera: s.camera,
      motion: s.motion,
      material: s.material,
      sound: s.sound,
      keep: s.keep,
      avoid: s.avoid,
      layers: s.layers.map(layerToForm),
      marks: s.marks.map((m) => ({
        name: m.name,
        frame: String(m.frame),
        note: m.note,
        prompt: m.prompt ?? "",
        skillId: m.skillId ?? "",
        source_mark:m.source_mark,
      })),
      cues: s.cues.map((c) => ({
        id: c.id,
        kind: c.kind,
        file: c.file,
        at: c.at,
        gain: String(c.gain),
        fadeOut: String(c.fadeOut),
      })),
      guideIds: s.guides.map((g) => g.id),
      carryIn: s.carry.in,
      carryOut: s.carry.out,
      performanceHandoff: s.carry.performance_handoff === true,
      holdFrames: String(s.carry.hold_frames),
    };
    editBase.current = draft;
    setForm(draft);
  };

  // 表单内即时校验：地址格式与同项目唯一、图层 id 唯一、标记名不与派生时刻冲突
  const slugVal = form.slug.trim();
  const slugTaken = sceneList.some(
    (s) => s.slug === slugVal && slugVal !== "" && s.id !== editing,
  );
  const slugBad = slugVal !== "" && !/^[A-Za-z][A-Za-z0-9_-]*$/.test(slugVal);
  const layerIds = form.layers.map((l) => l.id.trim()).filter(Boolean);
  const layerDup = new Set(layerIds).size !== layerIds.length;
  const derivedNames = new Set(form.layers.flatMap(layerFormMoments));
  const markNames = form.marks.map((m) => m.name.trim()).filter(Boolean);
  const markDup = new Set(markNames).size !== markNames.length;
  const markClash = markNames.some((n) => derivedNames.has(n));
  const cueIds = form.cues.map((c) => c.id.trim()).filter(Boolean);
  const cueDup = new Set(cueIds).size !== cueIds.length;
  const formInvalid =
    // 必填压减：新建只要求意图 why（标题/地址留空由服务端自动生成）；编辑既有场景仍要求标题
    (editing === "new" ? !form.intent.trim() : !form.title.trim()) ||
    slugTaken ||
    slugBad ||
    layerDup ||
    markDup ||
    markClash ||
    cueDup ||
    form.layers.some((l) => !l.id.trim()) ||
    form.marks.some((m) => !m.name.trim()) ||
    form.cues.some((c) => !c.id.trim());

  const setLayer = (i: number, patch: Partial<LayerForm>) =>
    setForm((f) => ({
      ...f,
      layers: f.layers.map((l, j) => (j === i ? { ...l, ...patch } : l)),
    }));
  const setMark = (i: number, patch: Partial<MarkForm>) =>
    setForm((f) => ({
      ...f,
      marks: f.marks.map((m, j) => (j === i ? { ...m, ...patch } : m)),
    }));
  const setCue = (i: number, patch: Partial<CueForm>) =>
    setForm((f) => ({
      ...f,
      cues: f.cues.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    }));

  const formFps = Math.max(1, intOr(fpsText, fps));
  const formDurSec =
    intOr(form.durFrames, 0) > 0
      ? (intOr(form.durFrames, 0) / formFps).toFixed(1)
      : null;

  return (
    <div>
      {scenes.isPending ? <p role="status">正在读取场景…</p>
        : scenes.isError ? <p role="alert">无法读取当前项目的场景。</p> : (
        <>
          <div id="plan-scenes" className="space-y-3" ref={transitions.area} onKeyDown={event => {
            if (event.key === "Escape") {
              if (guideDrop.activeGuide) {
                event.preventDefault();
                guideDrop.cancel(true);
              } else transitions.cancelSelection();
            }
          }}>
            <div className="scene-plan-heading">
              <h2 className="font-display text-lg font-bold">{reverse?"原片片段":"场景规划"}</h2>
              <div className="desk-switch" role="group" aria-label="场景排列">
                {editing !== null && <button type="button" aria-expanded={showCards}
                  onClick={() => setShowCards(value => !value)}>{showCards ? "收起场景" : "展开场景"}</button>}
                <button type="button" aria-pressed={!compactScenes} onClick={() => { setShowCards(true); setCompactScenes(false); }}>卡片</button>
                <button type="button" aria-pressed={compactScenes} onClick={() => { setShowCards(true); setCompactScenes(true); }}>目录</button>
              </div>
              {!reverse && transitions.control}
            </div>
            {!reverse && <>
            {transitions.feedback}
            {sceneResources.controls}
            <SceneGuideDirectory mount={{
              drop: guideDrop,
              hasScenes: sceneList.length > 0,
              busy: guideBusy,
              message: guideChange.isSuccess && guideChange.variables.kind === "attach"
                ? `已保存到场景「${sceneList.find(s => s.id === guideChange.variables.sceneId)?.title ?? ""}」` : "",
              error: guideChange.variables?.kind === "attach" ? guideChange.error?.message : undefined,
            }} />
            <span ref={guideDrop.ghost} className="scene-transition-ghost scene-guide-ghost"
              aria-hidden="true" hidden={!guideDrop.dragged}>{guideDrop.dragged?.title}</span>
            </>}
            <div className="scene-card-grid"
              style={editing !== null && !showCards && !guideDrop.activeGuide && !guideChange.isSuccess ? { display: "none" } : undefined}
              data-compact={compactScenes || undefined} ref={sceneGrid}>
            {sceneList.map((s, index) => {
              const next = sceneList[index + 1];
              const detachingHere = guideChange.variables?.kind === "detach" && guideChange.variables.sceneId === s.id;
              const guideJustDropped = guideChange.isSuccess && guideChange.variables.kind === "attach" &&
                guideChange.variables.animateDrop && guideChange.variables.sceneId === s.id &&
                s.guides.some(guide => guide.id === guideChange.variables?.guideId);
              return <Fragment key={s.id}>
              <details className="plan-scene-card" data-guide-saved={guideJustDropped || undefined} name={`plan-scene-${activeId}`} data-guide-scene={s.id} data-guide-drop={guideDrop.cardState(s)}>
                <summary className="scene-card-summary" onClick={event => {
                  guideDrop.chooseScene(s, event);
                  // Let native details handle focus, keyboard activation and mutual exclusion.
                  const card = event.currentTarget.parentElement;
                  if (!event.defaultPrevented && card instanceof HTMLDetailsElement) {
                    card.toggleAttribute("data-motion-enter", event.detail > 0 && !card.open);
                  }
                }}>
                  <span className="scene-card-meta">
                    <span>场景 {String(index + 1).padStart(2, "0")}</span>
                    <span>{s.dur_seconds !== null && s.dur_frames > 0 ? `${s.dur_seconds} 秒` : s.dur_frames > 0 ? `${s.dur_frames} 帧` : "时长待定"}</span>
                  </span>
                  <span className="scene-card-title">{s.title}</span>
                  <span className="scene-card-intent">{s.intent.trim() || "还没有填写画面意图"}</span>
                  <span className="scene-card-footer">
                    {reverse ? <span>{s.marks.filter(m=>m.source_mark).length} 个标记</span>
                      : <span>{s.layers.length} 层 · {s.marks.length} 个标记{s.guides.length ? ` · ${s.guides.length} 篇指南` : ""}{s.director_reference ? " · 导演数据" : ""}</span>}
                    <span className="scene-card-toggle" aria-hidden="true">
                      <span className="scene-card-collapsed">展开</span><span className="scene-card-expanded">收起</span>
                      <span className="scene-card-chevron" />
                    </span>
                  </span>
                </summary>
                <div className="scene-card-body">
                  <div className="scene-card-actions">
                    <span className="scene-card-address">
                      {reverse ? "片段 "+(index+1) : <><code>{s.slug}</code>{s.dur_frames > 0 && ` · ${s.dur_frames} 帧`}{s.carry.performance_handoff ? " · 表演交接" : ""}</>}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <GhostButton onClick={event => startEdit(s, event.currentTarget)}>编辑场景</GhostButton>
                      <GhostButton danger onClick={() => del.mutate(s.id)}>删除场景</GhostButton>
                    </div>
                  </div>
                {s.carry.reverse_source && <ReverseScenePreview key={s.carry.reverse_source.id+":"+s.carry.reverse_source.start+":"+s.carry.reverse_source.end}
                  scene={s} projectId={activeId} fps={scenes.data?.fps ?? 30}/> }
                <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                  {SCENE_FIELDS.filter(f=>!reverse || s[f.key]?.trim()).map((f) => (
                    <div key={f.key} className="flex gap-2">
                      <dt className="shrink-0" style={{ color: "var(--dim)" }}>
                        {s.carry.performance_handoff && f.key === "intent" ? "观众读出什么" : s.carry.performance_handoff && f.key === "motion" ? "靠什么动作看出来" : f.label}
                      </dt>
                      <dd className="min-w-0 whitespace-pre-wrap">
                        {s[f.key] || "—"}
                      </dd>
                    </div>
                  ))}
                </dl>

                {!reverse && <>
                <SceneDirectorReference projectId={activeId} sceneId={s.id} reference={s.director_reference} note={s.director_note} sounds={s.director_sound_resources}/>
                {s.layers.length > 0 ? (
                  <div className="mt-4">
                    <p className="mb-2 text-sm font-semibold">图层</p>
                    <ul className="space-y-1.5 text-sm">
                      {s.layers.map((l) => (
                        <li key={l.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span className="font-mono2" style={{ color: "var(--accent)" }}>
                            {s.slug}.{l.id}
                          </span>
                          <Badge>{LAYER_TYPE_LABEL[l.type]}</Badge>
                          <span className="min-w-0">{l.content || "—"}</span>
                          <span className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                            at ({l.at.x}, {l.at.y})
                            {l.in ? ` · in ${l.in.preset}@${l.in.at}+${l.in.dur}f` : ""}
                            {l.out ? ` · out ${l.out.preset}@${l.out.at}+${l.out.dur}f` : ""}
                            {l.in?.stagger
                              ? ` · stagger ${l.in.stagger.by}×${l.units} each ${l.in.stagger.each}/${l.in.stagger.from}`
                              : ""}
                            {l.in?.spring
                              ? ` · spring 停稳 ${l.spring_frames ?? "—"}f（d${l.in.spring.damping}/k${l.in.spring.stiffness}/m${l.in.spring.mass}）`
                              : ""}
                            {Object.keys(l.formats).length > 0
                              ? ` · 时序已单独设置：${Object.keys(l.formats).join("、")}`
                              : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="mt-4">
                  <p className="mb-2 text-sm font-semibold">地址清单</p>
                  <div className="flex flex-wrap gap-1.5">
                    {s.addresses.map((a) => (
                      <Chip key={a} accent={a === s.slug}>{a}</Chip>
                    ))}
                  </div>
                </div>

                <div className="mt-3">
                  <p className="mb-2 text-sm font-semibold">
                    标记
                    <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      图层自动生成入场、停稳和出场时刻，也可添加自定义标记。用「标记名＋帧数」引用，如 ruleIn+6。
                    </span>
                  </p>
                  {s.events.length > 0 || s.marks.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {s.events.map((e) => (
                        <Chip key={e.name} accent={e.name.endsWith("Settled")}>
                          {s.slug}.{e.name} · {e.frame}f
                        </Chip>
                      ))}
                      {s.marks.map((m) => (
                        <span key={m.name} className="inline-flex items-center gap-1 text-xs" style={{ color: "var(--dim)" }}>
                          {s.slug}.{m.name} = {m.frame >= 0 ? `+${m.frame}f` : `${m.frame}f`}
                          {m.note ? `（${m.note}）` : ""}
                          {m.prompt ? <Badge tone="accent">◆ 提示词</Badge> : null}
                          {m.skillId ? <Badge tone="accent">技能 {m.skillId}</Badge> : null}
                        </span>
                      ))}
                      {s.events.length > 0 && formats.length > 1 ? (
                        <GhostButton
                          onClick={() => setFmtOpen(fmtOpen === s.id ? null : s.id)}
                          ariaLabel={`${fmtOpen === s.id ? "收起" : "查看"}场景 ${s.slug} 的各画幅时刻`}
                        >
                          {fmtOpen === s.id ? "收起各画幅时刻" : "查看各画幅时刻"}
                        </GhostButton>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-sm" style={{ color: "var(--dim)" }}>
                      暂无标记 — 给场景加图层后会自动派生时刻标记。
                    </p>
                  )}
                  {fmtOpen === s.id && s.events.length > 0 ? (
                    <div className="mt-2 overflow-x-auto">
                      <table className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                        <thead>
                          <tr>
                            <th className="px-2 py-1 text-left font-normal">事件</th>
                            {formats.map((f) => (
                              <th key={f} className="px-2 py-1 text-left font-normal">{f}</th>
                            ))}
                            <th className="px-2 py-1 text-left font-normal" style={{ color: "var(--accent)" }}>
                              合并
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.events.map((e) => (
                            <tr key={e.name}>
                              <td className="px-2 py-1">{e.name}</td>
                              {formats.map((f) => (
                                <td key={f} className="px-2 py-1">
                                  {e.by_format[f] != null ? `${e.by_format[f]}f` : "—"}
                                </td>
                              ))}
                              <td className="px-2 py-1" style={{ color: "var(--text)" }}>
                                {e.frame}f
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="mt-1 text-xs" style={{ color: "var(--dim)" }}>
                        合并时，入场（In）和出场（Out）取最早帧，停稳（Settled）取最晚帧。
                      </p>
                    </div>
                  ) : null}
                </div>

                {s.cues.length > 0 ? (
                  <div className="mt-3">
                    <p className="mb-2 text-sm font-semibold">声音 cue</p>
                    <ul className="space-y-1 text-sm">
                      {s.cues.map((c) => (
                        <li key={c.id} className="font-mono2 text-xs" style={{ color: "var(--dim)" }}>
                          {c.id} · {c.kind} · {c.file || "（未填文件）"} · at {c.at} · gain {c.gain} · fadeOut {c.fadeOut}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {sceneResources.scenePanel(s.id)}
                <div className="mt-3">
                  <p className="mb-2 text-sm font-semibold">场景参考指南</p>
                  <GuideIndexCards guides={s.guides} label="已挂载指南" actions={guide =>
                    <GuideRemoveButton label={`取消挂载 ${guide.title}`} disabled={guideBusy} onClick={event => {
                      if (event.detail === 0) event.currentTarget.closest(".plan-scene-card")?.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
                      guideChange.mutate({ kind: "detach", sceneId: s.id, guideId: guide.id });
                    }} />
                  } />
                </div>
                <p className="scene-card-hint" role="status">{detachingHere && guideChange.isSuccess ? "已取消挂载指南" : ""}</p>
                {detachingHere && guideChange.error && <p role="alert">{guideChange.error.message}</p>}
                </>}
                </div>
              </details>
              {!reverse && next ? transitions.gap(s, next) : null}
              </Fragment>;
            })}
            </div>
            {sceneList.length === 0 ? (
              <EmptyNote>{reverse?"还没有片段。在工作台导入参考片后，标注画面或选择片段。":"这个项目还没有场景卡。点下方「＋ 新增场景」添加第一张。"}</EmptyNote>
            ) : null}
          </div>

          {!reverse && transitions.typeDialog}
          {editing === null ? reverse ? null : (
            <div className="mt-4">
              <PrimaryButton
                onClick={() => {
                  openEditor("new");
                  setLayerIndex(0);
                  setFormErr("");
                  setForm({ ...emptySceneForm });
                  setLayerAdvOpen({});
                  setDetailOpen(false);
                }}
              >
                ＋ 新增场景
              </PrimaryButton>
            </div>
          ) : (
            <div
              className="scene-desk"
            >
              <div className="scene-columns" data-reference={reverse || undefined}>
              <nav ref={sceneIndex} className="scene-index" aria-label="切换编辑场景">
                <h4 className="desk-caption">场景目录 · {sceneList.length}</h4>
                <div>
                  {sceneList.map((scene, index) => <button type="button" key={scene.id} aria-current={editing === scene.id ? "step" : undefined}
                    disabled={guideBusy} onClick={event => startEdit(scene, event.currentTarget)}>
                    <span>{String(index+1).padStart(2,"0")}</span>
                    <b>{scene.title}</b><small>{scene.dur_frames || "–"} 帧</small>
                  </button>)}
                  {editing === "new" && <button type="button" aria-current="step" disabled>新场景</button>}
                </div>
              </nav>
              <section ref={sceneCopy} tabIndex={-1} className="scene-copy" aria-label="场景内容">
              <h3 ref={editorHeading} tabIndex={-1} className="font-display mb-3 scroll-mt-4 text-lg font-bold">
                {editing === "new" ? "新增场景卡" : "编辑场景卡"}
              </h3>
              <div className={reverse?"grid gap-3":"grid gap-3 sm:grid-cols-3"}>
                <Field
                  label={
                    editing === "new"
                      ? "场景标题（可选，留空自动生成）"
                      : "场景标题（必填）"
                  }
                >
                  <TextInput
                    aria-label="场景标题"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                  />
                </Field>
                {!reverse && <>
                <Field
                  label="场景地址 id"
                  hint="留空自动生成 scene-序号；稳定地址，可改，同项目内唯一"
                >
                  <TextInput
                    aria-label="场景地址 id"
                    placeholder="如 hook"
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  />
                </Field>
                <Field
                  label="时长 dur（帧）"
                  hint={formDurSec ? `≈ ${formDurSec}s @ ${formFps}fps` : "0 = 未设定"}
                >
                  <TextInput
                    aria-label="场景时长帧数"
                    type="number"
                    min={0}
                    value={form.durFrames}
                    onChange={(e) => setForm({ ...form, durFrames: e.target.value })}
                  />
                </Field>
              </>}
              </div>
              {slugBad ? (
                <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
                  地址须以英文字母开头，只含字母、数字、下划线与连字符。
                </p>
              ) : null}
              {slugTaken ? (
                <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
                  地址「{slugVal}」已被同项目其他场景占用。
                </p>
              ) : null}
              {!reverse && <>
              <div className="mt-3 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={form.performanceHandoff}
                    onChange={e => setForm({ ...form, performanceHandoff: e.target.checked })} />
                  将此场景作为角色表演交接
                </label>
                {form.performanceHandoff ? <p className="mt-1" style={{ color:"var(--dim)" }}>
                  沿用本卡意图、运动、衔接三项；建单后冻结，AI 可只读这一镜。最后一镜写收束画面。
                </p> : null}
              </div>
              </>}
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {SCENE_FIELDS.filter(field => (form.performanceHandoff ? ["intent", "motion", "keep", "avoid"] : ["intent", "keep", "avoid"]).includes(field.key)).map((f) => (
                  <Field
                    key={f.key}
                    label={
                      form.performanceHandoff && f.key === "intent" ? "观众此刻读出什么"
                        : form.performanceHandoff && f.key === "motion" ? "靠什么动作让人看出来"
                        : f.key === "intent" && editing === "new" ? "表达意图（why · 新建必填）" : f.label
                    }
                  >
                    <TextArea
                      aria-label={`场景${f.label}`}
                      placeholder={form.performanceHandoff && f.key === "intent" ? "例：她已经听懂，但不愿回答" : form.performanceHandoff && f.key === "motion" ? "例：手停在半空，视线移开，对方察觉她的迟疑" : undefined}
                      rows={f.rows}
                      value={form[f.key]}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                    />
                  </Field>
                ))}
              </div>
              {form.performanceHandoff ? <div className="mt-3">
                <Field label="下一镜接住什么" hint="最后一镜写收束画面">
                  <TextInput aria-label="表演交接下一镜" value={form.carryOut} maxLength={300}
                    onChange={e => setForm({ ...form, carryOut: e.target.value })} />
                </Field>
              </div> : null}

              <details className="mt-3 rounded-md border px-3 py-2" style={{ borderColor:"var(--border)" }}>
                <summary className="cursor-pointer text-sm font-semibold">
                  视听参数{[form.style, form.camera, form.motion, form.material, form.sound].some(value => value.trim()) ? " · 已填写" : ""}
                </summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {SCENE_FIELDS.filter(field => !(form.performanceHandoff ? ["intent", "motion", "keep", "avoid"] : ["intent", "keep", "avoid"]).includes(field.key)).map((f) => (
                  <Field
                    key={f.key}
                    label={
                      f.key === "intent" && editing === "new"
                        ? "表达意图（why · 新建必填）"
                        : f.label
                    }
                  >
                    <TextArea
                      aria-label={`场景${f.label}`}
                      rows={f.rows}
                      value={form[f.key]}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                    />
                  </Field>
                ))}
              </div>

              </details>
              {!reverse && <>
              <details className="mt-3 rounded-md border px-3 py-2" style={{ borderColor:"var(--border)" }}>
                <summary className="cursor-pointer text-sm font-semibold">
                  场景衔接与停顿{(form.carryIn.trim() || form.carryOut.trim() || Number(form.holdFrames) > 0) ? " · 已填写" : ""}
                </summary>
              {/* 衔接：每个交接处要有东西带过去，避免像翻幻灯片 */}
              <div className="mt-4 grid gap-3 md:grid-cols-3">
                <Field label="从上一场带进来" hint="上一场留下的哪个东西变成本场的开头">
                  <TextInput aria-label="从上一场带进来" value={form.carryIn} maxLength={300} onChange={(e) => setForm({ ...form, carryIn: e.target.value })} />
                </Field>
                {form.performanceHandoff ? null : <Field label="留给下一场" hint="本场结尾哪个东西活下来、长成下一场">
                  <TextInput aria-label="留给下一场" value={form.carryOut} maxLength={300} onChange={(e) => setForm({ ...form, carryOut: e.target.value })} />
                </Field>}
                <Field label="计划静止帧数" hint="完全静止的帧数，有停顿动作才落得下来">
                  <TextInput aria-label="计划静止帧数" type="number" min={0} value={form.holdFrames} onChange={(e) => setForm({ ...form, holdFrames: e.target.value })} />
                </Field>
              </div>

              </details>

              {/* 参考指南挂载（Modern Web Guidance 知识面） */}
              <GuideAttach
                guideIds={form.guideIds}
                onChange={(ids) => setForm({ ...form, guideIds: ids })}
                sceneText={[
                  form.intent,
                  form.style,
                  form.camera,
                  form.motion,
                  form.material,
                  form.sound,
                  form.keep,
                  form.avoid,
                  ...form.layers.map((l) => l.content),
                ].join(" ")}
              />

              <div className="mt-3">
                <SkillPicker key={`${activeId}-${editing}`} selected={[...new Set(form.marks.filter(isStartSkill).map(mark => mark.skillId))]}
                  description="追加的 Skill 会保存为本场景第 0 帧的着重技能标记，随任务包交给执行者。"
                  onAdd={slug => setForm(current => {
                    const usedNames = new Set([...current.marks.map(mark => mark.name.trim()), ...current.layers.flatMap(layerFormMoments)]);
                    return { ...current, marks: [...current.marks, {
                      name: nextName("scene-skill", usedNames), frame: "0", note: startSkillNote, prompt: "", skillId: slug,
                    }] };
                  })}
                  onRemove={slug => setForm(current => ({ ...current, marks: current.marks.filter(mark => !isStartSkill(mark) || mark.skillId !== slug) }))} />
              </div>

              </>}
              </section>
              {!reverse && <>
              <aside ref={sceneProperties} tabIndex={-1} className="scene-properties" aria-label="图层与时序">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold">
                    图层
                    <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      地址 {slugVal || "scene"}.{"<layer>"}；位置 at 为画面分数 0..1；入场/出场为预设名 + 起始帧 + 时长帧
                    </span>
                  </p>
                  <GhostButton
                    onClick={() => {
                      setLayerIndex(form.layers.length);
                      setForm((f) => ({
                        ...f,
                        layers: [
                          ...f.layers,
                          {
                            ...emptyLayerForm,
                            id: nextName(
                              "layer",
                              new Set(f.layers.map((x) => x.id.trim())),
                            ),
                          },
                        ],
                      }));
                    }}
                  >
                    ＋ 加图层
                  </GhostButton>
                </div>
                {layerDup ? (
                  <p className="mb-2 text-sm" style={{ color: "var(--danger)" }}>
                    图层 id 在同一场景内不能重复。
                  </p>
                ) : null}
                {form.layers.length > 1 && <div className="desk-switch scene-tabs" role="group" aria-label="选择图层">
                  {form.layers.map((layer,i) => <button key={i} type="button" aria-pressed={i === layerIndex}
                    onClick={() => setLayerIndex(i)}>{layer.id.trim() || "未命名"}{!layer.id.trim() ||
                    layerIds.filter(id => id === layer.id.trim()).length > 1 ? " ⚠" : ""}</button>)}
                </div>}
                <div>
                  {form.layers.map((l, i) => (
                    <div
                      key={i} hidden={i !== layerIndex}
                      className="rounded-md border p-3"
                      style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
                    >
                      <div className="grid gap-2 scene-layer-id">
                        <Field label="图层 id">
                          <TextInput
                            aria-label={`图层${i + 1} id`}
                            placeholder="如 line"
                            value={l.id}
                            onChange={(e) => setLayer(i, { id: e.target.value })}
                          />
                        </Field>
                        <Field label="类型">
                          <Select
                            aria-label={`图层${i + 1}类型`}
                            value={l.type}
                            onChange={(e) =>
                              setLayer(i, { type: e.target.value as Layer["type"] })
                            }
                          >
                            <option value="text">文字</option>
                            <option value="shape">图形</option>
                            <option value="image">画面</option>
                            <option value="other">其他</option>
                          </Select>
                        </Field>
                        <Field label="位置 x（0..1）">
                          <TextInput
                            aria-label={`图层${i + 1}位置 x`}
                            type="number"
                            step="0.01"
                            min={0}
                            max={1}
                            value={l.x}
                            onChange={(e) => setLayer(i, { x: e.target.value })}
                          />
                        </Field>
                        <Field label="位置 y（0..1）">
                          <TextInput
                            aria-label={`图层${i + 1}位置 y`}
                            type="number"
                            step="0.01"
                            min={0}
                            max={1}
                            value={l.y}
                            onChange={(e) => setLayer(i, { y: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-2">
                        <Field label="内容说明">
                          <TextInput
                            aria-label={`图层${i + 1}内容说明`}
                            placeholder="如 主标题文案 / 金色分隔线"
                            value={l.content}
                            onChange={(e) => setLayer(i, { content: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <Field label="入场预设（空 = 无）">
                          <Select
                            aria-label={`图层${i + 1}入场预设`}
                            value={l.inPreset}
                            onChange={(e) => setLayer(i, { inPreset: e.target.value })}
                          >
                            <option value="">无入场</option>
                            {IN_PRESETS.map((p) => (
                              <option key={p} value={p}>{p}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="入场起始帧 at">
                          <TextInput
                            aria-label={`图层${i + 1}入场起始帧`}
                            type="number"
                            value={l.inAt}
                            onChange={(e) => setLayer(i, { inAt: e.target.value })}
                          />
                        </Field>
                        <Field label="入场时长 dur（帧）">
                          <TextInput
                            aria-label={`图层${i + 1}入场时长`}
                            type="number"
                            min={0}
                            value={l.inDur}
                            onChange={(e) => setLayer(i, { inDur: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <Field label="出场预设（空 = 留到场景结束）">
                          <Select
                            aria-label={`图层${i + 1}出场预设`}
                            value={l.outPreset}
                            onChange={(e) => setLayer(i, { outPreset: e.target.value })}
                          >
                            <option value="">无出场</option>
                            {OUT_PRESETS.map((p) => (
                              <option key={p} value={p}>{p}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="出场起始帧 at（负数 = 距结尾）">
                          <TextInput
                            aria-label={`图层${i + 1}出场起始帧`}
                            type="number"
                            value={l.outAt}
                            onChange={(e) => setLayer(i, { outAt: e.target.value })}
                          />
                        </Field>
                        <Field label="出场时长 dur（帧）">
                          <TextInput
                            aria-label={`图层${i + 1}出场时长`}
                            type="number"
                            min={0}
                            value={l.outDur}
                            onChange={(e) => setLayer(i, { outDur: e.target.value })}
                          />
                        </Field>
                      </div>
                      <AdvancedFold
                        label="高级时序"
                        badges={layerAdvBadges(l, formats)}
                        open={!!layerAdvOpen[i]}
                        onToggle={() =>
                          setLayerAdvOpen((s) => ({ ...s, [i]: !s[i] }))
                        }
                      >
                      <div className="grid gap-2 sm:grid-cols-4">
                        <Field label="stagger 逐单元延迟（入场）">
                          <Select
                            aria-label={`图层${i + 1} stagger`}
                            value={l.staggerBy}
                            onChange={(e) =>
                              setLayer(i, { staggerBy: e.target.value as LayerForm["staggerBy"] })
                            }
                          >
                            <option value="">无 stagger</option>
                            <option value="word">按词 word</option>
                            <option value="char">按字 char</option>
                            <option value="line">按行 line</option>
                            <option value="item">按项 item</option>
                          </Select>
                        </Field>
                        <Field label="每单元延迟 each（帧）">
                          <TextInput
                            aria-label={`图层${i + 1} stagger 间隔`}
                            type="number"
                            min={0}
                            value={l.staggerEach}
                            onChange={(e) => setLayer(i, { staggerEach: e.target.value })}
                          />
                        </Field>
                        <Field label="顺序 from">
                          <Select
                            aria-label={`图层${i + 1} stagger 顺序`}
                            value={l.staggerFrom}
                            onChange={(e) =>
                              setLayer(i, { staggerFrom: e.target.value as LayerForm["staggerFrom"] })
                            }
                          >
                            <option value="start">start 从头</option>
                            <option value="end">end 从尾</option>
                            <option value="center">center 从中</option>
                          </Select>
                        </Field>
                        <Field label="单元数覆盖（空 = 按内容推导；item 靠它）">
                          <TextInput
                            aria-label={`图层${i + 1}单元数覆盖`}
                            type="number"
                            min={0}
                            placeholder="自动"
                            value={l.unitCount}
                            onChange={(e) => setLayer(i, { unitCount: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-2 grid items-end gap-2 sm:grid-cols-4">
                        <label className="flex min-h-9 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            aria-label={`图层${i + 1}启用弹簧`}
                            checked={l.springOn}
                            onChange={(e) => setLayer(i, { springOn: e.target.checked })}
                          />
                          spring 弹簧缓动（选了则忽略入场 dur，停稳帧数由服务端模拟实测）
                        </label>
                        <Field label="damping 阻尼">
                          <TextInput
                            aria-label={`图层${i + 1}弹簧阻尼`}
                            type="number"
                            step="0.5"
                            min={0}
                            value={l.springDamping}
                            disabled={!l.springOn}
                            onChange={(e) => setLayer(i, { springDamping: e.target.value })}
                          />
                        </Field>
                        <Field label="stiffness 刚度">
                          <TextInput
                            aria-label={`图层${i + 1}弹簧刚度`}
                            type="number"
                            step="5"
                            min={0}
                            value={l.springStiffness}
                            disabled={!l.springOn}
                            onChange={(e) => setLayer(i, { springStiffness: e.target.value })}
                          />
                        </Field>
                        <Field label="mass 质量">
                          <TextInput
                            aria-label={`图层${i + 1}弹簧质量`}
                            type="number"
                            step="0.1"
                            min={0}
                            value={l.springMass}
                            disabled={!l.springOn}
                            onChange={(e) => setLayer(i, { springMass: e.target.value })}
                          />
                        </Field>
                      </div>
                      {formats.length > 0 ? (
                        <div className="mt-2">
                          <p className="mb-1 text-xs" style={{ color: "var(--dim)" }}>
                            按画幅调整时序（留空沿用基础值，逐单元延迟和弹簧设置由所有画幅共用）
                          </p>
                          <div className="space-y-1.5">
                            {formats.map((f) => {
                              const ov = l.fmtOv[f] ?? { inAt: "", inDur: "", outAt: "" };
                              const setOv = (patch: Partial<{ inAt: string; inDur: string; outAt: string }>) =>
                                setLayer(i, { fmtOv: { ...l.fmtOv, [f]: { ...ov, ...patch } } });
                              return (
                                <div key={f} className="grid items-end gap-2 sm:grid-cols-[90px_1fr_1fr_1fr]">
                                  <span className="font-mono2 pb-2 text-xs" style={{ color: "var(--accent)" }}>
                                    {f}
                                  </span>
                                  <Field label="inAt 覆盖">
                                    <TextInput
                                      aria-label={`图层${i + 1}在${f}的入场帧覆盖`}
                                      type="number"
                                      placeholder="继承"
                                      value={ov.inAt}
                                      onChange={(e) => setOv({ inAt: e.target.value })}
                                    />
                                  </Field>
                                  <Field label="inDur 覆盖">
                                    <TextInput
                                      aria-label={`图层${i + 1}在${f}的入场时长覆盖`}
                                      type="number"
                                      min={0}
                                      placeholder="继承"
                                      value={ov.inDur}
                                      onChange={(e) => setOv({ inDur: e.target.value })}
                                    />
                                  </Field>
                                  <Field label="outAt 覆盖">
                                    <TextInput
                                      aria-label={`图层${i + 1}在${f}的出场帧覆盖`}
                                      type="number"
                                      placeholder="继承"
                                      value={ov.outAt}
                                      onChange={(e) => setOv({ outAt: e.target.value })}
                                    />
                                  </Field>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                      </AdvancedFold>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs" style={{ color: "var(--dim)" }}>
                          派生时刻：
                          {layerFormMoments(l).length > 0
                            ? layerFormMoments(l).join(" · ")
                            : "（填图层 id 后自动派生）"}
                          （保存后计算停稳帧，计入逐单元延迟与弹簧模拟，各画幅取最晚停稳帧）
                        </span>
                        <GhostButton
                          danger
                          onClick={() => {
                            setLayerIndex(Math.max(0, i-1));
                            setLayerAdvOpen({});
                            setForm(f => ({ ...f, layers: f.layers.filter((_, j) => j !== i) }));
                          }}
                        >
                          删除图层
                        </GhostButton>
                      </div>
                    </div>
                  ))}
                  {form.layers.length === 0 ? (
                    <p className="text-sm" style={{ color: "var(--dim)" }}>
                      还没有图层。图层是场景里可寻址的东西：一行文字、一块图形、一段画面。
                    </p>
                  ) : null}
                </div>
              </div>

              {/* 自定义标记与声音 cue 的编辑细项：收纳进「高级细项」折叠区，折叠头带计数徽标 */}
              <AdvancedFold
                label="高级细项 · 标记与声音 cue"
                badges={[
                  form.marks.length > 0 ? `${form.marks.length} 个标记` : "",
                  form.marks.some((m) => m.prompt.trim() || m.skillId)
                    ? `${form.marks.filter((m) => m.prompt.trim() || m.skillId).length} 个带载荷`
                    : "",
                  form.cues.length > 0 ? `${form.cues.length} 条 cue` : "",
                ].filter(Boolean)}
                open={detailOpen}
                onToggle={() => setDetailOpen((v) => !v)}
              >
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold">
                    自定义标记
                    <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      给场景内某个时刻起名，之后用「标记名+偏移」引用，如 ruleIn+6
                    </span>
                  </p>
                  <GhostButton
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        marks: [
                          ...f.marks,
                          {
                            name: nextName(
                              "mark",
                              new Set(f.marks.map((x) => x.name.trim())),
                            ),
                            frame: "0",
                            note: "",
                            prompt: "",
                            skillId: "",
                          },
                        ],
                      }))
                    }
                  >
                    ＋ 加标记
                  </GhostButton>
                </div>
                {markDup ? (
                  <p className="mb-2 text-sm" style={{ color: "var(--danger)" }}>
                    标记名在同一场景内不能重复。
                  </p>
                ) : null}
                {markClash ? (
                  <p className="mb-2 text-sm" style={{ color: "var(--danger)" }}>
                    标记名与图层派生时刻名（In/Settled/Out）冲突，请换名。
                  </p>
                ) : null}
                <div className="space-y-3">
                  {form.marks.map((m, i) => (
                    <div key={i}>
                      <div className="grid items-end gap-2 sm:grid-cols-[1fr_120px_1fr_auto]">
                        <Field label="标记名">
                          <TextInput
                            aria-label={`标记${i + 1}名称`}
                            placeholder="如 ruleIn"
                            value={m.name}
                            onChange={(e) => setMark(i, { name: e.target.value })}
                          />
                        </Field>
                        <Field label="相对帧偏移">
                          <TextInput
                            aria-label={`标记${i + 1}相对帧`}
                            type="number"
                            value={m.frame}
                            onChange={(e) => setMark(i, { frame: e.target.value })}
                          />
                        </Field>
                        <Field label="备注">
                          <TextInput
                            aria-label={`标记${i + 1}备注`}
                            value={m.note}
                            onChange={(e) => setMark(i, { note: e.target.value })}
                          />
                        </Field>
                        <GhostButton
                          danger
                          ariaLabel={`删除标记${i + 1}`}
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              marks: f.marks.filter((_, j) => j !== i),
                            }))
                          }
                        >
                          删除
                        </GhostButton>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <Field
                          label="提示词 prompt（可选）"
                          hint="带 prompt 的标记会在创建制作任务时转成预置指令批注（阻断完成）"
                        >
                          <TextArea
                            aria-label={`标记${i + 1}提示词`}
                            rows={2}
                            value={m.prompt}
                            onChange={(e) => setMark(i, { prompt: e.target.value })}
                          />
                        </Field>
                        <Field
                          label="着重技能（可选）"
                          hint="仅带技能（无 prompt）的标记转成预置强调批注（不阻断）"
                        >
                          <Select
                            aria-label={`标记${i + 1}着重技能`}
                            value={m.skillId}
                            onChange={(e) => setMark(i, { skillId: e.target.value })}
                          >
                            <option value="">不指定技能</option>
                            {planCapList.map((c) => (
                              <option key={c.slug} value={c.slug}>
                                {c.name}（{c.slug}）
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      {m.prompt.trim() || m.skillId ? (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {m.prompt.trim() ? <Badge tone="accent">◆ 带提示词</Badge> : null}
                          {m.skillId ? (
                            <Badge tone="accent">
                              着重技能：{planCapList.find((c) => c.slug === m.skillId)?.name ?? m.skillId}
                            </Badge>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {/* 声音 cue 编辑 */}
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold">
                    声音 cue
                    <span className="ml-2 text-xs font-normal" style={{ color: "var(--dim)" }}>
                      AudioCue 结构：{"{ id, kind, file, at, gain, fadeOut }"}；at 可写时刻地址，如 lineSettled
                    </span>
                  </p>
                  <GhostButton
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        cues: [
                          ...f.cues,
                          {
                            id: nextName(
                              "cue",
                              new Set(f.cues.map((x) => x.id.trim())),
                            ),
                            kind: "sfx",
                            file: "",
                            at: "0s",
                            gain: "0.8",
                            fadeOut: "0",
                          },
                        ],
                      }))
                    }
                  >
                    ＋ 加 cue
                  </GhostButton>
                </div>
                {cueDup ? (
                  <p className="mb-2 text-sm" style={{ color: "var(--danger)" }}>
                    cue id 在同一场景内不能重复。
                  </p>
                ) : null}
                <div className="space-y-2">
                  {form.cues.map((c, i) => (
                    <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_110px_1.4fr_1fr_90px_90px_auto]">
                      <Field label="cue id">
                        <TextInput
                          aria-label={`声音 cue ${i + 1} id`}
                          placeholder="如 click"
                          value={c.id}
                          onChange={(e) => setCue(i, { id: e.target.value })}
                        />
                      </Field>
                      <Field label="kind">
                        <Select
                          aria-label={`声音 cue ${i + 1}种类`}
                          value={c.kind}
                          onChange={(e) =>
                            setCue(i, { kind: e.target.value as Cue["kind"] })
                          }
                        >
                          <option value="music">music</option>
                          <option value="sfx">sfx</option>
                          <option value="voice">voice</option>
                        </Select>
                      </Field>
                      <Field label="file">
                        <TextInput
                          aria-label={`声音 cue ${i + 1}文件`}
                          placeholder="public/click.mp3"
                          value={c.file}
                          onChange={(e) => setCue(i, { file: e.target.value })}
                        />
                      </Field>
                      <Field label="at">
                        <TextInput
                          aria-label={`声音 cue ${i + 1}时刻`}
                          placeholder="0s / lineSettled"
                          value={c.at}
                          onChange={(e) => setCue(i, { at: e.target.value })}
                        />
                      </Field>
                      <Field label="gain">
                        <TextInput
                          aria-label={`声音 cue ${i + 1}增益`}
                          type="number"
                          step="0.05"
                          min={0}
                          max={1}
                          value={c.gain}
                          onChange={(e) => setCue(i, { gain: e.target.value })}
                        />
                      </Field>
                      <Field label="fadeOut（秒）">
                        <TextInput
                          aria-label={`声音 cue ${i + 1}淡出`}
                          type="number"
                          step="0.1"
                          min={0}
                          value={c.fadeOut}
                          onChange={(e) => setCue(i, { fadeOut: e.target.value })}
                        />
                      </Field>
                      <GhostButton
                        danger
                        ariaLabel={`删除声音 cue ${i + 1}`}
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            cues: f.cues.filter((_, j) => j !== i),
                          }))
                        }
                      >
                        删除
                      </GhostButton>
                    </div>
                  ))}
                </div>
              </div>
              </AdvancedFold>

              </aside>
              </>}
              </div>
              <footer className="scene-save">
              <strong>{form.title || "新场景"}</strong>
              <div className="scene-jumps" role="group" aria-label="编辑区定位">
                <button type="button" onClick={() => {
                  const index = sceneIndex.current;
                  index?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({preventScroll:true});
                  index?.scrollIntoView({block:"start"});
                }} aria-label="定位场景目录">目录</button>
                <button type="button" onClick={() => sceneCopy.current?.focus()}>内容</button>
                {!reverse && <>
                <button type="button" onClick={() => {
                  sceneProperties.current?.focus({preventScroll:true});
                  sceneProperties.current?.scrollIntoView({block:"start"});
                }}>图层 · {form.layers.length}</button>
              </>}
              </div>
              {!detailOpen && (markDup || markClash || cueDup) ? (
                <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
                  「高级细项」里有重复或冲突的名称，展开该区检查后再保存。
                </p>
              ) : null}
              {formErr ? (
                <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{formErr}</p>
              ) : null}
              {formInvalid && <span role="status">{slugBad || slugTaken ? "请检查场景地址" :
                layerDup || form.layers.some(l => !l.id.trim()) ? "请检查图层名称" :
                (editing === "new" ? !form.intent.trim() : !form.title.trim()) ? (editing === "new" ? "请填写表达意图" : "请填写场景标题") :
                "请检查标记与声音"}</span>}
              <div className="flex gap-2">
                <PrimaryButton
                  disabled={formInvalid || guideBusy}
                  onClick={() => upsert.mutate()}
                >
                  保存场景
                </PrimaryButton>
                <GhostButton onClick={closeEditor}>取消</GhostButton>
              </div>
              </footer>
            </div>
          )}
        </>
      )}
      {!reverse && <>
      <ContinuityPanel projectId={activeId} />
      {scenes.isError && <SceneGuideDirectory mount={{ drop: guideDrop, hasScenes: false, busy: false,
        message: "", unavailable: "场景读取失败，请刷新后重试。" }} />}
      {scenes.isSuccess && <ProjectSpecs projectId={activeId} fps={fps} fpsText={fpsText}
        setFpsDraft={setFpsDraft} formats={formats} hasScenes={sceneList.length > 0} />}

      </>}
      <div
        id="plan-taskpack"
        className="mt-6 rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <h2 className="text-base font-semibold">{reverse?"逆向分析任务":"验收与执行"}</h2>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          {reverse?"新任务会记录已保存的片段、画面标注和分析要求。":"创建任务时会冻结已保存的场景规划和本次验收项。"}
        </p>
        {!reverse&&<DirectorMap projectId={activeId} key={activeId} scenes={sceneList} fps={fps}/>}
        {handoff&&<DeliveryPreview base={base} plan={handoff} choose={(id,category)=>setEdits({version:handoff.version,values:{...choices,[id]:category}})}/>}
        {changed&&<p role="alert">交接有更新，请核对新版。<button className="app-button" onClick={()=>setEdits(undefined)}>采用最新交接</button></p>}
        {delivery.isError&&<p role="alert">交接读取失败。<button className="app-button" onClick={()=>void delivery.refetch()}>重新读取</button></p>}
        <details className="mt-3 rounded-md border px-3 py-2" style={{ borderColor:"var(--border)" }}>
          <summary className="cursor-pointer text-sm">自定义执行单{runTitle.trim() || runCheckList.length || watchRegion || requireReview ? " · 已填写" : ""}</summary>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-56 flex-1">
            <Field label="执行单标题（可选）">
              <TextInput
                aria-label="执行单标题"
                placeholder="留空自动生成，如：项目名 · 执行单 #1"
                value={runTitle}
                onChange={(e) => setRunTitle(e.target.value)}
              />
            </Field>
          </div>
        </div>
        <div className="mt-3"><Field label="本次验收项（可选，每行一项）">
          <textarea className="w-full rounded border p-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
            aria-label="本次验收项" rows={2} value={runChecks} onChange={event => setRunChecks(event.target.value)} />
        </Field></div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={requireReview} onChange={event=>setRequireReview(event.target.checked)} />
          须先验收最新批次才能结单
        </label>
        {!reverse && <>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={watchRegion} onChange={event=>setWatchRegion(event.target.checked)} />
          逐帧检查固定区域
        </label>
        {watchRegion && <fieldset className="mt-2 text-sm">
          <p>仅用于应保持不变的标记。按成片帧号从 0 开始，结束帧不计入。将区域框在标记内部，大面积变化会阻止验收。</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {["起始帧","结束帧","左边距 %","上边距 %","宽度 %","高度 %"].map((label,i)=>
              <label key={label}>{label}
                <input type="number" min="0" step={i<2?1:"any"} max={i<2?undefined:100}
                  className="block w-full rounded border p-1" style={{borderColor:"var(--border)",background:"var(--surface2)"}}
                  value={windowFields[i]} onChange={event=>{
                    const value=event.target.value;
                    setWindowFields(fields=>fields.map((v,j)=>i===j?value:v));
                  }}/>
              </label>)}
          </div>
          {invalidRegion && <p role="status">请先保存分镜，选取 2 至 3000 帧，并填入画面内宽高大于 0 的区域。</p>}
        </fieldset>}
        </>}
        </details>
        <div className="mt-3 text-sm" role="region" aria-label="建单摘要">
          {requireReview && <p>本单须先交付批次并由用户验收。</p>}
          {!reverse && scenes.isSuccess && !sceneList.length &&
            <Field label="跳过场景规划的理由" hint="已有分镜请先录入。仅在无需分镜时填写具体用途和原因。">
              <TextInput aria-label="跳过场景规划的理由" maxLength={500} value={skipReason} onChange={e => setSkipReason(e.target.value)} />
            </Field>}
          {reverse ? <p>{sceneList.length} 个片段 · {sceneList.reduce((n,s)=>n+s.marks.filter(m=>m.source_mark).length,0)} 个原片标记</p>
            : <p>{sceneList.length} 个场景 · {plannedFrames} 帧（{Number((plannedFrames / fps).toFixed(2))} 秒） · {fps} fps · {new Set([...runCheckList,...inherited]).size + Number(watchRegion)} 条本次验收项</p>}
          {!reverse && sceneList.length ? <details className="mt-1"><summary className="cursor-pointer">查看场景与时长</summary>
            <ul>{sceneList.map(scene => <li key={scene.id}>{scene.title} · {scene.dur_frames} 帧</li>)}</ul>
          </details> : null}
        </div>
        <div className="mt-3">
          <PrimaryButton
            disabled={(!sceneList.length && (reverse || !skipReason.trim())) || invalidRegion || changed || (!reverse&&(delivery.isPending||delivery.isError)) || createRun.isPending || sceneResources.busy || scenes.isPending || scenes.isError}
            onClick={() => createRun.mutate(activeId)}
          >
            {reverse?"创建执行单":"创建制作任务"}
          </PrimaryButton>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>{reverse?"保存后等待 AI 领取任务。":"等待 AI 领取，不会立即渲染。"}</p>
        </div>
        {createRun.isError ? <p role="alert" className="settings-error">创建任务失败。{String(createRun.error)}</p> : null}
        {newRun?.projectId === activeId ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <p role="status">已创建「{newRun.title}」，等待 AI 领取。</p>
            <a className="app-button" href={`?module=overview&run=${newRun.id}`}>查看 AI 执行进度 →</a>
          </div>
        ) : null}
      </div>
      {!reverse && <details className="mt-4 rounded-lg border p-4" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <summary className="cursor-pointer text-sm font-semibold">高级操作</summary>
        <div className="mt-3">
          <p className="mb-2 text-sm" style={{ color:"var(--dim)" }}>快照预览供查看、导出和排查，包含能力库的参考检查。制作任务通过上方按钮单独创建。</p>
          <GhostButton onClick={() => gen.mutate()} disabled={gen.isPending}>{pack ? "刷新制作任务快照" : "查看制作任务快照"}</GhostButton>
          {gen.isError ? <p role="alert">{gen.error.message}</p> : null}
        </div>
        {pack ? (
          <div className="mt-8">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xl font-bold">制作任务快照预览</h3>
              <div className="flex gap-2">
                <GhostButton
                  onClick={async () => setCopied(await copyText(pack))}
                >
                  {copied ? "已复制 ✓" : "复制 JSON"}
                </GhostButton>
                <GhostButton
                  onClick={() =>
                    downloadText(
                      `task-pack-project-${activeId}.json`,
                      pack,
                    )
                  }
                >
                  下载 JSON
                </GhostButton>
              </div>
            </div>
            <pre
              className="font-mono2 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border p-4 text-xs"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              {pack}
            </pre>
            <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
              任务包是 mograph 式结构（title / fps / design / scenes），交给 Codex 按包执行：场景以地址 id 标识，含 dur（帧）、why、图层、标记、声音 cue 与 constraints，执行方可用地址与时刻名（如 hook.lineSettled）精确定位每一处修改。
            </p>
            <div
              className="mt-3 rounded-md border px-3 py-2.5 text-sm"
              style={{ borderColor: "var(--border)", background: "var(--surface)" }}
              aria-label="经验注入摘要"
            >
              <span className="font-semibold">经验注入：</span>
              {packMatch && (packMatch.lessons.length > 0 || packMatch.knownFailures.length > 0) ? (
                <span>
                  {packMatch.lessons.map((l) => (
                    <span key={`v${l.id}`} className="block mt-1">
                      <Badge tone="ok">已验证</Badge>{" "}
                      <span>{l.rule}</span>{" "}
                      <span style={{ color: "var(--dim)" }}>
                        （命中：{l.matchedBy.join("、")}）
                      </span>
                    </span>
                  ))}
                  {packMatch.knownFailures.map((l) => (
                    <span key={`f${l.id}`} className="block mt-1">
                      <Badge tone="danger">失败警告</Badge>{" "}
                      <span>{l.rule}</span>{" "}
                      <span style={{ color: "var(--dim)" }}>
                        （命中：{l.matchedBy.join("、")}）
                      </span>
                    </span>
                  ))}
                </span>
              ) : (
                <span style={{ color: "var(--dim)" }}>无经验命中</span>
              )}
              <span className="block mt-1 text-xs" style={{ color: "var(--dim)" }}>
                组包时以本项目场景文本（意图 / 约束 / 图层内容 / cue 标识）匹配经验触发词：已验证命中进包 lessons 段、失败命中进 knownFailures 段、候选经验不自动带入。
              </span>
            </div>
          </div>
        ) : null}
      </details>}
    </div>
  );
}
