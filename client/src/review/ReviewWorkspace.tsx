import { CreativeReview } from "./CreativeReview";
import {DirectorReferenceCard,DirectorReferencePicker} from "../story-stage/DirectorReferences";
import type {DirectorReferencePointer} from "../../../shared/director-reference";
import { CreationLabel } from "../CreationLabel";
import {paperPointer,type AnnotationPaper} from "../../../shared/annotation-paper";
import {DesignPaperPicker,LinkedDesignPaper} from "./DesignPaperPicker";
import {MotionReferencePicker,LinkedMotion} from "./MotionReferencePicker";
import {motionSummary} from "../../../shared/sketch-motion";
import type {MotionReference} from "../../../shared/design-sketch";
import { ReviewTransport } from "./ReviewTransport";
import { markInstructions } from "./AnnotationSurface";
import { contactAudioReview } from "../../../shared/contact-audio.mjs";
import { maxSketchFrames, sketchExtensionSeconds, type SketchTimelineOpen } from "../../../shared/design-sketch";
import { useRankedCapabilities } from "../library-favorites";
import type { HumanTaskFocus } from "../../../shared/human-tasks";
import { compareProcessingPriority } from "../../../shared/processing-priority";
import { revisionOriginFrame, type RevisionOrigin } from "../../../shared/revision-origin";
import { reviewEditOrigin, reviewEditReference } from "../../../shared/review-video-edit";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "../api";
import { invalidateLocalQueries } from "../local-client";
import { ANNOTATION_STATUS_LABEL } from "../app/shared";
import { CAPABILITIES_LABEL } from "../SectionNavigation";
import { usePreferences, usePreferenceMutation } from "../preferences";
import { MediaStage } from "./MediaStage";
import type { AnnotationMark, AnnotationMode } from "./AnnotationSurface";
import { ReviewAnnotationTools, type AnnotationTool } from "./ReviewAnnotationTools";
import { TimelineStrip, type RulerEdit } from "./TimelineStrip";
import { ReviewVideoEditor, type EditorAsset } from "./ReviewVideoEditor";
import { ReviewLibrary } from "./ReviewLibrary";
import { MediaFilmstrip } from "./MediaFilmstrip";
import { VideoExport } from "./VideoExport";
import { ExportSettings } from "./ExportSettings";
import { beatsForVideo } from "../../../shared/review-beats";
import { DeliveryChecks } from "./DeliveryChecks";
import { canCreateReviewAnnotation, canEditReviewAnnotation, runWorkflow } from "../../../shared/execution";
import { finalReviewBatchId } from "../../../shared/review-timeline";
import { mediaCollectionFormat } from "../../../shared/collection";
import { CollectionForm } from "../CollectionForm";
import { MotionCompare } from "./MotionCompare";
import { audioCueTiming } from "../../../shared/audio-sync";
import { findAudioClip, type ReviewAudioAnchor } from "../../../shared/review-audio";
import type { AudioRowModel, PickedAudio } from "./AudioTrackRows";
import { AudioSyncPanel } from "./AudioSyncPanel";
import { MusicTimingReview } from "./MusicTimingReview";
import { effectRecipePath } from "../../../shared/effect-tuning";
import { appendCreativeNote, creativeContext } from "../../../shared/creative-suggestions";
import { CreativeSuggestions } from "../CreativeSuggestions";
import { DesignResourcePicker, DesignResourceReferences } from "../DesignResourceReferences";
import {
  addressFrame,
  assetsFor,
  reviewExtent,
  clampFrame,
  frameAddress,
  mediaHref,
  parseTimeline,
  timecode,
  type Asset,
} from "./model";
import { matchesBatchCloseout, isLateReview } from "../../../shared/run-closeout";
import "./review.css";
import "./studio.css";
import "./audio-timeline.css";

const CeramicReview = lazy(() => import("./CeramicReview"));
const ShotPreview = lazy(() => import("../live/ShotPreview"));
const RevisionComparison = lazy(() => import("../live/LivePreview"));
const EffectTuning = lazy(() => import("./EffectTuning"));
const ceramicRecipePath = /^deliverables\/(?:[a-z0-9_-]+\/)+[a-z0-9_-]+\.interaction\.json$/i;

function CollectReviewAsset({runId,asset,offset,pause}: {runId:number;asset:Asset;offset:number;pause:()=>void}) {
  const [captured,setCaptured]=useState<number|null>(null);
  if(!mediaCollectionFormat(asset.ref)||/^https?:/i.test(asset.ref)) return null;
  const label = asset.type==="video" ? "收藏当前视频" : "收藏当前静帧";
  return <details className="review-corner-collect" onToggle={event=>{
    if(event.currentTarget.open){pause();setCaptured(offset);}else setCaptured(null);
  }}>
    <summary className="review-corner" aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z" /></svg>
    </summary>
    {captured!==null ? <div className="review-corner-collect-panel">
      <CollectionForm initial={{title:asset.label.slice(0,120),tags:[],note:""}}
        save={fields=>api.collectReviewMedia({...fields,run_id:runId,batch_id:asset.batchId,ref:asset.ref,offset:captured})}>
        <p className="collection-source">{asset.label}{asset.type==="video" ? ` · 参考 ${captured.toFixed(2)} 秒` : ""}</p>
      </CollectionForm>
      <a className="app-button" href="?module=capabilities&resource=design&collection=mine" target="_blank" rel="noreferrer">打开收藏 ↗</a>
    </div>:null}
  </details>;
}

type Run = ApiResponse<typeof api, "listRuns">["runs"][number];
type Annotation = ApiResponse<
  typeof api,
  "listAnnotations"
>["annotations"][number];
type Anchor = NonNullable<Annotation["anchor"]>;
type Draft = {
  assetKey: string | null;
  batchId: string | null;
  label: string;
  address: string;
  frame: number;
  anchor: Anchor | null;
  audioAnchor?: ReviewAudioAnchor;
  motion?:MotionReference;
  paper?:AnnotationPaper;
  director?:DirectorReferencePointer|null;
};
const KIND = { problem: "问题", change: "修改", keep: "保留" };
const shapeLabels = { stroke: "划线", rectangle: "选区" };
const dateText = (value: string) =>
  new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));

export type StudioTool = "plan" | "design" | "sketch" | "evaluation" | "compare" | "capabilities" | "settings" | "receipts";

