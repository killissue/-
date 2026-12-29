import { manuscriptUnitGroups } from "./manuscript-typesetting";
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { normalizeScript, type ParagraphMark, type TextNote, type TextNoteOperation, type TextRange } from "../../shared/text-review";
import { api, requestTextAssist, type ApiResponse } from "./api";
import { scriptChanges } from "./script-layout";
import { scriptParagraphs, type ScriptParagraph, type ScriptSpan } from "../../shared/script-paragraphs";
import { textAssistLimits, textAssistSkillOrder, textAssistSkillSlugsSchema, withRewriteSkill, type TextAssistRequest, type TextAssistResult } from "../../shared/text-assist";
import { appendCreativeNote, creativeContext } from "../../shared/creative-suggestions";
import { CreativeSuggestions } from "./CreativeSuggestions";
import { manuscriptSkill } from "../../shared/skill-kind";
import { usePreferenceMutation, usePreferences } from "./preferences";
import { DesignResourcePicker } from "./DesignResourceReferences";
import type { AnnotationDesignResource } from "../../shared/annotation-resources";
import { SkillPicker } from "./SkillPicker";
import { referenceChoices, referenceInput, TextSelectionReferenceFields, TextSelectionReferenceList,
  type ReferenceChoices } from "./TextSelectionReferences";
import {ScriptDirectionGraph} from "./ScriptDirectionGraph";
import { ManuscriptIcon as Icon } from "./ManuscriptIcon";
import "./text-editor.css";
import "./manuscript-layout.css";
import "./paper-desk.css";
import { ScriptProgram } from "./ScriptProgram";
import { programSchema, resolveProgram, rebaseProgram, overlap, type Instruction, type Row } from "./script-program";
import { apiFetch } from "./control-auth";

type Version = ApiResponse<typeof api, "getProject">["versions"][number];
type Draft = { base: number | null; script: string; reason: string };
type Position = { start: number; end: number; scroll: number };
type ReferenceDraft = ScriptSpan & { quote: string; script: string; version: number | null; choices: ReferenceChoices; existing?: TextNote };
type AssistTarget = ScriptSpan & { program:Instruction[]; script: string; version: number | null; style: TextAssistRequest["style"]; mode: TextAssistRequest["mode"]; skills: ReturnType<typeof textAssistSkillOrder> };
type Assistance = { target: AssistTarget } & (
  { status: "pending" } | { status: "ready"; result: TextAssistResult } | { status: "error"; message: string }
);
const views = { read:"读稿", edit:"改稿", compare:"对照" } as const;
type View = keyof typeof views;
const tabDrafts = new Map<string, string>();
const labels = { anchored: "已定位", relocated: "已随文案迁移", orphaned: "待重新挂接" };

function readLocal<T>(key: string): T | null {
  try {
    const stored = tabDrafts.get(key) ?? sessionStorage.getItem(key);
    return stored ? JSON.parse(stored) as T : null;
  } catch { return null; }
}

function writeLocal(key: string, value: unknown) {
  const data = JSON.stringify(value);
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, data);
    tabDrafts.delete(key);
    return true;
  } catch {
    tabDrafts.set(key, data);
    return false;
  }
}

function selectText(area: HTMLTextAreaElement, start: number, end: number) {
  area.focus({preventScroll:true});
  area.setSelectionRange(start, end);
  const style = getComputedStyle(area);
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position:"fixed", visibility:"hidden", boxSizing:"border-box", width:`${area.clientWidth}px`,
    padding:style.padding, font:style.font, lineHeight:style.lineHeight, letterSpacing:style.letterSpacing,
    whiteSpace:"pre-wrap", overflowWrap:"break-word", tabSize:style.tabSize,
  });
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.append(area.value.slice(0, start), marker, area.value.slice(start));
  document.body.append(mirror);
  area.scrollTop = marker.offsetTop - area.clientHeight / 3;
  mirror.remove();
}

function TextDifference({ before, after, left, right }: { before:string; after:string; left:string; right:string }) {
  const blocks = useMemo(() => scriptChanges(before, after), [before, after]);
  if (!blocks.length) return <p className="text-editor-muted">两份正文一致。</p>;
  const passage = (lines:string[]) => lines.length ? lines.join("\n") || "（空行）" : "（此处无文字）";
  return <div className="text-editor-diff">
    <p className="text-editor-muted">{blocks.length} 处改动</p>
    {blocks.map(({oldStart,newStart,removed,added}) => <div className="text-editor-diff-block" key={`${oldStart}-${newStart}`}>
      <h4>{removed.length && added.length ? "改写" : added.length ? "新增" : "删除"}</h4>
      <section><h5>{left} · 第 {oldStart} 行</h5><pre className="text-editor-removed">{passage(removed)}</pre></section>
      <section><h5>{right} · 第 {newStart} 行</h5><pre className="text-editor-added">{passage(added)}</pre></section>
    </div>)}
  </div>;
}

function readerOffset(container: HTMLElement, node: Node, offset: number) {
  const content = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-text-start]");
  if (!content || !container.contains(content)) return null;
  const range = document.createRange();
  range.selectNodeContents(content);
  range.setEnd(node, offset);
  return Number(content.dataset.textStart) + range.toString().length;
}

function highlighted(paragraph: ScriptParagraph, focus: ScriptSpan | null, units:ReadonlyArray<ScriptSpan> = []) {
  const {text}=paragraph;
  const markStart=focus ? Math.max(0,focus.start-paragraph.start) : text.length;
  const markEnd=focus ? Math.min(text.length,focus.end-paragraph.start) : 0;
  const segment=(start:number,end:number)=>{
    const left=Math.max(start,markStart),right=Math.min(end,markEnd);
    if(left>=right)return text.slice(start,end);
    // Keep one pixel of padding per real highlight end, not per visual group.
    return <>{text.slice(start,left)}<mark
      data-inner-start={left>markStart||undefined}
      data-inner-end={right<markEnd||undefined}>{text.slice(left,right)}</mark>{text.slice(right,end)}</>;
  };
  if(!units.length)return segment(0,text.length);
  let end=0;
  return <>{units.map(unit=>{
    const before=segment(end,unit.start);end=unit.end;
    return <Fragment key={unit.start}>{before}<span className="text-editor-unit">{segment(unit.start,unit.end)}</span></Fragment>;
  })}{segment(end,text.length)}</>;
}

