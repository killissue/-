import {BoardRoom} from "./sketch/BoardRoom";
import {propagate} from "../../shared/sketch-boards";
import {QuickPanel} from "./sketch/QuickPanel";
import {snapMotion,type Guide} from "../../shared/sketch-snap";
import type {PaperBranch} from "../../shared/design-space";
import {DesignLoop} from "./sketch/DesignLoop";
import {translateLayers} from "../../shared/sketch-batch";
import {defaultRoughStyle} from "../../shared/rough-paths.mjs";
import {Consistency} from "./Consistency";
import { retainedLayerRelations } from "../../shared/sketch-layer-relations";
import { lazy, Suspense, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { defaultSketchLight,sketchFontSchema, defaultSketchPrimitive, defaultSketchSurface, maxSketchFrames, sketchExtensionSeconds, sketchDocumentSchema, sketchHeights, sketchKindSchema, type SketchTimelineOpen, type SketchDocument, type SketchLive,type SketchLight, type SketchKeyframe, type SketchPrimitive, type SketchShape, type SketchSurface, type SketchRough } from "../../shared/design-sketch";
import { sketchEditSpace, sketchRenderFrames, sketchSectionAt } from "../../shared/sketch-playback";
import {lockedSketchCastChanges} from "../../shared/sketch-light";
import {pruneBindings} from "../../shared/sketch-scripts";
import { sketchBaseFrameAt } from "./gsap-sketch";
import { placeSketchShapes, sketchBox, sketchCollectionDrag, sketchIdsInBox, sketchShapeDrag, type SketchPoint } from "../../shared/sketch-selection";
import {linearMotion,motionIntervals} from "../../shared/sketch-motion";
import type {SketchMotion} from "../../shared/design-sketch";
import {FeelControls,MotionControls,MotionReplay} from "./SketchMotion";
import { SketchPicture } from "./SketchPicture";
import { PrimitiveRail, SketchAppearance, draggedPrimitive, primitiveDragType, primitiveNames } from "./SketchSurfaceInspector";
import type { ShapeCollection } from "./CollectionLibrary";
import { DesignResourcePicker } from "./DesignResourceReferences";
import { SkillPicker } from "./SkillPicker";
import { actionPaces, applyMoveAction, authoredMove } from "../../shared/sketch-actions";
import { copySketchKeyframe, parseSketchPaper, serializeSketchPaper } from "../../shared/sketch-paper";
import { CanvasTools, SketchToolIcon } from "./sketch/canvas-chrome";
import { blank, clamp, colors, flatKinds, frameId, moveShape, names, projectAspects, round, secondsLabel } from "./sketch/canvas-helpers";
import { InkLayer } from "./sketch/InkLayer";
import { api } from "./api";
import "./sketch-canvas.css";

const SketchScripts=lazy(()=>import("./SketchScripts"));
const SketchPlayback=lazy(()=>import("./SketchPlayback"));

type ActionFeel={motion:SketchMotion;seconds:number};
type History = { doc:SketchDocument; undo:SketchDocument[]; redo:SketchDocument[] };
type Drag = { pointer:number; shape:SketchShape; mode:"move"|"resize"|"rotate"; x:number; y:number; next:SketchShape };
type Props = {
  projectId:number;
  sketchId:string;
  segments:{ id:string; title:string }[];
  saved?:SketchDocument;
  seed?:SketchDocument;
  live?:SketchLive;
  liveRevision?:number;
  currentGraphRevision?:number;
  stopDrawing?:()=>Promise<void>;
  save:(doc:SketchDocument,base:SketchDocument|undefined,branch?:PaperBranch)=>Promise<{revision:number;doc:SketchDocument}>;
  queue:(revision:number)=>Promise<{run_id:number;reused:boolean}>;
  initialFrame?:number;
  timelineOpen?:SketchTimelineOpen;
  fullscreen?:boolean;
};

export default function SketchCanvas({ projectId,sketchId,segments,saved,seed,live,liveRevision,currentGraphRevision,stopDrawing,save,queue,initialFrame,timelineOpen,fullscreen }:Props) {
  const cache = `director.sketch.${projectId}.${sketchId}`;
  const [base,setBase] = useState(saved);
  const [initialBase] = useState(()=>saved??seed??blank());
  const [stopping,setStopping]=useState(false);
  const [initial] = useState(() => {
    let seeded = initialBase;
    try {
      const stored = JSON.parse(sessionStorage.getItem(cache) || "null");
      if (stored && stored.base === JSON.stringify(saved ?? null)) {
        const parsed = sketchDocumentSchema.safeParse(stored.doc);
        if (parsed.success) seeded = parsed.data;
      }
    } catch { /* 草图仍可保存到项目 */ }
    if (timelineOpen) {
      const requested = Math.ceil(timelineOpen.through * seeded.fps / timelineOpen.fps);
      if (requested > seeded.frames) seeded = sketchEditSpace(seeded, Math.min(requested, maxSketchFrames));
    }
    return seeded;
  });
  const [history,setHistory] = useState<History>({doc:initial,undo:[],redo:[]});
  const [cursor,setCursor] = useState(() => {
    if (initialFrame !== undefined) return Math.round(initialFrame * initial.fps / (timelineOpen?.fps ?? initial.fps));
    try {
      const stored = sessionStorage.getItem(cache+".position");
      if (stored !== null && Number.isFinite(Number(stored))) return Number(stored);
      const prior = initial.keyframes.find(item => item.id === sessionStorage.getItem(cache+".frame"));
      if (prior) return prior.frame;
    } catch { /* 编辑不依赖浏览器存储 */ }
    return 0;
  });
  const [selection,setSelection] = useState<string[]>([]);
  const keyframeDisclosure = useRef<HTMLDetailsElement>(null);
  const positionControls = useRef<HTMLDivElement>(null);
  const [brush,setBrush]=useState(false);
  const [penMode,setPenMode]=useState<"draw"|"erase"|"paint">("draw");
  const [smooth,setSmooth]=useState(true);
  const [inkColor,setInkColor]=useState("#ff5936");
  const [inkWidth,setInkWidth]=useState(6);
  const [productArt,setProductArt]=useState<{blueprint:string;specSheet:string}|null>(null);
  const [underlay,setUnderlay]=useState<"off"|"blueprint"|"spec-sheet">("off");
  useEffect(()=>{
    let cancelled=false;
    api.getProductSpec({project_id:projectId}).then(view=>{
      if(cancelled)return;
      if(view.artifacts) setProductArt({blueprint:view.artifacts.blueprint_svg,specSheet:view.artifacts.spec_sheet_svg});
      else setProductArt(null);
    }).catch(()=>{if(!cancelled)setProductArt(null);});
    return ()=>{cancelled=true};
  },[projectId]);
  const underlaySvg = underlay==="blueprint" ? productArt?.blueprint : underlay==="spec-sheet" ? productArt?.specSheet : undefined;
  useEffect(()=>{
    if(!brush)return;
    const exit=(e:globalThis.KeyboardEvent)=>{if(e.key==="Escape")setBrush(false)};
    window.addEventListener("keydown",exit);
    return ()=>window.removeEventListener("keydown",exit);
  },[brush]);
  const [boxMode,setBoxMode] = useState(false);
  const [layersOpen,setLayersOpen] = useState(false);
  const [snapMode,setSnapMode]=useState("smart");
  const [quick,setQuick]=useState(false);
  const [isolated,isolate]=useState<string[]>([]);
  const [proof,setProof]=useState<{base:SketchDocument;ids:string;value:SketchKeyframe}>();
  const guides=useRef<Guide[]>([]);
  const roots=useRef(new WeakMap<SketchDocument,number>());
  const [restoredParent]=useState(()=>{
    try{const entry=JSON.parse(sessionStorage.getItem(cache)||"null");return entry?.base===JSON.stringify(saved??null)&&Number.isInteger(entry.parent)?entry.parent:undefined}catch{return undefined}
  });
  if(restoredParent&&!roots.current.has(initial))roots.current.set(initial,restoredParent);
  const [zoom,setZoom] = useState(100);
  const zoomViewport = useRef<HTMLDivElement>(null);
  const pan=useRef<{id:number;x:number;y:number;left:number;top:number}|null>(null);
  const anchorPoint=useRef<{x:number;y:number;u:number;v:number}|null>(null);
  const layerId = useId();
  useEffect(()=>{
    const viewport = zoomViewport.current;
    const point=anchorPoint.current,board=viewport?.firstElementChild;
    if(point&&viewport&&board){
      anchorPoint.current=null;
      const r=board.getBoundingClientRect();
      viewport.scrollBy({left:r.x+point.u*r.width-point.x,top:r.y+point.v*r.height-point.y,behavior:"instant"});
      return;
    }
    if (viewport) viewport.scrollTo({
      left:Math.max(0,(viewport.scrollWidth-viewport.clientWidth)/2),
      top:Math.max(0,(viewport.scrollHeight-viewport.clientHeight)/2),
      behavior:"instant",
    });
  },[zoom]);
  const [marquee,setMarquee] = useState<ReturnType<typeof sketchBox>|null>(null);
  const [preview,setPreview] = useState<SketchShape|null>(null);
  const [work,setWork] = useState<"save"|"queue"|null>(null);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [motionOpen,openMotion]=useState(false);
  const [motionEnd,setMotionEnd]=useState("");
  const [motionDraft,setMotionDraft]=useState<SketchMotion>();
  useEffect(()=>{openMotion(false);setMotionEnd("");setMotionDraft(undefined)},[selection.join(","),cursor]);
  const [actionPicking,setActionPicking]=useState(false);
  const [actionDraft,setActionDraft]=useState<ActionFeel>();
  const [actionPreview,setActionPreview]=useState(false);
  const [appendAction,setAppendAction]=useState<string>();
  const appliedAt=useRef<number|undefined>(undefined);
  const [actionError,setActionError]=useState("");
  const actionControls=useRef<HTMLDivElement>(null);
  const [actionMode,setActionMode]=useState(false);
  function closeAction(){
    appliedAt.current=undefined;
    setActionMode(false);setActionPreview(false);setActionPicking(false);setActionError("");setAppendAction(undefined);
    setActionDraft(undefined);
  }
  function startPicking(){
    setActionPicking(true);setBoxMode(false);setActionError("");setActionPreview(false);
    if(window.innerWidth<720)requestAnimationFrame(()=>svg.current?.scrollIntoView({block:"center"}));
  }
  useEffect(()=>{closeAction()},[selection.join(",")]);
  useEffect(()=>{
    setActionPicking(!!appendAction&&appendAction===doc.keyframes.find(f=>f.frame===cursor)?.id);setActionDraft(undefined);
    setActionPreview(appliedAt.current===cursor);appliedAt.current=undefined;setActionError("");
  },[selection.join(","),cursor]);
  useEffect(()=>{
    if(!actionMode)return;
    const cancel=(event:globalThis.KeyboardEvent)=>{
      if(event.key!=="Escape")return;
      event.preventDefault();event.stopPropagation();closeAction();
    };
    document.addEventListener("keydown",cancel,true);
    return ()=>document.removeEventListener("keydown",cancel,true);
  },[actionMode]);
  useEffect(()=>{
    if(!actionMode||!actionPreview||!fullscreen||window.innerWidth>=720)return;
    const stage=actionControls.current?.closest(".sketch-body")?.querySelector(".sketch-stage");
    stage?.scrollIntoView({block:"start"});
  },[actionMode,actionPreview,fullscreen]);
  const [scriptsOpen,setScriptsOpen]=useState(false);
  const [playingPreview,setPlayingPreview]=useState(false);
  const [canvasFocus,setCanvasFocus]=useState(false);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [frameSettings,setFrameSettings]=useState(false);
  const [dragTime,setDragTime]=useState<{id:string;at:number}|null>(null);
  const markerDrag=useRef<{id:string;pointer:number;x:number;frame:number;min:number;max:number;scale:number}|null>(null);
  function markerAt(event:PointerEvent<HTMLButtonElement>){
    const m=markerDrag.current;
    if(!m||event.pointerId!==m.pointer)return;
    const dx=event.clientX-m.x;
    return Math.abs(dx)<3?m.frame:clamp(m.frame+Math.round(dx*m.scale),m.min,m.max);
  }
  const [copyAt,setCopyAt] = useState("");
  const [copyError,setCopyError] = useState("");
  const [keyframesOpen,setKeyframesOpen]=useState(()=>fullscreen
    ? !!timelineOpen && cursor>=sketchRenderFrames(initial)
    : !!timelineOpen||initialFrame!==undefined);
  const settingsId=useId();
  const svg = useRef<SVGSVGElement>(null);
  const gesture = useRef<Drag|null>(null);
  const boxGesture = useRef<{pointer:number;start:SketchPoint;additive:boolean}|null>(null);
  const draggedCollection = useRef<ShapeCollection|null>(null);
  const busy = useRef(false);
  const {doc}=history;
  const parent=roots.current.get(doc);
  const proofKey=selection.join(",");
  useEffect(()=>{setProof(undefined)},[doc,proofKey,cursor,quick,playingPreview,canvasFocus]);
  const referenceSegment = doc.anchor?.kind === "segment" ? doc.anchor.segment_id : null;
  const position = clamp(cursor,0,doc.frames-1);
  useEffect(()=>{setCopyAt("");setCopyError("");},[position]);
  const storedFrame = doc.keyframes.find(item => item.frame === position);
  const section = doc.sections?.find(item => item.id === storedFrame?.section_id) ?? sketchSectionAt(doc,position);
  const frame = storedFrame ?? { ...sketchBaseFrameAt(doc,position), id:"unsaved-timeline-position", frame:position, note:"" };
  const renderFrames = sketchRenderFrames(doc);
  const reserve = !!doc.sections && !section;
  const canEditFrame = !!storedFrame || doc.keyframes.length < 24;
  const canExtend = doc.frames + doc.fps * sketchExtensionSeconds <= maxSketchFrames;
  const selectedIds=frame.shapes.filter(item=>selection.includes(item.id)).map(item=>item.id);
  const shape = selectedIds.length===1 ? frame.shapes.find(item=>item.id===selectedIds[0]) : undefined;
  const selectedShape = shape && preview?.id===shape.id ? preview : shape;
  useEffect(()=>{if(!shape&&actionMode)closeAction()},[!!shape,actionMode]);
  const activeAction=shape&&(!appendAction||appendAction!==storedFrame?.id)?authoredMove(doc,shape.id,position):undefined;
  const actionStart=activeAction?.start??storedFrame;
  const actionFrom=activeAction?.from??shape;
  const actionTo=activeAction?.to;
  const feel=actionDraft??{
    motion:actionTo?.motion??{...linearMotion,curve:actionPaces.settle.curve},
    seconds:activeAction?(activeAction.end.frame-activeAction.start.frame)/doc.fps:2,
  };
  const center=(s:SketchShape)=>({x:s.x+s.w/2,y:s.y+s.h/2});
  const route=actionMode&&!canvasFocus&&actionFrom&&actionTo?{
    from:center(actionFrom),to:center(actionTo),lift:feel.motion.path_lift??0
  }:undefined;
  const dirty = JSON.stringify(doc) !== JSON.stringify(base??initialBase);
  const stale = JSON.stringify(saved) !== JSON.stringify(base);
  const drawing=live?.status==="drawing";
  const conflict=stale||drawing;
  const liveFrame=drawing?saved?.keyframes.find(x=>x.frame===live.frame):undefined;
  const drawingAspect=drawing?saved?.aspect??doc.aspect:doc.aspect;
  useEffect(()=>{
    if(!saved||!live||!stale||dirty||busy.current)return;
    setBase(saved);setHistory({doc:saved,undo:[],redo:[]});
    setCursor(live.frame);setPlayingPreview(false);setSelection([]);setPreview(null);
  },[saved,live,stale,dirty]);
  function members(item:SketchShape){
    return item.inkGroup?frame.shapes.filter(s=>s.inkGroup===item.inkGroup):[item];
  }
  function movingIds(item:SketchShape){
    const picked=selectedIds.includes(item.id)?frame.shapes.filter(s=>selectedIds.includes(s.id)):[item];
    const groups=new Set(picked.map(s=>s.groups?.[0]).filter(Boolean));
    const expanded=groups.size?frame.shapes.filter(s=>picked.includes(s)||s.groups&&groups.has(s.groups[0])):picked;
    return [...new Set(expanded.flatMap(s=>members(s).map(m=>m.id)))];
  }
  function translateGroup(original:SketchShape,next:SketchShape){
    return translateLayers(frame.shapes,movingIds(original),next.x-original.x,next.y-original.y);
  }
  const previewed = quick&&!canvasFocus&&proof?.base===doc&&proof.ids===proofKey&&proof.value.frame===position?proof.value:preview ? {...frame,shapes:gesture.current?.mode==="move"?
    translateGroup(gesture.current.shape,preview):frame.shapes.map(item=>item.id===preview.id ? preview : item)} : frame;
  const pictured=isolated.length&&previewed.shapes.some(s=>isolated.includes(s.id))?{...previewed,shapes:previewed.shapes.filter(s=>isolated.includes(s.id))}:previewed;
  function groupInk(join:boolean){
    const inkGroup=join?frameId():undefined;
    const ids=new Set(frame.shapes.filter(s=>selectedIds.includes(s.id)).flatMap(s=>members(s).map(v=>v.id)));
    if(changeFrame({shapes:frame.shapes.map(s=>ids.has(s.id)?{...s,inkGroup}:s)})){
      setSelection([...ids]);setBoxMode(false);
    }
  }
  function applyInkTool(e:PointerEvent<SVGRectElement>){
    const nodes=svg.current?.querySelectorAll<SVGGeometryElement>("[data-shape] polyline,[data-shape] circle");
    if(!nodes)return;
    for(const node of Array.from(nodes).reverse()){
      const id=node.closest("[data-shape]")?.getAttribute("data-shape");
      const item=frame.shapes.find(s=>s.id===id);
      const m=node.getScreenCTM();
      if(!item?.ink||!m)continue;
      const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());
      if(penMode==="erase"){
        if(!node.isPointInStroke(pt)&&!((item.ink.paint||item.ink.points.length===1)&&node.isPointInFill(pt)))continue;
        if(item.locks.position||item.locks.color||item.locks.order){setMessage("笔画已锁定");return}
        changeFrame({shapes:frame.shapes.filter(s=>s.id!==id)});
      }else{
        if(item.ink.points.length<3||!node.isPointInFill(pt))continue;
        if(item.locks.color){setMessage("颜色已锁定");return}
        changeFrame({shapes:frame.shapes.map(s=>s.id===id&&s.ink?{...s,ink:{...s.ink,paint:s.ink.paint===inkColor?undefined:inkColor}}:s)});
      }
      return;
    }
    setMessage(penMode==="erase"?"请点在笔画上":"请点在单笔围出的区域内");
  }

  useEffect(()=>{
    if (conflict) return;
    try { sessionStorage.setItem(cache,JSON.stringify({base:JSON.stringify(base ?? null),doc,parent})); }
    catch { /* 当前编辑仍保留在画布 */ }
  },[cache,doc,base,conflict]);
  useEffect(()=>{
    try { sessionStorage.setItem(cache+".position",String(position)); } catch { /* 编辑不依赖浏览器存储 */ }
  },[cache,position]);

  function commit(next:SketchDocument,origin=parent) {
    if (busy.current || conflict) return;
    const clean=propagate(pruneBindings(next),next.workspace===doc.workspace?doc:undefined);
    if(origin)roots.current.set(clean,origin);
    setHistory(previous=>({doc:clean,undo:[...previous.undo.slice(-39),previous.doc],redo:[]}));
    setMessage("");
  }
  function changeLight(light:SketchLight|undefined){
    const locked=lockedSketchCastChanges(doc,light);
    if(locked.length){setError("统一光源会改变已锁定元素的投影："+locked.slice(0,4).join("、")+"；请先解锁这些元素。");return;}
    const next={...doc};if(light)next.light=light;else delete next.light;commit(next);setError("");
  }
  function buildAction(target:SketchPoint,settings:ActionFeel) {
    if(!actionStart||!actionFrom)throw Error("请先选中运动元素。");
    return applyMoveAction(doc,actionStart.id,actionFrom.id,{
      target,seconds:settings.seconds,feel:settings.motion,
    },activeAction?.end.id??frameId());
  }
  function applyAction(target:SketchPoint,settings:ActionFeel) {
    if(!actionStart||busy.current||conflict)return;
    try {
      const next=buildAction(target,settings);
      if(JSON.stringify(doc)!==JSON.stringify(next))commit(next);
      setAppendAction(undefined);
      if(position!==actionStart.frame){appliedAt.current=actionStart.frame;setCursor(actionStart.frame);}
      setActionDraft(undefined);setActionPicking(false);setActionError("");setActionPreview(true);
    } catch(cause){
      if(!actionPicking)setActionDraft(undefined);
      setActionError(cause instanceof Error?cause.message:String(cause));
    }
  }
  // During a gesture only the replay changes. Releasing commits a single undo step.
  function changeFeel(next:ActionFeel,final:boolean){
    if(!activeAction||actionPicking){setActionDraft(next);return;}
    setActionPreview(true);
    if(final)applyAction(center(activeAction.to),next);
    else setActionDraft(next);
  }
  let replayDoc=doc;
  if(actionDraft&&actionPreview&&activeAction){
    try { replayDoc=buildAction(center(activeAction.to),actionDraft); }
    catch { /* Show the last legal pose until release reports the conflict. */ }
  }
  const replayAction=replayDoc===doc?activeAction:authoredMove(replayDoc,activeAction!.to.id,activeAction!.start.frame);
  function pickActionPoint(event:PointerEvent<HTMLDivElement>) {
    if(!actionPicking||!event.isPrimary||event.button!==0||!(event.target instanceof SVGElement)||
      !svg.current?.contains(event.target))return;
    const at=point(event);
    event.preventDefault();event.stopPropagation();
    if(!at||at.x<0||at.x>100||at.y<0||at.y>100)return;
    applyAction({x:round(at.x),y:round(at.y)},feel);
  }
  function changeFrame(fields:Partial<SketchKeyframe>) {
    if (busy.current || conflict) return false;
    if (!canEditFrame) { setError("每张草图最多 24 张关键帧。"); return false; }
    const at = fields.frame ?? position;
    let sections = doc.sections;
    let sectionId = section?.id;
    if (sections) {
      if (!section) {
        sectionId = frameId();
        sections = [...sections,{id:sectionId,start:at,end:at+1}].sort((a,b) => a.start-b.start);
      } else if (at !== position) {
        const neighbors = doc.keyframes.filter(item => item.id !== frame.id && item.section_id === section.id);
        const start = Math.min(at,...neighbors.map(item => item.frame));
        const end = Math.max(start+1, at, ...neighbors.map(item => item.frame), position === section.end ? 0 : section.end);
        const candidate = sections.map(item => item.id === section.id ? {...item,start,end} : item).sort((a,b)=>a.start-b.start);
        if (candidate.some((item,i) => i>0 && item.start < candidate[i-1]!.end)) { setError("关键帧不能跨进另一个片段。"); return false; }
        sections = candidate;
      }
    }
    const edited = {...frame, ...fields, id:storedFrame?.id ?? frameId(), ...(sectionId ? {section_id:sectionId} : {})};
    if(edited.layer_relations)edited.layer_relations=retainedLayerRelations(edited.shapes,edited.layer_relations);
    const next = {...doc, ...(sections ? {sections} : {}), keyframes:[...doc.keyframes.filter(item => item.id !== storedFrame?.id), edited].sort((a,b)=>a.frame-b.frame)};
    if (!sketchDocumentSchema.safeParse(pruneBindings(next)).success) { setError("该帧不能保存，请检查元素数量、位置和绑定。"); return false; }
    setError("");
    commit(next);
    if (at !== position) setCursor(at);
    return true;
  }
  const changeShape = (updated:SketchShape) => changeFrame({shapes:frame.shapes.map(item=>item.id===updated.id ? updated : item)});
  const patchShape = (fields:Partial<SketchShape>) => { if(shape) changeShape({...shape,...fields}); };
  // A material belongs to the element, not its motion endpoint. Applying it
  // together preserves authored motion and doesn't create an intermediate frame.
  function changeRough(value:SketchRough|null){
    if(!shape||shape.locks.color||busy.current||conflict||!canEditFrame||shape.ink||!["rect","ellipse","line","arrow"].includes(shape.kind))return;
    const keyframes=doc.keyframes.map(k=>k.section_id!==section?.id?k:{...k,shapes:k.shapes.map(item=>item.id===shape.id&&item.kind===shape.kind&&!item.locks.color&&!item.ink?{...item,rough:value}:item)});
    commit({...doc,keyframes});
  }
  function changeSurface(update:Partial<SketchSurface>,final:boolean) {
    if(!shape||shape.rough||shape.locks.color||busy.current||conflict){setPreview(null);return;}
    if(!final){setPreview({...shape,surface:{...(shape.surface??defaultSketchSurface),...update}});return;}
    setPreview(null);
    let changed=false;
    const keyframes=doc.keyframes.map(keyframe=>{
      if(keyframe.section_id!==section?.id ||
        !keyframe.shapes.some(item=>item.id===shape.id&&item.kind===shape.kind&&!item.locks.color))return keyframe;
      const shapes=keyframe.shapes.map(item=>{
        if(item.id!==shape.id||item.kind!==shape.kind||item.locks.color)return item;
        const surface=item.surface??defaultSketchSurface;
        const next={...surface,...update};
        if(Object.keys(update).every(key=>surface[key as keyof SketchSurface]===next[key as keyof SketchSurface]))return item;
        changed=true;
        return {...item,surface:next};
      });
      return {...keyframe,shapes};
    });
    if(changed)commit({...doc,keyframes});
  }
  function changePrimitive(update:Partial<SketchPrimitive>,final:boolean) {
    if(!shape?.primitive||shape.locks.position||busy.current||conflict||!canEditFrame){setPreview(null);return;}
    const primitive={...shape.primitive,...update};
    if(!final){setPreview({...shape,primitive});return;}
    setPreview(null);
    if(Object.keys(update).some(key=>shape.primitive![key as keyof SketchPrimitive]!==primitive[key as keyof SketchPrimitive]))patchShape({primitive});
  }
  function historyStep(direction:"undo"|"redo") {
    if (busy.current) return;
    setHistory(previous=>{
      const changes=previous[direction];
      if (!changes.length) return previous;
      return direction==="undo" ? {doc:changes.at(-1)!,undo:changes.slice(0,-1),redo:[...previous.redo,previous.doc]}
        : {doc:changes.at(-1)!,undo:[...previous.undo,previous.doc],redo:changes.slice(0,-1)};
    });
    setMessage("");
  }
  function chooseFrame(at:number) { setAppendAction(undefined);gesture.current=null;boxGesture.current=null;setCursor(at);isolate([]);setSelection([]);setMarquee(null);setPreview(null);setPlayingPreview(false); }
  function insertShapes(shapes:SketchShape[],at?:SketchPoint) {
    if (!canEditFrame || playingPreview || busy.current || conflict || frame.shapes.length+shapes.length>256) return false;
    const copies=(at?placeSketchShapes(shapes,at):shapes).map(item=>({...item,id:frameId()}));
    if (!changeFrame({shapes:[...frame.shapes,...copies]})) return false;
    setSelection(copies.map(item=>item.id));
    return true;
  }
  function insertCollection(item:ShapeCollection,at?:SketchPoint) {
    if(insertShapes(item.design.shapes,at)) setMessage(`已插入 ${item.title} · ${item.design.shapes.length} 个元素`);
  }
  function add(kind:SketchShape["kind"],at?:SketchPoint,primitiveKind=defaultSketchPrimitive.kind) {
    setBrush(false);
    const id=frameId(), figure=kind==="figure";
    const offset=Math.min(frame.shapes.length,8)*3;
    const primitive=kind==="primitive3d" ? {...defaultSketchPrimitive,kind:primitiveKind} : undefined;
    const size = primitive ? {w:22,h:round(22000/sketchHeights[doc.aspect])} : kind==="text" || kind==="arrow" || kind==="line" ? {w:28,h:10} : {w:figure?24:19,h:figure?52:28};
    return insertShapes([{id,kind,name:kind==="primitive3d"?primitiveNames[primitiveKind]:names[kind],x:12+offset,y:12+offset,...size,rotation:0,
      fill:colors[frame.shapes.length%colors.length]!,stroke:"#101C2B",border:kind==="rect"||kind==="ellipse",
      shadow:kind!=="line",opacity:100,text:kind==="text"?"说明":"","note":"",
      locks:{position:false,color:false,order:false},...(figure?{pose:"front" as const}:{}),
      ...(primitive?{primitive,surface:{...defaultSketchSurface,material:"matte" as const}}:{})}],at);
  }
  function point(event:{clientX:number;clientY:number}) {
    const screen = svg.current?.getScreenCTM();
    if (!screen) return null;
    const point = new DOMPoint(event.clientX,event.clientY).matrixTransform(screen.inverse());
    return {x:point.x/10,y:point.y*100/sketchHeights[doc.aspect]};
  }
  const boundedPoint = (at:SketchPoint) => ({x:clamp(at.x,0,100),y:clamp(at.y,0,100)});
  function drop(event:DragEvent) {
    const kind=sketchKindSchema.safeParse(event.dataTransfer.getData(sketchShapeDrag));
    const item=draggedCollection.current;
    const collected=item && event.dataTransfer.getData(sketchCollectionDrag)===item.id;
    if(!kind.success&&!collected)return;
    event.preventDefault();
    const at=point(event);
    if(!at||at.x<0||at.y<0||at.x>100||at.y>100)return;
    if(kind.success)add(kind.data,at,draggedPrimitive(event.dataTransfer.getData(primitiveDragType)));
    else if(collected)insertCollection(item,at);
    draggedCollection.current=null;
  }
  function startBox(event:PointerEvent) {
    if(!event.isPrimary||event.button!==0||busy.current)return;
    const at=point(event);
    if(!at)return;
    event.preventDefault();event.stopPropagation();
    boxGesture.current={pointer:event.pointerId,start:boundedPoint(at),additive:event.shiftKey};
    svg.current?.setPointerCapture(event.pointerId);
  }
  function toggleSelection(id:string) {
    setSelection(ids=>ids.includes(id)?ids.filter(item=>item!==id):[...ids,id]);
  }
  function begin(event:PointerEvent, item:SketchShape, mode:Drag["mode"]) {
    if (!event.isPrimary || event.button!==0 || busy.current) return;
    setAppendAction(undefined);
    if (boxMode && mode==="move") { startBox(event);return; }
    if (mode==="move" && event.shiftKey) { event.preventDefault();event.stopPropagation();toggleSelection(item.id);return; }
    const at=point(event);
    if (!at) return;
    if(proof){event.preventDefault();event.stopPropagation();setMessage("请先应用或取消属性预览");return;}
    event.preventDefault();event.stopPropagation();
    if (event.currentTarget instanceof SVGElement && event.currentTarget.tagName==="g") event.currentTarget.focus();
    setSelection(mode==="move"?movingIds(item):[item.id]);
    gesture.current={pointer:event.pointerId,shape:item,mode,x:at.x,y:at.y,next:item};
    svg.current?.setPointerCapture(event.pointerId);
  }
  function move(event:PointerEvent) {
    const drag=gesture.current;
    const at=point(event);
    const box=boxGesture.current;
    if (box?.pointer===event.pointerId&&at) { setMarquee(sketchBox(box.start,boundedPoint(at)));return; }
    if (!drag || drag.pointer!==event.pointerId || !at) return;
    const {shape,x,y,mode}=drag;
    const dx=at.x-x,dy=at.y-y;
    const yScale=sketchHeights[doc.aspect]/1000;
    if (mode==="move") {
      const rect=svg.current?.getBoundingClientRect();
      const aligned=snapMode==="smart"&&!event.altKey&&rect?snapMotion(frame.shapes,movingIds(shape),dx,dy,rect.width,rect.height):null;
      guides.current=aligned?.guides??[];
      const grid=(n:number)=>snapMode==="grid"&&!event.altKey?Math.round(n):n;
      drag.next=moveShape(shape,grid(shape.x+(aligned?.dx??dx)),grid(shape.y+(aligned?.dy??dy)));
    }
    else if (mode==="rotate") {
      const midX=shape.x+shape.w/2, midY=shape.y+shape.h/2;
      const angle=(u:number,v:number)=>Math.atan2((v-midY)*yScale,u-midX);
      if (Math.hypot(at.x-midX,(at.y-midY)*yScale)<1) return;
      const raw=shape.rotation+(angle(at.x,at.y)-angle(x,y))*180/Math.PI;
      const degrees=event.shiftKey ? Math.round(raw/15)*15 : raw;
      drag.next={...shape,rotation:round(((degrees+180)%360+360)%360-180)};
    } else if (shape.rotation) {
      const angle=shape.rotation*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
      const cx=shape.x+shape.w/2, cy=shape.y+shape.h/2;
      const w=round(clamp(shape.w+2*(c*dx+s*dy*yScale),2,2*Math.min(cx,100-cx)));
      const h=round(clamp(shape.h+2*(-s*dx/yScale+c*dy),2,2*Math.min(cy,100-cy)));
      drag.next={...shape,x:round(cx-w/2),y:round(cy-h/2),w,h};
    } else drag.next={...shape,w:round(clamp(shape.w+dx,2,100-shape.x)),h:round(clamp(shape.h+dy,2,100-shape.y))};
    setPreview(drag.next);
  }
  function finish(event:PointerEvent,cancelled:boolean) {
    const box=boxGesture.current;
    if (box?.pointer===event.pointerId) {
      boxGesture.current=null;setMarquee(null);
      const at=cancelled?null:point(event);
      if(at) {
        const area=sketchBox(box.start,boundedPoint(at));
        const ids=area.w>=0.5 && area.h>=0.5 ? sketchIdsInBox(frame.shapes,area,doc.aspect) : [];
        setSelection(previous=>box.additive?[...new Set([...previous,...ids])]:ids);
      }
      return;
    }
    const drag=gesture.current;
    if (!drag || drag.pointer!==event.pointerId) return;
    gesture.current=null;guides.current=[];setPreview(null);
    if (!cancelled && (drag.next.x!==drag.shape.x || drag.next.y!==drag.shape.y ||
      drag.next.w!==drag.shape.w || drag.next.h!==drag.shape.h || drag.next.rotation!==drag.shape.rotation)) {
      if(drag.mode==="move")changeFrame({shapes:translateGroup(drag.shape,drag.next)});
      else changeShape(drag.next);
      setMessage(`${drag.shape.name}已${{move:"移动",resize:"缩放",rotate:"旋转"}[drag.mode]}`);
    }
  }
  function keyShape(event:KeyboardEvent,item:SketchShape) {
    const delta:Record<string,[number,number]>={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
    const direction=delta[event.key];
    if (direction) {
      event.preventDefault();
      const ids=movingIds(item);
      setSelection(ids);
      if(proof){setMessage("请先应用或取消属性预览");return;}
      const speed=event.altKey ? 0.1 : event.shiftKey ? 5 : 1;
      const shapes=translateLayers(frame.shapes,ids,speed*direction[0],speed*direction[1]);
      if(shapes!==frame.shapes&&changeFrame({shapes}))setMessage(item.name+"已移动");
    } else if (event.key==="Enter" || event.key===" ") { event.preventDefault();if(event.shiftKey)toggleSelection(item.id);else setSelection([item.id]); }
  }
  function shiftLayer(direction:number) {
    if (!shape) return;
    const ordered=[...frame.shapes];
    const from=ordered.findIndex(item=>item.id===shape.id),to=from+direction;
    if (to<0 || to>=ordered.length) return;
    [ordered[from],ordered[to]]=[ordered[to]!,ordered[from]!];
    changeFrame({shapes:ordered});
  }
  const occupied=new Set(doc.keyframes.map(item=>item.frame));
  const nextSection = doc.sections?.find(item => item.start>position);
  const maxNext = Math.min(doc.frames-1, (nextSection?.start ?? doc.frames)-1);
  let nextFrame = Math.min(maxNext, position+doc.fps);
  while(nextFrame<=maxNext && occupied.has(nextFrame)) nextFrame++;
  if(nextFrame>maxNext) {
    nextFrame=position+1;
    while(nextFrame<=maxNext && occupied.has(nextFrame)) nextFrame++;
  }
  const previousSection = doc.sections?.filter(item=>item.end<=position).at(-1);
  function extendEdit() {
    if (canExtend) commit(sketchEditSpace(doc,doc.frames+doc.fps*sketchExtensionSeconds));
  }
  const adjusting=motionOpen&&!!shape&&!canvasFocus&&!playingPreview&&!drawing;
  const intervals=adjusting?motionIntervals(doc).filter(i=>i.to.id===shape.id&&i.end.section_id===frame.section_id):[];
  const interval=intervals.find(i=>i.end.id===motionEnd)??intervals.find(i=>i.start.frame<=position&&i.end.frame>=position)??intervals[0];
  const previewMotion=motionDraft??interval?.to.motion??linearMotion;
  function withMotion(motion:SketchMotion|undefined):SketchDocument{
    if(!interval)return doc;
    return {...doc,keyframes:doc.keyframes.map(f=>f.id!==interval.end.id?f:{...f,shapes:f.shapes.map(s=>{
      if(s.id!==interval.to.id)return s;
      const next={...s};if(motion)next.motion=motion;else delete next.motion;
      return next;
    })})};
  }
  const canCreate=!!storedFrame&&!reserve&&doc.keyframes.length<24&&nextFrame>position&&nextFrame<=maxNext&&
    !doc.keyframes.some(item=>item.frame>position&&item.section_id===frame.section_id);
  function createMotion(fall:boolean){
    if(!shape||!canCreate)return;
    const id=frameId();
    const shapes=frame.shapes.map(item=>{
      const next={...item};delete next.motion;
      if(item.id===shape.id){
        if(fall){
          if(item.y+item.h>=99.9){setError("请先把元素向上移动，留出下落空间。");return next}
          next.y=100-item.h;
        }else{
          if(item.w>=99.9){setError("请先缩小元素，留出移动空间。");return next}
          next.x=item.x<(100-item.w)/2?100-item.w:0;
        }
        next.motion={...linearMotion,kind:fall?"fall":"tween"};
      }
      return next;
    });
    if(!shapes.some(s=>s.motion))return;
    const sections=doc.sections?.map(s=>s.id===section?.id?{...s,end:Math.max(s.end,Math.min(nextFrame+1,nextSection?.start??doc.frames))}:s);
    commit({...doc,...(sections?{sections}:{}),keyframes:[...doc.keyframes,{...frame,id,shapes,frame:nextFrame}].sort((a,b)=>a.frame-b.frame)});
    setMotionEnd(id);setMotionDraft(undefined);setError("");
  }
  function duplicate(at: number) {
    if (busy.current || conflict || reserve) return;
    try {
      commit(copySketchKeyframe(doc,frame,at,frameId()));
      setError("");setCopyError("");setCopyAt("");
      chooseFrame(at);
      setMessage(`已复制到 ${secondsLabel(at,doc.fps)}（第 ${at} 帧）`);
    } catch (cause) {
      setCopyError(cause instanceof Error?cause.message:String(cause));
    }
  }
  function downloadPaper() {
    try {
      const content=serializeSketchPaper(doc);
      if(serializeSketchPaper(parseSketchPaper(content))!==content)throw Error("导出核对失败");
      const url=URL.createObjectURL(new Blob([content],{type:"application/json;charset=utf-8"}));
      const link=document.createElement("a");
      link.href=url;link.download=`${doc.title.replace(/[\\/:*?"<>|]/g,"_")}.forma-sketch.json`;
      link.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
      setMessage("已导出设计数据 · 回读一致，可继续编辑");
    } catch {
      setError("设计数据未能导出，请检查稿纸内容。");
    }
  }
  function extendPreviousSection() {
    if (!previousSection || !doc.sections || doc.keyframes.length>=24 || occupied.has(position)) return;
    const prior = doc.keyframes.filter(item=>item.section_id===previousSection.id).at(-1);
    if (!prior) return;
    commit({...doc,sections:doc.sections.map(item=>item.id===previousSection.id ? {...item,end:position+1} : item),
      keyframes:[...doc.keyframes,{...prior,id:frameId(),frame:position}].sort((a,b)=>a.frame-b.frame)});
  }
  function removeFrame() {
    if(!storedFrame || !storedFrame.frame) return;
    const keyframes=doc.keyframes.filter(item=>item.id!==storedFrame.id);
    const siblings=keyframes.filter(item=>item.section_id===section?.id);
    const sections=doc.sections?.flatMap(item=>item.id!==section?.id ? [item] : siblings.length ? [{
      ...item,start:siblings[0]!.frame,end:position===item.end ? Math.max(siblings[0]!.frame+1,siblings.at(-1)!.frame) : item.end,
    }] : []);
    commit({...doc,...(sections ? {sections} : {}),keyframes});
    chooseFrame(position);
  }
  async function saveBranch(branch:PaperBranch){
    if(busy.current||conflict)throw Error("画布忙或版本冲突");
    busy.current=true;setWork("save");
    try{
      const result=await save(doc,base,branch);
      setBase(result.doc);setHistory(old=>({...old,doc:result.doc}));
      return result.revision;
    }finally{busy.current=false;setWork(null)}
  }
  async function persist(submit:boolean) {
    if(busy.current) return;
    busy.current=true;
    setWork(submit?"queue":"save");setError("");setMessage("");
    try {
      const result=await save(doc,base,parent?{parent,name:"分支修订",brief:"",idea:"",feedback:"",at:position}:undefined);
      setBase(result.doc);
      setHistory(previous=>({...previous,doc:result.doc}));
      if (submit) {
        const request=await queue(result.revision);
        setMessage(request.reused ? "此版本已有草图预演任务" : "草图预演任务已提交，等待 Codex 领取。");
      } else setMessage("草图已保存");
    } catch(cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally {busy.current=false;setWork(null);}
  }
  const timeInput = (value:number,write:(frames:number)=>void) => <input key={`${frame.id}-${value}`} type="number" step="0.01"
    defaultValue={Number((value/doc.fps).toFixed(2))} onBlur={event=>{
      const input=event.currentTarget;
      const frameNumber=Math.round(input.valueAsNumber*doc.fps);
      if (Number.isFinite(frameNumber)) write(frameNumber);
      input.value=String(Number((value/doc.fps).toFixed(2)));
    }} onKeyDown={event=>{if(event.key==="Enter")event.currentTarget.blur();}} />;
  function reset() {
    const current=saved ?? blank();
    setBase(saved);setHistory({doc:current,undo:[],redo:[]});chooseFrame(current.keyframes[0]!.frame);setError("");
  }
  const alignSelection = (axis: "x" | "y") => {
    const picked = frame.shapes.filter(item => selectedIds.includes(item.id));
    if (picked.length < 2 || playingPreview || work || conflict || !canEditFrame) return;
    if(picked.some(s=>s.locks.position||s.inkGroup)){setError("请先解除位置锁或分组");return;}
    const edge = Math.min(...picked.map(item => item[axis]));
    if (picked.every(item => item[axis] === edge)) return;
    if (changeFrame({ shapes: frame.shapes.map(item => selectedIds.includes(item.id) ? { ...item, [axis]: edge } : item) })) {
      setMessage(axis === "x" ? "所选元素已左对齐" : "所选元素已顶对齐");
    }
  };
  function openDisclosure(target: HTMLDetailsElement | null) {
    if (!target) return;
    target.open = true;
    target.querySelector("summary")?.focus();
    target.scrollIntoView({ block: "nearest" });
  }
  const editing=!adjusting&&!playingPreview;
  function editEndpoint(target?:SketchKeyframe) {
    openMotion(false);setMotionDraft(undefined);
    if(target&&shape){setCursor(target.frame);setSelection([shape.id]);}
  }
  async function halt() {
    if(!stopDrawing||stopping)return;
    try{setStopping(true);setError("");await stopDrawing();}
    catch(error){setError(error instanceof Error?error.message:String(error));}
    finally{setStopping(false);}
  }
  const brushButton=<button type="button" className="app-button sketch-icon-button" title="画笔 · Esc 退出" aria-label="画笔" aria-pressed={brush}
    disabled={!brush&&(!canEditFrame||!!work||conflict)}
    onClick={()=>{closeAction();setPenMode("draw");setSelection([]);setBoxMode(false);setBrush(!brush)}}>
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M9 13 19 3q3-2 2 2L12 16zM9 13c-6 0-3 6-7 7 6 2 11 0 10-4Z"/></svg></button>;
  const painting=brush&&editing&&!drawing&&!actionPicking&&!actionPreview;
  const previewAction = !adjusting?<button type="button" className="app-button sketch-preview-action" aria-pressed={playingPreview}
          disabled={!playingPreview&&!doc.keyframes.some(item=>item.shapes.length)}
          onClick={()=>{setSettingsOpen(false);closeAction();setPlayingPreview(open=>!open);}}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path fill="currentColor" d={playingPreview?"M2 2h10v10H2Z":"M3 1 13 7 3 13Z"}/></svg>
          {playingPreview?"结束预览":"预览动画"}</button>:null;
  const renderArtwork = (children:ReactNode) => fullscreen ?
    <div className="sketch-artboard-viewport" ref={zoomViewport}
      onPointerDownCapture={e=>{
        if(e.button!==1)return;
        e.preventDefault();e.stopPropagation();
        const v=e.currentTarget;v.setPointerCapture(e.pointerId);v.style.cursor="grabbing";
        pan.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:v.scrollLeft,top:v.scrollTop};
      }} onPointerMoveCapture={e=>{
        const start=pan.current;if(start?.id!==e.pointerId)return;
        e.currentTarget.scrollTo(start.left+start.x-e.clientX,start.top+start.y-e.clientY);
      }} onLostPointerCapture={e=>{if(pan.current?.id===e.pointerId){pan.current=null;e.currentTarget.style.cursor=""}}} key={playingPreview ? "preview" : adjusting ? "motion" : "edit"}>
      <div className="sketch-artboard" style={{"--sketch-zoom":zoom/100,"--sketch-ratio":1000/sketchHeights[drawingAspect]} as CSSProperties}>{children}</div>
    </div> : children;
  const artwork = playingPreview && !drawing ? <SketchPlayback key={doc.aspect} doc={doc} startFrame={frame.frame} /> : null;
  useEffect(()=>{
    const viewport=zoomViewport.current;
    if(!viewport)return;
    function wheel(e:WheelEvent){
      if(!(e.ctrlKey||e.metaKey)||!viewport?.firstElementChild)return;
      e.preventDefault();
      const r=viewport.firstElementChild.getBoundingClientRect();
      const steps=[50,75,100,125,150,200];
      const next=steps[steps.indexOf(zoom)+(e.deltaY<0?1:-1)];
      if(!next||!r.width||!r.height)return;
      anchorPoint.current={x:e.clientX,y:e.clientY,u:(e.clientX-r.left)/r.width,v:(e.clientY-r.top)/r.height};
      setZoom(next);
    }
    viewport.addEventListener("wheel",wheel,{passive:false});
    return ()=>viewport.removeEventListener("wheel",wheel);
  },[zoom,playingPreview,adjusting,fullscreen]);
  const [motionRequested,requestMotion]=useState(false);
  const manualMotion=shape&&!activeAction&&motionIntervals(doc).some(i=>i.to.id===shape.id&&
    i.end.section_id===frame.section_id&&i.start.frame<=position&&i.end.frame>=position);
  function enterAction(editExisting:boolean){
    if(!shape)return;
    setBoxMode(false);setCanvasFocus(false);setSettingsOpen(false);setLayersOpen(false);setKeyframesOpen(false);
    setActionMode(true);
    setActionPreview(editExisting);
    if(editExisting||shape.locks.position){
      requestAnimationFrame(()=>actionControls.current?.focus({preventScroll:true}));
      return;
    }
    // A new move starts after the last pose and never replaces an existing move.
    const last=doc.keyframes.filter(f=>f.section_id===frame.section_id).at(-1);
    if(last&&last.frame>=position){
      const endShape=last.shapes.find(s=>s.id===shape.id);
      if(!endShape){
        setActionError("最后一帧中没有这个元素，请在时间轴中选择最后一帧再添加。");
        return;
      }
      setAppendAction(last.id);setCursor(last.frame);
      setActionDraft(undefined);
      if(endShape.locks.position)return;
    }else if(!storedFrame&&!changeFrame({}))return;
    startPicking();
  }
  // Insertion and selection update the frame first. Start picking against that new frame.
  useEffect(()=>{
    if(!motionRequested)return;
    requestMotion(false);
    enterAction(false);
  },[motionRequested]);
  const actionEditor=actionMode&&shape&&!canvasFocus&&!adjusting?<div className="sketch-action-editor" ref={actionControls}
    tabIndex={-1} aria-label="设计动作" role="group">
    <div className="sketch-action-heading">
      <strong>{shape.name} · 运动</strong>
      <button type="button" className="app-button" onClick={closeAction}>{actionPicking?"取消":"完成"}</button>
    </div>
    {actionError&&<p role="alert">{actionError}</p>}
    {actionFrom?.locks.position?<small>位置已锁定，请在元素属性里解锁。</small>:!actionStart?
      <small>请选择一个关键帧作为起点。</small>:
      <div className="sketch-action-fields">
        {actionPicking?<p className="action-pick-tip" role="status">{feel.motion.kind==="fall"?"点一个更低的落点，立即试播":"点画布上的终点，立即试播"}</p>:
          <div className="action-options">
            <button type="button" className="app-button" onClick={startPicking}>{activeAction?"重选终点":"点选终点"}</button>
            {activeAction&&<button type="button" className="app-button" onClick={()=>setActionPreview(!actionPreview)}>
              {actionPreview?"查看路线":"预览动作"}</button>}
          </div>}
        {feel.motion.kind==="fall"&&activeAction&&!actionPicking&&activeAction.to.y<=activeAction.from.y&&
          <small>终点没有落差，请重选更低的终点。</small>}
        <FeelControls motion={feel.motion} seconds={feel.seconds} change={changeFeel}/>
      </div>}
  </div>:null;
  const showLayers = !actionMode && !canvasFocus && !drawing && !playingPreview && !adjusting && (!fullscreen || layersOpen);
  const timeline=(
    <div className="sketch-secondary" hidden={!editing||drawing||actionMode||canvasFocus}>
    <details className="sketch-keyframes" ref={keyframeDisclosure} open={keyframesOpen} onToggle={event=>setKeyframesOpen(event.currentTarget.open)}>
      <summary><span>{fullscreen?"时间轴":"关键帧"}</span><small>{secondsLabel(dragTime?.at??position,doc.fps)} · {doc.keyframes.length} 个关键帧</small></summary>
      <div className="sketch-keyframe-content">
      {!fullscreen?<div className="sketch-toolbar">
        <div className="sketch-tools">
          <button type="button" className="app-button" disabled={reserve||nextFrame<=position||nextFrame>maxNext||doc.keyframes.length>=24||!!work} onClick={()=>duplicate(nextFrame)}>{section&&nextFrame>section.end?"复制并延长片段":`快速复制到 ${secondsLabel(nextFrame,doc.fps)}`}</button>
          <button type="button" className="app-button is-danger" disabled={!storedFrame||frame.frame===0||!!work}
            onClick={removeFrame}>删除本帧</button>
        </div>
      </div>:null}
      {!reserve && position<maxNext && doc.keyframes.length<24 ? <div className="sketch-copy-time sketch-tools">
        <label>{fullscreen?"复制到":"目标时间（秒）"} <input type="number" min={0} step="any" aria-label="复制关键帧的目标时间（秒）"
          value={copyAt} placeholder={String(Number((nextFrame/doc.fps).toFixed(3)))}
          onChange={event=>{setCopyAt(event.currentTarget.value);setCopyError("");}}
          onKeyDown={event=>{if(event.key==="Enter"&&copyAt.trim()){event.preventDefault();duplicate(Math.round(Number(copyAt)*doc.fps));}}}/>{fullscreen?"秒":null}</label>
        <button type="button" className="app-button" disabled={(!copyAt.trim()&&(!fullscreen||nextFrame>maxNext))||!!work||conflict}
          onClick={()=>duplicate(copyAt.trim()?Math.round(Number(copyAt)*doc.fps):nextFrame)}>
          {fullscreen?(section&&nextFrame>section.end&&!copyAt.trim()?"复制并延长片段":"复制帧"):"复制到指定时间"}</button>
        {copyError ? <span role="alert">{copyError}</span> : !fullscreen?<small>只复制构图，不覆盖已有关键帧。</small>:null}
      </div> : null}
      {fullscreen?<div className="frame-dots" role="group" aria-label="草图关键帧">
        {doc.keyframes.map((item,i)=><button type="button" key={item.id} title={secondsLabel(item.frame,doc.fps)+(item.frame?" · 拖动改时间":" · 起始帧")}
          aria-label={"跳到 "+secondsLabel(item.frame,doc.fps)} aria-pressed={item.id===storedFrame?.id}
          style={{left:((dragTime?.id===item.id?dragTime.at:item.frame)/Math.max(1,doc.frames-1))*100+"%"}}
          onPointerDown={event=>{
            if(event.button!==0||!event.isPrimary||markerDrag.current)return;
            chooseFrame(item.frame);
            if(!item.frame||work||conflict)return;
            const width=event.currentTarget.parentElement!.getBoundingClientRect().width;
            const prev=doc.keyframes[i-1],next=doc.keyframes[i+1];
            markerDrag.current={id:item.id,pointer:event.pointerId,x:event.clientX,frame:item.frame,
              min:(prev?.frame??0)+1,max:(next?.frame??doc.frames)-1,scale:(doc.frames-1)/Math.max(width,1)};
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event=>{
            const at=markerAt(event);
            if(at!==undefined)setDragTime({id:item.id,at});
          }}
          onPointerUp={event=>{
            const at=markerAt(event);
            if(at!==undefined&&at!==item.frame&&storedFrame?.id===item.id)changeFrame({frame:at});
            markerDrag.current=null;setDragTime(null);
          }}
          onLostPointerCapture={()=>{markerDrag.current=null;setDragTime(null)}}
          onClick={event=>{if(event.detail===0)chooseFrame(item.frame)}}/>)}
      </div>:<div className="sketch-frame-strip" role="group" aria-label="草图关键帧">
        {doc.keyframes.map(item=><button type="button" key={item.id} aria-pressed={item.id===storedFrame?.id} onClick={()=>chooseFrame(item.frame)}>
          <span className="sketch-thumb"><SketchPicture frame={item} aspect={doc.aspect} light={doc.light}/></span>
          {secondsLabel(item.frame,doc.fps)}
        </button>)}
      </div>}
      <div className="sketch-edit-timeline" aria-label="草图编辑时间轴">
        <div className="sketch-tools">
          <label>{fullscreen?"定位":"编辑位置（秒）"} <input type="number" aria-label="编辑位置（秒）" min={0} max={(doc.frames-1)/doc.fps} step="any"
            key={position} defaultValue={Number((position/doc.fps).toFixed(3))} onBlur={event=>{
              const at = event.currentTarget.valueAsNumber;
              const next = Number.isFinite(at) ? clamp(Math.round(at*doc.fps),0,doc.frames-1) : position;
              event.currentTarget.value = String(+(next/doc.fps).toFixed(3));
              if (next !== position) chooseFrame(next);
            }} onKeyDown={event=>{if(event.key==="Enter") event.currentTarget.blur();}} />{fullscreen?" 秒":null}</label>
          <span>{fullscreen&&renderFrames===doc.frames?`共 ${secondsLabel(doc.frames,doc.fps)}`:`可编辑到 ${secondsLabel(doc.frames,doc.fps)} · 成片到 ${secondsLabel(renderFrames,doc.fps)}`}</span>
        </div>
        <div className="sketch-edit-ruler">
          <input type="range" aria-label="草图编辑播放头" min={0} max={doc.frames-1} value={position}
            onChange={event=>chooseFrame(event.currentTarget.valueAsNumber)}/>
          <button type="button" className="app-button" aria-label="增加 5 秒编辑空间" title="只增加编辑空间，不增加成片时长" disabled={!canExtend||!!work} onClick={extendEdit}>{fullscreen?"+5 秒":">>"}</button>
        </div>
        {reserve ? <p className="cds-muted">空白帧 · 添加元素可在这里开始新片段。
          {previousSection ? <button type="button" className="app-button" disabled={doc.keyframes.length>=24||!!work||occupied.has(position)} onClick={extendPreviousSection}>延续上一片段到这里</button> : null}
        </p> : null}
      </div>
      {fullscreen?<button type="button" className="app-button frame-toggle" aria-expanded={frameSettings}
        onClick={()=>setFrameSettings(value=>!value)}>{frameSettings?"收起设置":"帧设置"}</button>:null}
      {(!fullscreen||frameSettings)?<div className="frame-more">
      <div className="sketch-settings">
        {storedFrame && frame.frame!==0 ? <label>关键帧时间（秒）{timeInput(frame.frame,n=>{
          if(n>0 && n<doc.frames && !occupied.has(n)) changeFrame({frame:n});
        })}</label>:<span className="cds-muted">{secondsLabel(position,doc.fps)}{position===0?" · 起始帧":""}</span>}
        <label className="sketch-frame-note">本帧说明<input placeholder="这帧要表达什么？" value={frame.note} maxLength={500} onChange={e=>changeFrame({note:e.target.value})}/></label>
        {fullscreen&&storedFrame&&frame.frame!==0?<button type="button" className="app-button is-danger" disabled={!!work||conflict}
          onClick={removeFrame}>删除本帧</button>:null}
      </div>
      {fullscreen?<div className="frame-jump-list">{doc.keyframes.map(item=><button type="button" key={item.id}
        className="app-button" aria-pressed={item.id===storedFrame?.id} onClick={()=>chooseFrame(item.frame)}>{secondsLabel(item.frame,doc.fps)}</button>)}</div>:null}
      </div>:null}
      </div>
    </details>
    </div>
  );
  return <section className="sketch" onKeyDown={event=>{
    if(event.defaultPrevented||!editing||drawing||busy.current||conflict||
      (event.target as Element).closest("dialog,input,textarea,select,[contenteditable=true]"))return;
    const mod=event.ctrlKey||event.metaKey;
    if(mod&&event.key.toLowerCase()==="z"){
      event.preventDefault();historyStep(event.shiftKey?"redo":"undo");
    }else if(mod&&event.key.toLowerCase()==="a"){
      event.preventDefault();setSelection(pictured.shapes.map(s=>s.id));
    }else if(event.key==="F2"){
      event.preventDefault();setCanvasFocus(false);setQuick(v=>!v);
    }else if(event.key==="F4"){
      event.preventDefault();setCanvasFocus(v=>!v);
    }
  }} data-layout={fullscreen ? "workspace" : undefined} aria-label="关键帧草图" data-drawing={drawing||undefined} data-selection-tools={selectedIds.length ? selectedIds.length === 1 ? "single" : "group" : "empty"}>
    {live?<div className="cds-inline-draw cds-actions" aria-label="作画进度">
      <p className="cds-muted" role="status">{drawing?"AI 正在作画":live.status==="stopped"?"已停止作画":"作画完成"}
        {" · 第 "+live.count+" 步 · "+live.label+" · 第 "+live.frame+" 帧"}</p>
      {drawing?<button type="button" className="app-button" disabled={stopping} onClick={()=>void halt()}>停止作画</button>:null}
    </div>:null}
    {error?<p role="alert">{error}</p>:null}
    {scriptsOpen&&!drawing&&!conflict&&!work?<Suspense fallback={<p role="status">正在打开动作脚本…</p>}>
      <SketchScripts doc={doc} position={position} selection={selectedIds} close={()=>setScriptsOpen(false)}
        apply={next=>{commit(next);setScriptsOpen(false);setMessage("动作脚本已更新。预览动画可查看效果，保存草图后保留。")}}/>
    </Suspense>:null}
    <fieldset className="sketch-inline-controls" disabled={drawing}>
    <div className="sketch-toolbar sketch-editor-toolbar">
      {fullscreen ? previewAction : null}
      {!drawing?<CanvasTools key={JSON.stringify([frame.id,selectedIds,editing])}
        frame={frame} selection={selectedIds} projectId={projectId} sketchId={sketchId} doc={doc}
        space={work||!canEditFrame||conflict?0:Math.max(0,256-frame.shapes.length)} add={(kind,primitive)=>add(kind,undefined,primitive)}
        motion={{
          only:!editing,disabled:!!work||conflict,
          choose:id=>{
            setPlayingPreview(false);openMotion(false);setMotionDraft(undefined);
            if(actionPicking){startPicking();return}
            if(id===shape?.id)enterAction(false);
            else {setSelection([id]);requestMotion(true)}
          },
          create:kind=>{
            setPlayingPreview(false);openMotion(false);
            if(add(kind))requestMotion(true);
          }
        }}
        insert={item=>insertCollection(item)} drag={item=>{draggedCollection.current=item;}}/>:null}
      {editing&&!actionMode&&!drawing?<button type="button" className="app-button" aria-label="动作脚本" aria-haspopup="dialog"
        disabled={!!work||conflict} onClick={()=>{setSettingsOpen(false);setBrush(false);setScriptsOpen(true)}}>
        动作脚本{doc.motion_scripts?.length?" · "+doc.motion_scripts.length:""}</button>:null}
      {adjusting?<div className="sketch-tools sketch-focus-actions" role="group" aria-label="编辑动作">
        {interval?<><button type="button" className="app-button" onClick={()=>editEndpoint(interval.start)}>调整起点</button>
          <button type="button" className="app-button" onClick={()=>editEndpoint(interval.end)}>调整终点</button></>:null}
        <button type="button" className="app-button" onClick={()=>editEndpoint()}>返回编辑</button>
      </div>:editing&&!actionMode&&selectedIds.length ? <div className="sketch-tools sketch-focus-actions" role="group" aria-label="所选元素快捷操作">
        {shape ? <>
          <button type="button" className="app-button" onClick={() => {
          const focusPosition=()=>positionControls.current?.querySelector("input")?.focus();
          if(canvasFocus){setCanvasFocus(false);requestAnimationFrame(focusPosition);}
          else focusPosition();
        }}>调整位置</button>
          {activeAction?<button type="button" className="app-button" disabled={!!work||conflict}
            onClick={()=>enterAction(true)}>编辑运动</button>:manualMotion||!fullscreen?
            <button type="button" className="app-button" disabled={!!work||conflict||canvasFocus}
              onClick={()=>{setPlayingPreview(false);setCanvasFocus(false);setSettingsOpen(false);setBoxMode(false);openMotion(true);setMotionDraft(undefined);}}>运动调节</button>:null}
          {!fullscreen?<button type="button" className="app-button" onClick={() => {setKeyframesOpen(true);openDisclosure(keyframeDisclosure.current);}}>编辑关键帧</button>:null}
        </> : <>
          <button type="button" className="app-button" disabled={playingPreview || !!work || conflict || !canEditFrame}
            onClick={() => alignSelection("x")}>左对齐</button>
          <button type="button" className="app-button" disabled={playingPreview || !!work || conflict || !canEditFrame}
            onClick={() => alignSelection("y")}>顶对齐</button>
        </>}
      </div> : null}
      {fullscreen && !showLayers && editing && !drawing && selectedIds.length>1 ? <span className="cds-muted" role="status">已选 {selectedIds.length} 个元素</span> : null}
      <div className="sketch-tools sketch-utilities" role="group" aria-label="草图操作">
        {!!isolated.length&&<button type="button" className="app-button" onClick={()=>isolate([])}>退出隔离</button>}
        {editing&&!drawing&&<button type="button" className="app-button" title="批量属性 F2 · 专注画布 F4" aria-pressed={quick} onClick={()=>{setCanvasFocus(false);setQuick(!quick)}}>属性</button>}
        {productArt&&editing&&!drawing?<button type="button" className="app-button" aria-pressed={underlay!=="off"} onClick={()=>setUnderlay(underlay==="off"?"blueprint":"off")}>工程底图</button>:null}
        {editing&&!drawing&&<BoardRoom doc={doc} frame={frame} ids={selectedIds} select={setSelection} commit={commit} change={changeFrame} history={historyStep} closeSelection={()=>chooseFrame(0)}/>}
        {editing&&!drawing&&<DesignLoop tree={{projectId,sketchId,revision:liveRevision,parent,saveBranch,
          branchFrom:(next,at,id)=>{commit(next,id);chooseFrame(at)}}} doc={doc} frame={frame} cache={cache} ids={selectedIds} select={setSelection}
          apply={next=>changeFrame({shapes:next.shapes})} restore={(next,at)=>{commit(next);chooseFrame(at)}}
          undo={()=>historyStep("undo")} canUndo={!!history.undo.length} snap={snapMode==="grid"} toggle={()=>setSnapMode(snapMode==="grid"?"smart":"grid")}
          disabled={!!work||conflict||!canEditFrame||!!proof} download={downloadPaper}/>}
        {!playingPreview?<>{(["undo","redo"] as const).map((action,i)=><button type="button" className="app-button sketch-icon-button"
          key={action} title={i?"重做":"撤销"} aria-label={i?"重做":"撤销"} disabled={!history[action].length||!!work||conflict}
          onClick={()=>historyStep(action)}><SketchToolIcon kind={action}/></button>)}</>:null}
        {editing?<>{!fullscreen&&brushButton}{!fullscreen ? <button type="button" className="app-button sketch-icon-button" aria-label="框选" aria-pressed={boxMode}
          onClick={()=>{setBrush(false);setBoxMode(value=>!value)}} title="框选 · 按 Shift 追加到当前选择"><SketchToolIcon kind="box"/></button> : null}
        {fullscreen ? <button type="button" className="app-button sketch-icon-button" aria-label="图层" title="图层" aria-controls={layerId} aria-expanded={showLayers} onClick={()=>{closeAction();setCanvasFocus(false);setLayersOpen(!showLayers);}}><SketchToolIcon kind="layers"/></button> : null}
        <button type="button" className="app-button sketch-icon-button" aria-label={canvasFocus?"显示面板":"专注画布"}
          title={canvasFocus?"显示面板":"专注画布"} aria-pressed={canvasFocus} onClick={() => {closeAction();setCanvasFocus(!canvasFocus)}}>
          <SketchToolIcon kind="focus"/></button>
        <button type="button" className="app-button sketch-icon-button" aria-label="画布设置" aria-controls={settingsId} aria-expanded={settingsOpen}
          onClick={()=>{closeAction();setSettingsOpen(open=>!open)}} title="画布设置"><SketchToolIcon kind="settings"/></button>
        <details className="sketch-shortcut-help">
          <summary title="快捷键" aria-label="快捷键">?</summary>
          <ul>
            <li>F2 属性</li>
            <li>F4 专注模式</li>
            <li>Alt 临时关闭吸附</li>
            <li>方向键 1% · Shift 5% · Alt 0.1%</li>
          </ul>
        </details></>:null}
        {fullscreen ? <select className="sketch-zoom-menu" aria-label="画布缩放" value={zoom}
          onChange={event=>setZoom(Number(event.target.value))}>
          {[50,75,100,125,150,200].map(value=><option key={value} value={value}>{value}%</option>)}
        </select> : previewAction}
      </div>
    </div>
    <div id={settingsId} className="sketch-settings-panel" hidden={!settingsOpen}>
    <div className="sketch-settings">
      <label>草图名称<input key={doc.title} maxLength={80} defaultValue={doc.title} onBlur={event=>{
        const title=event.currentTarget.value.trim() || doc.title;
        event.currentTarget.value=title;
        if(title!==doc.title) commit({...doc,title});
      }} onKeyDown={event=>{if(event.key==="Enter")event.currentTarget.blur();}}/></label>
      <label>参考位置<select value={doc.anchor?.kind ?? "none"} onChange={event=>{
        const kind=event.target.value;
        const first=segments[0];
        const anchor=kind==="frame" ? {kind:"frame" as const,frame:0}
          : kind==="segment" && first ? {kind:"segment" as const,segment_id:first.id} : null;
        commit({...doc,anchor});
      }}><option value="none">无关联</option><option value="frame">项目帧</option>
        <option value="segment" disabled={!segments.length&&doc.anchor?.kind!=="segment"}>段落</option></select></label>
      {referenceSegment ? <label>参考段落<select value={referenceSegment} onChange={event=>commit({...doc,anchor:{kind:"segment",segment_id:event.target.value}})}>
        {!segments.some(part=>part.id===referenceSegment) ? <option value={referenceSegment}>已归档或已移除的段落</option> : null}
        {segments.map(part=><option key={part.id} value={part.id}>{part.title}</option>)}
      </select></label> : null}
      {doc.anchor?.kind==="frame" ? <label>项目帧号<input key={doc.anchor.frame} type="number" min={0} max={10000000} step={1} defaultValue={doc.anchor.frame}
        onBlur={event=>{
          const current=doc.anchor?.kind==="frame" ? doc.anchor.frame : 0;
          const raw=event.currentTarget.valueAsNumber;
          const frame=Number.isFinite(raw) ? clamp(Math.round(raw),0,10_000_000) : current;
          event.currentTarget.value=String(frame);
          if(frame!==current) commit({...doc,anchor:{kind:"frame",frame}});
        }} onKeyDown={event=>{if(event.key==="Enter")event.currentTarget.blur();}}/></label> : null}
    </div>
    <div className="sketch-settings">
      <label>画幅<select value={doc.aspect} onChange={event=>commit({...doc,aspect:event.target.value as SketchDocument["aspect"]})}>
        {Object.entries(projectAspects).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>{doc.sections ? "可编辑长度（秒）" : "片段长度（秒）"}{timeInput(doc.frames,n=>{
        const length=clamp(n,Math.max(2,doc.sections?.at(-1)?.end ?? 0,doc.keyframes.at(-1)!.frame+1),maxSketchFrames);
        if (length!==doc.frames) commit({...doc,frames:length});
      })}</label>
      <label>本帧背景<input type="color" value={frame.background} onChange={e=>changeFrame({background:e.target.value})} /></label>
      <label className="sketch-check"><input type="checkbox" checked={frame.lockBackground} onChange={e=>changeFrame({lockBackground:e.target.checked})} />保留背景色</label>
      {productArt ? <label>工程底图<select aria-label="工程底图" value={underlay} onChange={event=>setUnderlay(event.target.value as "off"|"blueprint"|"spec-sheet")}>
        <option value="off">关闭</option>
        <option value="blueprint">蓝图</option>
        <option value="spec-sheet">规格卡</option>
      </select></label> : null}
    </div>
    <details className="sketch-advanced"><summary>投影光源{doc.light?" · 已设置":""}</summary>
      <label className="sketch-check"><input type="checkbox" checked={!!doc.light} disabled={!!work||conflict||drawing}
        onChange={event=>changeLight(event.target.checked?{...defaultSketchLight}:undefined)}/>全稿统一光源</label>
      {doc.light?<div className="sketch-position">
        {(["dx","dy","blur","opacity"] as const).map((key,index)=><label key={key}>{["横偏移","纵偏移","模糊","强度 0–1"][index]}
          <input aria-label={"全稿"+["横向投影","纵向投影","投影模糊","投影强度"][index]} type="number"
            min={key==="dx"||key==="dy"?-200:0} max={key==="opacity"?1:key==="blur"?80:200}
            step={key==="opacity"?0.05:1} key={key+doc.light![key]} defaultValue={doc.light![key]}
            disabled={!!work||conflict||drawing} onBlur={event=>{
              const light=doc.light;if(!light)return;
              if(!Number.isFinite(event.currentTarget.valueAsNumber)){event.currentTarget.value=String(light[key]);return;}
              const value=clamp(event.currentTarget.valueAsNumber,key==="dx"||key==="dy"?-200:0,key==="opacity"?1:key==="blur"?80:200);
              event.currentTarget.value=String(value);if(value!==light[key])changeLight({...light,[key]:value});
            }}/></label>)}
        <label>投影颜色<input type="color" value={doc.light.color} disabled={!!work||conflict||drawing} onChange={event=>{
          if(doc.light)changeLight({...doc.light,color:event.target.value});
        }}/></label>
      </div>:null}
    </details>
    {fullscreen?<div className="sketch-tools"><button type="button" className="app-button" disabled={!!work} onClick={downloadPaper}>存为设计数据</button></div>:null}
    {settingsOpen?<details className="sketch-advanced"><summary>后台渲染</summary>
      <button type="button" className="app-button" disabled={!doc.keyframes.some(item=>item.shapes.length)||!!work||conflict}
        onClick={()=>{setSettingsOpen(false);void persist(true);}}>提交草图预演任务</button>
    </details>:null}
    </div>
    <div className="sketch-body" data-layers={showLayers||undefined} data-focus={canvasFocus || drawing || playingPreview || undefined} data-motion={adjusting||undefined} data-properties={!!shape || undefined}>
      {fullscreen && editing && !drawing ? <div className="sketch-workspace-rail" role="group" aria-label="画布绘图工具">
        <button type="button" className="app-button sketch-icon-button" aria-label="选择工具" title="选择与移动" aria-pressed={!boxMode&&!brush}
          onClick={()=>{closeAction();setBrush(false);setBoxMode(false)}}><SketchToolIcon kind="pointer"/></button>
        <button type="button" className="app-button sketch-icon-button" aria-label="框选" title="框选 · 按 Shift 追加到当前选择" aria-pressed={boxMode}
          onClick={()=>{closeAction();setBrush(false);setBoxMode(!boxMode)}}><SketchToolIcon kind="box"/></button>
        {brushButton}
        {flatKinds.map(kind=>{
          const enabled=!work&&!conflict&&canEditFrame&&frame.shapes.length<256;
          return <button key={kind} type="button" className="app-button sketch-icon-button" aria-label={names[kind]} title={names[kind]+" · 点击添加，也可拖入画布"} disabled={!enabled}
            onClick={()=>add(kind)} draggable={enabled}
            onDragStart={event=>{event.dataTransfer.effectAllowed="copy";event.dataTransfer.setData(sketchShapeDrag,kind);}}>
            <SketchToolIcon kind={kind}/></button>;
        })}
        <PrimitiveRail disabled={!!work||conflict||!canEditFrame||frame.shapes.length>=256||actionPicking||actionPreview}
          add={kind=>add("primitive3d",undefined,kind)}/>
        <button type="button" className="app-button sketch-icon-button" aria-label="打开时间轴" title="时间轴"
          onClick={()=>{closeAction();setKeyframesOpen(true);openDisclosure(keyframeDisclosure.current);}}><SketchToolIcon kind="frames"/></button>
      </div> : null}
      <div className="sketch-stage" data-action-picking={actionPicking||undefined} onPointerDownCapture={pickActionPoint} data-aspect={drawingAspect} data-box-mode={boxMode||undefined} onDragOver={event=>{
        if(!canEditFrame||playingPreview||actionPicking||actionPreview||work||conflict)return;
        if(event.dataTransfer.types.includes(sketchShapeDrag)||event.dataTransfer.types.includes(sketchCollectionDrag)){
          event.preventDefault();event.dataTransfer.dropEffect="copy";
        }
      }} onDrop={actionPicking||actionPreview?undefined:drop}>
        {fullscreen ? <div className="sketch-workspace-rulers" aria-hidden="true">
          <div>{[0,20,40,60,80,100].map(value=><span key={value}>{value}%</span>)}</div>
          <div>{[0,20,40,60,80,100].map(value=><span key={value}>{value}%</span>)}</div>
        </div> : null}
        {editing&&!brush&&(selectedIds.length>1||frame.shapes.some(s=>selectedIds.includes(s.id)&&s.inkGroup))&&frame.shapes.filter(s=>selectedIds.includes(s.id)).every(s=>s.ink)?<div className="ink-options">
          {selectedIds.length>1?<button type="button" className="app-button" onClick={()=>groupInk(true)}>编组</button>:null}
          {frame.shapes.some(s=>selectedIds.includes(s.id)&&s.inkGroup)?<button type="button" className="app-button" onClick={()=>groupInk(false)}>取消编组</button>:null}
        </div>:null}
        {painting?<div className="ink-options">
          {(["draw","erase","paint"] as const).map((tool,i)=><button type="button" className="app-button" key={tool} aria-pressed={penMode===tool}
            title={["拖动绘制","点击笔迹擦除整笔","点击单笔轮廓内部，同色再点取消"][i]} onClick={()=>setPenMode(tool)}>{["绘制","橡皮擦","填色"][i]}</button>)}
          {penMode!=="erase"&&<>
          <input type="color" title="画笔颜色" aria-label="画笔颜色" value={inkColor} onChange={e=>setInkColor(e.target.value)}/>
          </>}{penMode==="draw"&&<>
          <label><input type="checkbox" checked={smooth} onChange={e=>setSmooth(e.target.checked)}/>平滑</label>
          <input type="range" min="1" max="32" aria-label="画笔粗细" value={inkWidth} onChange={e=>setInkWidth(+e.target.value)}/>
          <span>{inkWidth}px</span></>}<button type="button" className="app-button" onClick={()=>setBrush(false)}>完成</button>
        </div>:null}
        {artwork ? <Suspense fallback={renderArtwork(<p role="status">正在加载动画预览…</p>)}>{renderArtwork(artwork)}</Suspense> :
        renderArtwork(actionPreview&&replayAction?<MotionReplay key={"action:"+replayAction.end.id} doc={replayDoc} interval={replayAction} timeOnly/>:
        adjusting&&interval?<MotionReplay key={interval.end.id+":"+interval.start.frame+":"+interval.end.frame}
          doc={motionDraft?withMotion(motionDraft):doc} interval={interval}/>:liveFrame?<SketchPicture frame={liveFrame} aspect={drawingAspect} light={saved?.light??doc.light} liveIds={live?.changed} liveRevision={liveRevision} underlaySrc={underlaySvg} /> : <SketchPicture frame={pictured} aspect={doc.aspect} light={doc.light} selected={painting||boxMode?undefined:selectedShape?.id} selectedIds={selectedIds} marquee={marquee} route={route} canvasRef={svg} underlaySrc={underlaySvg}
          overlay={painting?penMode!=="draw"?<rect width={1000} height={sketchHeights[doc.aspect]} fill="transparent" style={{cursor:"crosshair",touchAction:"none"}} onPointerDown={e=>{if(e.button===0&&e.isPrimary)applyInkTool(e)}}/>:<InkLayer smooth={smooth} key={cursor+":"+doc.aspect} height={sketchHeights[doc.aspect]} width={inkWidth} color={inkColor}
            commit={item=>{if(insertShapes([item]))setSelection([]);else setMessage(frame.shapes.length>=256?"本帧已达 256 个元素上限":"当前无法添加笔画，请稍后再试")}}/>:preview&&guides.current.length?<g pointerEvents="none" stroke="#ff5caf" strokeWidth="1.4">
            {guides.current.map(({axis,at,gap},i)=><g key={i}>
              {axis==="x"?<line x1={at+"%"} x2={at+"%"} y2="100%"/>:<line y1={at+"%"} y2={at+"%"} x2="100%"/>}
              {gap!==undefined&&<text x={axis==="x"?at+"%":12} y={axis==="y"?at+"%":22} fill="#ff5caf" stroke="none">{gap.toFixed(1)}%</text>}
            </g>)}</g>:null}
          select={(event,item)=>begin(event,item,"move")} resize={(event,item)=>begin(event,item,"resize")}
          rotate={(event,item)=>begin(event,item,"rotate")}
          keyShape={keyShape} move={move} finish={finish} clear={startBox} />)}
        {fullscreen ? <div className="sketch-workspace-zoom" role="group" aria-label="画布缩放快捷操作">
          <button type="button" className="app-button" aria-label="缩小画布" disabled={zoom===50}
            onClick={()=>setZoom([50,75,100,125,150,200].filter(value=>value<zoom).at(-1)??50)}>−</button>
          <button type="button" className="app-button" aria-label="重置画布缩放" title="重置到 100%" onClick={()=>setZoom(100)}>{zoom}%</button>
          <button type="button" className="app-button" aria-label="放大画布" disabled={zoom===200}
            onClick={()=>setZoom([50,75,100,125,150,200].find(value=>value>zoom)??200)}>+</button>
        </div> : null}
      </div>
      <aside className="sketch-layers" id={layerId} hidden={!showLayers} aria-label="图层与关系">
        <h4 className="desk-caption">图层 · {frame.shapes.length}</h4>
        {frame.shapes.length ? <div className="sketch-layer-list" aria-label="画布元素">
          {[...frame.shapes].reverse().filter(item=>!item.inkGroup||members(item)[0]===item).map(item=><button key={item.id} type="button" className="app-button"
            aria-pressed={selectedIds.includes(item.id)} onClick={event=>event.shiftKey||boxMode?toggleSelection(item.id):setSelection(members(item).map(s=>s.id))}>{item.inkGroup?"笔画组 · "+members(item).length:item.name}</button>)}
        </div> : <p className="cds-muted">点「插入元素」开始画草图。</p>}
        {(liveFrame??frame).layer_relations?.length ? <details className="sketch-layer-relations" open>
          <summary>画面关系</summary>
          <ul>{(liveFrame??frame).layer_relations!.map(relation=>{
            const layers=(liveFrame??frame).shapes;
            const front=layers.find(item=>item.id===relation.front);
            const behind=layers.find(item=>item.id===relation.behind);
            if(!front||!behind)return null;
            return <li key={relation.front+":"+relation.behind}><button type="button" className="app-button" disabled={!!liveFrame||playingPreview}
              onClick={()=>setSelection([front.id,behind.id])}>{front.name} 在 {behind.name} 前</button>
              {relation.source&&relation.source.graph_revision!==currentGraphRevision?<p className="cds-muted">文稿关系已有变化，需复核</p>:null}
              {relation.note?<p className="cds-muted">{relation.note}</p>:null}</li>;
          })}</ul>
        </details>:null}
        {showLayers && selectedIds.length>1?<p className="cds-muted">已选 {selectedIds.length} 个元素，可点「收藏」存为一组。</p>:null}
      </aside>
      {quick&&!canvasFocus&&editing&&!drawing&&<QuickPanel source={doc} isolated={!!isolated.length}
        isolate={()=>isolate(isolated.length?[]:selectedIds)} key={proofKey+":"+position}
        frame={frame} ids={selectedIds} mode={snapMode} setMode={setSnapMode}
        preview={value=>setProof(value?{base:doc,ids:proofKey,value}:undefined)}
        apply={shapes=>changeFrame({shapes})} close={()=>setQuick(false)}/>}
      <aside className="sketch-inspector" hidden={(quick&&editing) || canvasFocus || !shape || playingPreview} aria-label="元素与标注">
        {actionEditor??(adjusting?<MotionControls intervals={intervals} active={interval} fps={doc.fps} motion={previewMotion}
          update={(motion,final)=>{if(final){commit(withMotion(motion));setMotionDraft(undefined)}else setMotionDraft(motion)}}
          select={id=>{setMotionEnd(id);setMotionDraft(undefined)}} create={createMotion} canCreate={canCreate}/>
          :shape ? <div className="sketch-fields">
          <h4 className="desk-caption">元素属性</h4>
          <SketchAppearance key={`surface:${shape.id}`} surface={selectedShape?.surface} primitive={selectedShape?.primitive}
            disabled={!!work||conflict} orientationDisabled={!canEditFrame} surfaceLocked={shape.locks.color||!!shape.rough} positionLocked={shape.locks.position}
            changeSurface={changeSurface} changePrimitive={changePrimitive} cancel={()=>setPreview(null)}/>
          {!shape.ink&&["rect","ellipse","line","arrow"].includes(shape.kind)?<details className="sketch-advanced" open={!!shape.rough}><summary>手绘外观（Rough.js）</summary>
            <label className="sketch-check"><input type="checkbox" aria-label="启用手绘外观" checked={!!shape.rough} disabled={shape.locks.color||!!work||conflict||!canEditFrame}
              onChange={e=>changeRough(e.currentTarget.checked?{...defaultRoughStyle}:null)}/>手绘外观</label>
            {shape.rough?<><p className="cds-muted">保留原图形与材质；关闭即恢复。固定种子在此片段内一致。</p>
              <label>排线<select aria-label="手绘填充" value={shape.rough.fillStyle} disabled={shape.locks.color||!!work||conflict||!canEditFrame}
              onChange={e=>changeRough({...shape.rough!,fillStyle:e.currentTarget.value as SketchRough["fillStyle"]})}>
                <option value="hachure">排线</option><option value="cross-hatch">交叉线</option><option value="solid">实心</option><option value="zigzag">锯齿</option>
              </select></label>
              <label>粗糙度<input aria-label="手绘粗糙度" type="number" min=".1" max="2.5" step=".1" key={shape.rough.roughness} defaultValue={shape.rough.roughness}
              disabled={shape.locks.color||!!work||conflict||!canEditFrame} onBlur={e=>{if(Number.isFinite(e.currentTarget.valueAsNumber))changeRough({...shape.rough!,roughness:clamp(e.currentTarget.valueAsNumber,.1,2.5)})}}/></label>
            </>:null}</details>:null}
          <code style={{overflowWrap:"anywhere"}}>{shape.kind} · z {frame.shapes.indexOf(shape)} · {shape.id}</code>
          {shape.image&&<fieldset disabled={shape.locks.position||shape.locks.color}>
            <label>图片蒙版<select value={shape.image.mask} onChange={e=>patchShape({image:{...shape.image!,mask:e.target.value as "rect"|"round"|"ellipse"}})}>
             <option value="rect">矩形</option><option value="round">圆角</option><option value="ellipse">椭圆</option></select></label>
            {(["zoom","x","y"] as const).map(k=><label key={k}>{k==="zoom"?"裁切倍率 ×":"裁切 "+k+" %"}<input type="number" key={shape.id+k+shape.image![k]} step="0.1" defaultValue={shape.image![k]} onBlur={e=>{if(Number.isFinite(e.target.valueAsNumber))patchShape({image:{...shape.image!,[k]:e.target.valueAsNumber}})}}/></label>)}
          </fieldset>}
          {shape.vector&&<fieldset disabled={shape.locks.position||shape.locks.color}>
           <label>矢量节点 [X%,Y%]<textarea key={JSON.stringify(shape.vector.points)} defaultValue={JSON.stringify(shape.vector.points)} onBlur={e=>{try{patchShape({vector:{...shape.vector!,points:JSON.parse(e.target.value)}})}catch{setError("节点格式无效")}}}/></label>
           {(["smooth","closed"] as const).map(k=><label key={k}><input type="checkbox" checked={shape.vector![k]} onChange={()=>patchShape({vector:{...shape.vector!,[k]:!shape.vector![k]}})}/>{k==="smooth"?"平滑曲线":"闭合填充"}</label>)}
          </fieldset>}
          <label>元素名称<input key={shape.id+shape.name} defaultValue={shape.name} maxLength={80} onBlur={e=>{if(e.target.value.trim()&&e.target.value.trim()!==shape.name) patchShape({name:e.target.value.trim()});}} /></label>
          <div className="sketch-position" ref={positionControls}>
            {(["x","y","w","h","rotation","opacity"] as const).map((key,index)=><label key={key}>{["横向 %","纵向 %","宽 %","高 %","旋转 °","透明度 %"][index]}
              <input aria-label={["横向位置","纵向位置","宽度","高度","旋转","透明度"][index]} key={shape.id+key+(selectedShape?.[key]??shape[key])} type="number" step="any"
                defaultValue={selectedShape?.[key]??shape[key]} onBlur={e=>{
                  const min=key==="rotation"?-180:key==="w"||key==="h"?2:0;
                  const max={x:100-shape.w,y:100-shape.h,w:100-shape.x,h:100-shape.y,rotation:180,opacity:100}[key];
                  const target=e.currentTarget;
                  const value=Number.isFinite(target.valueAsNumber)?round(clamp(target.valueAsNumber,min,max)):shape[key];
                  if(value!==shape[key])patchShape({[key]:value});
                  target.value=String(value);
                }} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}} /></label>)}
          </div>
          <div className="sketch-settings">
            <label>元素颜色<input type="color" value={shape.fill} onChange={e=>patchShape({fill:e.target.value})}/></label>
            <label className="sketch-check"><input type="checkbox" checked={shape.cast?.enabled??shape.shadow} disabled={shape.locks.color||!!work||conflict||!canEditFrame} onChange={e=>{const enabled=e.target.checked;patchShape(shape.cast?{shadow:enabled,cast:{...shape.cast,enabled}}:{shadow:enabled});}}/>阴影</label>
            {shape.kind==="rect"||shape.kind==="ellipse" ? <><label className="sketch-check"><input type="checkbox" checked={shape.border} onChange={e=>patchShape({border:e.target.checked})}/>描边</label>
              {shape.border?<label>描边颜色<input type="color" value={shape.stroke} onChange={e=>patchShape({stroke:e.target.value})}/></label>:null}</> :null}
          </div>
          <div className="sketch-swatches" aria-label="常用颜色">{colors.map(color=><button key={color} type="button" aria-label={`使用颜色 ${color}`}
            aria-pressed={shape.fill===color} style={{backgroundColor:color}} onClick={()=>patchShape({fill:color})}/>)}</div>
          {shape.kind==="text"?<><label>文字内容<input value={shape.text} maxLength={150} onChange={e=>patchShape({text:e.target.value})}/></label>
            <details className="sketch-advanced" key={"text-"+shape.id}><summary>文字排版</summary>
              <p>字号、字距用设计单位，画幅宽 1000</p>
              <datalist id={layerId+"-fonts"}>{["Microsoft YaHei","SimSun","KaiTi","Arial","Georgia","Consolas"].map(f=><option key={f} value={f}/>)}</datalist>
              <label>本地字体族<input list={layerId+"-fonts"} key={shape.font??""} defaultValue={shape.font??""} maxLength={120} placeholder="自动字体"
                disabled={shape.locks.color||shape.locks.position||!!work||conflict||!canEditFrame} onBlur={event=>{
                  const value=event.currentTarget.value.trim();
                  if(!value){if(shape.font!==undefined)patchShape({font:undefined});return;}
                  if(sketchFontSchema.safeParse(value).success){if(value!==shape.font)patchShape({font:value});}
                  else {event.currentTarget.value=shape.font??"";setError("请输入本地字体族名称，不含外部网址或CSS。");}
                }}/></label>
              <div className="sketch-position">{(["fontSize","fontWeight","letterSpacing"] as const).map((key,index)=><label key={key}>
                {["字号","字重","字距"][index]}
                <input aria-label={["文字字号","文字字重","文字字距"][index]} title="字号、字距：1000宽SVG单位；留空自动"
                  type="number" step={key==="fontWeight"?1:"any"} key={key+(shape[key]??"auto")} defaultValue={shape[key]??""}
                  placeholder="自动" disabled={shape.locks.color||shape.locks.position||!!work||conflict||!canEditFrame} onBlur={event=>{
                    if(!event.currentTarget.value.trim()){if(shape[key]!==undefined)patchShape({[key]:undefined});return;}
                    if(!Number.isFinite(event.currentTarget.valueAsNumber)){event.currentTarget.value=String(shape[key]??"");return;}
                    let value=clamp(event.currentTarget.valueAsNumber,key==="fontSize"?1:key==="fontWeight"?100:-20,key==="fontSize"?1000:key==="fontWeight"?900:100);
                    if(key==="fontWeight")value=Math.round(value);
                    event.currentTarget.value=String(value);if(value!==shape[key])patchShape({[key]:value});
                  }}/></label>)}</div>
              <label>对齐<select value={shape.textAlign??""} disabled={shape.locks.position||!!work||conflict||!canEditFrame}
                onChange={event=>patchShape({textAlign:(event.target.value||undefined) as SketchShape["textAlign"]})}>
                <option value="">默认</option><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option>
              </select></label>
            </details>
          </>:null}
          {doc.light||shape.cast?<details className="sketch-advanced" key={"cast-"+shape.id}><summary>本元素投影倍率</summary>
            <div className="sketch-position">{(["strength","distance","blur"] as const).map((key,index)=><label key={key}>{["强度","距离","模糊"][index]}
              <input type="number" min={0} max={4} step={.1} defaultValue={shape.cast?.[key]??1} key={key+(shape.cast?.[key]??1)}
                disabled={shape.locks.color||!!work||conflict||!canEditFrame} onBlur={event=>{
                  if(!Number.isFinite(event.currentTarget.valueAsNumber)){event.currentTarget.value=String(shape.cast?.[key]??1);return;}
                  const v=clamp(event.currentTarget.valueAsNumber,0,4);event.currentTarget.value=String(v);
                  if(v!==(shape.cast?.[key]??1))patchShape({cast:{...shape.cast,[key]:v}});
                }}/></label>)}</div>
            {shape.cast?<button className="app-button" type="button" disabled={shape.locks.color||!!work||conflict||!canEditFrame}
              onClick={()=>patchShape({shadow:shape.cast?.enabled??shape.shadow,cast:undefined})}>恢复全稿光源</button>:null}
          </details>:null}
          {shape.kind==="figure"?<label>人物姿态<select value={shape.pose??"front"} onChange={e=>patchShape({pose:e.target.value as SketchShape["pose"]})}>
            <option value="front">正面站姿</option><option value="standing">侧面站姿</option><option value="walking">侧面行走</option>
          </select></label>:null}
          <label>元素标注<textarea value={shape.note} maxLength={500} rows={2} onChange={e=>patchShape({note:e.target.value})} /></label>
          <details className="sketch-advanced" key={shape.id}>
            <summary>制作参考{shape.references?.resources.length||shape.references?.skills.length||Object.values(shape.locks).some(Boolean)?" · 已设置":""}</summary>
          <div className="sketch-bindings">
            <DesignResourcePicker resources={shape.references?.resources??[]} maximum={8} label="绑定设计资源"
              onChange={resources=>patchShape({references:{resources,skills:shape.references?.skills??[]}})} />
            <SkillPicker selected={shape.references?.skills??[]} maximum={8} label="绑定 Skill"
              description="草图只是占位，绑定用于正式制作时参考，不会自动执行。"
              onAdd={slug=>patchShape({references:{resources:shape.references?.resources??[],skills:[...shape.references?.skills??[],slug]}})}
              onRemove={slug=>patchShape({references:{resources:shape.references?.resources??[],skills:(shape.references?.skills??[]).filter(item=>item!==slug)}})} />
          </div>
          <fieldset className="sketch-locks"><legend>渲染时保留</legend>
            {(["position","color","order"] as const).map((key,index)=><label key={key} className="sketch-check">
              <input type="checkbox" checked={shape.locks[key]} onChange={e=>patchShape({locks:{...shape.locks,[key]:e.target.checked}})}/>{["位置和尺寸","颜色","叠放顺序"][index]}</label>)}
          </fieldset>
          </details>
          <div className="sketch-tools">
            <button type="button" className="app-button" disabled={frame.shapes.at(-1)?.id===shape.id} onClick={()=>shiftLayer(1)}>前移</button>
            <button type="button" className="app-button" disabled={frame.shapes[0]?.id===shape.id} onClick={()=>shiftLayer(-1)}>后移</button>
            <button type="button" className="app-button is-danger" onClick={()=>{changeFrame({shapes:frame.shapes.filter(item=>item.id!==shape.id)});setSelection([]);}}>删除元素</button>
          </div>
        </div>:null)}
      </aside>
    </div>
    {!fullscreen?timeline:null}
    {stale&&!drawing ? <div className="sketch-tools"><p role="alert">这张草图已有新版本。</p><button className="app-button" type="button" onClick={reset}>载入已保存的版本</button></div> : null}
    <footer className="sketch-footer">
      {fullscreen?timeline:null}
      <Consistency project={projectId} sketch={sketchId} revision={liveRevision} doc={doc} base={base} dirty={dirty} locate={(at,id)=>{setBrush(false);setBoxMode(false);chooseFrame(at);setSelection(id?[id]:[])}} commit={commit}/>
      <span role="status">{work ? "正在保存草图…" : message}</span>
      {!fullscreen?<button type="button" className="app-button sketch-paper-export" disabled={!!work} onClick={downloadPaper}>存为设计数据</button>:null}
      <button type="button" className="app-button is-primary" disabled={(!dirty && !!saved)||!!work||conflict||!!proof}
        onClick={()=>void persist(false)}>保存草图</button>
    </footer>
    </fieldset>
  </section>;
}