export function ReviewWorkspace({ run, onTool, visible = true, actionHost, onExecutionControls, humanFocus }: {
  humanFocus?: HumanTaskFocus | null;
  run: Run; onTool?: (tool: StudioTool, initialFrame?: number, timelineOpen?: SketchTimelineOpen, reviewAt?: { scene_label: string; moment: string }) => void; visible?: boolean; actionHost?: HTMLElement | null; onExecutionControls?: () => void;
}) {
  const queryClient = useQueryClient();
  const { preferences } = usePreferences();
  const preferenceChange = usePreferenceMutation();
  const planned = useMemo(
    () => parseTimeline(run.task_pack_json),
    [run.task_pack_json],
  );
  const assets = useMemo(
    () => assetsFor(run.batches, run.outputs, planned),
    [run.batches, run.outputs, planned],
  );
  const [revisionOpen,setRevisionOpen] = useState<false|"changes"|"shot">(false);
  const boundShots=useMemo(()=>{
    try {
      const items=JSON.parse(run.task_pack_json)?.shot_bindings;
      return Array.isArray(items)?planned.scenes.filter(scene=>items.some(item=>item?.scene_id===scene.id)):[];
    } catch {return [];}
  },[run.task_pack_json,planned]);
  const sketchStep = run.steps.find(step => step.sketch_request);
  const sketchRequest = sketchStep?.sketch_request;
  const sketchId = sketchRequest?.sketch_id;
  const frozenSketch = sketchStep && sketchRequest
    ? { runId: run.id, key: sketchStep.key, revision: sketchRequest.design_revision } : undefined;
  const reserveKey = `director.review-edit-through.${run.id}.${planned.fps}.${planned.total}`;
  const [addedThrough, setAddedThrough] = useState(() => {
    try { return Math.min(maxSketchFrames, Math.max(0, parseInt(sessionStorage.getItem(reserveKey) ?? "", 10) || 0)); }
    catch { return 0; }
  });
  const lastAsset = assets.at(-1);
  const latestAsset = assets.find(item => item.batchId === lastAsset?.batchId && item.type === "video") ?? lastAsset;
  const [assetKey, setAssetKey] = useState(() => {
    const params=new URLSearchParams(location.search);
    if (Number(params.get("run"))===run.id && Number(params.get("editSourceRun"))===run.id) {
      const editBatch=params.get("editSourceBatch"), editRef=params.get("editSourceRef");
      const original=assets.find(item=>item.type==="video" && item.batchId===editBatch && item.ref===editRef);
      if (original) return original.key;
    }
    const requested=Number(params.get("run"))===run.id&&params.get("fx")==="1"?params.get("fxBatch"):null;
    return assets.find(item=>item.batchId===requested&&item.type==="video")?.key??latestAsset?.key??"";
  });
  const selectedAsset =
    assets.find((item) => item.key === assetKey) ?? latestAsset ?? null;
  const selectedBatch = run.batches.find(item => item.id === selectedAsset?.batchId);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const duration = selectedAsset ? durations[selectedAsset.key] : undefined;
  const { timeline, asset } = useMemo(
    () => reviewExtent(planned, selectedAsset, selectedBatch, duration),
    [planned, selectedAsset, selectedBatch, duration],
  );
  const exportVideo = asset?.type === "video" ? asset : assets.find(item => item.batchId === asset?.batchId && item.type === "video");
  const exportHref = exportVideo ? mediaHref(exportVideo.ref, location.origin) : null;
  const canExport = exportHref && new URL(exportHref).origin === location.origin && /^\/(?:deliverables|viz3d-run)\//.test(new URL(exportHref).pathname);
  const hasPerformanceReview = useMemo(() => {
    try {
      const scenes = JSON.parse(run.task_pack_json)?.scenes;
      return Array.isArray(scenes) && scenes.some(scene => scene?.performance_handoff);
    } catch { return false; }
  }, [run.task_pack_json]);
  const boundaryQuery = useQuery({
    queryKey: ["review-boundaries", run.id],
    enabled: visible && hasPerformanceReview,
    queryFn: async () => (await api.listRuns({ run_id:run.id, include_review_boundaries:true })).review_boundaries ?? [],
  });
  const reviewBoundaries = boundaryQuery.data ?? [];
  const selectedContactReceipt = run.batches.find(batch => batch.id === asset?.batchId)?.contact_audio;
  const contactReview = useMemo(() => asset?.type === "video"
    ? contactAudioReview(run.steps, selectedContactReceipt?.ref === asset.ref ? selectedContactReceipt : undefined)
    : null, [asset, run.steps, selectedContactReceipt]);
  const contactNotice = contactReview?.state === "stale" ? "此版本的动作音效落点已过期"
    : contactReview?.state === "pending" ? "动作音效还未按当前落点交付"
    : contactReview?.state === "unverified" ? "此版本没有可核验的动作音效落点" : "";
  const [compareKey, setCompareKey] = useState("");
  const [compare, setCompare] = useState(() => new URLSearchParams(location.search).get("compareSource") === "1");
  const originQuery = useQuery({
    queryKey: ["review-origin", run.id, asset?.batchId, asset?.ref],
    enabled: visible && asset?.type === "video" && /^deliverables\//.test(asset.ref),
    queryFn: async ({ signal }) => {
      if (!asset) return null;
      const params = new URLSearchParams({ run_id: String(run.id), batch_id: asset.batchId, ref: asset.ref });
      const response = await fetch("/api/review-origin?" + params, { signal });
      const body = await response.json() as { ok: true; data: RevisionOrigin | null } | { ok: false; error: string };
      if (!body.ok) throw new Error(body.error);
      if (!response.ok) throw new Error("无法读取原片记录");
      return body.data;
    },
  });
  const origin = originQuery.data;
  const originAsset: Asset | null = origin ? {
    key: "revision-origin:" + origin.source_ref, label: origin.source_label, ref: origin.source_ref,
    batchId: origin.source_batch_id, batchIndex: -1, type: "video", start: 0, end: origin.source_frames, stillFrame: null,
  } : null;
  const compareAssets = originAsset ? [originAsset, ...assets] : assets;
  const [showLibrary, setShowLibrary] = useState(() => preferences.studio_library === "auto" ? window.matchMedia("(min-width:1100px)").matches : preferences.studio_library === "show");
  const [libraryQuery, setLibraryQuery] = useState("");
  const [showInspector, setShowInspector] = useState(preferences.studio_inspector);
  const comparison =
    compareAssets.find((item) => item.key === compareKey && item.key !== asset?.key) ??
    originAsset ??
    assets.find((item) => item.batchId !== asset?.batchId) ??
    null;
  const [showCompactOptions, setShowCompactOptions] = useState(false);

  const [frame, setFrame] = useState(
    () => asset?.stillFrame ?? asset?.start ?? 0,
  );
  const mappedOrigin = origin && comparison?.key === originAsset?.key ? revisionOriginFrame(frame, origin) : null;
  const [playing, setPlaying] = useState(false);
  const [beatPreview, setBeatPreview] = useState<{ asset: string; start: number; end: number } | null>(null);
  const [editingVideo, setEditingVideo] = useState<EditorAsset | null>(null);
  const [editTimeline, setEditTimeline] = useState<RulerEdit | null>(null);
  const [editPreviewHost, setEditPreviewHost] = useState<HTMLDivElement | null>(null);
  const editorAssets = useMemo(() => assets.flatMap(item => {
    if (item.type !== "video" || !reviewEditReference.safeParse(item.ref).success) return [];
    const href=mediaHref(item.ref,location.origin);
    return href ? [{ key:item.key,batch_id:item.batchId,ref:item.ref,label:item.label,href }] : [];
  }), [assets]);
  const editAsset=editorAssets.find(item=>item.key===asset?.key);
  const editOrigin = useMemo(() => {
    try { return reviewEditOrigin.safeParse(JSON.parse(run.task_pack_json).review_edit?.origin).data; }
    catch { return undefined; }
  }, [run.task_pack_json]);
  const editOriginHref = editOrigin ? "?" + new URLSearchParams({
    module:"runs", project:String(run.project_id), run:String(editOrigin.run_id),
    editSourceRun:String(editOrigin.run_id), editSourceBatch:editOrigin.batch_id, editSourceRef:editOrigin.ref,
  }) : undefined;
  const editorFps = Math.min(120,Math.max(1,Math.round(timeline.fps)));
  const [muted, setMuted] = useState(preferences.review_muted);
  const [rate, setRate] = useState<number>(preferences.review_rate);
  const [showMarkers, setShowMarkers] = useState(preferences.show_markers);
  const [markMode, setMarkMode] = useState<AnnotationMode | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [annotationJump, setAnnotationJump] = useState(0);
  const [filter, setFilter] = useState(
    preferences.show_resolved ? "all" : "unresolved",
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftKind, setDraftKind] = useState<Annotation["kind"]>("problem");
  const [draftPrompt, setDraftPrompt] = useState("");
  const [draftSkill, setDraftSkill] = useState("");
  const [draftResources, setDraftResources] = useState<Annotation["design_resources"]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [edit, setEdit] = useState<{
    id: number;
    version: number;
    text: string;
    prompt: string;
    skill: string;
    resources: Annotation["design_resources"];
    paper?: AnnotationPaper;
    director?:DirectorReferencePointer|null;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const textArea = useRef<HTMLTextAreaElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const annotationTrigger = useRef<HTMLButtonElement>(null);
  const annotationDescriptionId = useId();
  const [expanded, setExpanded] = useState(false);
  const [referencesOpen, setReferencesOpen] = useState(() => {
    const params = new URLSearchParams(location.search);
    return Number(params.get("run")) === run.id && ["motion", "rhythm", "audio"].some(name => params.get(name) === "1");
  });
  const interactionDialog = useRef<HTMLDialogElement>(null);
  const effectDialog=useRef<HTMLDialogElement>(null);
  const [effectOpen,setEffectOpen]=useState(()=>{
    const params=new URLSearchParams(location.search);
    return params.get("fx")==="1"&&Number(params.get("run"))===run.id;
  });
  const [interactionOpen, setInteractionOpen] = useState(() => {
    const params = new URLSearchParams(location.search);
    return params.get("interaction") === "1" && Number(params.get("run")) === run.id;
  });
  const latest = useRef(assets.at(-1)?.key);
  const canWrite = run.status === "claimed" || run.status === "running";
  const canCreateNote = canCreateReviewAnnotation(run.status);
  const assembly = selectedBatch?.scene_assemblies?.find(item=>item.output.ref===asset?.ref);
  const beatRows = useMemo(() => asset?.type === "video"
    ? beatsForVideo(run.batches, asset.batchIndex, asset.ref, timeline, !!assembly)
    : [], [asset, run.batches, timeline, assembly]);
  const replacementShots = assembly?.base ? assembly.shots.filter(shot=>!shot.reused) : [];
  const replacedIds = new Set(replacementShots.map(shot=>shot.scene_id));
  const replacementCuts = replacementShots.length ? timeline.scenes.slice(1).flatMap((to,i)=>{
    const from=timeline.scenes[i];
    return from && (replacedIds.has(from.id) || replacedIds.has(to.id)) ? [{from,to}] : [];
  }) : [];
  const hasReviewSource = !!selectedBatch || (run.status === "done" && asset?.batchId === finalReviewBatchId);
  const audioSync = selectedBatch?.audio_sync;
  const [timelineMode,setTimelineMode] = useState<"picture"|"audio">("picture");
  const [focusLibraryOpen, setFocusLibraryOpen] = useState(false);
  const [focusInspectorOpen, setFocusInspectorOpen] = useState<boolean | null>(null);
  const audioFocused = timelineMode === "audio";
  const pictureFocused = timelineMode === "picture" && markMode !== null && !compare;
  const libraryVisible = !editingVideo && (audioFocused ? focusLibraryOpen : showLibrary);
  const inspectorHasEdits = Boolean(draft || edit || (selectedId !== null && replyDrafts[selectedId]?.trim()));
  const inspectorVisible = !editingVideo && (audioFocused ? inspectorHasEdits || (focusInspectorOpen ?? selectedId !== null) : showInspector);
  // Each mode keeps its own panel state; a view switch is not a seek or a tool reset.
  const changeTimelineMode = (mode: "picture" | "audio") => setTimelineMode(mode);
  const toggleLibrary = () => {
    if (audioFocused) {
      setFocusLibraryOpen(open => !open);
      return;
    }
    const next = !showLibrary;
    setShowLibrary(next);
    preferenceChange.mutate({ studio_library: next ? "show" : "hide" }, { onError });
  };
  const trackReport = selectedBatch?.audio_timeline;
  const deliveredTracks = trackReport && trackReport.asset_ref===asset?.ref && trackReport.fps===timeline.fps &&
    trackReport.media_start_frame===asset?.start ? trackReport.tracks : undefined;
  const fallbackAudio=useQuery({
    queryKey:["review-audio-probe",run.id,asset?.batchId,asset?.ref],
    enabled:timelineMode==="audio" && asset?.type==="video" && !deliveredTracks && !/^https?:/i.test(asset.ref),
    staleTime:60_000, retry:false,
    queryFn:async ({signal})=>{
      if (!asset) return false;
      const query=new URLSearchParams({run:String(run.id),batch:asset.batchId,ref:asset.ref});
      const response=await fetch("/api/review-audio?"+query,{signal});
      const payload=await response.json();
      if (!response.ok || payload.ok!==true || typeof payload.data?.has_audio!=="boolean") throw new Error("无法读取音轨");
      return payload.data.has_audio as boolean;
    },
  });
  const interaction = selectedBatch?.outputs.find(output => ceramicRecipePath.test(output.ref));
  const effectRecipe = selectedBatch?.outputs.find(output=>effectRecipePath.test(output.ref));
  const latestBatch = run.batches.at(-1);
  const workflow = run.workflow ?? runWorkflow(run.status, run.steps, run.blocking_annotation_count,
    run.addressed_annotation_count, latestBatch, run.failure_reason);
  const finalBatchSelected = selectedBatch && selectedBatch.id === latestBatch?.id && run.status === "done";
  const mismatch = selectedBatch && finalBatchSelected && !matchesBatchCloseout(selectedBatch, run.outputs);
  const canAccept = !mismatch && !editingVideo && !!run.workflow && selectedBatch?.id === latestBatch?.id && !selectedBatch?.reviewed_at &&
    ["review", "completed"].includes(workflow.phase) &&
    !selectedBatch?.checks?.some(check => check.result === "fail") &&
    !run.blocking_annotation_count && !run.addressed_annotation_count &&
    (run.status === "done" || run.steps.every(step => step.status === "completed" || run.steps.some(child => child.parent_key === step.key))) &&
    (run.check_scope !== "run" || run.status === "done" || run.checks.every(label => selectedBatch?.checks?.some(check => check.check === label)));
  const mediaEnd = asset && duration !== undefined ? asset.start + Math.ceil(duration * timeline.fps) : undefined;
  const sketchVideo = !!sketchRequest && asset?.type === "video" && asset.start === 0 &&
    (!selectedBatch || selectedBatch.full_timeline || !selectedBatch.covers.length);
  const renderedThrough = sketchVideo && mediaEnd !== undefined ? mediaEnd : timeline.total;
  const playbackThrough = Math.min(renderedThrough, mediaEnd ?? renderedThrough);
  const editableThrough = Math.max(renderedThrough, timeline.total, timeline.editable ?? 0, addedThrough);
  const audioEnd=asset ? Math.min(editableThrough,sketchVideo ? renderedThrough : asset.end,mediaEnd??editableThrough) : 0;
  const audioCues=audioSync && asset && audioSync.asset_ref===asset.ref && audioSync.fps===timeline.fps &&
    audioSync.media_start_frame===asset.start ? audioSync.cues.map(cue=>({
      id:cue.id,label:cue.label,frame:audioCueTiming(audioSync,cue)?.measuredFrame??cue.planned_frame,preview_ref:cue.preview_ref,
    })).filter(cue=>cue.frame>=asset.start&&cue.frame<audioEnd) : [];
  const audioModel:AudioRowModel = asset?.type!=="video" ? {status:"empty",tracks:[],cues:[]} :
    deliveredTracks ? {status:"tracks",tracks:deliveredTracks,cues:audioCues} :
    fallbackAudio.data===true && audioEnd>asset.start ? {status:"tracks",fallbackMix:true,tracks:[{id:"mix",label:"成片混音",kind:"mix",
      clips:[{id:"mix",label:"成片混音 · 无分轨",start_frame:asset.start,end_frame:audioEnd}]}],cues:audioCues} :
    {status:fallbackAudio.data===false ? "silent" : fallbackAudio.isError || /^https?:/i.test(asset.ref) ? "unavailable" : "loading",tracks:[],cues:[]};
  const canExtendEdit = editableThrough + sketchExtensionSeconds * timeline.fps <= maxSketchFrames;
  const inReserve = frame >= renderedThrough && frame < editableThrough && (!sketchVideo || duration !== undefined);
  // Layout presets are temporary. Keep the user's panel preferences and mounted player.
  const nearbyCut = draft && !draft.audioAnchor && timeline.scenes.slice(1)
    .find(scene => Math.abs(scene.start - draft.frame) <= 3);
  const revisions=assets.filter(a=>a.type==="video"&&/^(?:deliverables|viz3d-run)\/.+\.mp4$/i.test(a.ref));
  const canReviewChanges=Boolean(sketchId)||new Set(revisions.map(a=>a.ref)).size>1;
  const reviewingChanges=revisionOpen && visible && !editingVideo && !audioFocused &&
    (revisionOpen==="shot"?boundShots.length>0:canReviewChanges);
  useEffect(()=>setRevisionOpen(false),[run.id,asset?.key,editingVideo,audioFocused,visible,canReviewChanges]);
  useEffect(()=>{if(playing)setRevisionOpen(false);},[playing]);
  const workbenchActions = <>
    {!editingVideo && !audioFocused && <select className="review-layout-select" aria-label="审片布局"
      value="" onChange={event => {
        const layout = event.currentTarget.value;
        if (!layout) return;
        setRevisionOpen(layout==="changes"||layout==="shot"?layout:false);
        if(layout==="changes"||layout==="shot"){
          // Pending runs may have a collapsed viewer while the toolbar is in a portal.
          const panel=workspace.current?.closest("details");
          if(panel)panel.open=true;
          setPlaying(false);setCompare(false);return;
        }
        if (layout === "evaluation" || layout === "compare") { void openViewerTool(layout); return; }
        if (layout === "dual") { setCompare(true); setPlaying(false); return; }
        setShowLibrary(false);
        setShowCompactOptions(false);
        setShowInspector(layout === "notes");
      }}>
      <option value="" disabled>审片布局</option>
      <option value="watch">专注观看</option>
      <option value="notes">审片批注</option>
      {boundShots.length>0 && <option value="shot">试改镜头对象</option>}
      {canReviewChanges && <option value="changes">修改前后对照</option>}
      {compareAssets.length > 1 && <option value="dual">双画面对照</option>}
      {onTool && <option value="compare">方案对比</option>}
      {onTool && <option value="evaluation">评价与复盘</option>}
    </select>}
    {onExecutionControls ? <button className="app-button" type="button" aria-haspopup="dialog"
      onClick={() => { setPlaying(false); onExecutionControls(); }}>执行控制</button> : null}
    {canExport && exportVideo && exportHref ? <VideoExport key={JSON.stringify([run.id,exportVideo.batchId,exportVideo.ref])}
      runId={run.id} batchId={exportVideo.batchId} videoRef={exportVideo.ref} label={exportVideo.label}
      href={exportHref} onOpen={()=>setPlaying(false)} />
      : <button type="button" className="app-button workbench-export" disabled title="这个批次暂无可下载的视频">导出视频</button>}
  </>;
  const hasFrame =
    !!asset && !inReserve &&
    (asset.type === "image" ||
      (mediaEnd !== undefined &&
        frame >= asset.start &&
        frame < playbackThrough));
  const canAnnotate = canCreateNote && hasFrame && renderedThrough > 0 && hasReviewSource;
  const activeMarkMode = !audioFocused && canAnnotate ? markMode : null;
  const mediaMetadata = useCallback(
    (key: string, seconds: number) => {
      if (!Number.isFinite(seconds) || seconds <= 0) return;
      setDurations((values) =>
        values[key] === seconds ? values : { ...values, [key]: seconds },
      );
    },
    [],
  );
  const annotationsQuery = useQuery({
    queryKey: ["annotations", run.id],
    queryFn: () => api.listAnnotations({ run_id: run.id }),
    enabled: visible,
  });
  const annotations = annotationsQuery.data?.annotations ?? [];
  const openCount = annotations.filter(annotation => annotation.status === "open").length;
  useEffect(() => {
    const dialog = interactionDialog.current;
    if (!dialog) return;
    if (visible && interactionOpen && interaction && !dialog.open) dialog.showModal();
    else if ((!visible || !interactionOpen || !interaction) && dialog.open) dialog.close();
  }, [visible,interactionOpen,interaction]);
  useEffect(()=>{
    const dialog=effectDialog.current;
    if(!dialog) return;
    if(visible&&effectOpen&&effectRecipe&&!dialog.open) dialog.showModal();
    else if((!visible||!effectOpen)&&dialog.open) dialog.close();
  },[visible,effectOpen,effectRecipe]);
  const addressedCount = annotations.filter(annotation => annotation.status === "addressed").length;
  const selected =
    annotations.find((annotation) => annotation.id === selectedId) ?? null;
  const canEditNote = selected !== null && canEditReviewAnnotation(run.status, selected.status);
  const capabilities = useQuery({
    queryKey: ["capabilities"],
    queryFn: () => api.listCapabilities({}),
    enabled: canCreateNote && visible,
  });
  const rankedCapabilities = useRankedCapabilities(capabilities.data?.capabilities, canCreateNote && visible);
  const visibleAnnotations = annotations.filter(
    (annotation) =>
      filter === "all" ||
      (filter === "unresolved"
        ? annotation.status !== "resolved"
        : annotation.status === filter),
  ).sort((left, right) => compareProcessingPriority(
    { stage: "annotation", blocking: left.blocking },
    { stage: "annotation", blocking: right.blocking },
  ));

  useEffect(
    () => setMuted(preferences.review_muted),
    [preferences.review_muted],
  );
  useEffect(() => setShowInspector(preferences.studio_inspector), [preferences.studio_inspector]);
  useEffect(() => {
    if (preferences.studio_library !== "auto") { setShowLibrary(preferences.studio_library === "show"); return; }
    const media = window.matchMedia("(min-width:1100px)");
    const sync = () => setShowLibrary(media.matches); sync(); media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [preferences.studio_library]);
  useEffect(() => setRate(preferences.review_rate), [preferences.review_rate]);
  useEffect(() => { if (!visible) setPlaying(false); }, [visible]);
  useEffect(() => {
    if (!beatPreview) return;
    if (!playing || editingVideo || beatPreview.asset !== asset?.key) {
      if (playing) setPlaying(false);
      setBeatPreview(null);
    } else if (frame >= beatPreview.end) {
      setPlaying(false);
      setBeatPreview(null);
    }
  }, [beatPreview, playing, editingVideo, asset?.key, frame]);
  useEffect(
    () => setShowMarkers(preferences.show_markers),
    [preferences.show_markers],
  );
  useEffect(
    () => setFilter(preferences.show_resolved ? "all" : "unresolved"),
    [preferences.show_resolved],
  );

  useEffect(() => {
    const key = assets.at(-1)?.key;
    if (latest.current && key && key !== latest.current)
      setNotice("有新的交付批次，可以切换预览或对照回应。");
    latest.current = key;
  }, [assets]);
  useEffect(() => {
    if (playing && mediaEnd !== undefined && mediaEnd > playbackThrough && frame >= playbackThrough - 1)
      setPlaying(false);
  }, [frame, mediaEnd, playbackThrough, playing]);
  useEffect(() => {
    if (draft && selectedId === null) textArea.current?.focus();
  }, [draft?.assetKey, draft?.frame, selectedId]);
  useEffect(() => {
    if (markMode) workspace.current?.querySelector<HTMLButtonElement>(".review-hit-surface")?.focus({ preventScroll: true });
  }, [markMode]);
  useEffect(() => {
    const update = () =>
      setExpanded(document.fullscreenElement === workspace.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  const refresh = async () => {
    await invalidateLocalQueries(undefined, [], queryClient);
  };
  const onError = (e: unknown) => {
    setError(e instanceof Error ? e.message : String(e));
  };
  async function openViewerTool(tool: StudioTool, initialFrame?: number, timelineOpen?: SketchTimelineOpen) {
    setPlaying(false);
    try {
      if (document.fullscreenElement === workspace.current) await document.exitFullscreen();
      const scene = tool === "evaluation" && timeline.scenes.find(s => frame >= s.start && frame < s.start + s.dur);
      onTool?.(tool, initialFrame, timelineOpen, scene ? { scene_label: scene.id, moment: "f" + frame } : undefined);
    } catch (error) { onError(error); }
  }
  const accept = useMutation({
    mutationFn: (id: string) => api.acceptRunBatch({ run_id: run.id, batch_id: id }),
    onSuccess: async () => { setNotice(exportVideo ? "本批视频已验收。" : "本批交付已验收。"); setError(""); await refresh(); },
    onError,
  });
  const linkedMotion = draft?.anchor && !draft.audioAnchor ? draft.motion : undefined;
  const annotationText = draftText.trim() || (linkedMotion
    ? `运动参考「${linkedMotion.to.name}」· ${motionSummary(linkedMotion)}` : "");
  const create = useMutation({
    mutationFn: async () => {
      if (!draft) throw new Error("先选择批注的画面或时刻");
      return api.createAnnotation({
        project_id: run.project_id,
        run_id: run.id,
        batch_id: draft.batchId,
        output_label: draft.label,
        address: draft.address.trim(),
        anchor: draft.anchor,
        ...(draft.anchor&&draft.motion?{motion_source:{sketch_id:draft.motion.sketch_id,design_revision:draft.motion.design_revision,
          end_id:draft.motion.end_id,shape_id:draft.motion.shape_id}}:{}),
        ...(draft.audioAnchor ? {audio_anchor:draft.audioAnchor} : {}),
        text: annotationText,
        kind: draftKind,
        prompt: draftPrompt,
        skill_id: draftSkill,
        design_resource_ids: draftResources.map(resource => resource.id),
        ...(draft.paper&&!draft.audioAnchor?{design_paper_source:paperPointer(draft.paper)}:{}),
        ...(draft.director&&!draft.audioAnchor?{director_source:draft.director}:{}),
      });
    },
    onSuccess: async (result) => {
      setDraft(null);
      setDraftText("");
      setDraftPrompt("");
      setDraftSkill("");
      setDraftResources([]);
      setError("");
      setSelectedId(result.id);
      if(audioFocused) setFocusInspectorOpen(true);
      setNotice(`批注 #${result.id} 已保存，等待处理。`);
      await refresh();
    },
    onError,
  });
  const comment = useMutation({
    mutationFn: async (annotation: Annotation) =>
      api.addAnnotationComment({
        annotation_id: annotation.id,
        body: (replyDrafts[annotation.id] ?? "").trim(),
        req_version: annotation.req_version,
        author: "用户",
      }),
    onSuccess: async (_result, annotation) => {
      setReplyDrafts((value) => ({ ...value, [annotation.id]: "" }));
      setError("");
      setNotice("跟进已保存。");
      await refresh();
    },
    onError,
  });
  const changeStatus = useMutation({
    mutationFn: async ({
      annotation,
      action,
    }: {
      annotation: Annotation;
      action: "resolve" | "reopen";
    }) =>
      api.setAnnotationStatus({
        id: annotation.id,
        action,
        expected_req_version: annotation.req_version,
      }),
    onSuccess: async () => {
      setError("");
      setNotice("批注状态已更新。");
      await refresh();
    },
    onError,
  });
  const changeRequirement = useMutation({
    mutationFn: async () => {
      if (!edit) throw new Error("先填写新要求");
      return api.updateAnnotationRequirement({
        id: edit.id,
        text: edit.text,
        prompt: edit.prompt,
        skill_id: edit.skill,
        design_resource_ids: edit.resources.map(resource => resource.id),
        design_paper_source:edit.paper?paperPointer(edit.paper):null,
        ...(edit.director!==undefined?{director_source:edit.director}:{}),
        expected_req_version: edit.version,
      });
    },
    onSuccess: async (result) => {
      setEdit(null);
      setError("");
      setNotice(
        `要求已更新到 v${result.req_version}，旧回应保留，新要求待处理。`,
      );
      await refresh();
    },
    onError,
  });
  const busy =
    create.isPending ||
    comment.isPending ||
    changeStatus.isPending ||
    changeRequirement.isPending;

  const seek = useCallback(
    (next: number) => {
      setPlaying(false);
      setFrame(clampFrame(next, editableThrough));
    },
    [editableThrough],
  );
  const canLocateBeat = (first: number, last: number) =>
    !!asset && !editingVideo && mediaEnd !== undefined && first >= asset.start && last < Math.min(asset.end, mediaEnd);
  const reviewBeat = (first: number, last?: number, mode:"picture"|"audio" = "picture") => {
    if (!asset || !canLocateBeat(first, last ?? first)) return;
    changeTimelineMode(mode);
    setMarkMode(null);
    if (last === undefined) { seek(first); return; }
    const fps = timeline.fps;
    const start = Math.max(asset.start, first - Math.round(0.75 * fps));
    const end = Math.min(asset.end - 1, playbackThrough - 1, last + fps);
    setCompare(false);
    setMuted(false);
    setFrame(start);
    setBeatPreview({ asset: asset.key, start, end });
    setPlaying(true);
  };
  const extendEdit = () => {
    if (!canExtendEdit) return;
    const next = editableThrough + sketchExtensionSeconds * timeline.fps;
    setPlaying(false);
    setMarkMode(null);
    setAddedThrough(next);
    try { sessionStorage.setItem(reserveKey, String(next)); } catch { /* 本次会话仍可使用 */ }
  };
  const chooseAsset = (next: Asset, position = frame) => {
    setPlaying(false);
    setAssetKey(next.key);
    const seconds = durations[next.key];
    if (next.stillFrame !== null) setFrame(next.stillFrame);
    else if (position >= timeline.total && (seconds === undefined || position >= next.start + Math.ceil(seconds * timeline.fps)))
      setFrame(next.start);
    else setFrame(position);
    setMarkMode(null);
  };
  const originalAsset = (annotation: Annotation) => {
    const ref=annotation.audio_anchor?.output_ref ?? annotation.anchor?.output_ref;
    const matches = assets.filter((item) => item.batchId === annotation.batch_id &&
      (ref ? item.ref === ref : !!annotation.output_label && item.label === annotation.output_label));
    return matches.length === 1 ? matches[0] ?? null : null;
  };
  const jump = (annotation: Annotation) => {
    setShowInspector(true);
    setSelectedId(annotation.id);
    setMarkMode(null);
    setPlaying(false);
    setError("");
    const original = originalAsset(annotation);
    if (original) setAssetKey(original.key);
    else if (annotation.batch_id || annotation.anchor || annotation.audio_anchor) setNotice("找不到批注原件，未切换到其他产物。");
    if (annotation.audio_anchor) {
      changeTimelineMode("audio");
      setFocusInspectorOpen(true);
    }
    else if (annotation.anchor || annotation.batch_id && annotation.address) {
      changeTimelineMode("picture");
    }
    const target = annotation.audio_anchor?.frame ?? annotation.anchor?.frame ??
        addressFrame(annotation.address, timeline) ??
        original?.stillFrame ??
        frame;
    if (original?.type === "video" && sketchRequest && target >= renderedThrough)
      setFrame(target);
    else seek(target);
    setAnnotationJump(value => value + 1);
  };
  const appliedHumanFocus = useRef<number | null>(null);
  useEffect(() => {
    if (!visible || !humanFocus || appliedHumanFocus.current === humanFocus.nonce) return;
    const task = humanFocus.task;
    if (task.kind === "annotation") {
      const note = annotations.find(item => item.id === task.annotation_id);
      if (!note) return;
      appliedHumanFocus.current = humanFocus.nonce;
      setFilter("unresolved");
      jump(note);
    } else if (task.kind === "batch") {
      const matching = assets.filter(item => item.batchId === task.batch_id);
      const next = matching.find(item => item.type === "video") ?? matching[0];
      if (!next) return;
      appliedHumanFocus.current = humanFocus.nonce;
      chooseAsset(next);
      setFrame(next.stillFrame ?? next.start);
    }
  });
  const openDraft = (next: Draft) => {
    setShowInspector(true);
    setPlaying(false);
    setSelectedId(null);
    setError("");
    setMarkMode(null);
    setDraft(next);
  };
  const canMarkAudioTime = canAnnotate && audioModel.status==="tracks" && frame>=asset!.start && frame<audioEnd &&
    (!deliveredTracks || (trackReport && frame<trackReport.media_start_frame+trackReport.media_frames));
  const canMarkAudioClip = canCreateNote && !!selectedBatch && !!deliveredTracks;
  const beginAudioDraft = (picked?:PickedAudio) => {
    if (!asset || (picked ? !canMarkAudioClip || !picked.track_id || !picked.clip_id : !canMarkAudioTime)) return;
    const target = picked?.frame ?? frame;
    if (target<asset.start || target>=audioEnd) return;
    const audioAnchor:ReviewAudioAnchor = picked && picked.track_id && picked.clip_id
      ? {kind:"clip",track_id:picked.track_id,clip_id:picked.clip_id,frame:target,output_ref:asset.ref}
      : {kind:"time",frame:target,output_ref:asset.ref};
    if (audioAnchor.kind==="clip" && !findAudioClip(trackReport,audioAnchor)) return;
    seek(target);
    openDraft({assetKey:asset.key,batchId:asset.batchId,label:asset.label,address:frameAddress(target,timeline),
      frame:target,anchor:null,audioAnchor});
  };
  const audioLabel = (audio: ReviewAudioAnchor, batchId: string | null) => {
    if (audio.kind==="time") return "音频时刻";
    const picked=findAudioClip(run.batches.find(batch=>batch.id===batchId)?.audio_timeline,audio);
    return picked ? `音效 · ${picked.track.label} / ${picked.clip.label}` : `音效 · ${audio.clip_id}`;
  };
  const beginDraft = (
    mark: AnnotationMark | null = null,
    mediaTime: number | null = null,
  ) => {
    if (!asset || !canAnnotate) return;
    openDraft({
      assetKey: asset.key,
      batchId: asset.batchId,
      label: asset.label,
      address: frameAddress(frame, timeline),
      frame,
      anchor: mark
        ? { ...mark, frame, output_ref: asset.ref, media_time: mediaTime }
        : null,
    });
  };
  const selectAnnotationTool = (tool: AnnotationTool) => {
    setPlaying(false);
    if (tool === "frame") beginDraft();
    else setMarkMode(mode => mode === tool ? null : tool);
  };
  const compareResponse = (annotation: Annotation, batchId: string) => {
    const original = originalAsset(annotation);
    if (!original) {
      setNotice("缺少批注原件，不能进行对照。请先恢复原件。");
      return;
    }
    const revised =
      assets.find(
        (item) => item.batchId === batchId && item.type === original?.type,
      ) ?? assets.find((item) => item.batchId === batchId);
    if (!revised) {
      setNotice("这一批尚没有可预览的图片或视频，请在下方批次列表查看文件。");
      return;
    }
    jump(annotation);
    setAssetKey(original.key);
    setCompareKey(revised.key);
    setCompare(original.key !== revised.key);
  };
  const togglePlayback = () => {
    setMarkMode(null);
    if (!playing && (!hasFrame || frame >= playbackThrough - 1)) setFrame(asset?.start ?? 0);
    setPlaying(value => !value);
  };
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if(reviewingChanges){if(event.key==="Escape")setRevisionOpen(false);return;}
    if (editingVideo) return;
    if (event.key === "Escape" && !audioFocused && markMode) {
      setMarkMode(null);
      annotationTrigger.current?.focus({ preventScroll: true });
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, button, a, [role=slider]"))
      return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      seek(
        frame +
          (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 10 : 1),
      );
    }
    if (event.key === " " && asset?.type === "video" && !inReserve) {
      event.preventDefault();
      togglePlayback();
    }
  };
  const clipNotes=new Map<string,number>();
  const audioForAsset=(annotation:Annotation)=>annotation.batch_id===asset?.batchId &&
    annotation.audio_anchor?.output_ref===asset?.ref && !!annotation.audio_anchor;
  for (const annotation of annotations) {
    const audio=annotation.audio_anchor;
    if (audio?.kind==="clip" && audioForAsset(annotation)) {
      const key=audio.track_id+":"+audio.clip_id;
      clipNotes.set(key,(clipNotes.get(key)??0)+1);
    }
  }
  const selectedAudio=selected?.audio_anchor;
  const linkedAudioClip=selected && selectedAudio?.kind==="clip" && audioForAsset(selected)
    ? selectedAudio.track_id+":"+selectedAudio.clip_id : undefined;
  const markers = annotations.flatMap((annotation) => {
    if (timelineMode==="audio" ? !audioForAsset(annotation) : !!annotation.audio_anchor) return [];
    if (editingVideo && ((annotation.batch_id && annotation.batch_id !== editingVideo.batch_id) ||
      (annotation.anchor && annotation.anchor.output_ref !== editingVideo.ref))) return [];
    const location =
      annotation.audio_anchor?.frame ?? annotation.anchor?.frame ?? addressFrame(annotation.address, timeline);
    return location !== null
      ? [
          {
            id: annotation.id,
            frame: clampFrame(location, editableThrough),
            status: annotation.status,
          },
        ]
      : [];
  });
  function closeVideoEditor() {
    setEditingVideo(null);
    setEditTimeline(null);
    requestAnimationFrame(() => workspace.current?.querySelector<HTMLElement>(".review-scissors")?.focus({ preventScroll: true }));
  }
  const pins = annotations.flatMap((annotation) =>
    annotation.anchor &&
    annotation.batch_id === asset?.batchId &&
    annotation.anchor.output_ref === asset?.ref &&
    (asset?.type === "image" || Math.abs(annotation.anchor.frame - frame) <= (annotation.anchor.geometry ? 0 : 1))
      ? [
          {
            id: annotation.id,
            x: annotation.anchor.x,
            y: annotation.anchor.y,
            geometry: annotation.anchor.geometry,
            text: annotation.text,
            selected: selectedId === annotation.id,
            status: annotation.status,
          },
        ]
      : [],
  );
  const responses = selected
    ? run.batches.filter((batch) => batch.responds_to.includes(selected.id))
    : [];
  const currentResponses = selected ? responses.filter(batch => batch.response_versions[String(selected.id)] === selected.req_version) : [];
  const historicalResponses = responses.filter(batch => !currentResponses.includes(batch));
  const draftVisible = draft && selectedId === null;
  const draftOutputs = draft && draft.assetKey === null
    ? [...new Set((draft.batchId
      ? (run.batches.find(batch => batch.id === draft.batchId)?.outputs ?? [])
      : [...run.batches.flatMap(batch => batch.outputs), ...run.outputs]).map(output => output.label))]
    : [];
  const selectedFrame =
    selected?.audio_anchor?.frame ?? selected?.anchor?.frame ??
    (selected ? addressFrame(selected.address, timeline) : null);

  const compareButton = compareAssets.length > 1 ? <button type="button" aria-pressed={compare}
    onClick={() => { setRevisionOpen(false); setCompare(value => !value); setPlaying(false); }}>双画面对照</button> : null;
  const sketchButton = onTool ? <button type="button" aria-haspopup="dialog"
    onClick={() => void openViewerTool("sketch", sketchId || inReserve ? frame : Math.max(0, frame - (asset?.start ?? 0)), {
      fps: timeline.fps,
      through: sketchId || inReserve ? editableThrough : 0,
      ...(sketchId ? { sketchId, frozen: frozenSketch } : inReserve ? { detachedDraftId: `review-${run.id}-extra` } : {}),
    })}><CreationLabel target="sketch">设计画布</CreationLabel></button> : null;

  const moreTools = <details className="review-more-tools"><summary><span aria-hidden="true">▦</span><CreationLabel target={audioFocused || pictureFocused ? "toolsWithSketch" : "tools"}>更多工具</CreationLabel></summary><div>
          {audioFocused || pictureFocused ? sketchButton : null}
          {audioFocused && onTool ? <button type="button" aria-haspopup="dialog" onClick={() => void openViewerTool("settings")}>工作台设置</button> : null}
          {audioFocused && !compare ? compareButton : null}
          {([{ key: "plan", label: "视觉规划" }, { key: "design", label: "设计空间" }, { key: "evaluation", label: "评价与复盘" }, { key: "compare", label: "方案对比" }, { key: "capabilities", label: CAPABILITIES_LABEL }] as const).map(tool => <button type="button" key={tool.key} onClick={() => void openViewerTool(tool.key)}><CreationLabel target={tool.key === "design" ? "designTool" : tool.key}>{tool.label}</CreationLabel> ↗</button>)}
          <button type="button" aria-pressed={showMarkers} onClick={() => setShowMarkers(value => !value)}>显示标记</button>
          {asset?.type === "video" ? <button type="button" aria-expanded={referencesOpen} aria-controls={`review-references-${run.id}`}
            onClick={() => setReferencesOpen(open => !open)}>参考对照</button> : null}
          <ExportSettings key={run.id} runId={run.id} timeline={timeline} />
        </div></details>;
  return (
    <div
      ref={workspace}
      className="review-workspace"
      data-cutting={editingVideo ? "true" : undefined}
      data-audio-focus={audioFocused ? "true" : undefined}
      data-picture-focus={pictureFocused || undefined}
      role="group"
      aria-label={`执行单${run.id}审片工作窗`}
      tabIndex={0}
      data-testid={`review-workspace-${run.id}`}
      onKeyDown={keyboard}
      onPointerDown={(event) => {
        if (
          !(event.target as HTMLElement).closest(
            "button, input, select, textarea, a, dialog, [role=slider]",
          )
        )
          workspace.current?.focus({ preventScroll: true });
      }}
    >
      {visible ? actionHost ? createPortal(workbenchActions, actionHost) : <div className="workbench-actions review-local-actions">{workbenchActions}</div> : null}
      <div className="review-topline">
      <header className="review-header">
        <div>
          <span className="review-eyebrow">
            执行单 #{run.id}
          </span>
          <h3>预览与标注</h3>
        </div>
        {selectedBatch?.reviewed_at ? null : <span className="review-ai-status" role="status"><i aria-hidden="true" />{workflow.label}</span>}
      </header>
      <div className="review-toolbar">
        <label className="review-asset-select">
          <span>预览素材</span>
          <select
            aria-label={`执行单${run.id}预览产物`}
            value={asset?.key ?? ""}
            disabled={!!editingVideo}
            onChange={(event) => {
              const next = assets.find(
                (item) => item.key === event.target.value,
              );
              if (next) chooseAsset(next);
            }}
          >
            {!assets.length ? (
              <option value="">暂无媒体</option>
            ) : (
              assets.map((item) => (
                <option key={item.key} value={item.key}>
                  第 {item.batchIndex + 1} 批 · {item.label}
                </option>
              ))
            )}
          </select>
        </label>
        {!editingVideo && !audioFocused && <CreativeReview key={run.id+":"+(asset?.key??"")} pack={run.task_pack_json}
          timeline={timeline} start={asset?.start??0} seek={seek}
          src={canExport && asset?.type==="video" && exportHref ? exportHref : undefined} />}
        {!editingVideo && (!audioFocused || compare) ? compareButton : null}
      {selectedBatch ? (
        <div className="review-delivery-checks">
          <DeliveryChecks key={selectedBatch.id} batch={selectedBatch}
            finalOutputs={finalBatchSelected ? run.outputs : undefined} finishedAt={run.finished_at} runStatus={run.status} required={run.check_scope === "run" ? run.checks : []}
            beatRows={beatRows} beatFps={timeline.fps} canLocateBeat={canLocateBeat} onBeat={reviewBeat} />
          {canAccept ? (
            <button type="button" className="review-primary review-accept" disabled={accept.isPending || !hasFrame} onClick={() => accept.mutate(selectedBatch.id)}>
              {accept.isPending ? "验收中…" : finalBatchSelected ? "补记验收" : "验收此版"}
            </button>
          ) : mismatch ? <span role="status">结单产物与批次不一致</span>
            : selectedBatch.reviewed_at ? <span className="review-batch-reviewed" data-result="pass">{isLateReview(run.finished_at, selectedBatch.reviewed_at) ? "结单后补验" : exportVideo ? "本批视频已验收" : "本批交付已验收"}</span> : null}
        </div>
      ) : null}
      </div>
      </div>
      <div className="review-body" data-library={libraryVisible ? "visible" : "hidden"} data-inspector={inspectorVisible ? "visible" : "hidden"}>
        {showLibrary || focusLibraryOpen ? <ReviewLibrary tools={libraryVisible?moreTools:null} assets={assets} batches={run.batches} selected={asset} onSelect={chooseAsset} runId={run.id} hidden={!libraryVisible} query={libraryQuery} onQuery={setLibraryQuery} /> : null}
        {reviewingChanges && <Suspense fallback={<span role="status">载入对照…</span>}>
          {revisionOpen==="shot"?<ShotPreview key={run.id} runId={run.id} shots={boundShots} frame={frame}
            close={()=>setRevisionOpen(false)}/>:<RevisionComparison key={run.id} projectId={run.project_id} runId={run.id} frame={frame} asset={asset} timeline={timeline} videos={revisions}
            sketch={sketchId?{id:sketchId,projectId:run.project_id,fps:timeline.fps,total:timeline.total}:undefined}
            close={()=>setRevisionOpen(false)}/>}
        </Suspense>}
        <div className="review-viewer-column" style={reviewingChanges?{display:"none"}:undefined}>
          {!editingVideo && <div className="review-corner-actions" role="group" aria-label="预览窗口角标入口">
            <button type="button" className="review-corner review-corner--library" aria-label="批次与素材" aria-expanded={libraryVisible} aria-controls={`review-library-${run.id}`} title={libraryVisible ? "收起批次与素材" : "打开批次与素材"} onClick={toggleLibrary}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" /></svg>
            </button>
            <button type="button" className="review-corner review-corner--inspector" aria-label="批注面板" aria-expanded={inspectorVisible} aria-controls={`review-inspector-${run.id}`} title={`${inspectorVisible ? "收起" : "打开"}批注与跟进 · ${openCount} 条待处理 · ${addressedCount} 条待确认`} disabled={audioFocused && inspectorHasEdits} onClick={() => {
              if (audioFocused) { setFocusInspectorOpen(!inspectorVisible); return; }
              const next = !showInspector; setShowInspector(next); preferenceChange.mutate({ studio_inspector: next }, { onError }); }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" /><path d="M7 9h10M7 13h6" /></svg>
              {openCount + addressedCount > 0 ? <span className="review-corner-count" aria-hidden="true">{Math.min(99, openCount + addressedCount)}</span> : null}
            </button>
            {!audioFocused ? <button type="button" className="review-corner review-corner--settings" aria-label="工作台设置" aria-haspopup="dialog" title="打开工作台设置" disabled={!onTool} onClick={() => void openViewerTool("settings")}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M4 17h16M8 4v6M16 14v6" /><circle cx="8" cy="7" r="2" fill="var(--review-bg)" /><circle cx="16" cy="17" r="2" fill="var(--review-bg)" /></svg>
            </button> : null}
            {asset ? <CollectReviewAsset key={asset.key} runId={run.id} asset={asset}
              offset={asset.type === "video" ? Math.max(0, (frame - asset.start) / timeline.fps) : 0} pause={() => setPlaying(false)} /> : null}
            {document.fullscreenEnabled ? <button type="button" className="review-corner review-corner--expand" aria-label={expanded ? "退出全屏" : "放大审片"} aria-pressed={expanded} title={expanded ? "退出全屏审片" : "放大审片"} onClick={() => { const operation = expanded ? document.exitFullscreen() : workspace.current?.requestFullscreen(); void operation?.catch(onError); }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={expanded ? "M9 3v6H3m18 6h-6v6M9 9 3 3m12 12 6 6" : "M4 10V4h6m4 16h6v-6M4 4l6 6m10 10-6-6"} /></svg>
            </button> : null}
          </div>}
          <div
            className={`review-viewers ${!editingVideo && compare && comparison ? "is-compare" : ""}`}
          >
            <figure>
              <figcaption>
                {editingVideo ? "剪辑预览" : compare ? "A · 原画面" : "预览"}
                <span>{editingVideo?.label ?? asset?.label ?? "等待交付"}</span>
              </figcaption>
              {editingVideo ? <div className="review-stage review-edit-preview" ref={setEditPreviewHost} /> : <MediaStage
                asset={inReserve ? null : asset}
                reserved={inReserve}
                frame={frame}
                fps={timeline.fps}
                total={playbackThrough}
                playing={playing}
                muted={muted}
                rate={rate}
                primary
                previewStart={beatPreview?.asset === asset?.key ? beatPreview ?? undefined : undefined}
                annotationMode={activeMarkMode}
                annotationDescriptionId={annotationDescriptionId}
                pins={showMarkers ? pins : []}
                pending={
                  draft && draft.assetKey === asset?.key && (asset?.type === "image" || draft.frame === frame) ? draft.anchor : null
                }
                onFrame={setFrame}
                onPlaying={setPlaying}
                onMetadata={mediaMetadata}
                onMark={beginDraft}
                onPin={(id) => {
                  const annotation = annotations.find((item) => item.id === id);
                  if (annotation) jump(annotation);
                }}
              />}
            </figure>
            {!editingVideo && compare && comparison ? (
              <figure>
                <figcaption>
                  {mappedOrigin ? "B · 批注原片" : "B · 对照画面"}
                  <select
                    aria-label={`执行单${run.id}对照产物`}
                    value={comparison.key}
                    onChange={(event) => {
                      setCompareKey(event.target.value);
                      setPlaying(false);
                    }}
                  >
                    {compareAssets
                      .filter((item) => item.key !== asset?.key)
                      .map((item) => (
                        <option key={item.key} value={item.key}>
                          {item.key === originAsset?.key && origin
                            ? "原片 · 任务 #" + origin.source_run_id + " · " + origin.source_batch_id + " · " + item.label
                            : "第 " + (item.batchIndex + 1) + " 批 · " + item.label}
                        </option>
                      ))}
                  </select>
                  {mappedOrigin?.held ? <span>插入段 · 原片停在切入前</span> : null}
                </figcaption>
                <MediaStage
                  asset={inReserve ? null : comparison}
                  reserved={inReserve}
                  frame={mappedOrigin?.frame ?? frame}
                  fps={timeline.fps}
                  total={mappedOrigin && origin ? origin.source_frames : playbackThrough}
                  playing={playing && comparison.type === "video" && !mappedOrigin?.held}
                  muted
                  rate={rate}
                  onFrame={setFrame}
                  onPlaying={setPlaying}
                />
              </figure>
            ) : null}
          </div>
          {!editingVideo && <>
          <ReviewTransport frame={frame} fps={timeline.fps} editableThrough={editableThrough}
            seek={seek} playing={playing} togglePlayback={togglePlayback} video={asset?.type==="video"}
            canPlay={!inReserve && asset?.type==="video"} frameLabel={`执行单${run.id}当前帧`}
            rate={rate} setRate={setRate} muted={muted} setMuted={setMuted}
            showCompactOptions={showCompactOptions} setShowCompactOptions={setShowCompactOptions}>
            {!audioFocused && (timelineMode === "picture" || onTool) ? <div className="review-annotation-actions" role="group" aria-label="批注操作">
              {timelineMode==="picture" ? <ReviewAnnotationTools disabled={!canAnnotate} active={activeMarkMode} focused={pictureFocused} trigger={annotationTrigger} onSelect={selectAnnotationTool} /> : null}
              {!pictureFocused ? sketchButton : null}
            </div> : null}
          </ReviewTransport>
          {inReserve ? <p className="review-instruction">当前是编辑预留区，原批次没有这帧。打开设计画布继续制作。
            {!sketchId ? " 已交付视频不能拆成可编辑元素；原视频仍保留在本批次。" : ""}
          </p> : null}
          {timelineMode==="picture" && preferences.studio_filmstrip ? <MediaFilmstrip asset={asset} fps={timeline.fps} total={renderedThrough} frame={frame} onSeek={seek} /> : null}
          {activeMarkMode ? <p id={annotationDescriptionId} className="review-instruction">{markInstructions[activeMarkMode]} 按 Esc 退出。</p> : null}
          </>}
          {!editingVideo && (contactNotice || replacementShots.length > 0 || reviewBoundaries.length > 0 || (hasPerformanceReview && boundaryQuery.isError)) ? (
            <section className="review-handoff-notices" aria-label="时间轴复查">
              {contactNotice ? <div className="review-handoff-row">
                <span>{contactNotice}</span>
                {contactReview?.frames.find(point => asset && point >= asset.start && point < asset.end && point < renderedThrough) !== undefined ?
                  <button type="button" className="app-button" onClick={() => {
                    const point = contactReview.frames.find(point => asset && point >= asset.start && point < asset.end && point < renderedThrough);
                    if (point !== undefined) { changeTimelineMode("audio"); seek(point); }
                  }}>定位当前落点</button> : null}
              </div> : null}
              {replacementShots.length > 0 && assembly ? <details className="review-boundary-list">
                <summary>局部换镜 · 替换 {replacementShots.length} · 沿用 {assembly.shots.length-replacementShots.length}</summary>
                <p>底稿 {assembly.base?.batch_id}。{selectedBatch?.reviewed_at ? "以下是当时的改动切口：" : "以下切口建议复查："}</p>
                <ul>{assembly.shots.map(shot=><li key={shot.scene_id}>
                  {shot.reused ? "沿用" : "已替换"}：{timeline.scenes.find(scene=>scene.id===shot.scene_id)?.title ?? shot.scene_id}
                </li>)}</ul>
                {replacementCuts.length ? <ul>{replacementCuts.map(({from,to})=><li key={to.id} className="review-handoff-row">
                  <span>{from.title} → {to.title} · {timecode(to.start,timeline.fps)}</span>
                  <button type="button" className="app-button" onClick={()=>{
                    changeTimelineMode("picture"); seek(to.start);
                  }}>定位换镜切口</button>
                </li>)}</ul> : null}
              </details> : null}
              {hasPerformanceReview && boundaryQuery.isError ? <span>暂时无法读取叙事切口复查。</span> : null}
              {reviewBoundaries.length ? <details className="review-boundary-list" open={reviewBoundaries.length === 1 ? true : undefined}>
                <summary>叙事衔接待复查 · {reviewBoundaries.length} 处</summary>
                <ul>{reviewBoundaries.map(boundary => {
                  const covers = (clip: Asset) => clip.type === "video" && clip.start < boundary.frame && clip.end > boundary.frame &&
                    (durations[clip.key] === undefined || clip.start + durations[clip.key]! * timeline.fps > boundary.frame);
                  const clip = asset && covers(asset) ? asset : [...assets].reverse().find(covers);
                  return <li key={boundary.from + ":" + boundary.to}>
                    <div className="review-handoff-row">
                      <span>{boundary.from_title} → {boundary.to_title} · {timecode(boundary.frame, timeline.fps)}</span>
                      {clip ? <button type="button" className="app-button" onClick={() => {
                        changeTimelineMode("picture");
                        if (clip.key === asset?.key) seek(boundary.frame);
                        else chooseAsset(clip, boundary.frame);
                      }}>定位切口</button> : <span>暂无跨越切口的视频</span>}
                    </div>
                    <small>原约定：{boundary.previous}；现规划：{boundary.current ?? "已移除表演交接"}</small>
                  </li>;
                })}</ul>
              </details> : null}
            </section>
          ) : null}
          <TimelineStrip
            mode={timelineMode} onMode={changeTimelineMode}
            editOriginHref={editOriginHref}
            onEditVideo={editAsset ? () => {
              if (editingVideo) {
                editTimeline?.pause();
                if (editTimeline?.dirty && !window.confirm('剪辑还没有另存。退出会丢弃这次修改，确定退出吗？')) return;
                closeVideoEditor();
              } else {
                setPlaying(false);
                setEditingVideo(editAsset);
                requestAnimationFrame(() => workspace.current?.querySelector<HTMLElement>(".review-ruler")?.focus({ preventScroll: true }));
              }
            } : undefined}
            editing={!!editingVideo}
            rulerEdit={editTimeline}
            editSourceStart={asset?.start ?? 0}
            editControls={editingVideo && <ReviewVideoEditor
              runId={run.id} base={editingVideo} sources={editorAssets} fps={editorFps} previewHost={editPreviewHost} muted={muted}
              initialFrame={Math.max(0, Math.round((frame - (asset?.start ?? 0)) * editorFps / timeline.fps))}
              onTimelineChange={setEditTimeline}
            />}
            audio={audioModel} audioKey={asset?.key??""}
            playing={playing} pause={()=>setPlaying(false)}
            onMarkAudioTime={canMarkAudioTime ? ()=>beginAudioDraft() : undefined}
            onMarkAudioClip={canMarkAudioClip ? beginAudioDraft : undefined}
            clipNotes={showMarkers ? clipNotes : new Map()} linkedAudioClip={linkedAudioClip}
            timeline={timeline}
            batches={run.batches}
            frame={frame}
            onSeek={seek}
            renderedThrough={renderedThrough}
            editableThrough={editableThrough}
            onExtend={onTool && canExtendEdit ? extendEdit : undefined}
            markers={showMarkers ? markers : []}
            selectedAnnotationId={selectedId}
            annotationJump={annotationJump}
            onMarker={(id) => {
              const annotation = annotations.find((item) => item.id === id);
              if (annotation) jump(annotation);
            }}
            activeBatchId={asset?.batchId}
            showAllBatches={preferences.studio_all_batches}
            onBatch={(id, position) => {
              const item =
                assets.find(
                  (candidate) =>
                    candidate.batchId === id && candidate.type === asset?.type,
                ) ?? assets.find((candidate) => candidate.batchId === id);
              if (item) chooseAsset(item, position);
            }}
          />
          {!editingVideo && <p className="review-current-address">
            <span>{inReserve ? "编辑预留帧" : frameAddress(frame, timeline)}</span>
            <span>
              {asset
                ? run.batches.find((batch) => batch.id === asset.batchId)
                    ?.note || "已交付产物"
                : "时间轴采用这张执行单的任务包快照。"}
            </span>
          </p>}
        </div>
        {showInspector || inspectorVisible ? <aside
          id={`review-inspector-${run.id}`}
          hidden={!inspectorVisible}
          className="review-inspector"
          aria-label={`执行单${run.id}批注与跟进`}
        >
          <div className="review-inspector-heading">
            <h4>
              批注与跟进 <span>{annotations.length}</span>
            </h4>
            {canCreateNote ? <button type="button" className="review-add-note" title="新增执行单批注" aria-label="新增执行单批注" disabled={busy} onClick={() => openDraft({
              assetKey: null, batchId: null, label: "", address: "", frame, anchor: null,
            })}><span aria-hidden="true">＋</span><span>新增执行单批注</span></button> : null}
            <select
              aria-label={`执行单${run.id}筛选批注`}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">全部</option>
              <option value="unresolved">未解决</option>
              <option value="open">{ANNOTATION_STATUS_LABEL.open}</option>
              <option value="addressed">{ANNOTATION_STATUS_LABEL.addressed}</option>
              <option value="resolved">{ANNOTATION_STATUS_LABEL.resolved}</option>
            </select>
          </div>
          {annotationsQuery.isError ? (
            <p role="alert">批注读取失败，请刷新重试。</p>
          ) : null}
          <ol className="review-annotation-list">
            {visibleAnnotations.map((annotation) => (
              <li key={annotation.id}>
                <button
                  type="button"
                  className={selectedId === annotation.id ? "is-selected" : ""}
                  onClick={() => jump(annotation)}
                  aria-pressed={selectedId === annotation.id}
                >
                  <span className="review-annotation-meta">
                    <b>#{annotation.id}</b>
                    <span className={`review-status is-${annotation.status}`}>
                      {ANNOTATION_STATUS_LABEL[annotation.status]}
                    </span>
                    <small>v{annotation.req_version}</small>
                  </span>
                  <span className="review-annotation-text">
                    {annotation.text}
                  </span>
                  <small>
                    {annotation.anchor?.geometry ? `${shapeLabels[annotation.anchor.geometry.kind]} · ` : ""}
                    {annotation.audio_anchor
                      ? `${audioLabel(annotation.audio_anchor,annotation.batch_id)} · ${timecode(annotation.audio_anchor.frame,timeline.fps)}`
                      : annotation.anchor ? timecode(annotation.anchor.frame, timeline.fps)
                      : annotation.address || "整单批注"}
                    {annotation.comments.length
                      ? ` · ${annotation.comments.length} 条跟进`
                      : ""}
                  </small>
                </button>
              </li>
            ))}
          </ol>
          {!visibleAnnotations.length ? (
            <p className="review-muted">
              {annotations.length
                ? "这个状态下还没有批注。"
                : "在画面或时间轴上选一个位置，开始第一条批注。"}
            </p>
          ) : null}

          {draftVisible ? (
            <form
              className="review-draft"
              onSubmit={(event) => {
                event.preventDefault();
                create.mutate();
              }}
            >
              <h4>新增批注</h4>
              {draft.assetKey ? <p className="review-muted">
                {draft.batchId === finalReviewBatchId ? "最终交付" :
                  `第 ${(assets.find(item => item.key === draft.assetKey)?.batchIndex ?? 0) + 1} 批`} ·{" "}
                {timecode(draft.frame, timeline.fps)} ·{" "}
                {draft.audioAnchor ? audioLabel(draft.audioAnchor,draft.batchId) : draft.anchor ? "已标记画面位置" : "时间定位"}
              </p> : <details open>
                <summary>批注范围</summary>
                <label>所在批次
                  <select value={draft.batchId ?? ""} onChange={event => setDraft({ ...draft, batchId: event.target.value || null, label: "" })}>
                    <option value="">整张执行单</option>
                    {run.batches.map((batch, index) => <option key={batch.id} value={batch.id}>第 {index + 1} 批</option>)}
                  </select>
                </label>
                {draftOutputs.length ? <label>交付文件
                  <select value={draft.label} onChange={event => setDraft({ ...draft, label: event.target.value })}>
                    <option value="">不指定文件</option>
                    {draftOutputs.map(label => <option key={label} value={label}>{label}</option>)}
                  </select>
                </label> : null}
                <label>时刻地址（可选）
                  <input value={draft.address} onChange={event => setDraft({ ...draft, address: event.target.value })} placeholder="如 hook.lineIn+6" />
                </label>
              </details>}
              <label>
                批注类型
                <select
                  value={draftKind}
                  onChange={(event) =>
                    setDraftKind(event.target.value as Annotation["kind"])
                  }
                >
                  {Object.entries(KIND).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                批注内容
                <textarea
                  ref={textArea}
                  aria-label={`执行单${run.id}${draft.audioAnchor ? "音频" : draft.assetKey ? "画面" : ""}批注内容`}
                  rows={3}
                  required={!linkedMotion}
                  value={draftText}
                  onChange={(event) => setDraftText(event.target.value)}
                  placeholder={linkedMotion ? "已关联运动，可直接保存或补充说明" : "这里需要怎么调整？"}
                />
              </label>
              {draft.assetKey ? <CreativeSuggestions projectId={run.project_id} label="审片核对建议" collapsible
                checkpoint={nearbyCut ? { title: "靠近分镜切点",
                  text: `批注在第 ${draft.frame} 帧，规划中「${nearbyCut.title}」从第 ${nearbyCut.start} 帧开始。请逐帧核对切点前后的主体位置和动作衔接。` } : undefined}
                input={creativeContext("review", `${draft.audioAnchor ? audioLabel(draft.audioAnchor,draft.batchId) : draft.label || "当前画面"} · ${timecode(draft.frame, timeline.fps)}`,
                  `${draft.audioAnchor ? "音频批注" : draft.anchor ? "已有画面位置标记" : "已按时间定位"}。侧重${KIND[draftKind]}。`)}
                onChoose={option => setDraftText(current => appendCreativeNote(current, option.text))} /> : null}
              <details>
                <summary>修改指令与着重技能</summary>
                <label>
                  修改指令
                  <textarea
                    rows={2}
                    value={draftPrompt}
                    onChange={(event) => setDraftPrompt(event.target.value)}
                  />
                </label>
                <label>
                  着重技能
                  <select
                    value={draftSkill}
                    onChange={(event) => setDraftSkill(event.target.value)}
                  >
                    <option value="">由 Codex 判断</option>
                    {rankedCapabilities.map((capability) => (
                      <option key={capability.slug} value={capability.slug}>
                        {capability.name}
                      </option>
                    ))}
                  </select>
                </label>
              </details>
              <DesignResourcePicker key={draft.audioAnchor ? "audio" : "visual"} resources={draftResources} onChange={setDraftResources}
                {...(draft.audioAnchor ? {initialKind:"sound" as const,label:"引用声音采样"} : {soundTab:true,alternatives:[
                  {id:"director",label:"导演数据",selected:!!draft.director,content:<DirectorReferencePicker projectId={run.project_id}
                    value={draft.director} onChange={director=>setDraft(prev=>prev?{...prev,director}:null)}/>},
                  {id:"paper",label:"设计稿",selected:!!draft.paper,content:<DesignPaperPicker projectId={run.project_id}
                    selected={draft.paper} onChange={paper=>setDraft(prev=>prev?{...prev,paper}:null)}/>},
                  ...(draft.anchor?[{id:"motion",label:"画布运动",count:draft.motion?1:0,content:<MotionReferencePicker inline projectId={run.project_id}
                    selected={draft.motion} onChange={motion=>setDraft(prev=>prev?{...prev,motion}:null)}/>}]:[]),
                ]})}/>
              <div className="review-action-row">
                <button
                  type="submit"
                  className="review-primary"
                  disabled={busy || !annotationText}
                >
                  保存批注
                </button>
                <button
                  type="button"
                  className="app-quiet"
                  onClick={() => {
                    setDraft(null);
                    setDraftText("");
                    setDraftPrompt("");
                    setDraftSkill("");
                    setDraftResources([]);
                  }}
                >
                  取消批注
                </button>
              </div>
            </form>
          ) : null}
          {draft && selectedId !== null ? (
            <button
              type="button"
              className="review-return-draft"
              onClick={() => setSelectedId(null)}
            >
              继续未提交的批注
            </button>
          ) : null}

          {selected ? (
            <div className="review-thread" data-testid="review-thread">
              <div className="review-thread-heading">
                <h4>批注 #{selected.id}</h4>
                <span className={`review-status is-${selected.status}`}>
                  {ANNOTATION_STATUS_LABEL[selected.status]}
                </span>
              </div>
              <p className="review-thread-time">
                {selectedFrame !== null
                  ? timecode(selectedFrame, timeline.fps)
                  : "未记录精确帧"}{" "}
                {selected.audio_anchor ? ` · ${audioLabel(selected.audio_anchor,selected.batch_id)}` : ""} · {KIND[selected.kind]} · 要求 v{selected.req_version}
              </p>
              <p className="review-thread-requirement">{selected.text}</p>
              <button type="button" onClick={async () => {
                const command = `node scripts/director.mjs context --run ${run.id} --annotation ${selected.id}`;
                try { await navigator.clipboard.writeText(command); setNotice("已复制这条批注的精简交接命令"); }
                catch { setNotice(command); }
              }}>复制精简交接</button>
              {selected.anchor?.motion_reference?<LinkedMotion key={selected.id} reference={selected.anchor.motion_reference}/>:null}
              {selected.director_reference&&<DirectorReferenceCard reference={selected.director_reference}/>}
              {selected.design_paper?<LinkedDesignPaper key={`paper:${selected.id}:${selected.req_version}`} projectId={run.project_id} paper={selected.design_paper}/>:null}
              <DesignResourceReferences resources={selected.design_resources} audition />
              {selected.prompt ? (
                <details>
                  <summary>修改指令</summary>
                  <p className="review-thread-body">{selected.prompt}</p>
                </details>
              ) : null}
              {!selected.anchor && selected.batch_id ? (
                <p className="review-muted">
                  这条批注按批次和时刻定位。
                </p>
              ) : null}
              <div className="review-response-links">
                <button type="button" onClick={() => jump(selected)}>
                  {selected.audio_anchor ? "定位原音频" : "查看原画面"}
                </button>
                {currentResponses.map((batch) => (
                  <button
                    type="button"
                    key={batch.id}
                    aria-label={`对照第 ${run.batches.indexOf(batch) + 1} 批回应`}
                    onClick={() => compareResponse(selected, batch.id)}
                  >
                    对照第 {run.batches.indexOf(batch) + 1} 批回应 · v{selected.req_version}
                  </button>
                ))}
              </div>
              {!currentResponses.length && responses.length ? <p className="review-muted">当前要求 v{selected.req_version} 尚无已知版本回应。</p> : null}
              {historicalResponses.length ? <details className="review-historical-responses"><summary>历史回应 · {historicalResponses.length} 批</summary><div className="review-response-links">{historicalResponses.map(batch => <button type="button" key={batch.id} onClick={() => compareResponse(selected, batch.id)}>查看第 {run.batches.indexOf(batch) + 1} 批历史回应 · {batch.response_versions[String(selected.id)] ? `旧要求 v${batch.response_versions[String(selected.id)]}` : "要求版本未知"}</button>)}</div></details> : null}
              <ol className="review-comments">
                {selected.comments.map((entry) => (
                  <li
                    key={entry.id}
                    className={
                      entry.kind === "previous_requirement" ? "is-history" : ""
                    }
                  >
                    <div>
                      <strong>
                        {entry.kind === "previous_requirement"
                          ? "已替换的要求"
                          : entry.author}
                      </strong>
                      <small>
                        v{entry.req_version} · {dateText(entry.created_at)}
                      </small>
                    </div>
                    <p>{entry.body}</p>
                    {entry.director_reference&&<DirectorReferenceCard reference={entry.director_reference}/>}
                    {entry.design_paper?<LinkedDesignPaper projectId={run.project_id} paper={entry.design_paper}/>:null}
                    <DesignResourceReferences resources={entry.design_resources} />
                  </li>
                ))}
              </ol>
              {selected.status === "addressed" && (canWrite || run.status === "done" || run.status === "failed") ? (
                <div className="review-action-row">
                      <button
                        type="button"
                        className="review-primary"
                        disabled={
                          busy ||
                          selected.handled_req_version !== selected.req_version
                        }
                        onClick={() =>
                          changeStatus.mutate({
                            annotation: selected,
                            action: "resolve",
                          })
                        }
                      >
                        确认已解决
                      </button>
                </div>
              ) : null}
              {canEditNote ? (
                <>
                  <div className="review-action-row">
                    {canWrite && selected.status === "resolved" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          changeStatus.mutate({
                            annotation: selected,
                            action: "reopen",
                          })
                        }
                      >
                        重新打开
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setEdit({
                          id: selected.id,
                          version: selected.req_version,
                          text: selected.text,
                          prompt: selected.prompt,
                          skill: selected.skill_id,
                          resources: selected.design_resources,
                          paper: selected.design_paper,
                        })
                      }
                    >
                      修改要求
                    </button>
                  </div>
                  {edit?.id === selected.id ? (
                    <form
                      className="review-edit-requirement"
                      onSubmit={(event) => {
                        event.preventDefault();
                        changeRequirement.mutate();
                      }}
                    >
                      <label>
                        新要求（基于 v{edit.version}）
                        <textarea
                          aria-label="新批注要求"
                          value={edit.text}
                          onChange={(event) =>
                            setEdit({ ...edit, text: event.target.value })
                          }
                          rows={3}
                          required
                        />
                      </label>
                      <label>
                        修改指令
                        <textarea
                          value={edit.prompt}
                          onChange={(event) =>
                            setEdit({ ...edit, prompt: event.target.value })
                          }
                          rows={2}
                        />
                      </label>
                      <label>
                        着重技能
                        <select value={edit.skill} onChange={event => setEdit({ ...edit, skill: event.target.value })}>
                          <option value="">由 Codex 判断</option>
                          {edit.skill && !rankedCapabilities.some(capability => capability.slug === edit.skill)
                            ? <option value={edit.skill}>{edit.skill}</option> : null}
                          {rankedCapabilities.map(capability =>
                            <option key={capability.slug} value={capability.slug}>{capability.name}</option>
                          )}
                        </select>
                      </label>
                      <DesignResourcePicker key={selected.id} resources={edit.resources}
                        onChange={resources => setEdit({ ...edit, resources })}
                        {...(selected.audio_anchor ? {initialKind:"sound" as const,label:"引用声音采样"} : {soundTab:true,alternatives:[
                          {id:"director",label:"导演数据",selected:!!(edit.director===undefined?selected.director_reference:edit.director),
                            content:<DirectorReferencePicker projectId={run.project_id} value={edit.director===undefined?selected.director_reference:edit.director}
                              onChange={director=>setEdit(current=>current?{...current,director}:null)}/>},
                          {id:"paper",label:"设计稿",selected:!!edit.paper,content:<DesignPaperPicker projectId={run.project_id}
                            selected={edit.paper} onChange={paper=>setEdit({...edit,paper})}/>},
                        ]})} />
                      <p className="review-muted">
                        保存会生成新版本并回到待处理，旧回应继续保留。
                      </p>
                      <div className="review-action-row">
                        <button
                          type="submit"
                          disabled={busy || !edit.text.trim()}
                          className="review-primary"
                        >
                          保存新要求
                        </button>
                        <button type="button" className="app-quiet" onClick={() => setEdit(null)}>
                          取消修改
                        </button>
                      </div>
                    </form>
                  ) : null}
                  <form
                    className="review-reply"
                    onSubmit={(event) => {
                      event.preventDefault();
                      comment.mutate(selected);
                    }}
                  >
                    <label>
                      继续跟进
                      <textarea
                        aria-label={`跟进批注${selected.id}`}
                        rows={2}
                        value={replyDrafts[selected.id] ?? ""}
                        onChange={(event) =>
                          setReplyDrafts((value) => ({
                            ...value,
                            [selected.id]: event.target.value,
                          }))
                        }
                        placeholder="补充说明，或记录复查结果"
                      />
                    </label>
                    <button
                      type="submit"
                      className="review-primary"
                      disabled={
                        busy || !(replyDrafts[selected.id] ?? "").trim()
                      }
                    >
                      发送跟进
                    </button>
                  </form>
                </>
              ) : (
                <p className="review-muted">执行单已结束，要求和讨论只读。{run.status === "done" && selected.status === "addressed" ? "仍可确认当前版本的处理结果。" : ""}</p>
              )}
            </div>
          ) : !draftVisible ? (
            <div className="review-inspector-empty">
              <span>
                选择一条批注查看回应，
                <br />
                或在画面上开始新批注。
              </span>
            </div>
          ) : null}
          {error ? (
            <p className="review-error" role="alert">
              {error}
            </p>
          ) : null}
          {originQuery.error ? <p className="review-error" role="alert">原片对照无法打开。{originQuery.error.message}</p> : null}
          <p className="review-notice" role="status">
            {notice}
          </p>
        </aside> : null}
      </div>
      {interaction && selectedBatch ? <dialog className="studio-tool-dialog" ref={interactionDialog} aria-labelledby={`ceramic-title-${run.id}`} onClose={()=>setInteractionOpen(false)}>
        <header><h2 id={`ceramic-title-${run.id}`}>陶瓷反馈迁移实验</h2><form method="dialog"><button type="submit" autoFocus>返回审片 ×</button></form></header>
        <div className="studio-tool-content">
          {interactionOpen ? <Suspense fallback={<p role="status">正在打开交互审阅…</p>}>
            <CeramicReview key={interaction.ref} refPath={interaction.ref} label={interaction.label} runId={run.id} projectId={run.project_id} batchId={selectedBatch.id} writable={canWrite}
              priorFeedback={annotations.some(note=>note.batch_id===selectedBatch.id && note.output_label===interaction.label && note.address.startsWith("陶瓷盲看 · "))}/>
          </Suspense> : null}
        </div>
      </dialog> : null}
      {effectRecipe&&selectedBatch?<dialog className="studio-tool-dialog" ref={effectDialog}
        aria-labelledby={`effects-title-${run.id}`} onClose={()=>setEffectOpen(false)}>
        <header><h2 id={`effects-title-${run.id}`}>特效调参</h2>
          <form method="dialog"><button type="submit" autoFocus>返回审片 ×</button></form>
        </header>
        <div className="studio-tool-content">{effectOpen&&visible?<Suspense fallback={<p role="status">正在加载特效工具…</p>}>
          <EffectTuning key={effectRecipe.ref} refPath={effectRecipe.ref} initialFrame={frame-(asset?.start??0)}
            projectId={run.project_id} runId={run.id} batchId={selectedBatch.id}/>
        </Suspense>:null}</div>
      </dialog>:null}
      {(!libraryVisible || interaction || effectRecipe) ? <footer className="review-tool-shelf" aria-label="审片快捷工具">
        {interaction ? <button className="review-context-tool" type="button" aria-haspopup="dialog" onClick={() => { setPlaying(false); setInteractionOpen(true); }}>打开交互审阅</button> : null}
        {effectRecipe ? <button className="review-context-tool" type="button" aria-haspopup="dialog" onClick={() => { setPlaying(false); setEffectOpen(true); }}>特效调参</button> : null}
        {!libraryVisible ? moreTools : null}
      </footer> : null}
      {visible && asset?.type === "video" ? <section id={`review-references-${run.id}`} className="review-references" aria-label="参考对照" hidden={!referencesOpen}>
        {referencesOpen ? <>
          <MotionCompare key={`motion-${run.id}`} projectId={run.project_id} runId={run.id} asset={asset}
            fps={timeline.fps} endFrame={Math.min(sketchVideo ? renderedThrough : asset.end, mediaEnd ?? asset.end)} seek={seek}/>
          <MusicTimingReview key={`music-${run.id}`} runId={run.id} projectId={run.project_id}
            fps={timeline.fps} start={asset.start} end={Math.min(sketchVideo ? renderedThrough : asset.end, mediaEnd ?? asset.end)}
            seek={seek} playing={playing} pause={()=>setPlaying(false)}/>
          {audioSync?.asset_ref===asset.ref&&audioSync.fps===timeline.fps&&
            audioSync.media_start_frame===asset.start&&asset.start+audioSync.media_frames<=asset.end?
              <AudioSyncPanel key={asset.key} report={audioSync} runId={run.id} playing={playing} seek={seek}/>:null}
        </> : null}
      </section> : null}
    </div>
  );
}