function NoteCard({ note, draftKey, canAttach, pending, onLocate, onUpdate }: {
  note: TextNote; draftKey: string; canAttach: boolean; pending: boolean; onLocate?: () => void;
  onUpdate: (operation: TextNoteOperation | "reattach", success?: () => void) => void;
}) {
  const [reply, setReply] = useState(() => readLocal<string>(draftKey) ?? "");
  const [referenceEdit, setReferenceEdit] = useState<ReferenceChoices | null>(null);
  const editReply = (next:string) => {setReply(next);writeLocal(draftKey,next || null);};
  return <article className="text-editor-note">
    <div className="text-editor-row">
      <span className="text-editor-tag" data-state={note.location.status}>{labels[note.location.status]}</span>
      {note.resolved ? <span className="text-editor-tag">已解决</span> : null}
      <span className="text-editor-muted">{note.author} · 原文 v{note.original.version_no}</span>
    </div>
    <blockquote title={note.original.quote}>{note.original.quote}</blockquote>
    {note.anchor.version_id !== note.original.version_id || note.anchor.start !== note.original.start ? (
      <p className="text-editor-muted">重新挂接 v{note.anchor.version_no} · {note.anchor.quote}</p>
    ) : null}
    {note.text ? <p>{note.text}</p> : null}
    {note.references ? <TextSelectionReferenceList references={note.references} /> : null}
    <div className="text-editor-row">
      {onLocate ? <button type="button" className="app-button" onClick={onLocate}>定位原文</button> : null}
      {!referenceEdit ? <button type="button" className="app-button" disabled={pending}
        onClick={() => setReferenceEdit(referenceChoices(note.references))}>编辑关联</button> : null}
      {note.location.status === "orphaned" ? <button type="button" className="app-button" disabled={!canAttach || pending} onClick={() => onUpdate("reattach")}>挂接到所选文字</button> : null}
      <button type="button" className="app-button" disabled={pending} onClick={() => onUpdate({ kind:"set_resolved", resolved:!note.resolved })}>{note.resolved ? "重新打开" : "确认已解决"}</button>
    </div>
    {referenceEdit ? <form className="text-editor-form" aria-label="编辑选段关联" onSubmit={event=>{
      event.preventDefault();
      if (!pending) onUpdate({kind:"set_references",references:referenceInput(referenceEdit)},()=>setReferenceEdit(null));
    }}>
      <TextSelectionReferenceFields value={referenceEdit} onChange={setReferenceEdit} />
      <div className="text-editor-row"><button type="submit" className="app-button is-primary" disabled={pending}>保存关联</button>
        <button type="button" className="app-button" onClick={()=>setReferenceEdit(null)}>取消编辑关联</button></div>
    </form> : null}
    <details>
      <summary>回复{note.replies.length ? ` · ${note.replies.length}` : ""}</summary>
      {note.replies.map((entry, i) => <p key={i}><strong>{entry.author}</strong> · {entry.body}</p>)}
      <form onSubmit={event => {event.preventDefault();onUpdate({kind:"reply", body:reply}, () => editReply(""));}}>
        <label>回复内容<textarea rows={2} maxLength={4000} value={reply} onChange={event => editReply(event.target.value)} /></label>
        <button type="submit" className="app-button is-primary" disabled={pending || !reply.trim()}>发送回复</button>
      </form>
    </details>
  </article>;
}

