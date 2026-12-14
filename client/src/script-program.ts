import { z } from "zod";
import type { ScriptSpan } from "../../shared/script-paragraphs";

// Symbol, presentation and allowed action are declared together. Templates are data, never executable code.
export const commands = [
  {token:"@查", title:"查证", ink:"violet", action:"diagnose", hint:"根据资料核对说法"},
  {token:"@改", title:"改写", ink:"blue", action:"rewrite", hint:"缩短这句话"},
  {token:"@保留", title:"保护", ink:"red", action:"protect", hint:""},
  {token:"//", title:"批注", ink:"grey", action:"comment", hint:"个人备注"},
  {token:"#", title:"资料", ink:"green", action:"source", hint:"名称 原文摘录"}
] as const;
export const sourceKind = commands.findIndex(c=>c.action==="source");
export function completions(input:string, rows:Row[]){
  if(/^@\S*$/.test(input))return commands.filter(c=>c.token.startsWith(input)).map(c=>({
    label:c.token, value:c.token+(c.action==="protect"?"":" "), ink:c.ink,
  }));
  const part=input.match(/\s(#[^\s]*)$/)?.[1];
  if (!part || !["diagnose","rewrite"].includes(parse(input).action??""))return [];
  return rows.filter(r=>r.action==="source"&&r.head.startsWith(part)).map(r=>({
    label:r.head, value:input.slice(0,-part.length)+r.head+" ", ink:commands[sourceKind]!.ink,
  }));
}
const code = z.string().min(1).max(1000);
export const programSchema = z.array(z.object({
  id: z.string(), code,
  at: z.object({ start:z.number().int().nonnegative(), quote:z.string().min(1).max(2400),
    before:z.string(), after:z.string(),
    document:z.string().optional(), detached:z.literal(true).optional() }).nullable()
})).max(200);
export type Instruction = z.infer<typeof programSchema>[number];
type Anchor = NonNullable<Instruction["at"]>;

// A revision fingerprint is only an identity check, not a relocation heuristic.
function documentKey(text:string) {
  let a=2166136261, b=0x85ebca6b;
  for(let i=0;i<text.length;i++) {
    const unit=text.charCodeAt(i);
    a=Math.imul(a^unit,16777619);
    b=Math.imul(b^unit,0x5bd1e995);
  }
  return `${text.length}:${a>>>0}:${b>>>0}`;
}
function bind(text:string,{start,end}:ScriptSpan,document:string):Anchor {
  return { start,quote:text.slice(start,end),before:text.slice(Math.max(0,start-32),start),after:text.slice(end,end+32),document };
}
export function anchor(text:string,span:ScriptSpan) {
  return bind(text,span,documentKey(text));
}
function programSpan(at:Anchor,text:string,key:string):ScriptSpan|null {
  const end=at.start+at.quote.length;
  if(at.document) return at.document===key&&text.slice(at.start,end)===at.quote ? {start:at.start,end} : null;
  if(at.detached) return null;
  // Legacy drafts did not save a revision identity. Require the recorded context
  // and a single match; a lone copy of the quote is not evidence of identity.
  const witness=at.before+at.quote+at.after;
  if(!at.before&&!at.after) return text===at.quote ? {start:0,end:text.length} : null;
  const found=text.indexOf(witness);
  if(found<0||text.indexOf(witness,found+1)>=0)return null;
  const start=found+at.before.length;
  return {start,end:start+at.quote.length};
}

export function rebaseProgram(entries:Instruction[],before:string,after:string) {
  if(before===after || !entries.some(e=>e.at)) return entries;
  const oldKey=documentKey(before), newKey=documentKey(after);
  const limit=Math.min(before.length,after.length);
  let prefix=0,suffix=0;
  while(prefix<limit&&before[prefix]===after[prefix])prefix++;
  while(suffix<limit&&before[before.length-suffix-1]===after[after.length-suffix-1])suffix++;
  const delta=after.length-before.length;
  // Overlap means the same edit could be placed more than one way (e.g.
  // deleting one of two adjacent identical phrases). Keep only ranges outside
  // every possible placement of that edit.
  const overlap=Math.max(0,prefix+suffix-limit);
  const unchangedPrefix=prefix-overlap, unchangedSuffix=before.length-suffix+overlap;
  return entries.map(e=>{
    if(!e.at)return e;
    const span=programSpan(e.at,before,oldKey);
    if(!span)return e;
    const move=span.end<=unchangedPrefix?0:span.start>=unchangedSuffix?delta:null;
    return {...e,at:move===null
      ? {...bind(before,span,oldKey),detached:true as const}
      : bind(after,{start:span.start+move,end:span.end+move},newKey)};
  });
}
export function parse(line:string) {
  const [head="", ...words] = line.trim().split(/\s+/);
  const kind = head.startsWith("#") ? sourceKind : commands.findIndex(c=>c.token===head);
  const command=commands[kind];
  const action=command?.action;
  const refs = action==="diagnose" || action==="rewrite" ? [...new Set(words.filter(w=>w.startsWith("#")))] : [];
  const message = words.filter(w=>!refs.includes(w)).join(" ");
  const error = kind<0 ? "先写指令名，用空格隔开内容" :
    action==="source" && !/^#[\p{L}\d_-]{1,32}$/u.test(head) ? "资料名示例：#采访" :
    !message && action!=="protect" ? "请补充内容" : /[\r\n]/.test(line) ? "每次只写一条" : "";
  return {kind, action, head, refs, message, error};
}
export function overlap(a:ScriptSpan,b:ScriptSpan) { return a.start<b.end && b.start<a.end; }
export function resolveProgram(entries:Instruction[], text:string) {
  const library = new Map<string,string>();
  for(const e of entries){
    const p=parse(e.code);
    if(!e.at && p.action==="source"&&!p.error) library.set(p.head,e.code);
  }
  const key=entries.some(e=>e.at?.document)?documentKey(text):"";
  const rows = entries.map(e=>{
    const parsed=parse(e.code);
    const span=e.at ? programSpan(e.at,text,key) : null;
    const refs=parsed.refs.map(name=>library.get(name)??"");
    const missing=parsed.refs.filter(name=>!library.has(name));
    const error=parsed.error || (e.at && !span ? "待重新关联" : missing.length ? "缺少 "+missing.join(" ") : "");
    return {...e,...parsed,refs,span,error};
  });
  for(const r of rows) {
    const span=r.span;
    if(span && r.action==="rewrite" && !r.error && rows.some(x=>x.action==="protect" && x.span && overlap(span,x.span))) r.error="与保护范围重叠";
  }
  return rows;
}
export type Row=ReturnType<typeof resolveProgram>[number];
