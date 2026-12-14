import {useLayoutEffect,useMemo,useRef,useState, type RefObject,type ReactNode} from "react";
import {anchor,commands,parse,completions,sourceKind, type Instruction,type Row} from "./script-program";
import {ManuscriptIcon as Icon} from "./ManuscriptIcon";
import type {ScriptSpan,ScriptParagraph} from "../../shared/script-paragraphs";
import "./script-program.css";

const panels = {commands:"指令与资料",outline:"段落目录",graph:"编导图谱"} as const;
type Panel = keyof typeof panels;
type Props={
  graph:ReactNode; graphReady:boolean; paragraphs:ScriptParagraph[]; footer:ReactNode;
  text:string; range:ScriptSpan; rows:Row[]; children:ReactNode;
  editor:RefObject<HTMLTextAreaElement|null>; onChange:(items:Instruction[])=>void;
  onLocate:(span:ScriptSpan)=>void; onRun:(item:Row)=>void;
  canRun:(item:Row)=>boolean; storageIssue?:boolean; disabled?:boolean;
};
function Tokens({line}:{line:string}) {
  const p=parse(line);
  return <>{line.split(/(\s+)/).map((s,i)=>
    <span key={i} data-ink={i===0?p.kind:s.startsWith("#")&&p.refs.includes(s)?sourceKind:undefined}>{s}</span>)}</>;
}
function lines(text:string,rows:Row[],active:string) {
  let offset=0;
  const ranges=rows.filter(r=>r.span).sort((a,b)=>Number(b.id===active)-Number(a.id===active) || Number(b.action==="protect")-Number(a.action==="protect"));
  return text.split("\n").map((line,n)=>{
    const start=offset,end=start+line.length;
    offset=end+1;
    const here=ranges.filter(r=>r.span!.end>start&&r.span!.start<end);
    const bounds=[...new Set([start,end,...here.flatMap(r=>[Math.max(start,r.span!.start),Math.min(end,r.span!.end)])])].sort((a,b)=>a-b);
    return <div key={n} data-line={n+1}>{!line?"\u200b":bounds.slice(1).map((b,i)=>{
      const a=bounds[i]!;
      const hit=here.find(r=>r.span!.start<=a && b<=r.span!.end);
      return <span key={i} data-ink={hit?.kind} data-active={hit && hit.id===active || undefined}>{text.slice(a,b)}</span>;
    })}</div>;
  });
}

