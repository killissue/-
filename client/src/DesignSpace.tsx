import {keepDirectorHandoff} from "./story-stage/DirectorReferences";
import type {DirectorReferencePointer} from "../../shared/director-reference";
import { CreationLabel } from "./CreationLabel";
import { measureReferenceSamples, referenceMeasurementSchema } from "../../shared/reference-measurement";
import type { SketchTimelineOpen, SketchDocument } from "../../shared/design-sketch";
import { maxSketchPaperBytes, parseSketchPaper } from "../../shared/sketch-paper";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { propertyLabels, visualPlanSchema, type Candidate, type DesignOperation, type DesignStatus, type DesignView, type PropertyKey, type Segment } from "../../shared/design-space";
import { api } from "./api";
import { mediaHref } from "./review/model";
import { CompositionOverlay, VisualPlanPane } from "./VisualPlan";
import SketchCanvas from "./SketchCanvas";
import { sketchDocumentSchema } from "../../shared/design-sketch";
import { DesignMotion } from "./MotionReference";
import StoryEventTrackPanel from "./StoryEventTrackPanel";
import { MusicTimingEditor } from "./MusicTimingEditor";
import { appendCreativeNote, creativeContext } from "../../shared/creative-suggestions";
import { CreativeSuggestions } from "./CreativeSuggestions";
import "./design-space.css";

const StoryStageEditor = lazy(() => import("./story-stage/StoryStageEditor"));
const SketchPlayback = lazy(() => import("./SketchPlayback"));
type DesignSpaceMode = "sketch" | "options" | "story" | "events";
function readDesignView(value: unknown): DesignSpaceMode | undefined {
  // Bookmarks and session preferences from versions with the old studio still open a studio.
  if (value === "studio") return "story";
  return value === "sketch" || value === "options" || value === "story" || value === "events" ? value : undefined;
}

const marks = { green: "●", gray: "○", yellow: "▲", red: "■" };
const names = { green: "有效", gray: "未确认", yellow: "待复核", red: "硬约束冲突" };
const order: DesignStatus[] = ["red", "yellow", "gray", "green"];
const ruleLabels = { soft: "偏好", hard: "硬约束", free: "自由变量" };
const relations = { scene: "共享场景", object: "重复对象", transition: "转场衔接" };
const revisionNames: Record<string,string> = { story_event_track:"剧情事件轨修订", music_reference:"更新节拍参考",motion_reference:"更新动作参考",sketch:"保存关键帧草图",initialize:"导入", append:"新增段落", edit:"编辑段落", adopt_script_paragraph:"采用新版文案段落", split:"拆分", merge:"合并", move:"重排", archive:"归档", restore:"恢复历史", rule:"修改规则", remove_rule:"移除规则", override:"撤销例外", candidate:"保存候选", select:"选择候选", confirm:"确认设计", review_many:"批量复核", relation:"记录关系", remove_relation:"移除关系" };
const keys = Object.keys(propertyLabels) as PropertyKey[];
const candidateKey = (option: { id: string; revision: number }) => `${option.id}:v${option.revision}`;
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

function useDraft<T>(key: string, fallback: T, initial?: T): [T, (value: T) => void] {
  const [value, set] = useState<T>(() => {
    if (initial !== undefined) return initial;
    try { const saved = sessionStorage.getItem(key); return saved ? JSON.parse(saved) as T : fallback; } catch { return fallback; }
  });
  return [value, next => { set(next); try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* 当前会话仍保留输入 */ } }];
}

function formAction(handler: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); handler(new FormData(event.currentTarget)); };
}

function Lamp({ status }: { status: DesignStatus }) {
  return <span className={`cds-lamp is-${status}`}><span aria-hidden="true">{marks[status]}</span> {names[status]}</span>;
}

function posterFor(option: Candidate) {
  const stills = option.visual?.stills;
  const poster = stills?.[1] ?? stills?.[0];
  if (poster) return mediaHref(poster.ref, location.origin) ?? undefined;
  const ref = option.preview?.ref;
  return ref && /^(?:deliverables|viz3d-run)\/.+\.(?:png|jpe?g|webp)$/i.test(ref)
    ? mediaHref(ref, location.origin) ?? undefined : undefined;
}

