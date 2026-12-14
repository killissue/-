import { z } from "zod";
import { locateQuote } from "../../shared/text-review";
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
    before:z.string(), after:z.string() }).nullable()
})).max(200);
export type Instruction = z.infer<typeof programSchema>[number];
export function anchor(text:string, {start,end}:ScriptSpan) {
  return { start, quote:text.slice(start,end), before:text.slice(Math.max(0,start-32),start), after:text.slice(end,end+32) };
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
  const rows = entries.map(e=>{
    const parsed=parse(e.code);
    const pos=e.at && locateQuote(e.at,text);
    const span=pos?.start!=null ? {start:pos.start,end:pos.end} : null;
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