export function ScriptProgram({graph,graphReady,paragraphs,footer,text,range,rows,children,editor,onChange,onLocate,canRun,onRun,storageIssue,disabled}:Props){
  const [panel,setPanel]=useState<Panel>(graphReady&&!rows.length?"graph":"commands");
  const [active,setActive]=useState("");
  const [input,setInput]=useState("");
  const [editing,setEditing]=useState("");
  const [hidden,setHidden]=useState(false);
  const [notice,setNotice]=useState("");
  const mirror=useRef<HTMLDivElement>(null);
  const command=useRef<HTMLInputElement>(null);
  const painted=useMemo(()=>lines(text,rows,active),[text,rows,active]);
  useLayoutEffect(()=>{
    const area=editor.current, layer=mirror.current;
    if(!area||!layer)return;
    const sync=()=>{layer.style.width=area.clientWidth+"px";layer.style.transform="translateY("+(-area.scrollTop)+"px)";};
    sync();
    const resize=new ResizeObserver(sync); resize.observe(area);
    area.addEventListener("scroll",sync);
    return ()=>{resize.disconnect();area.removeEventListener("scroll",sync);};
  },[editor,text,hidden]);
  const items=rows.map(({id,code,at})=>({id,code,at}));
  const picked=text.slice(range.start,range.end);
  const valid=!!picked.trim()&&picked.length<=2400;
  const previous=items.find(r=>r.id===editing);
  const parsed=parse(input);
  const options=completions(input,rows);
  const list=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=list.current, card=el?.querySelector<HTMLElement>('[data-open="true"]');
    if(!el||!card)return;
    const a=el.getBoundingClientRect(), b=card.getBoundingClientRect();
    if(b.top<a.top)el.scrollTop+=b.top-a.top;
    else if(b.bottom>a.bottom)el.scrollTop+=b.bottom-a.bottom+6;
  },[active,hidden,panel]);
  const errors=rows.filter(r=>r.error);
  const reason=parsed.error || (parsed.action==="source" ?
    rows.some(r=>r.action==="source"&&r.head===parsed.head&&r.id!==editing)?"资料名已经存在":""
    : !previous?.at && !valid?"请选中 1 至 2400 字符":"") ||
    (parsed.refs.length>8?"一条指令最多引用 8 份资料":"") || (!editing && rows.length>=200?"本页最多 200 条":"");
  function start(code:string,id=""){
    setPanel("commands");setHidden(false);setEditing(id);setInput(code);setNotice("");
    requestAnimationFrame(()=>command.current?.focus());
  }
  function attach(){
    if(reason||disabled)return;
    const id=editing||crypto.getRandomValues(new Uint32Array(4)).join("-");
    const at=parsed.action==="source"?null:previous?.at??anchor(text,range);
    const next={id,code:input.trim(),at};
    onChange(editing?items.map(r=>r.id===id?next:r):[...items,next]);
    setActive(id);setInput("");setEditing("");setNotice(editing?"指令已更新":"已添加到指令区，正文未变");
  }
  const activeRow=rows.find(r=>r.id===active);
  return <div className="sp" style={Object.fromEntries(commands.map((c,i)=>["--sp-"+i,"var(--"+c.ink+")"]))}>
    <div className="sp-head"><strong><Icon name="code"/> 文案编程</strong>
      <div className="sp-tools">{commands.map(({token,title,action,hint},i)=><button key={token} data-ink={i} type="button" title={hint||title} disabled={disabled} onClick={()=>start(token+(action==="protect"||action==="source"?"":" "))}>
        <b>{token}</b> {title}</button>)}</div>
      <button type="button" className="sp-focus" aria-pressed={hidden} onClick={()=>setHidden(!hidden)}><Icon name={hidden?"side":"focus"}/>{hidden?"展开指令":"专注正文"}</button>
    </div>
    <div className="sp-grid" data-solo={hidden||undefined}>
      <div className="sp-body">
        <div className="sp-paper">
          <div className="sp-under" aria-hidden="true"><div ref={mirror} className="sp-copy">{painted}</div></div>
          {children}
        </div>
        <div className="sp-status"><span>第 {text.slice(0,range.start).split("\n").length} 行　{picked.length?"选中 "+Array.from(picked).length+" 字符":"共 "+Array.from(text).length+" 字符"}</span>
          <span>{rows.length} 条记录　{errors.length ? <b data-ink="2">{errors.length} 处待处理</b>:"无冲突"}</span></div>
        {footer}
      </div>
      {!hidden&&<div className="sp-side">
        <div className="sp-tabs" role="group" aria-label="写作辅助">
          {(Object.keys(panels) as Panel[]).map(id=><button type="button" key={id}
            aria-pressed={panel===id} onClick={()=>setPanel(id)}>{panels[id]}</button>)}
        </div>
        {panel==="graph" && <div className="sp-graph">{graph}</div>}
        {panel==="outline" && <nav className="sp-outline" aria-label="全文段落">
          {!paragraphs.length&&<p className="sp-empty">输入正文后，空行分隔的段落会出现在这里。</p>}
          {paragraphs.map((part,i)=><button type="button" key={part.start}
            aria-current={range.start>=part.start&&range.start<=part.end?"location":undefined}
            onClick={()=>onLocate({start:part.start,end:part.start})}>
            <span>{String(i+1).padStart(2,"0")}</span>{part.title}
          </button>)}
        </nav>}
        {panel==="commands" && <>
          <div ref={list} className="sp-list">
            {!rows.length&&<p className="sp-empty">选中正文，再点上方彩色指令。<br/>先用 <b data-ink="4">#采访</b> 登记资料，再写 <b data-ink="0">@查 #采访 核对日期</b>。</p>}
            {rows.map(r=><div className="sp-item" data-ink={r.kind} key={r.id} data-open={active===r.id||undefined}>
              <button type="button" className="sp-code" onClick={()=>{
                setActive(active===r.id?"":r.id);setNotice("");
                if(r.span && active!==r.id)onLocate(r.span);
              }} aria-expanded={active===r.id}>
                <small><Icon name="chevron"/>{r.at?(r.span?"L"+text.slice(0,r.span.start).split("\n").length:"未定位"):"资料"}　{r.at?.quote||"被引用 "+rows.filter(t=>t.refs.includes(r.code)).length+" 次"}</small>
                <span className="sp-source"><Tokens line={r.code}/></span>
              </button>
              {r.error&&<small data-ink="2">{r.error}</small>}
              {active===r.id&&<div className="sp-actions">
                {r.refs.filter(Boolean).map(s=><small key={s}>{s}</small>)}
                {(r.action==="diagnose"||r.action==="rewrite")&&<button type="button" className="sp-run" disabled={!canRun(r)||!!r.error||disabled} onClick={()=>onRun(r)}>{r.action==="diagnose"?"核对材料":"生成候选"}</button>}
                <button type="button" disabled={disabled} onClick={()=>start(r.code,r.id)}>编辑</button>
                {r.at&&<button type="button" disabled={!valid||disabled} onClick={()=>{onChange(items.map(v=>v.id===r.id?{...v,at:anchor(text,range)}:v));setNotice("已重新关联");}}>绑定当前选区</button>}
                <button type="button" disabled={disabled} onClick={()=>{onChange(items.filter(v=>v.id!==r.id));setActive("");if(editing===r.id){setEditing("");setInput("");}}}>移除</button>
              </div>}
            </div>)}
          </div>
          <div className="sp-compose">
            <div className="sp-target"><small>{editing?"编辑原指令":parsed.action==="source"?"资料格式　#名称 摘录或出处":valid?"选段 · "+picked:"先选正文，或登记 #资料"}</small>
              <small>{storageIssue?"仅当前页面":"本标签页暂存"}</small>
            </div>
            <div className="sp-entry"><input aria-label="文案指令" ref={command} maxLength={1000} disabled={disabled} placeholder={commands[parsed.kind]?.hint||"@改 缩短这句话"} value={input}
              onChange={e=>{setInput(e.target.value);setNotice("");}} onKeyDown={e=>{
                if(e.key==="Tab" && !e.shiftKey && options.length===1 && !e.nativeEvent.isComposing){e.preventDefault();start(options[0]!.value,editing);}
                if(e.key==="Enter"){e.preventDefault();if(!e.nativeEvent.isComposing)attach();}
                if(e.key==="Escape"){setInput("");setEditing("");}
              }}/>
              <button type="button" className="sp-run" disabled={!!reason||disabled} onClick={attach}>{editing?"更新":"添加"}</button>
            </div>
            {options.length>0&&<div className="sp-options" aria-label="自动补全">{options.map(o=>
              <button type="button" key={o.label} style={{color:"var(--"+o.ink+")"}} onClick={()=>start(o.value,editing)}>{o.label}</button>)}</div>}
            {input&&<div className="sp-source"><Tokens line={input.trimStart()}/></div>}
            {editing&&<button type="button" onClick={()=>start("")}>取消编辑</button>}
            <small aria-live="polite">{input?reason:notice || (activeRow?.action==="protect"?"保护只限制 AI 改写，仍可手动修改。":"查证仅核对所附材料。批注不发送给 AI。")}</small>
          </div>
        </>}
      </div>}
    </div>
  </div>;
}