function Preview({ option, videoRef }: { option: Candidate; videoRef?: (video: HTMLVideoElement | null) => void }) {
  const ref = option.preview?.ref;
  const url = ref ? mediaHref(ref, location.origin) : null;
  if (!url) return <p className="cds-muted">文字方案，可引用已有影像。</p>;
  if (/\.(mp4|webm)$/i.test(ref!)) return <video className="cds-preview" ref={videoRef} src={`${url}${option.preview?.range ? `#t=${option.preview.range.join(",")}` : ""}`} poster={posterFor(option)} controls preload="metadata" muted playsInline aria-label={option.title} />;
  return <img className="cds-preview" src={url} alt={option.title} loading="lazy" />;
}

function CandidateEditor({ project, segment, save }: { project: number; segment: Segment; save: (op: DesignOperation, success?: () => void) => void }) {
  const [open, setOpen] = useState(false);
  const [visualError, setVisualError] = useState("");
  const [referenceError, setReferenceError] = useState("");
  const empty = { title: "", description: "", asset: "", annotation: "", previous: "", neighbors: true, visual: "", reference: "", features: {} as Partial<Record<PropertyKey, string>> };
  const [draft, update] = useDraft(`director.cds.candidate.${segment.id}`, empty);
  const sources = useQuery({ queryKey: ["design-sources", project], queryFn: () => api.listDesignSources({ project_id: project }), enabled: open });
  const assets = sources.data?.assets ?? [];
  const notes = sources.data?.annotations ?? [];
  const identity = (value: { run_id: number; batch_id: string; ref: string }) => JSON.stringify([value.run_id, value.batch_id, value.ref]);
  const originals = [...new Map(segment.candidates.map(option => [option.id, option])).values()];
  return <details className="cds-fold" onToggle={event => setOpen(event.currentTarget.open)}><summary>添加候选或保存新版本</summary>
    <form className="cds-form" onSubmit={event => {
      event.preventDefault();
      const selected = assets.find(asset => identity(asset) === draft.asset);
      const note = notes.find(item => String(item.id) === draft.annotation);
      if ((draft.asset && !selected) || (draft.annotation && !note)) return;
      const features = Object.fromEntries(keys.flatMap(key => draft.features[key]?.trim() ? [[key, draft.features[key]!.trim()]] : []));
      let visual;
      try { if (draft.visual?.trim()) visual = visualPlanSchema.parse(JSON.parse(draft.visual)); }
      catch { setVisualError("无法读取视觉参数。请核对 JSON、色板引用和帧范围。"); return; }
      setVisualError("");
      let reference_measurement;
      try {
        if (draft.reference?.trim()) {
          reference_measurement = referenceMeasurementSchema.parse(JSON.parse(draft.reference));
          if (selected?.ref !== reference_measurement.ref) throw new Error("请选择实测所用的本项目视频作为来源预览。");
        }
      } catch (error) { setReferenceError(error instanceof Error && error.name !== "ZodError" && error.name !== "SyntaxError" ? error.message : "无法读取参考实测 JSON，请核对字段与取样。"); return; }
      setReferenceError("");
      save({ kind: "candidate", segment_id: segment.id, previous_id: draft.previous || undefined, candidate: { title: draft.title, description: draft.description,
        neighbors: draft.neighbors, features, keys: Object.keys(features) as PropertyKey[], preview: selected ? { run_id:selected.run_id, batch_id:selected.batch_id, ref:selected.ref } : null,
        annotation: note ? { run_id:note.run_id, annotation_id:note.id, req_version:note.req_version } : null, visual, reference_measurement } }, () => update(empty));
    }}>
      <label>候选名称<input required maxLength={120} value={draft.title} onChange={e => update({ ...draft, title: e.target.value })} /></label>
      <label>设计表达与验收依据<textarea required rows={3} value={draft.description} onChange={e => update({ ...draft, description: e.target.value })} /></label>
      {open ? <CreativeSuggestions projectId={project} label="设计灵感" input={creativeContext("design", segment.title, segment.text)}
        onChoose={option => {
          const description = appendCreativeNote(draft.description, option.text);
          if (description.length > 15_000) return false;
          update({ ...draft, title: draft.title.trim() ? draft.title : option.title, description });
        }} /> : null}
      <div className="cds-form-columns">
        <label>来源预览<select value={draft.asset} onChange={e => update({ ...draft, asset: e.target.value })}>
          <option value="">仅记录文字方案</option>{assets.map(asset => <option key={identity(asset)} value={identity(asset)}>#{asset.run_id} · {asset.label}</option>)}
        </select><small className="cds-muted">视频预览用 MP4 或 WebM。透明 MOV 可保留为原件，另登记一份预览视频。</small></label>
        <label>引用审片批注<select value={draft.annotation} onChange={e => update({ ...draft, annotation: e.target.value })}>
          <option value="">无需批注引用</option>{notes.map(note => <option key={note.id} value={note.id}>#{note.id} v{note.req_version} · {note.title}</option>)}
        </select></label>
        {originals.length ? <label>候选版本<select value={draft.previous} onChange={e => update({ ...draft, previous: e.target.value })}>
          <option value="">另建方案</option>{originals.map(option => <option key={option.id} value={option.id}>{option.title} · 新修订</option>)}
        </select></label> : null}
      </div>
      <label className="cds-inline"><input type="checkbox" checked={draft.neighbors} onChange={e => update({ ...draft, neighbors: e.target.checked })} /> 依赖前后段的选定版本</label>
      <details className="cds-fold"><summary>登记实际设计属性</summary><div className="cds-form-columns">
        {keys.map(key => <label key={key}>{propertyLabels[key]}<input value={draft.features[key] ?? ""} maxLength={160} onChange={e => update({ ...draft, features: { ...draft.features, [key]: e.target.value } })} /></label>)}
      </div></details>
      <details className="cds-fold"><summary>导入视觉方案参数</summary>
        <label>视觉方案 JSON<textarea rows={4} value={draft.visual ?? ""} onChange={e => update({ ...draft, visual:e.target.value })} /></label>
        {visualError ? <p role="alert">{visualError}</p> : null}
      </details>
      <details className="cds-fold"><summary>参考实测与验收（可选）</summary>
        <label>参考实测 JSON<textarea rows={4} value={draft.reference ?? ""} onChange={e => update({ ...draft, reference:e.target.value })} /></label>
        <small className="cds-muted">选择同一批次的视频预览。只能填已标记的取样，未量到的留空。</small>
        {referenceError ? <p role="alert">{referenceError}</p> : null}
      </details>
      {sources.isError ? <p role="alert">{String(sources.error)}</p> : null}
      <button type="submit" className="app-button is-primary">保存候选</button>
    </form>
  </details>;
}

function Rules({ view, segment, save }: { view: DesignView; segment?: Segment; save: (op: DesignOperation, success?:()=>void) => void }) {
  const [scope, setScope] = useState("");
  const [ruleKey, setRuleKey] = useState<PropertyKey>("tone");
  const saved = view.state.rules.find(rule => rule.key === ruleKey && rule.scene_id === (scope ? Number(scope) : null));
  const [draft, setDraft] = useDraft(`director.cds.rule.${view.project_id}`, { value: "", kind: "soft" as "hard" | "soft" | "free", target: "" });
  const target = `${scope}:${ruleKey}`;
  const value = draft.target === target ? draft.value : saved?.value ?? "";
  const kind = draft.target === target ? draft.kind : saved?.kind ?? "soft";
  const effective = keys.map(key => {
    const local = segment?.overrides.find(item => item.key === key);
    const scoped = view.state.rules.find(item => item.scene_id !== null && item.scene_id === segment?.scene_id && item.key === key);
    const global = view.state.rules.find(item => item.scene_id === null && item.key === key);
    return { key, selected: local ?? scoped ?? global, origin: local ? "局部例外" : scoped ? "场景继承" : global ? "全局继承" : "" };
  });
  return <aside className="cds-rules" aria-label="全局与场景规则">
    <h3>设计规则</h3>
    <dl className="cds-properties">{effective.map(item => <div key={item.key}><dt>{propertyLabels[item.key]}</dt>
      <dd>{item.selected?.value ?? "未设置"}{item.origin ? <small>{item.origin}{item.selected && "kind" in item.selected ? ` · ${ruleLabels[item.selected.kind]}` : ""}</small> : null}</dd></div>)}</dl>
    <details className="cds-fold"><summary>编辑全局或场景规则</summary>
      <form className="cds-form" onSubmit={event => { event.preventDefault(); save({ kind:"rule", rule:{ scene_id:scope ? Number(scope) : null, key:ruleKey, kind, value } }, () => setDraft({value:"",kind:"soft",target:""})); }}>
        <label>规则作用域<select value={scope} onChange={e => setScope(e.target.value)}><option value="">整个作品</option>{view.scenes.map(scene => <option key={scene.id} value={scene.id}>{scene.title}</option>)}</select></label>
        <label>属性<select value={ruleKey} onChange={e => setRuleKey(e.target.value as PropertyKey)}>{keys.map(key => <option key={key} value={key}>{propertyLabels[key]}</option>)}</select></label>
        <label>规则类型<select value={kind} onChange={e => setDraft({ value, kind:e.target.value as typeof kind, target })}>{Object.entries(ruleLabels).map(([key,name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <label>规则值<input required maxLength={160} value={value} onChange={e => setDraft({ value:e.target.value, kind, target })} placeholder={ruleKey === "duration" ? "例如 4（表示不超过 4 秒）" : ruleKey === "tone" ? "例如 #aa5566 或暖纸色" : "填入规则取值"} /></label>
        <div className="cds-actions"><button type="submit" className="app-button is-primary">保存规则</button>
          {saved ? <button type="button" className="app-button" onClick={() => save({ kind:"remove_rule",scene_id:scope ? Number(scope) : null,key:ruleKey }, () => setDraft({value:"",kind:"soft",target:""}))}>取消此规则</button> : null}</div>
      </form>
    </details>
  </aside>;
}

function ScriptSourceComparison({projectId,part,save,pending}: {projectId:number;part?:Segment;pending:boolean;save:(op:DesignOperation,success?:()=>void)=>void}) {
  const [open,setOpen]=useState(false);
  const [selected,setSelected]=useState<{version:number;start:number}>();
  const query=useQuery({queryKey:["design-script-comparison",projectId,part?.id,part?.source.revision,selected],enabled:open,
    queryFn:()=>api.getDesignScriptComparison({project_id:projectId,segment_id:part?.id,selected})});
  const comparison=query.data;
  return <details className="cds-fold" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{part ? `对照最新项目文案 · 当前引用 v${part.source.revision}` : "从最新文案采用新段落"}</summary>
    {open && query.isError ? <div className="cds-actions"><p role="alert">{query.error.message}</p>
      <button type="button" className="app-button" onClick={()=>selected ? setSelected(undefined) : void query.refetch()}>重新读取文案</button></div>
      : open && !comparison ? <p role="status">正在读取项目文案…</p> : null}
    {open && comparison && !query.isError ? <div className="cds-form">
      <label>文案 v{comparison.version} 的段落<select value={comparison.paragraph?.start ?? ""} onChange={event=>{
        setSelected(event.target.value === "" ? undefined : {version:comparison.version,start:Number(event.target.value)});
      }}><option value="">{part ? "选择新版对应段落" : "选择要采用的段落"}</option>{comparison.choices.map(item=><option key={item.start} value={item.start}>{item.title}</option>)}</select></label>
      {comparison.suggested ? <p className="cds-muted">已匹配一段，可切换核对。</p> : null}
      {part ? <div className="cds-script-compare">
        <section><h4>设计空间当前正文 · 来源 v{comparison.old_version}</h4><blockquote>{comparison.design_text}</blockquote>
          {comparison.old_excerpt && comparison.old_excerpt!==comparison.design_text ? <details><summary>查看原版本的摘录</summary><blockquote>{comparison.old_excerpt}</blockquote></details> : null}</section>
        <section><h4>项目文案 v{comparison.version}</h4><blockquote>{comparison.paragraph?.text ?? "请选择要对照的段落。"}</blockquote></section>
      </div> : <blockquote>{comparison.paragraph?.text ?? (comparison.choices.length ? "请选择一个文案段落。" : "最新文案没有可加入的段落。")}</blockquote>}
      {comparison.paragraph?.can_adopt ? <button type="button" className="app-button" disabled={pending||query.isFetching} onClick={()=>{
        save({kind:"adopt_script_paragraph",segment_id:part?.id,version:comparison.version,start:comparison.paragraph!.start},()=>setSelected(undefined));
      }}>{part ? "采用这一段作为设计正文" : "采用这一段为新段落"}</button> : comparison.version===comparison.old_version ? <p className="cds-muted">已在设计空间采用。</p> : null}
    </div> : null}
  </details>;
}

function SegmentEditor({ view, part, position, save }: { view:DesignView; part:Segment; position:number; save:(op:DesignOperation, success?:()=>void)=>void }) {
  const [draft, update] = useDraft(`director.cds.text.${part.id}`, null as null | { title:string; body:string; scene:string });
  const values = draft ?? { title:part.title, body:part.text, scene:String(part.scene_id ?? "") };
  const [split, setSplit] = useDraft(`director.cds.split.${part.id}`, String(Math.floor(part.text.length / 2)));
  const [relationTo, setRelationTo] = useState("");
  const [exception, setException] = useDraft(`director.cds.exception.${part.id}`, {key:"tone" as PropertyKey,value:"",reason:""});
  const edges = view.state.relations.filter(edge => edge.from === part.id);
  return <details className="cds-fold"><summary>原文、例外与段落关系</summary>
    <form className="cds-form" onSubmit={event => { event.preventDefault(); save({ kind:"edit", segment_id:part.id, title:values.title, text:values.body, scene_id:Number(values.scene) || null }, () => update(null)); }}>
      <label>段落标题<input required value={values.title} onChange={e => update({ ...values, title:e.target.value })} /></label>
      <label>段落原文<textarea aria-label="段落原文" required rows={4} value={values.body} onChange={e => update({ ...values, body:e.target.value })} /></label>
      <label>关联场景<select value={values.scene} onChange={e => update({ ...values, scene:e.target.value })}><option value="">文案</option>{view.scenes.map(scene => <option value={scene.id} key={scene.id}>{scene.title}</option>)}</select></label>
      <div className="cds-actions"><button type="submit" className="app-button is-primary">保存原文</button>{draft ? <button type="button" className="app-button is-danger" onClick={() => update(null)}>放弃草稿</button> : null}</div>
    </form>
    <div className="cds-actions">
      <button type="button" className="app-button" disabled={position === 0} onClick={() => save({ kind:"move",segment_id:part.id,offset:-1 })}>上移段落</button>
      <button type="button" className="app-button" disabled={position + 1 === view.state.segments.length} onClick={() => save({ kind:"move",segment_id:part.id,offset:1 })}>下移段落</button>
      <button type="button" className="app-button" disabled={!!draft || position + 1 === view.state.segments.length} onClick={() => save({ kind:"merge",segment_id:part.id })}>与下一段合并</button>
      <button type="button" className="app-button" disabled={!!draft} onClick={() => save({ kind:"archive",segment_id:part.id })}>归档段落</button>
    </div>
    <form className="cds-actions" onSubmit={event => { event.preventDefault(); const offset=Number(split); save({ kind:"split",segment_id:part.id,first:part.text.slice(0,offset),second:part.text.slice(offset) }); }}>
      <label>拆分位置（字符）<input type="number" min={1} max={part.text.length-1} value={split} onChange={e => setSplit(e.target.value)} /></label>
      <button type="submit" className="app-button" disabled={!!draft || part.text.length < 2}>拆成两段</button>
    </form>
    <details className="cds-fold"><summary>局部例外</summary>
      {part.overrides.map(item => <p key={item.key}>{propertyLabels[item.key]} · {item.value} · {item.reason} <button type="button" className="app-button" onClick={() => save({ kind:"remove_override",segment_id:part.id,key:item.key })}>撤销例外</button></p>)}
      <form className="cds-form" onSubmit={event=>{event.preventDefault();save({kind:"override",segment_id:part.id,override:exception},()=>setException({key:"tone",value:"",reason:""}));}}>
        <label>例外属性<select value={exception.key} onChange={event=>setException({...exception,key:event.target.value as PropertyKey})}>{keys.map(key=><option key={key} value={key}>{propertyLabels[key]}</option>)}</select></label>
        <label>例外取值<input required maxLength={160} value={exception.value} onChange={event=>setException({...exception,value:event.target.value})}/></label><label>例外理由<input required maxLength={800} value={exception.reason} onChange={event=>setException({...exception,reason:event.target.value})}/></label>
        <button type="submit" className="app-button">记录例外</button>
      </form>
    </details>
    <details className="cds-fold"><summary>跨段依赖</summary>
      {edges.map(edge => <p key={`${edge.to}:${edge.kind}`}>{relations[edge.kind]} · {view.state.segments.find(item => item.id === edge.to)?.title ?? "段落已归档"} · {edge.source === "ai" ? `AI 建议 ${Math.round(edge.confidence*100)}%` : "已确认"} <button type="button" className="app-button" onClick={() => save({ kind:"remove_relation",from:part.id,to:edge.to,relation_kind:edge.kind })}>移除关系</button>{edge.source === "ai" ? <button type="button" className="app-button" onClick={() => save({ kind:"relation",relation:{ from:edge.from,to:edge.to,kind:edge.kind,source:"user",confidence:1 } })}>确认关系</button> : null}</p>)}
      <form className="cds-form" onSubmit={formAction(data => save({ kind:"relation",relation:{ from:part.id,to:relationTo,kind:text(data,"kind") as keyof typeof relations,source:"user",confidence:1 } }))}>
        <label>依赖段落<select required value={relationTo} onChange={e=>setRelationTo(e.target.value)}><option value="">选择被引用段落</option>{view.state.segments.filter(item=>item.id!==part.id).map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label>关系类型<select name="kind">{Object.entries(relations).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>
        <button type="submit" className="app-button">建立依赖</button>
      </form>
    </details>
  </details>;
}

function compareMedia(videos: (HTMLVideoElement | null)[], play: boolean) {
  const active = videos.filter((video): video is HTMLVideoElement => !!video);
  const first = active[0];
  if (!first) return;
  for (const video of active) {
    if (video.readyState && Number.isFinite(video.duration)) video.currentTime = Math.min(first.currentTime, video.duration);
    if (play) void video.play().catch(() => {});
    else video.pause();
  }
}

function ReferenceSummary({ reference }: { reference: NonNullable<Candidate["reference_measurement"]> }) {
  const measured = measureReferenceSamples(reference.samples);
  if(reference.version===2) return <small className="cds-muted">参考实测：视觉量尺（仅建议） · 参考窗口 {reference.visual.reference_start_ms}–{reference.visual.reference_start_ms+reference.visual.duration_ms} ms · {reference.visual.sample_count} 个取样点 · 发布时比较同长窗口，不作审美评分。</small>;
  return <small className="cds-muted">参考实测：
    展开 {measured.opening_ms === null ? "待人工" : `${measured.opening_ms} ± ${reference.tolerances.opening_ms} ms`} ·
    主体宽度 {measured.width_pct === null ? "待人工" : `${measured.width_pct.toFixed(1)}%（±${reference.tolerances.width_pp} 个百分点）`} ·
    播放漂移 {measured.playback && measured.playback.advanced_ms > 0 ? `${measured.playback.drift_ms} ms（容许到 ${measured.playback.drift_ms + reference.tolerances.playback_ms} ms）` : "待人工"}
  </small>;
}

function CandidatePanel({ segment, save, pending }: { segment: Segment; save: (op: DesignOperation) => void; pending:boolean }) {
  const [compare, setCompare] = useState(false);
  const [preview, setPreview] = useState("");
  const [alternative, setAlternative] = useState("");
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const chosen = segment.candidates.find(option => segment.selected && candidateKey(option) === candidateKey(segment.selected));
  const latest = [...new Map(segment.candidates.map(option => [option.id,option])).values()];
  const shown = chosen && !latest.includes(chosen) ? [chosen,...latest] : latest;
  const archived = segment.candidates.filter(option => !shown.includes(option));
  const primary = chosen ?? latest.find(option => option.preview) ?? latest[0];
  const different = latest.filter(option => option.id !== primary?.id);
  const secondary = segment.candidates.find(option => candidateKey(option) === alternative && option !== primary)
    ?? different.find(option => option.preview) ?? different[0] ?? archived[0];
  function seekVideos(seconds: number) {
    for (const video of videos.current) {
      if (video && Number.isFinite(video.duration)) {
        video.pause();
        video.currentTime = Math.min(seconds,video.duration);
      }
    }
  }
  function card(option: Candidate) {
    const selected = chosen === option;
    const poster = posterFor(option);
    const showingVideo = !compare && preview === candidateKey(option);
    return <article key={candidateKey(option)} className={selected ? "is-selected" : ""}>
      <header><h4>{option.title}</h4><span>v{option.revision}{selected ? " · 已选" : ""}</span></header>
      {!compare && poster && !showingVideo ? <img src={poster} className="cds-preview" loading="lazy" alt={`${option.title}关键帧`} /> : null}
      <p>{option.description}</p>
      {option.reference_measurement ? <ReferenceSummary reference={option.reference_measurement} /> : null}
      {option.preview ? <small>执行单 #{option.preview.run_id} · {option.preview.batch_id}</small> : null}
      {option.annotation ? <a href={`/?module=runs&run=${option.annotation.run_id}`} target="_blank" rel="noreferrer">审片批注 #{option.annotation.annotation_id} · v{option.annotation.req_version} ↗</a> : null}
      <div className="cds-actions">
        {option.preview ? <button type="button" className="app-button" aria-expanded={!compare && preview === candidateKey(option)} onClick={() => { setCompare(false); setPreview(preview === candidateKey(option) ? "" : candidateKey(option)); }}>预览</button> : null}
        <button type="button" className="app-button" aria-pressed={selected} disabled={pending || selected} onClick={() => save({ kind:"select",segment_id:segment.id,option:{ id:option.id,revision:option.revision } })}>选用此版</button>
      </div>
      {showingVideo ? <Preview option={option} /> : null}
      {option.visual ? <VisualPlanPane plan={option.visual} /> : null}
    </article>;
  }
  return <>
    {shown.length ? <div className="cds-candidates">{shown.map(card)}</div> : <p className="cds-muted">还没有候选。可记录设计表达，或引用项目里的现有审片批次。</p>}
    {archived.length ? <details className="cds-fold"><summary>候选历史版本 · {archived.length}</summary><div className="cds-candidates">{archived.map(card)}</div></details> : null}
    {primary && secondary ? <button type="button" className="app-button" aria-expanded={compare} onClick={event => {
      const trigger = event.currentTarget;
      setCompare(!compare);
      if (!compare) requestAnimationFrame(() => trigger.scrollIntoView({block:"start"}));
    }}>并排对照</button> : null}
    {compare && primary && secondary ? <section className="cds-fold cds-comparison" aria-label="候选对照">
      <div className="cds-actions"><label>对照方案<select value={candidateKey(secondary)} onChange={e=>setAlternative(e.target.value)}>{segment.candidates.filter(option=>option!==primary).map(option=><option key={candidateKey(option)} value={candidateKey(option)}>{option.title} v{option.revision}</option>)}</select></label>
        <button type="button" className="app-button" onClick={() => compareMedia(videos.current,true)}>同步播放</button><button type="button" className="app-button" onClick={() => compareMedia(videos.current,false)}>暂停并定位</button></div>
      <div className="cds-candidates">{[primary,secondary].map((option,index)=><article key={candidateKey(option)}><h4>{option.title} · v{option.revision}</h4><Preview option={option} videoRef={video=>{videos.current[index]=video;}} />
        {option.visual ? <VisualPlanPane plan={option.visual} onSeek={seekVideos} /> : <p>{option.description}</p>}</article>)}</div>
      {primary.visual && secondary.visual ? <CompositionOverlay key={candidateKey(primary)+candidateKey(secondary)} first={primary.visual} second={secondary.visual} /> : null}
    </section> : null}
  </>;
}

function FrozenSketch({ timeline, frame }: { timeline: SketchTimelineOpen; frame?: number }) {
  const source = timeline.frozen!;
  const request = useQuery({
    queryKey: ["sketch-review-snapshot", source.runId, source.key, timeline.sketchId, source.revision],
    queryFn: async () => {
      const result = await api.getSketchRenderRequest({ run_id: source.runId, key: source.key });
      if (result.sketch_id !== timeline.sketchId || result.design_revision !== source.revision) {
        throw new Error("冻结草图与当前审片版本不一致。");
      }
      return result;
    },
    staleTime: Infinity, retry: false,
  });
  if (request.isPending) return <p role="status">正在读取冻结草图…</p>;
  if (request.isError) return <p role="alert">无法读取这份冻结草图：{request.error.message}</p>;
  const doc = request.data.sketch;
  const startFrame = Math.max(0, Math.round((frame ?? 0) * doc.fps / timeline.fps));
  return <section className="sketch-review-readonly" aria-label="冻结草图预览">
    <h3>{doc.title} · v{source.revision}</h3>
    <p className="cds-muted">只读预览。拖动进度可查看原版画面，不会编辑、保存或重新提交这个版本。</p>
    <div className="sketch-stage" data-aspect={doc.aspect}>
      <Suspense fallback={<p role="status">正在打开只读预览…</p>}>
        <SketchPlayback doc={doc} startFrame={startFrame} />
      </Suspense>
    </div>
  </section>;
}

function ProjectSketches({ view, save, initialFrame, timelineOpen, fullscreen }: {fullscreen?:boolean;view:DesignView;save:(operation:DesignOperation)=>Promise<DesignView>;initialFrame?:number;timelineOpen?:SketchTimelineOpen}) {
  const projectId = view.project_id;
  const drafts = view.state.sketches ?? [];
  const [independent, setIndependent] = useState(false);
  const linkedReview = independent ? undefined : timelineOpen?.frozen;
  const [sketchId,setSketchId] = useDraft(`director.cds.sketch.${projectId}`, drafts.at(-1)?.id ?? crypto.randomUUID(), timelineOpen?.detachedDraftId ?? (linkedReview || drafts.some(item => item.id === timelineOpen?.sketchId) ? timelineOpen?.sketchId : undefined));
  const current = drafts.find(draft => draft.id === sketchId);
  const [localPapers,setLocalPapers] = useDraft<string[]>(`director.cds.local-papers.${projectId}`, []);
  const [seeds,setSeeds] = useState<Record<string,SketchDocument>>({});
  const upload = useRef<HTMLInputElement>(null);
  const [paperError,setPaperError] = useState("");
  const [importing,setImporting] = useState(false);
  const pending = [...new Set([...localPapers,sketchId])].filter(id=>!drafts.some(draft=>draft.id===id));
  function localTitle(id:string) {
    try {
      const stored=JSON.parse(sessionStorage.getItem(`director.sketch.${projectId}.${id}`)??"null");
      const title=stored?.doc?.title ?? seeds[id]?.title;
      return typeof title==="string" && title!=="未命名草图" ? title.slice(0,80) : "空白稿纸";
    } catch {return "空白稿纸";}
  }
  function startPaper(seed?:SketchDocument) {
    const id=crypto.randomUUID();
    if (pending.length>=24) {setPaperError("当前有 24 张未保存稿纸，请先保存一张。");return;}
    setLocalPapers([...pending,id]);
    if(seed)setSeeds(previous=>({...previous,[id]:seed}));
    setIndependent(true);setMode("draft");setPaperError("");setSketchId(id);
  }
  async function readPaper(file?:File) {
    if(!file)return;
    setImporting(true);setPaperError("");
    try {
      if(file.size>maxSketchPaperBytes)throw new Error("设计数据不能超过 4 MB。");
      startPaper(parseSketchPaper(await file.text()));
    } catch(error) {setPaperError(error instanceof Error?error.message:"无法读取设计数据。");}
    finally {setImporting(false);}
  }
  const following=useRef<string|null>(null);
  const active=drafts.find(x=>x.live?.status==="drawing");
  const activeSession=active?.live?.session;
  useEffect(()=>{
    if(!independent&&!linkedReview&&active&&activeSession&&following.current!==activeSession){
      following.current=activeSession;
      if(active.id!==sketchId)setSketchId(active.id);
    }
  },[independent,linkedReview,active,activeSession,sketchId,setSketchId]);
  const [mode, setMode] = useState<"choose" | "frozen" | "draft">(
    () => linkedReview && current?.revision !== linkedReview.revision ? "choose" : "draft");
  const canEdit = mode === "draft" && (!linkedReview || !!current);
  const outputs = useQuery({ queryKey:["sketch-renders",projectId,sketchId], enabled:canEdit && !!current,
    queryFn:()=>api.listSketchRenders({project_id:projectId,sketch_id:sketchId}), refetchInterval:10_000 });
  return <section className="cds-stage" aria-label="项目草图">
    {linkedReview ? <section className="sketch-review-versions" aria-label="审片与草稿版本">
      <div className="cds-actions">
        <strong>当前审片 v{linkedReview.revision}</strong>
        <span>{current ? `当前草稿 v${current.revision}` : "当前草稿不可用"}</span>
      </div>
      <p className="cds-muted">{mode === "choose" ? "审片版本与当前草稿不同，请选择要打开的版本。" : "审片版本固定在提交时；修改只会保存到当前草稿。"}</p>
      <div className="cds-actions" role="group" aria-label="选择草图版本">
        <button type="button" className="app-button" aria-pressed={mode === "frozen"}
          onClick={() => setMode("frozen")}>查看 v{linkedReview.revision}（只读）</button>
        <button type="button" className="app-button" aria-pressed={mode === "draft" && !!current} disabled={!current}
          onClick={() => setMode("draft")}>{current ? `继续编辑 v${current.revision}` : "没有可编辑草稿"}</button>
      </div>
    </section> : null}
    <div className="sketch-switcher" data-paper-actions>
      {!linkedReview ? <label>当前稿纸<select value={sketchId} onChange={event=>{
        setLocalPapers(pending);setIndependent(true);setMode("draft");setPaperError("");setSketchId(event.target.value);
      }}>
        {drafts.map(draft=><option key={draft.id} value={draft.id}>{draft.sketch.title}</option>)}
        {pending.map((id,index)=><option key={id} value={id}>未保存 · {localTitle(id)} {index+1}</option>)}
      </select></label> : null}
      <div className="sketch-paper-actions">
        <button type="button" className="app-button" disabled={importing} onClick={()=>startPaper()}>新建稿纸</button>
        <button type="button" className="app-button" disabled={importing} onClick={()=>upload.current?.click()}>{importing?"正在导入…":"导入设计数据"}</button>
        <input ref={upload} type="file" accept="application/json,.json" aria-label="选择稿纸设计数据文件" hidden onChange={event=>{
          const file=event.currentTarget.files?.[0];event.currentTarget.value="";void readPaper(file);
        }}/>
      </div>
    </div>
    {paperError ? <p className="cds-notice" role="alert">{paperError}</p> : null}
    {timelineOpen?.detachedDraftId === sketchId ? <p className="cds-muted">这是独立补画草图。旧批次画面不会自动合并进草图输出。</p> : null}
    {timelineOpen && linkedReview && mode === "frozen" ? <FrozenSketch timeline={timelineOpen} frame={initialFrame} /> : null}
    {canEdit ? <SketchCanvas key={sketchId} fullscreen={fullscreen} projectId={projectId} sketchId={sketchId} saved={current?.sketch} seed={seeds[sketchId]} live={current?.live} liveRevision={current?.revision}
      currentGraphRevision={view.state.script_relation_graph?.script_version===view.script_version?view.state.script_relation_graph?.graph_revision:undefined}
      stopDrawing={current?.live?.status==="drawing"?async()=>{
        await save({kind:"sketch_draw",sketch_id:sketchId,session_id:current.live!.session,step:{phase:"stop",label:"已停止，保留当前改动"}});
      }:undefined} segments={view.state.segments} initialFrame={independent?undefined:initialFrame} timelineOpen={independent?undefined:timelineOpen}
      save={async (doc,base,branch)=>{
        if (JSON.stringify(base)!==JSON.stringify(current?.sketch)) throw new Error("草图有新版本，请核对已保存的版本");
        const parsed=sketchDocumentSchema.parse(doc);
        if(!branch&&current&&JSON.stringify(parsed)===JSON.stringify(current.sketch)) return {revision:current.revision,doc:parsed};
        const response=await save({kind:"sketch",sketch_id:sketchId,sketch:parsed,branch});
        const checked=await api.getDesignSpace({project_id:projectId});
        const stored=checked.state.sketches?.find(draft=>draft.id===sketchId);
        if(stored&&(stored.revision!==response.state.sketches?.find(d=>d.id===sketchId)?.revision||
          JSON.stringify(sketchDocumentSchema.parse(stored.sketch))!==JSON.stringify(parsed)))
          throw Error("保存后回读不一致，请核对新版本");
        if(!stored)throw new Error("未读取到保存后的草图");
        return {revision:stored.revision,doc:stored.sketch};
      }}
      queue={async revision=>{
        const result=await api.queueSketchRender({project_id:projectId,sketch_id:sketchId,design_revision:revision});
        await outputs.refetch();
        return result;
      }}/> : null}
    {canEdit && outputs.isError ? <p role="alert">草图输出记录暂时无法读取。</p> : null}
    {canEdit && !!outputs.data?.renders.length ? <details className="cds-fold"><summary>草图输出 · {outputs.data.renders.length}</summary>
      <ul className="cds-history">{outputs.data.renders.map(render=><li key={render.run_id}>
        <span>草图修订 {render.revision} · {render.output ? "已有预演" : {pending:"等待渲染",running:"渲染中",completed:"已完成",waiting:"等待确认",failed:"渲染遇阻"}[render.status]}</span>
        <a className="app-button" href={`/?module=${render.output ? "runs" : "overview"}&run=${render.run_id}`}>{render.output ? "审看片段" : "查看渲染进度"}</a>
      </li>)}</ul></details> : null}
  </section>;
}

function DesignProject({ projectId, embedded, runId, startInSketch, initialFrame, timelineOpen, fullscreen, onOpenSketch }: { fullscreen?:boolean; onOpenSketch?:(id:number)=>void; projectId:number; embedded:boolean; runId?:number; startInSketch?:boolean; initialFrame?:number; timelineOpen?:SketchTimelineOpen }) {
  const client = useQueryClient();
  const [active, setActive] = useDraft(`director.cds.segment.${projectId}`, "");
  const [requested, setRequested] = useState(() => new URLSearchParams(location.search).get("segment"));
  const linkedView = readDesignView(new URLSearchParams(location.search).get("designView"));
  const [lastView,setMode] = useDraft<DesignSpaceMode>(`director.cds.view.${projectId}`, "sketch", startInSketch ? "sketch" : linkedView);
  const [directorHandoff,setDirectorHandoff]=useState<{pointer:DirectorReferencePointer;stored:boolean}|null>(null);
  const handoffDialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{if(directorHandoff&&handoffDialog.current&&!handoffDialog.current.open)handoffDialog.current.showModal();},[directorHandoff]);
  const mode = readDesignView(lastView) ?? "sketch";
  const [pendingOnly, setPendingOnly] = useDraft(`director.cds.pending.${projectId}`, false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [context, setContext] = useState("");
  const [notice, setNotice] = useState("");
  const [appendDraft,setAppendDraft] = useDraft(`director.cds.append.${projectId}`,{title:"",text:"",scene:""});
  const shell = useRef<HTMLDivElement>(null);
  const query = useQuery({ queryKey:["design-space",projectId], queryFn:()=>api.getDesignSpace({ project_id:projectId }),
    refetchInterval: query=>mode==="sketch"&&query.state.data?.state.sketches?.some(x=>x.live?.status==="drawing")?2500:false });
  const history = useQuery({ queryKey:["design-revisions",projectId], queryFn:()=>api.listDesignRevisions({ project_id:projectId }), enabled:historyOpen });
  const view = query.data;
  const ready = !!view;
  useEffect(() => {
    if (fullscreen || !ready || !shell.current) return;
    const host = shell.current.closest(".studio-tool-content");
    const key = `director.cds.scroll.${projectId}.${host ? "dialog" : "page"}.${mode}`;
    const saveScroll = () => { try { sessionStorage.setItem(key,String(host ? host.scrollTop : window.scrollY)); } catch { /* 可继续审阅 */ } };
    const target = host ?? window;
    let saved = 0;
    try { saved = Number(sessionStorage.getItem(key)) || 0; } catch { /* 从当前位置打开 */ }
    const frame = requestAnimationFrame(() => { target.scrollTo({top:saved,behavior:"instant"}); target.addEventListener("scroll",saveScroll,{passive:true}); });
    return () => { cancelAnimationFrame(frame); target.removeEventListener("scroll",saveScroll); };
  },[projectId,ready,mode,fullscreen]);
  const run = useMutation({ mutationFn:(operation:DesignOperation)=>api.applyDesignSpace({ project_id:projectId,expected_revision:view!.revision,operation }),
    onSuccess:data=>{
      client.setQueryData<DesignView>(["design-space",projectId], previous=>previous && previous.revision>data.revision?previous:data);
      setNotice(`已保存修订 ${data.revision}`);
      void client.invalidateQueries({queryKey:["design-revisions",projectId]});
      void client.invalidateQueries({queryKey:["text-review",projectId]});
      void client.invalidateQueries({queryKey:["design-script-comparison",projectId]});
    },
    onError:error=>{ if (String(error).includes("已有新修订")) void query.refetch(); },
  });
  const fetchContext = useMutation({ mutationFn:(segmentId:string)=>api.getDesignCandidateContext({ project_id:projectId,segment_id:segmentId,neighbors:true }), onSuccess:data=>setContext(data.json) });
  const exportContract = useMutation({ mutationFn:()=>api.getDesignContracts({ project_id:projectId }), onSuccess:data=>{
    const url=URL.createObjectURL(new Blob([data.json],{type:"application/json"}));
    const link=document.createElement("a");link.href=url;link.download=`director-design-${projectId}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  } });
  const save = (operation:DesignOperation, success?:()=>void) => { if (!run.isPending) run.mutate(operation, {onSuccess:success}); };
  if (!view) return <p role={query.isError ? "alert" : "status"}>{query.isError ? String(query.error) : "正在读取设计空间…"}</p>;
  const statuses = new Map(view.statuses.map(item=>[item.id,item]));
  const segments = view.state.segments;
  const current = segments.find(part=>part.id===requested) ?? segments.find(part=>part.id===active) ?? segments[0];
  const position = current ? segments.indexOf(current) : -1;
  const status = current ? statuses.get(current.id)! : undefined;
  const go = (id:string) => { setRequested(null); setActive(id); setContext(""); };
  const groups = new Map<string,{name:string;segments:Segment[]}>();
  for (let index=0; index<segments.length; index++) {
    const part=segments[index]!;
    const scene=view.scenes.find(scene=>scene.id===part.scene_id);
    const id=scene ? `scene-${scene.id}` : `text-${Math.floor(index/12)}`;
    const group=groups.get(id) ?? {name:scene?.title ?? `文案 ${Math.floor(index/12)+1}`,segments:[]};
    group.segments.push(part);
    groups.set(id,group);
  }
  const showingSketch = mode === "sketch";
  return <div ref={shell} className="cds-shell">
    {fullscreen ? <details className="sketch-workspace-views" onKeyDown={event=>{
      if(event.key!=="Escape" || !event.currentTarget.open)return;
      event.preventDefault();event.stopPropagation();event.currentTarget.open=false;
      event.currentTarget.querySelector("summary")?.focus();
    }}>
      <summary><CreationLabel target="designViews">视图</CreationLabel></summary>
      <div className="cds-actions" role="group" aria-label="设计空间视图">
        {([["sketch","设计画布"],["options","方案与规则"],["story","剧情影棚"],["events","剧情事件轨"]] as const).map(([key,label])=><button key={key} type="button" className="app-button"
          aria-pressed={mode===key} onClick={event=>{event.currentTarget.closest("details")?.removeAttribute("open");setMode(key);shell.current?.closest(".sketch-workspace")?.scrollTo({top:0,behavior:"instant"});}}>
          {key==="events"?label:<CreationLabel target={key === "options" ? "design" : key}>{label}</CreationLabel>}</button>)}
        {mode==="options" ? <button type="button" className="app-button" disabled={!view.statuses.some(item=>item.contract_active)||exportContract.isPending} onClick={()=>exportContract.mutate()}>导出有效设计契约</button> : null}
      </div>
    </details> : null}
    {!fullscreen ? <div className="cds-header cds-actions"><div>{!embedded && <h2>设计空间</h2>}{mode !== "story" ? <p className="cds-muted">{showingSketch ? `${view.state.sketches?.length ?? 0} 份已保存草图` : `${segments.length} 段 · 修订 ${view.revision}`}</p> : null}</div>
      <div className="cds-actions" role="group" aria-label="设计空间视图">
        <button type="button" className="app-button" aria-pressed={mode==="sketch"} onClick={()=>onOpenSketch ? onOpenSketch(projectId) : setMode("sketch")}><CreationLabel target="sketch">设计画布</CreationLabel></button>
        <button type="button" className="app-button" aria-pressed={mode==="options"} onClick={()=>setMode("options")}><CreationLabel target="design">方案与规则</CreationLabel></button>
        <button type="button" className="app-button" aria-pressed={mode==="story"} onClick={()=>setMode("story")}><CreationLabel target="story">剧情影棚</CreationLabel></button>
        <button type="button" className="app-button" aria-pressed={mode==="events"} onClick={()=>setMode("events")}>剧情事件轨</button>
        {mode==="options"?<button type="button" className="app-button" disabled={!view.statuses.some(item=>item.contract_active)||exportContract.isPending} onClick={()=>exportContract.mutate()}>导出有效设计契约</button>:null}
      </div></div> : null}
    <p className="cds-notice" role={run.isError || exportContract.isError ? "alert" : "status"}>{run.isError ? String(run.error) : exportContract.isError ? String(exportContract.error) : notice}</p>
    {mode === "events" ? <StoryEventTrackPanel key={view.state.story_event_track?.track_revision??0} view={view} save={run.mutateAsync} busy={run.isPending}/> : mode === "story" ? <Suspense fallback={<p role="status">正在打开剧情影棚…</p>}>{directorHandoff&&<dialog ref={handoffDialog} className="director-handoff" aria-label="导演数据引用去向" onClose={()=>setDirectorHandoff(null)}>
        <strong>选择引用去向 · {directorHandoff.pointer.time.toFixed(2)} 秒 · r{directorHandoff.pointer.revision}</strong>
        <small>{directorHandoff.stored?"打开目标后，在「导演数据」使用影棚选中的时刻。只暂存选择，不自动写入。":"未能暂存选择；到目标页面后仍可手动选择时刻。"}</small>
        <div className="director-handoff-actions">
          <a className="app-button" href={`?module=plan&project=${projectId}`}>去分镜</a>
          <a className="app-button" href={`?module=runs&project=${projectId}${runId?`&run=${runId}`:""}`}>去审片</a>
          <button type="button" className="app-button" onClick={()=>handoffDialog.current?.close()}>关闭</button>
        </div>
      </dialog>}
      <StoryStageEditor key={projectId} projectId={projectId} onDirectorReference={({revision,time,objectId})=>{
        const pointer={revision,time,...(objectId?{object_id:objectId}:{})};
        setDirectorHandoff({pointer,stored:keepDirectorHandoff(projectId,pointer)});
      }}/></Suspense>
      : showingSketch ? <ProjectSketches view={view} save={run.mutateAsync} initialFrame={initialFrame} timelineOpen={timelineOpen} fullscreen={fullscreen}/>:<div className="cds-layout" data-directory={groups.size > 0 || undefined}>
    {groups.size ? <aside className="cds-status" aria-label="段落状态带">
      <div className="cds-actions"><h3>段落状态</h3><label className="cds-inline"><input type="checkbox" checked={pendingOnly} onChange={e=>setPendingOnly(e.target.checked)}/>只看待处理</label></div>
      <div className="cds-groups">{[...groups].map(([id,group])=>{
        const listed=group.segments.filter(part=>!pendingOnly||statuses.get(part.id)?.status!=="green");
        if (!listed.length) return null;
        const severity=order.find(test=>listed.some(part=>statuses.get(part.id)?.status===test))??"gray";
        const yellow=new Map<string,Segment[]>();
        for(const part of listed) { const entry=statuses.get(part.id)!; if(entry.status==="yellow"){ const reason=entry.reasons.join("、"); yellow.set(reason,[...(yellow.get(reason)??[]),part]); } }
        return <details key={id} open={groups.size===1 || group.segments.some(part=>part.id===current?.id)}>
          <summary>{group.name} · {listed.length} 段 <Lamp status={severity}/></summary>
          <div className="cds-segments">{listed.map(part=><button key={part.id} type="button" className="app-button" aria-current={current?.id===part.id?"step":undefined} onClick={()=>{
            go(part.id);
            requestAnimationFrame(()=>shell.current?.querySelector<HTMLElement>(".cds-stage")?.focus());
          }}><Lamp status={statuses.get(part.id)!.status}/> {part.title}</button>)}</div>
          {[...yellow].map(([reason,parts])=><div key={reason} className="cds-actions cds-bulk"><span>{reason} · {parts.length} 段</span><button type="button" className="app-button" disabled={run.isPending} onClick={()=>save({kind:"review_many",segment_ids:parts.map(part=>part.id)})}>保持这组原方案</button></div>)}
        </details>;
      })}</div>
    </aside>:null}
      <Rules view={view} segment={current} save={save} />
      <section className="cds-stage" aria-label="逐段设计" tabIndex={-1}>
        {!current && !view.state.archived.length ? <div className="cds-empty"><h3>导入段落</h3><p>用现有场景或最新文案作为设计起点。</p><div className="cds-actions"><button type="button" className="app-button is-primary" disabled={!view.scenes.length} onClick={()=>save({kind:"initialize",from:"scenes"})}>导入项目场景</button><button type="button" className="app-button" onClick={()=>save({kind:"initialize",from:"script"})}>导入最新文案</button></div></div> : null}
        {current && status ? <>
          <div className="cds-segment-header"><div><h3>{current.title}</h3><Lamp status={status.status} /></div><div className="cds-actions">
            <button type="button" className="app-button" disabled={position<=0} onClick={()=>go(segments[position-1]!.id)}>上一段</button>
            <button type="button" className="app-button" disabled={position+1>=segments.length} onClick={()=>go(segments[position+1]!.id)}>下一段</button></div></div>
          <blockquote>{current.text}</blockquote>
          {current.source.kind !== "manual" ? <p className="cds-muted">原文来源 · {current.source.kind === "script" ? `项目文案 v${current.source.revision}` : "项目场景"}</p> : null}
          {current.source.kind === "script" ? <ScriptSourceComparison key={current.id} projectId={projectId} part={current} save={save} pending={run.isPending}/> : null}
          <div className="cds-actions cds-context"><span>上段 · {segments[position-1]?.title ?? "起点"}</span><span>下段 · {segments[position+1]?.title ?? "结尾"}</span>
            <button type="button" className="app-button" disabled={fetchContext.isPending} onClick={()=>fetchContext.mutate(current.id)}>查看候选上下文</button></div>
          {context ? <textarea aria-label="候选上下文" className="cds-context-text" value={context} readOnly rows={7} /> : null}
          {fetchContext.isError ? <p role="alert">{String(fetchContext.error)}</p> : null}
          {current.motion_reference?<DesignMotion key={current.motion_reference.analysis.id} reference={current.motion_reference}
            pending={run.isPending} onRemove={()=>save({kind:"motion_reference",segment_id:current.id,reference:null})}/>:null}
          <MusicTimingEditor key={`music-${current.id}`} reference={current.music_reference} fps={view.fps} pending={run.isPending}
            onSave={(reference,complete)=>save({kind:"music_reference",segment_id:current.id,reference},complete)}/>
          {current.effect_tuning?<div className="cds-actions cds-context">
            <span>特效参数 · 回弹 {current.effect_tuning.values.rebound} · 火花 {current.effect_tuning.values.particles} · 泛光 {current.effect_tuning.values.bloom}</span>
            <a className="app-button" href={`/?module=runs&run=${current.effect_tuning.run_id}&fx=1&fxBatch=${encodeURIComponent(current.effect_tuning.batch_id)}`}>查看特效样片</a></div>:null}
          <CandidatePanel key={current.id} segment={current} save={save} pending={run.isPending} />
          <div className="cds-approval"><b>{status.contract_active ? `已确认 · v${current.confirmation!.option.revision}` : "设计确认"}</b>
            {status.reasons.map(reason=><span key={reason}>{reason}</span>)}
            <button type="button" className="app-button is-primary" disabled={run.isPending || !current.selected || status.status === "red" || status.contract_active} onClick={()=>save({kind:"confirm",segment_id:current.id})}>{status.status === "yellow" ? "复核并保持原方案" : "确认选定版本"}</button></div>
          <CandidateEditor key={`candidate-${current.id}`} project={projectId} segment={current} save={save} />
          <SegmentEditor key={`edit-${current.id}`} view={view} part={current} position={position} save={save}/>
        </> : null}
        <ScriptSourceComparison projectId={projectId} save={save} pending={run.isPending}/>
        <details className="cds-fold"><summary>新增段落</summary><form className="cds-form" onSubmit={event=>{event.preventDefault();save({kind:"append",title:appendDraft.title,text:appendDraft.text,scene_id:Number(appendDraft.scene)||null},()=>setAppendDraft({title:"",text:"",scene:""}));}}>
          <label>新段名称<input required maxLength={120} value={appendDraft.title} onChange={e=>setAppendDraft({...appendDraft,title:e.target.value})} /></label><label>新段原文<textarea required rows={3} value={appendDraft.text} onChange={e=>setAppendDraft({...appendDraft,text:e.target.value})} /></label>
          <label>分组场景<select value={appendDraft.scene} onChange={e=>setAppendDraft({...appendDraft,scene:e.target.value})}><option value="">文案</option>{view.scenes.map(scene=><option key={scene.id} value={scene.id}>{scene.title}</option>)}</select></label><button type="submit" className="app-button is-primary">保存新段</button>
        </form></details>
        {view.revision>0?<details className="cds-fold" onToggle={event=>setHistoryOpen(event.currentTarget.open)}><summary>修订与回退 · 归档 {view.state.archived.length} 段</summary>
          {history.isError?<p role="alert">{String(history.error)}</p>:null}
          <ul className="cds-history">{history.data?.revisions.map(item=><li key={item.revision}><span>修订 {item.revision} · {revisionNames[item.kind] ?? item.kind} · {item.actor === "user" ? "用户操作" : "AI 建议"}</span>
            {item.revision<view.revision?<button type="button" className="app-button" disabled={run.isPending} onClick={()=>save({kind:"restore",revision:item.revision})}>恢复此修订</button>:null}</li>)}</ul>
        </details>:null}
      </section>
    </div>}
  </div>;
}

export default function DesignSpace({ projectId, runId, startInSketch, initialFrame, timelineOpen, fullscreen, onOpenSketch }: { fullscreen?:boolean; onOpenSketch?:(id:number)=>void; projectId?:number|null; runId?:number; startInSketch?:boolean; initialFrame?:number; timelineOpen?:SketchTimelineOpen }) {
  const list = useQuery({ queryKey:["design-projects"], queryFn:()=>api.listProjects({}), enabled:!projectId });
  const requested = Number(new URLSearchParams(location.search).get("project"));
  const [preferred, setPreferred] = useDraft("director.cds.project", Number.isSafeInteger(requested) && requested>0 ? requested : 0);
  const projects = list.data?.projects ?? [];
  const [requestedOverride, setRequestedOverride] = useState(Number.isSafeInteger(requested) && requested > 0 ? requested : 0);
  const id = projectId ?? projects.find(project=>project.id === (requestedOverride || preferred))?.id ?? projects[0]?.id;
  if (!id) return <p role={list.isError ? "alert" : "status"}>{list.isError ? String(list.error) : list.isPending ? "正在读取项目…" : "先创建一个项目。"}</p>;
  return <div className="cds-root">{!projectId ? <label className="cds-project">项目<select value={id} onChange={e=>{setRequestedOverride(0);setPreferred(Number(e.target.value));}}>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</select></label>:null}<DesignProject key={id} projectId={id} embedded={projectId !== undefined} runId={projectId ? runId : undefined} startInSketch={startInSketch} initialFrame={initialFrame} timelineOpen={timelineOpen} fullscreen={fullscreen} onOpenSketch={onOpenSketch}/></div>;
}