export default function ProjectTextEditor({ projectName, title, projectId, projectKey, versions, scriptStyle, reference = false }: {
  projectName?:string; reference?:boolean;
  title:string; projectId:number; projectKey:string; versions:Version[]; scriptStyle:TextAssistRequest["style"];
}) {
  const client = useQueryClient();
  const editor = useRef<HTMLTextAreaElement>(null);
  const manuscript = useRef<HTMLElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const group = useId();
  const key = `director.text.v1.${projectId}.${projectKey}`;
  const [mode, setMode] = useState<View>(() => readLocal<View>(key+".view") ?? "read");
  const [showOutline, setShowOutline] = useState(true);
  const [editRange, setEditRange] = useState<ScriptSpan|null>(null);
  const [activePart, setActivePart] = useState<number|null>(null);
  const [savedPaperPart,setSavedPaperPart]=useState<number|null>(null);
  const paperPlace=useRef<{ start:number; top:number }|null>(null);
  const [located, setLocated] = useState<(ScriptSpan & {version:number|null})|null>(null);
  const [noteScope, setNoteScope] = useState<ScriptSpan|null>(null);
  const [reviewOpen, setReviewOpen] = useState(() => Boolean(readLocal(key+".note") ?? readLocal(key+".review")));
  const [draft, setDraft] = useState(() => readLocal<Draft>(key));
  const [savedPosition] = useState(() => readLocal<Position>(key+".position") ?? {start:0,end:0,scroll:0});
  const position = useRef(savedPosition);
  const [selection, setSelection] = useState({start:0,end:0,version:versions[0]?.id ?? null});
  const [storageIssue, setStorageIssue] = useState(false);
  const [compareId, setCompareId] = useState(0);
  const [compareDraft, setCompareDraft] = useState(false);
  const [restoreArmed, setRestoreArmed] = useState(false);
  const [discardArmed, setDiscardArmed] = useState(false);
  const [notice, setNotice] = useState("");
  const [assistance, setAssistance] = useState<Assistance | null>(null);
  const [skillSlugs, setSkillSlugs] = useState(() => textAssistSkillSlugsSchema.safeParse(readLocal(key+".skills")).data ?? []);
  function updateSkills(slugs: string[]) {
    setSkillSlugs(slugs);
    writeLocal(key+".skills", slugs.length ? slugs : null);
  }
  const preferences = usePreferences();
  const saveRewriteDefault = usePreferenceMutation();
  const [rewritePickerOpen, setRewritePickerOpen] = useState(false);
  const [rewriteOverride, setRewriteOverride] = useState<string | null>(null);
  const defaultRewriteSlug = preferences.preferences.default_rewrite_skill;
  const chosenRewriteSlug = rewriteOverride ?? defaultRewriteSlug ?? "";
  const rewriteCatalog = useQuery({
    queryKey: ["capabilities", ""], queryFn: () => api.listCapabilities({}),
    enabled: !reference && (rewritePickerOpen || Boolean(chosenRewriteSlug || defaultRewriteSlug)),
  });
  const rewriteChoices = rewriteCatalog.data?.capabilities.filter(item => manuscriptSkill(item) && item.slug.length <= 256) ?? [];
  const defaultRewriteSkill = rewriteChoices.find(item => item.slug === defaultRewriteSlug);
  const chosenRewriteSkill = rewriteChoices.find(item => item.slug === chosenRewriteSlug);
  const assistRequest = useRef<AbortController | null>(null);
  const assistTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => () => assistRequest.current?.abort(), []);
  const [noteDraft, setNoteDraft] = useState(() => readLocal<{range:TextRange & {quote:string};body:string;resources?:AnnotationDesignResource[]}>(key+".note"));
  const [referenceDraft, setReferenceDraft] = useState<ReferenceDraft | null>(null);
  const rangeDraft = noteDraft?.range ?? null;
  const noteBody = noteDraft?.body ?? "";
  const latest = versions[0];
  const relationGraph=useQuery({queryKey:["script-relation-graph",projectId,latest?.version_no],
    queryFn:()=>api.getScriptRelationGraph({project_id:projectId}), enabled:!!latest && !reference});

  const versionId = latest?.id ?? null;
  const saved = normalizeScript(latest?.script ?? "");
  const text = draft?.script ?? saved;
  const reason = draft?.reason ?? "";
  const [program,setProgram]=useState<Instruction[]>(()=>programSchema.safeParse(readLocal(key+".program")).data??[]);
  const [programIssue,setProgramIssue]=useState(false);
  const programRows=useMemo(()=>resolveProgram(program,text),[program,text]);
  const conflict = draft !== null && draft.base !== versionId;
  const changed = text !== saved;
  const generateGraph=useMutation({
    mutationFn:async()=>{
      if(!versionId||changed)throw Error("请先保存正文。");
      const res=await apiFetch("/api/script-relation-graph",{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({project_id:projectId,version_id:versionId}),signal:AbortSignal.timeout(50000)});
      const payload=await res.json() as {ok:boolean;data?:ApiResponse<typeof api,"getScriptRelationGraph">;error?:string};
      if(!res.ok||!payload.ok||!payload.data)throw Error(payload.error??"未生成图谱，原图谱没有改动。");
      return payload.data;
    },
    onSuccess:(result)=>{client.setQueryData(["script-relation-graph",projectId,result.script_version],result);},
  });
  // A working copy and its saved baseline get their own sheets. Reference-only
  // editors keep the existing behavior; their text is not a working manuscript.
  const reviewingBaseline = !reference && mode === "read" && changed;
  const paperText = reviewingBaseline ? saved : text;
  const paragraphs = useMemo(() => scriptParagraphs(paperText), [paperText]);
  const typographyGroups = useMemo(() => {
    const result=new Map<number,ScriptSpan[]>();
    if(mode==="read") for(const part of paragraphs) {
      const units=manuscriptUnitGroups(part.text);
      if(units.length)result.set(part.start,units);
    }
    return result;
  },[mode,paragraphs]);
  const [keepUnits,setKeepUnits]=useState(false);
  const localEdit = mode === "edit" && editRange;
  const visible = localEdit ? [...scriptParagraphs(text.slice(0,localEdit.start)),
    { ...localEdit, text:text.slice(localEdit.start,localEdit.end), title:"当前段落" },
    ...scriptParagraphs(text.slice(localEdit.end),localEdit.end)] : paragraphs;
  const history = versions.find(version => version.id === compareId) ?? versions[1];
  const historyDocument = useQuery({ queryKey:["project-version",projectId,projectKey,history?.id],
    queryFn:()=>api.getProjectVersion({project_id:projectId,version_id:history!.id}),
    enabled:mode==="compare" && !compareDraft && !!history, staleTime:Infinity });
  const panel = useQuery({ queryKey:["text-review", projectId], queryFn:() => api.getProjectTextReview({project_id:projectId}) });
  const refresh = () => Promise.all([
    client.invalidateQueries({queryKey:["project",projectId]}),
    client.invalidateQueries({queryKey:["text-review",projectId]}),
  ]);
  const storeDraft = (next: Draft | null) => { setDraft(next);setStorageIssue(!writeLocal(key, next)); };
  const storeNoteDraft = (next: typeof noteDraft) => {setNoteDraft(next);writeLocal(key+".note",next);};
  function showMode(next: View, range: ScriptSpan|null = null) {
    setMode(next);
    writeLocal(key+".view",next);
    setRestoreArmed(false);
    if (next === "edit") { setEditRange(range);setLocated(null);setNoteScope(null); }
    if (next === "read") setSelection({start:0,end:0,version:versionId});
  }
  function showReview(open: boolean, scope: ScriptSpan|null = null) {
    setReviewOpen(open);
    setNoteScope(scope);
    writeLocal(key+".review",open);
  }
  function goToPart(start:number, focus = true) {
    setActivePart(start);
    requestAnimationFrame(() => {
      const target = manuscript.current?.querySelector<HTMLElement>(`[data-paragraph="${start}"]`);
      target?.scrollIntoView({block:"nearest"});
      if (focus) target?.focus({preventScroll:true});
    });
  }
  function paperNode(start:number) {
    return manuscript.current?.querySelector<HTMLElement>(`[data-paragraph="${start}"]`);
  }
  function holdPaperPlace(start:number) {
    const target=paperNode(start);
    if(!target)return;
    const rect=target.getBoundingClientRect();
    if(rect.top<window.innerHeight&&rect.bottom>0)paperPlace.current={start,top:rect.top};
  }
  useLayoutEffect(()=>{
    const pending=paperPlace.current;
    paperPlace.current=null;
    if(!pending)return;
    const target=paperNode(pending.start);
    if(!target)return;
    const delta=target.getBoundingClientRect().top-pending.top;
    if(Math.abs(delta)<1)return;
    let scroller=target.parentElement;
    while(scroller && !(["auto","scroll"].includes(getComputedStyle(scroller).overflowY)&&scroller.scrollHeight>scroller.clientHeight))
      scroller=scroller.parentElement;
    (scroller??document.scrollingElement)?.scrollBy({top:delta,behavior:"instant"});
  },[mode,editRange?.start]);
  function editPart(part: ScriptSpan) {
    holdPaperPlace(part.start);
    setActivePart(part.start);
    showMode("edit", {start:part.start,end:part.end});
    requestAnimationFrame(() => editor.current?.focus({preventScroll:true}));
  }
  function backToPaper(start:number, saved = false) {
    holdPaperPlace(start);
    if(saved)setSavedPaperPart(start);
    setActivePart(start);
    showMode("read");
    requestAnimationFrame(()=>paperNode(start)?.focus({preventScroll:true}));
  }
  const storeProgram = (items:Instruction[]) => {
    setProgram(items);setProgramIssue(!writeLocal(key+".program",items));
  };
  const edit = (script: string, reason: string) => {
    const rebased=rebaseProgram(program,text,script);
    if(rebased!==program)storeProgram(rebased);
    const base = draft ? draft.base : versionId;
    storeDraft(script === saved && !reason && base === versionId ? null : {base,script,reason});
    setDiscardArmed(false);
  };
  const save = useMutation({
    mutationFn: () => api.saveVersion({project_id:projectId,script:text,change_reason:reason.trim(),expected_version_id:draft?.base ?? versionId}),
    onSuccess: async result => {
      await refresh();storeDraft(null);setNotice(`已保存为 v${result.version_no}`);
      if (localEdit) backToPaper(localEdit.start,true);
      else if (mode === "compare") showMode("edit");
    },
  });
  const restore = useMutation({
    mutationFn: (version_id:number) => api.restoreVersion({project_id:projectId,version_id,expected_version_id:versionId}),
    onSuccess: async result => { await refresh();setRestoreArmed(false);setNotice(`已恢复为 v${result.version_no}`); },
  });
  const addNote = useMutation({
    mutationFn: (range: TextRange) => api.createTextReviewNote({project_id:projectId,range,text:noteBody,
      references:noteDraft?.resources?.length ? {skill_slugs:[],design_resource_ids:noteDraft.resources.map(item=>item.id)}:undefined}),
    onSuccess: async () => {storeNoteDraft(null);setNotice("文字批注已保存");await refresh();},
  });
  const updateNote = useMutation({
    mutationFn: ({note, operation}: {note:TextNote;operation:TextNoteOperation}) =>
      api.updateTextReviewNote({project_id:projectId,note_id:note.id,expected_revision:note.revision,operation}),
    onSuccess: refresh,
  });
  const referenceStale = referenceDraft !== null && (referenceDraft.script !== text || referenceDraft.version !== versionId || conflict);
  const saveReferences = useMutation({
    mutationFn: async () => {
      if (!referenceDraft || referenceStale) throw new Error("正文已更新，请重新选择要关联的文字");
      const {start,end,choices,existing}=referenceDraft;
      const references=referenceInput(choices);
      if (changed) {
        const result=await api.saveVersion({project_id:projectId,script:text,expected_version_id:draft?.base ?? versionId,
          change_reason:reason.trim() || "保存改稿并关联选段资料",selection_references:{start,end,references}});
        return result.version_no;
      }
      if (versionId === null) throw new Error("当前项目还没有文案");
      if (existing) {
        await api.updateTextReviewNote({project_id:projectId,note_id:existing.id,expected_revision:existing.revision,
          operation:{kind:"set_references",references}});
      } else {
        await api.createTextReviewNote({project_id:projectId,range:{version_id:versionId,start,end},references});
      }
      return null;
    },
    onSuccess: async (version) => {
      await refresh();
      if (version !== null) storeDraft(null);
      setReferenceDraft(null);
      setNotice(version === null ? "选段关联已更新" : `已保存为 v${version}，并关联所选文字`);
      requestAnimationFrame(()=>document.getElementById(group+"-review-title")?.focus());
    },
  });
  const busy = save.isPending || restore.isPending || saveReferences.isPending;
  const selectedText = text.slice(selection.start,selection.end);
  const selectionSize = selectedText.trim().length;
  const selectionStart = selection.start + selectedText.length - selectedText.trimStart().length;
  const selectionEnd = selectionStart + selectionSize;
  const assistSkills = useMemo(() => textAssistSkillOrder(text, versionId,
    { start: selectionStart, end: selectionEnd }, skillSlugs, selectionSize ? panel.data?.notes ?? [] : []),
  [text, versionId, selectionStart, selectionEnd, selectionSize, skillSlugs, panel.data?.notes]);
  const rewriteSkills = withRewriteSkill(assistSkills, chosenRewriteSkill?.slug);
  const exceedsLimit = (skills: typeof assistSkills) => skills.manuscript.length > textAssistLimits.skills || skills.excerpt.length > textAssistLimits.skills;
  const tooManySkills = exceedsLimit(assistSkills);
  const rewriteOverLimit = exceedsLimit(rewriteSkills);
  const rewriteLoading = rewriteOverride === null && !preferences.isSuccess ||
    Boolean(chosenRewriteSlug && !rewriteCatalog.isSuccess);
  const rewriteUnavailable = Boolean(chosenRewriteSlug && rewriteCatalog.isSuccess && !chosenRewriteSkill);
  const contextual = mode !== "compare" && (selectionSize > 0 && selection.version === versionId || Boolean(assistance || noteDraft || referenceDraft));
  const canAssist = mode !== "compare" && !reviewingBaseline && !busy && !conflict && panel.isSuccess && !tooManySkills && selection.version === versionId &&
    selectionSize > 0 && selectionSize <= textAssistLimits.selection && assistance?.status !== "pending";
  const protectedRange=programRows.some(r=>r.action==="protect" && r.span && overlap({start:selectionStart,end:selectionEnd},r.span));
  const canRewrite = !protectedRange && canAssist && !rewriteOverLimit && !rewriteLoading && !saveRewriteDefault.isPending;
  const assistStale = assistance !== null && (assistance.target.program !== program || assistance.target.script !== text || assistance.target.version !== versionId || assistance.target.style !== scriptStyle ||
    JSON.stringify(assistance.target.skills) !== JSON.stringify(assistance.target.mode === "rewrite" ? rewriteSkills : assistSkills));

  async function assistSelection(mode: TextAssistRequest["mode"], row?:Row) {
    if (!(mode === "rewrite" ? canRewrite : canAssist) || assistRequest.current) return;
    const start = selectionStart;
    const end = selectionEnd;
    const target = { program, start, end, script: text, version: versionId, style: scriptStyle, mode, skills: mode === "rewrite" ? rewriteSkills : assistSkills };
    const controller = new AbortController();
    assistRequest.current = controller;
    setAssistance({ target, status: "pending" });
    if(row)requestAnimationFrame(()=>document.getElementById(group+"-result")?.scrollIntoView({block:"nearest"}));
    try {
      const result = await requestTextAssist({ mode,project_id:projectId,
        ...(row ? {direction:{instruction:row.message,materials:row.refs}} : {}),
        selected: text.slice(start, end),
        before: text.slice(Math.max(0, start - textAssistLimits.context), start),
        after: text.slice(end, end + textAssistLimits.context), style: scriptStyle,
        ...(target.skills.manuscript.length ? { skill_slugs: target.skills.manuscript, manuscript: text } : {}),
        ...(target.skills.excerpt.length ? { selection_skill_slugs: target.skills.excerpt } : {}),
      }, controller.signal);
      if (!controller.signal.aborted) setAssistance({ target, status: "ready", result });
    } catch (error) {
      const message = error instanceof Error && error.name === "Error" ? error.message : "选段处理失败，请重试。";
      if (!controller.signal.aborted) setAssistance({ target, status: "error", message });
    } finally {
      if (assistRequest.current === controller) assistRequest.current = null;
    }
  }

  function closeAssistance() {
    assistRequest.current?.abort();
    assistRequest.current = null;
    setAssistance(null);
    requestAnimationFrame(() => {
      const trigger = assistTrigger.current;
      const fallback = editor.current ?? manuscript.current?.querySelector<HTMLElement>("[data-paragraph]");
      (trigger && !trigger.disabled ? trigger : fallback)?.focus();
    });
  }

  function applyAssistance() {
    if (assistance?.status !== "ready" || assistStale || conflict || busy || !assistance.result.rewrite) return;
    const { start, end } = assistance.target;
    const rewrite = normalizeScript(assistance.result.rewrite);
    edit(text.slice(0, start) + rewrite + text.slice(end), reason || "根据选段改写调整文稿");
    setAssistance(null);
    showMode("edit");
    requestAnimationFrame(() => {
      if (editor.current) selectText(editor.current, start, start + rewrite.length);
    });
  }

  const canAttach = versionId !== null && selection.version === versionId && !changed && !conflict && !busy && !!selectedText.trim() && selectedText.length <= 4000;
  const canAssociate = (mode === "edit" || mode === "read" && !changed) && !busy && !conflict && selection.version === versionId && !!selectedText.trim() && selectedText.length <= 4000;
  const currentRange = () => ({version_id:versionId!, start:selection.start, end:selection.end});
  const noteError = addNote.error ?? updateNote.error ?? panel.error;
  const notes = panel.data?.notes ?? [];

  const marks = useMemo(() => {
    const byParagraph = new Map<number,number>();
    if ((changed && !reviewingBaseline) || panel.data?.version?.id !== versionId) return byParagraph;
    for (const note of panel.data?.notes ?? []) {
      const {start,end} = note.location;
      if (note.resolved || start === null || end === null) continue;
      const part = paragraphs.find(part => part.end > start && part.start < end);
      if (part) byParagraph.set(part.start,(byParagraph.get(part.start) ?? 0)+1);
    }
    return byParagraph;
  },[changed,reviewingBaseline,panel.data,versionId,paragraphs]);
  // 文案段落变更与应用状态（界面只用颜色提示，不显示特征符）：只在查看已保存的当前版本时生效，
  // 本地编辑草稿期间段落边界可能和已保存版本不一致，不强行套用标记。
  const scriptMarks = useMemo(() => {
    const byParagraph = new Map<number, ParagraphMark["mark"]>();
    if ((changed && !reviewingBaseline) || panel.data?.version?.id !== versionId) return byParagraph;
    for (const { start, mark } of panel.data?.paragraph_marks ?? []) byParagraph.set(start, mark);
    return byParagraph;
  },[changed,reviewingBaseline,panel.data,versionId]);
  const visibleNotes = noteScope && (!changed || reviewingBaseline) ? notes.filter(note => note.location.start !== null && note.location.end !== null &&
    note.location.start < noteScope.end && note.location.end > noteScope.start) : notes;
  const startNote = () => {
    storeNoteDraft({range:{...currentRange(),quote:selectedText},body:noteBody,resources:noteDraft?.resources});
    showReview(true);
    requestAnimationFrame(() => noteInput.current?.focus());
  };
  const startAssociation = () => {
    if (!canAssociate) return;
    const {start,end}=selection;
    const existing = !changed && panel.data?.version?.id === versionId
      ? notes.find(note => note.references && !note.text && note.location.start === start && note.location.end === end)
      : undefined;
    saveReferences.reset();
    setReferenceDraft({start,end,quote:selectedText,script:text,version:versionId,choices:referenceChoices(existing?.references),existing});
    showReview(true);
    requestAnimationFrame(()=>document.getElementById(group+"-associate-title")?.focus());
  };
  const recordPosition = () => {
    const area = editor.current;
    if (!area) return;
    const offset = editRange?.start ?? 0;
    const next = {start:area.selectionStart+offset,end:area.selectionEnd+offset,scroll:area.scrollTop};
    const previous = position.current;
    setSelection(current => current.version===versionId && current.start===next.start && current.end===next.end ? current
      : {start:next.start,end:next.end,version:versionId});
    if (next.start === previous.start && next.end === previous.end && next.scroll === previous.scroll) return;
    position.current = next;
    writeLocal(key+".position",next);
  };
  useLayoutEffect(() => {
    const area = editor.current;
    if (!area) return;
    const offset = editRange?.start ?? 0;
    area.setSelectionRange(Math.max(0,position.current.start-offset),Math.max(0,position.current.end-offset));
    if (!editRange) area.scrollTop = position.current.scroll;
    recordPosition();
  }, [key,mode,editRange?.start]);

  useEffect(() => {
    const area = editor.current;
    if (!area) return;
    area.addEventListener("selectionchange",recordPosition);
    return () => area.removeEventListener("selectionchange",recordPosition);
  },[mode,editRange?.start,versionId]);

  useEffect(() => {
    if (mode !== "read" || reviewingBaseline) return;
    const readSelection = () => {
      const host = manuscript.current, range = window.getSelection();
      if (!host || !range?.rangeCount) return;
      const { startContainer, startOffset, endContainer, endOffset } = range.getRangeAt(0);
      const start = readerOffset(host,startContainer,startOffset), end = readerOffset(host,endContainer,endOffset);
      if (start !== null && end !== null) setSelection({start,end,version:versionId});
    };
    document.addEventListener("selectionchange",readSelection);
    return () => document.removeEventListener("selectionchange",readSelection);
  },[mode,versionId,reviewingBaseline]);

  function locate(note:TextNote) {
    const { start, end } = note.location;
    if (start === null || end === null) return;
    if (mode === "edit" && !editRange && editor.current) {
      selectText(editor.current,start,end);
      recordPosition();
      return;
    }
    const part = paragraphs.find(part => part.end > start && part.start < end);
    if (!part) return;
    showMode("read");
    setLocated({start,end,version:versionId});
    goToPart(part.start);
  }

  const canSave = !busy && !conflict && changed && !!text.trim() && !!reason.trim();
  const compareWithDraft = compareDraft || !history;
  const openCompare = (withDraft: boolean) => { setCompareDraft(withDraft);showMode("compare"); };
  const inputBody = <textarea ref={editor} className="text-editor-body" aria-label={localEdit ? "本段正文" : "文案正文"}
    rows={localEdit ? Math.min(9,Math.max(3,Math.ceil((localEdit.end-localEdit.start)/35))) : 14}
    value={localEdit ? text.slice(localEdit.start,localEdit.end) : text} readOnly={busy}
    onChange={event => {
      const body = event.target.value;
      if (localEdit) {
        edit(text.slice(0,localEdit.start)+body+text.slice(localEdit.end),reason);
        setEditRange({start:localEdit.start,end:localEdit.start+body.length});
      } else edit(body,reason);
      recordPosition();
    }} onSelect={recordPosition} onScroll={recordPosition} onBlur={recordPosition} />;
  const saveControls = <div className="text-editor-save">
    <label><span>修改原因</span><input placeholder="写下本次修改的原因" aria-label="修改原因" value={reason} readOnly={busy} onChange={event => edit(text,event.target.value)} /></label>
    <div className="text-editor-row">
      <button type="submit" className="app-button is-primary" disabled={!canSave}><Icon name="save"/>保存为新版本</button>
      {draft ? <button type="button" className="app-button is-danger" disabled={busy} onClick={() => {
        if (!discardArmed) {setDiscardArmed(true);return;}
        storeDraft(null);showMode("edit");setDiscardArmed(false);setNotice("已返回当前保存版本");
      }}>{discardArmed ? "确认丢弃草稿" : "放弃草稿"}</button> : null}
    </div>
  </div>;

  const directionGraph = <ScriptDirectionGraph graph={relationGraph.data?.graph} status={relationGraph.data?.status}
    version={latest?.version_no??null} projectId={projectId} versionId={versionId} changed={changed} pending={generateGraph.isPending}
    error={generateGraph.error?.message??(relationGraph.isError?"暂时无法读取已有图谱。":undefined)}
    onGenerate={()=>generateGraph.mutate()}/>;
  const fullEdit = mode==="edit" && !localEdit;
  const assistHint = selectionSize > textAssistLimits.selection ?
        `选段过长，请缩小到 ${textAssistLimits.selection} 字符以内。` : tooManySkills ?
        `整稿和局部各支持 ${textAssistLimits.skills} 个 Skill，请减少关联项。` : panel.isError ?
        "暂时无法读取已挂接的 Skill，请刷新后重试。" : assistSkills.manuscript.length ?
        "已选整稿 Skill，在线处理会将全文发送给 Codex。" : fullEdit ?
        "运行指令会发送该条要求与引用材料。" : "";
  const editBody=localEdit ? <label>本段正文{inputBody}</label> : reference ? <>{inputBody}{saveControls}</> :
    <ScriptProgram graph={directionGraph} graphReady={!!relationGraph.data?.graph} paragraphs={paragraphs}
      footer={saveControls} editor={editor} text={text} range={{start:selectionStart,end:selectionEnd}} rows={programRows}
      disabled={busy||conflict} storageIssue={programIssue}
      onChange={storeProgram}
      onLocate={s=>{
        if (!editor.current) return;
        selectText(editor.current,s.start,s.end);
        recordPosition();
        editor.current.scrollIntoView({block:"nearest"});
      }}
      canRun={r=>!!r.span && selectionStart===r.span.start && selectionEnd===r.span.end && (r.action==="rewrite"?canRewrite:canAssist)}
      onRun={r=>{if(r.action==="rewrite"||r.action==="diagnose")void assistSelection(r.action,r);}}
    >{inputBody}</ScriptProgram>;
  const noteButton = <button type="button" className="app-button text-focus-action" onClick={startNote}
    disabled={!canAttach} aria-label="批注所选文字"><Icon name="note"/>
    <span className="ms-wide">批注所选文字</span><span className="ms-brief">批注</span>
  </button>;
  const paperSurface = (manuscriptSurface:ReactNode) => reference ? manuscriptSurface : <div className="manuscript-stack" aria-label="叠放稿纸" data-front={mode}>
    {(["read","edit"] as const).map(sheet => {
      const front = mode === sheet;
      const name = sheet === "read" ? (latest && latest.version_no > 1 ? "原稿" : "初稿") : "改稿";
      const status = sheet === "read" ? (latest ? "已保存 · V"+latest.version_no : "尚未保存")
        : (draft ? "未提交" : "工作稿");
      const preview = sheet === "read" ? saved : text;
      return <section key={sheet} className="manuscript-sheet" data-sheet={sheet} data-front={front} aria-label={front ? name : undefined}>
        {front ? <header className="manuscript-sheet-edge">
          <strong>{name}</strong><small>{status}</small>
          <span className="desk-code">FORM / {String(projectId).padStart(3,"0")}</span>
        </header> : <button type="button" className="manuscript-sheet-edge" aria-label={"翻到"+name}
          onClick={() => {
            showMode(sheet);
            requestAnimationFrame(() => document.getElementById(group+"-front-paper")?.focus({preventScroll:true}));
          }}><strong>{name}</strong><small>{status}</small><span aria-hidden="true">↗</span></button>}
        {front ? <div id={group+"-front-paper"} className="manuscript-sheet-content" tabIndex={-1}>
          {manuscriptSurface}
        </div> : <div className="manuscript-sheet-preview" aria-hidden="true" inert>{preview.slice(0,360)}</div>}
      </section>;
    })}
  </div>;
  return <section className="text-editor" data-view={mode} data-text-focus={(!reference && contextual) || undefined} aria-label="文案编辑">
    <header className="text-editor-header">
      <div className="ms-identity">
        <span className="desk-logo" aria-hidden="true">FORMA.</span>
        <div><h3 title={title}>{title || "文案"}</h3>
          <p className="text-editor-muted">{latest ? "v"+latest.version_no : "尚无版本"} · {paragraphs.length} 段 · {Array.from(paperText).length} 字符</p>
        </div>
      </div>
      <fieldset className="text-editor-views">
        <legend className="text-editor-sr-only">文案视图</legend>
        {(Object.keys(views) as View[]).map(view => <label key={view}>
          <input type="radio" name={group} checked={mode===view} onChange={() => view==="compare" ? openCompare(changed) : showMode(view)}/>
          <span>{views[view]}</span>
        </label>)}
      </fieldset>
      <div className="ms-links">
        {mode !== "compare" && <>
          {reference && selectionSize>0 && noteButton}
          <button type="button" className="app-button" id={group+"-review-button"} aria-expanded={reviewOpen} aria-controls={group+"-review"}
            onClick={() => {
              showReview(!reviewOpen);
              if (!reviewOpen) requestAnimationFrame(()=>document.getElementById(group+"-review-title")?.focus());
            }}><Icon name="review"/>文字批注{mode==="read" && notes.length ? " · "+notes.filter(note=>!note.resolved).length : ""}</button>
          {mode === "edit" && changed ? <button type="button" className="app-button"
            onClick={() => openCompare(true)}>对照编辑稿</button> : null}
          {paragraphs.length && (mode === "read" || localEdit) ? <button type="button" className="app-button"
            aria-expanded={showOutline} aria-controls={group+"-outline"} onClick={() => setShowOutline(open => !open)}><Icon name="outline"/>段落目录</button> : null}
        </>}
      </div>
      <span className="ms-notice" role="status">{draft ? (storageIssue ? "草稿保留在当前页面会话" : "草稿已暂存") : notice}</span>
    </header>
    {!reference && mode !== "compare" ? <div className="text-editor-assist">
      <div className="ms-tools">
        <div className="text-editor-row" role="group" aria-label="选段处理" aria-describedby={assistHint ? group+"-assist-hint" : undefined}>
          <button type="button" ref={assistTrigger} className="app-button" disabled={!canAssist} onClick={() => void assistSelection("diagnose")} aria-label="诊断选段"><Icon name="scan"/><span className="ms-wide">诊断选段</span><span className="ms-brief">诊断</span></button>
          <button type="button" className="app-button text-focus-action" disabled={!canRewrite} onClick={() => void assistSelection("rewrite")} aria-label="生成改写草稿"><Icon name="edit"/><span className="ms-wide">生成改写草稿</span><span className="ms-brief">改写</span></button>
          {noteButton}
          {canAssociate || referenceDraft ? <button type="button" className="app-button" disabled={!canAssociate}
            aria-expanded={reviewOpen && referenceDraft !== null} aria-controls={group+"-review"} onMouseDown={event=>event.preventDefault()} onClick={startAssociation} aria-label="挂参考"><Icon name="link"/><span className="ms-wide">挂参考</span><span className="ms-brief">挂参考</span></button> : null}
        </div>
        <details className="rewrite-skill-picker" onToggle={event => setRewritePickerOpen(event.currentTarget.open)}>
          <summary>改写 Skill{defaultRewriteSkill ? ` · 默认：${defaultRewriteSkill.name}` : defaultRewriteSlug ? " · 已设默认" : ""}</summary>
          <div className="skill-picker-fields">
            <p className="skill-picker-hint">默认 Skill 只用于改写选段。整稿 Skill 和已挂接的参考保持不变。</p>
            <label htmlFor={group+"-rewrite-skill"}>本次改写 Skill</label>
            <div className="skill-picker-row">
              <select id={group+"-rewrite-skill"} value={rewriteOverride ?? ":default"}
                disabled={saveRewriteDefault.isPending || assistance?.status === "pending"}
                onChange={event => { saveRewriteDefault.reset(); setRewriteOverride(event.target.value === ":default" ? null : event.target.value); }}>
                <option value=":default">使用默认{defaultRewriteSkill ? ` · ${defaultRewriteSkill.name}` : " · 未选用可用 Skill"}</option>
                <option value="">本次不追加</option>
                {rewriteOverride && rewriteCatalog.isSuccess && !chosenRewriteSkill ? <option value={rewriteOverride}>此 Skill 已不可用</option> : null}
                {rewriteChoices.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}
              </select>
              <button type="button" className="app-button" disabled={!preferences.isSuccess || rewriteOverride === null ||
                Boolean(rewriteOverride && !chosenRewriteSkill) || (rewriteOverride || null) === defaultRewriteSlug ||
                saveRewriteDefault.isPending || assistance?.status === "pending"}
                onClick={() => saveRewriteDefault.mutate({ default_rewrite_skill: rewriteOverride || null }, { onSuccess: () => setRewriteOverride(null) })}>
                {saveRewriteDefault.isPending ? "正在保存…" : rewriteOverride === "" ? "清除默认" : "设为默认"}
              </button>
            </div>
            {rewriteCatalog.isError || preferences.isError ? <p role="alert">暂时无法读取改写设置。<button type="button" className="app-button"
              onClick={() => { void preferences.refetch(); void rewriteCatalog.refetch(); }}>重试</button></p> : null}
            {saveRewriteDefault.isError ? <p role="alert">{saveRewriteDefault.error.message}</p> : null}
          </div>
        </details>
        <SkillPicker label="整稿 Skill" selected={skillSlugs} maximum={textAssistLimits.skills}
          description="先确立整稿要求，再按已挂接的段落或选段 Skill 细化。选择随当前标签页暂存。"
          onAdd={slug => updateSkills([...skillSlugs, slug])} onRemove={slug => updateSkills(skillSlugs.filter(item => item !== slug))} />
      </div>
      {protectedRange&&selectionSize>0?<p role="status">选区含 @保留 范围，已禁止 AI 改写。可在全文改稿中调整。</p>:null}
      {assistHint && <p className="text-editor-muted" id={group+"-assist-hint"}>{assistHint}</p>}
      {rewriteUnavailable ? <p className="text-editor-muted" role="status">所选改写 Skill 已不可用，本次会跳过它。</p> : null}
      {rewriteOverLimit && !tooManySkills ? <p className="text-editor-muted" role="status">选段 Skill 已满，请选择「本次不追加」或减少关联项。</p> : null}
      {assistSkills.excerpt.length ? <p className="text-editor-muted">当前选段关联 {assistSkills.excerpt.length} 个局部 Skill。</p> : null}
      {assistance ? <section id={group+"-result"} className="text-editor-assist-result" aria-label="选段处理结果">
        <div className="text-editor-row">
          {assistance.status === "pending" ? <><progress aria-label="正在处理选段" /> <span>正在处理选段</span></> : <h4>选段处理结果</h4>}
          <button type="button" className="app-button" onClick={closeAssistance}>{assistance.status === "pending" ? "取消处理" : "关闭结果"}</button>
        </div>
        {assistance.status === "error" ? <p role="alert">{assistance.message}</p> : null}
        {assistance.status === "ready" ? <>
          <p className="text-editor-muted" role="status">{assistStale ?
            "正文、指令、版本、风格或追加 Skill 已有更新，请重新处理选段。" : "选段处理完成。"}</p>
          <p className="text-editor-muted">{assistance.result.source === "model" ? "Codex · 叙事语义网络" : "本地文稿规则"}</p>
          {assistance.result.skill_references?.length ? <p className="text-editor-muted">
            追加参考 · {assistance.result.skill_references.map(skill => `${skill.name}（${skill.source === "builtin" ? "内置 Skill 节选" : skill.source === "installed" ? "本机指南节选" : "登记说明"}）`).join("、")}
          </p> : (assistance.target.skills.manuscript.length || assistance.target.skills.excerpt.length) && assistance.result.source === "local" ? <p className="text-editor-muted">本地规则未使用已选 Skill。</p> : null}
          {assistance.result.notice ? <p>{assistance.result.notice}</p> : null}
          <h4>原选段</h4>
          <blockquote>{assistance.target.script.slice(assistance.target.start, assistance.target.end)}</blockquote>
          {assistance.result.findings.length ? <ul>{assistance.result.findings.map(({ dimension, quote, suggestion }, index) =>
            <li key={index}><strong>{dimension}</strong>{quote ? <> · <q>{quote}</q></> : null}<p>{suggestion}</p></li>)}</ul> : assistance.result.notice && assistance.result.source==="local" ? null : <p>未发现需要单独指出的问题。</p>}
          {assistance.result.rewrite ? <>
            <h4>改写草稿</h4>
            <pre>{assistance.result.rewrite}</pre>
            {assistance.result.changes.length ? <ul>{assistance.result.changes.map((change, index) => <li key={index}>{change}</li>)}</ul> : null}
            <div className="text-editor-row">
              <button type="button" className="app-button is-primary text-focus-action" disabled={assistStale || conflict || busy} onClick={applyAssistance}>应用到草稿</button>
            </div>
          </> : assistance.target.mode === "rewrite" ? <p>这次处理未生成可替换的草稿。可以按上面的建议手动编辑。</p> : null}
        </> : null}
      </section> : null}
    </div> : null}
    {conflict ? <div className="text-editor-alert" role="status">
      <p>正文已有更新。请对照当前版，核对草稿后再保存。</p>
      <div className="text-editor-row"><button type="button" className="app-button" onClick={() => openCompare(true)}>对照当前版与草稿</button>
      {mode==="compare" && compareWithDraft ? <button type="button" className="app-button" onClick={() => storeDraft({base:versionId,script:text,reason})}>保留草稿并采用当前版本为基准</button> : null}</div>
    </div> : null}

    {mode==="read" && typographyGroups.size>0 ? <div className="text-editor-typesetting" role="group" aria-label="排版试演">
      <span className="text-editor-typesetting-title">排版试演</span>
      <button type="button" aria-pressed={!keepUnits} onClick={()=>setKeepUnits(false)}>原排版</button>
      <button type="button" aria-pressed={keepUnits} onClick={()=>setKeepUnits(true)}>数字与单位同行</button>
      <small>只改读稿换行，正文和批注不变。</small>
    </div> : null}
    <form className="text-editor-form" onSubmit={event => {event.preventDefault();if (canSave) save.mutate();}}
      onKeyDown={event => {if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && !event.nativeEvent.isComposing) {event.preventDefault();if (canSave) save.mutate();}}}>
      {mode==="compare" ? <section className="text-editor-history" aria-label="文案版本对照">
        <div className="text-editor-row">
          {versions.length > 1 ? <label>历史版本<select aria-label="选择历史版本" value={compareWithDraft ? "" : history?.id ?? ""} onChange={event => {
            setCompareId(Number(event.target.value));setCompareDraft(false);setRestoreArmed(false);
          }}><option value="" disabled>选择版本</option>{versions.slice(1).map(version => <option value={version.id} key={version.id}>v{version.version_no} · {version.change_reason}</option>)}</select></label> : null}
          {changed && !compareWithDraft ? <button type="button" className="app-button" onClick={() => openCompare(true)}>对照编辑稿</button> : null}
        </div>
        {compareWithDraft && changed ? <TextDifference before={saved} after={text} left={"当前 v"+(latest?.version_no ?? "—")} right="编辑稿" />
          : history ? <>
            <p className="text-editor-muted">v{history.version_no} · {history.change_reason}{history.source_version_no ? " · 恢复自 v"+history.source_version_no : ""}</p>
            {historyDocument.isError ? <p role="alert">历史正文读取失败。<button type="button" className="app-button" onClick={()=>void historyDocument.refetch()}>重试</button></p>
              : historyDocument.data ? <>
                <TextDifference before={normalizeScript(historyDocument.data.script)} after={saved} left={"历史 v"+history.version_no} right={"当前 v"+latest?.version_no} />
                <details><summary>查看历史正文</summary><pre>{normalizeScript(historyDocument.data.script)}</pre></details>
              </> : <p role="status">正在读取历史正文…</p>}
            <button type="button" className="app-button" disabled={!!draft || busy} onClick={() => restoreArmed ? restore.mutate(history.id) : setRestoreArmed(true)}>
              {restoreArmed ? "确认以 v"+history.version_no+" 创建新版本" : "恢复为新版本"}
            </button>
          </> : <p className="text-editor-muted">保存新版本后可查看两版改动。</p>}
      </section> : paperSurface(<div className={reference?"m-3 min-w-0":fullEdit?"text-editor-with-graph has-program":"text-editor-with-graph"}>
        <div className="text-editor-main">{mode==="edit" && !localEdit ? editBody
        : <div className="text-editor-spread" data-outline-hidden={!showOutline || undefined}>
          {paragraphs.length ? <details id={group+"-outline"} className="text-editor-outline" hidden={!showOutline} open>
            <summary>段落目录</summary><div className="desk-index">PROJECT / {String(projectId).padStart(3,"0")}<b>{projectName}</b></div>
            <nav aria-label="段落目录"><ol>{paragraphs.map((part,index) => <li key={part.start}>
              <button type="button" aria-current={activePart===part.start ? "location" : undefined}
                onClick={() => mode==="edit" ? editPart(part) : goToPart(part.start)}><span>{index+1}.</span> {part.title}</button>
            </li>)}</ol></nav>
          </details> : null}
          <article className="text-editor-manuscript" ref={manuscript} aria-label="读稿正文">
            {(reference || localEdit) && <div className="manuscript-paper-tab" aria-hidden="true">
              <span>{reference ? "参考稿" : localEdit ? "改稿 · 本段" : latest?.version_no === 1 ? "初稿 · 正文" : "读稿 · 已保存正文"}</span>
              <span>{latest ? "V"+latest.version_no : "纸稿"}</span>
            </div>}
            {!reference && <div className="desk-heading">
              <div><small>MANUSCRIPT　/　{latest ? "V."+String(latest.version_no).padStart(2,"0") : "DRAFT"}</small>
              <h4>{projectName||title}</h4></div>
              <span>{views[mode]}</span>
            </div>}
            {visible.map(part => {
              const count = marks.get(part.start) ?? 0;
              const scriptMark = reference ? undefined : scriptMarks.get(part.start);
              const change = scriptMark && (scriptMark[0] === "+" ? "new" : "rewrite");
              const application = scriptMark && (scriptMark[1] === "!" ? "pending" : "applied");
              const markDescription = scriptMark
                ? `${change === "new" ? "新增" : "改写"}，${application === "pending" ? "待设计空间采用" : "已在设计空间采用"}`
                : undefined;
              const editing = localEdit && part.start===localEdit.start;
              return <section key={part.start} className="text-editor-paragraph" data-paragraph={part.start} data-active={activePart===part.start}
                data-change={change} data-apply={application} data-paper-edited={savedPaperPart===part.start || undefined}
                aria-description={markDescription} title={markDescription}
                tabIndex={-1}>
                {editing ? <div className="text-editor-part-edit">
                  {editBody}<div className="text-editor-row">
                    <button type="button" className="app-button" onClick={() => backToPaper(part.start)}>返回读稿</button>
                    <button type="button" className="app-button" onClick={() => {showMode("edit");requestAnimationFrame(()=>editor.current?.focus());}}>编辑全文</button>
                  </div></div>
                  : <><p data-text-start={part.start} onDoubleClick={event=>{
                      // Preserve normal double-click text selection for annotation/copy.
                      if(mode==="read"&&!reviewingBaseline&&event.altKey){event.preventDefault();editPart(part);}
                    }}>{highlighted(part, (!changed || reviewingBaseline) && located?.version===versionId ? located : null, keepUnits ? typographyGroups.get(part.start) : undefined)}</p>
                    <div className="text-editor-margin">
                      {count ? <button type="button" className="text-editor-pin" aria-label={"查看本段 "+count+" 条批注"} title="查看本段批注"
                        onClick={() => {
                          showReview(true,part);setActivePart(part.start);
                          requestAnimationFrame(() => document.getElementById(group+"-review-title")?.focus());
                        }}>{count}</button> : null}
                      {!reviewingBaseline && <button type="button" className="text-editor-edit-part" title="编辑本段（正文 Alt+双击也可）" onClick={() => editPart(part)}>编辑本段</button>}
                    </div></>}
              </section>;
            })}
            {!visible.length ? <p className="text-editor-muted">还没有正文。切换到「改稿」开始写作。</p> : null}
          </article>
        </div>}</div>
        {!reference && !fullEdit && directionGraph}
      </div>)}
      {localEdit || (mode==="compare" && !!draft) ? saveControls : null}
      {save.error || restore.error ? <p role="alert">{(save.error ?? restore.error)?.message}</p> : null}
    </form>

    <aside id={group+"-review"} className="text-editor-review" aria-label="文字批注" hidden={!reviewOpen || mode==="compare"}>
      <div className="text-editor-row"><h4 id={group+"-review-title"} tabIndex={-1}>{noteScope && !changed ? "本段批注" : "文字批注"}</h4>
        {noteScope && !changed ? <button type="button" className="app-button" onClick={() => showReview(true)}>查看全部批注</button> : null}
        <button type="button" className="app-button" onClick={() => {
            showReview(false);
            requestAnimationFrame(()=>document.getElementById(group+"-review-button")?.focus());
          }}>收起批注</button>
      </div>
      {referenceDraft && mode !== "compare" ? <form className="text-editor-form text-editor-association"
        aria-labelledby={group+"-associate-title"} onSubmit={event=>{
          event.preventDefault();
          if (!busy && !referenceStale) saveReferences.mutate();
        }}>
        <h4 id={group+"-associate-title"} tabIndex={-1}>给选段挂参考</h4>
        <blockquote>{referenceDraft.quote}</blockquote>
        <TextSelectionReferenceFields key={`${referenceDraft.version}-${referenceDraft.start}-${referenceDraft.end}`}
          value={referenceDraft.choices} onChange={choices=>setReferenceDraft({...referenceDraft,choices})} />
        {referenceStale ? <p role="status">正文已更新，请重新选择要关联的文字。</p> : null}
        {saveReferences.error ? <p role="alert">{saveReferences.error.message}</p> : null}
        <div className="text-editor-row">
          <button type="submit" className="app-button is-primary" disabled={busy || referenceStale ||
            !(referenceDraft.existing || referenceDraft.choices.skills.length || referenceDraft.choices.resources.length || referenceDraft.choices.guides.length)}>
            {changed ? "保存新版本并关联" : "保存选段关联"}
          </button>
          <button type="button" className="app-button" disabled={saveReferences.isPending} onClick={()=>{
            setReferenceDraft(null);
            saveReferences.reset();
            requestAnimationFrame(()=>editor.current?.focus({preventScroll:true}));
          }}>取消关联</button>
        </div>
      </form> : null}
      {rangeDraft ? <form className="text-editor-form" onSubmit={event => {event.preventDefault();if (noteBody.trim()) addNote.mutate(rangeDraft);}}>
        <blockquote>{rangeDraft.quote}</blockquote>
        <label>批注内容<textarea ref={noteInput} aria-label="批注内容" rows={3} value={noteBody} maxLength={4000} onChange={event => storeNoteDraft({range:rangeDraft,body:event.target.value,resources:noteDraft?.resources})} /></label>
        <CreativeSuggestions projectId={projectId} label="文稿批注建议" input={creativeContext("text", "文稿选段", rangeDraft.quote)}
          onChoose={option => {
            const body = appendCreativeNote(noteBody,option.text);
            if (body.length > 4000) return false;
            storeNoteDraft({range:rangeDraft,body,resources:noteDraft?.resources});
          }} />
        <DesignResourcePicker resources={noteDraft?.resources??[]} label="引用声音采样" onlyKind="sound" maximum={12}
          onChange={resources=>storeNoteDraft({range:rangeDraft,body:noteBody,resources})}/>
        <div className="text-editor-row"><button type="submit" className="app-button is-primary" disabled={!noteBody.trim() || addNote.isPending || rangeDraft.version_id !== versionId}>保存批注</button>
          <button type="button" className="app-button" onClick={() => storeNoteDraft(null)}>取消</button></div>
        {rangeDraft.version_id !== versionId ? <p className="text-editor-muted">正文已更新，请重新选择批注范围。</p> : null}
      </form> : null}
      {noteError ? <p role="alert">{noteError.message}</p> : null}
      {!visibleNotes.length && !rangeDraft && !referenceDraft && !panel.isPending ? <p className="text-editor-muted">暂无文字批注。</p> : null}
      <div className="text-editor-notes">{visibleNotes.map(note => <NoteCard key={note.id} note={note} draftKey={key+".reply."+note.id} canAttach={canAttach}
        pending={updateNote.isPending}
        onLocate={panel.data?.version?.id === versionId && !changed && note.location.start !== null ? () => locate(note) : undefined}
        onUpdate={(operation,success) => updateNote.mutate({note,operation:operation === "reattach" ? {kind:"reattach",range:currentRange()} : operation},{onSuccess:success})}
      />)}</div>
    </aside>
  </section>;
}
