import {useEffect,useRef,useState} from "react";
import {sketchDocumentSchema,type SketchDocument,type SketchKeyframe} from "../../shared/design-sketch";
import {bindScript,preset,rhythms,settledFrame,staggerFileSchema,staggerModule,type MotionScript,type StaggerParams} from "../../shared/sketch-scripts";
import {sketchBaseFrameAt,sketchFrameAt} from "./gsap-sketch";
import {SketchPicture} from "./SketchPicture";
import "./sketch-scripts.css";

const effects={blind:"百叶开合",lamp:"灯柱升起",fade:"逐个渐显",wind:"风吹立体字"};
const directions={forward:"从左到右",back:"从右到左",out:"中心向外",in:"两侧向内"};
const fields=[["start","起步",0,24],["gap","间隔",0,12],["duration","时长",1,60]] as const;
type Props={doc:SketchDocument;position:number;selection:string[];close:()=>void;apply:(doc:SketchDocument)=>void};

function download(name:string,content:string){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([content],{type:name.endsWith(".json")?"application/json":"text/javascript"}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}

export default function SketchScripts(props:Props){
  const {doc,position,selection,close}=props;
  const base=sketchBaseFrameAt(doc,position);
  const scripts=doc.motion_scripts??[];
  const here=scripts.filter(s=>doc.keyframes.find(k=>k.id===s.anchor_id)?.section_id===base.section_id);
  const matched=here.find(s=>s.targets.some(id=>selection.includes(id)));
  const [id,choose]=useState(matched?.id??(!selection.length?here[0]?.id:undefined)??"");
  const current=scripts.find(s=>s.id===id);
  const anchor=doc.keyframes.find(k=>k.id===(current?.anchor_id??base.id));
  const modal=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=modal.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={modal} className="motion-scripts" aria-label="动作脚本" onCancel={close} onKeyDown={e=>e.stopPropagation()}>
    <header><strong>动作脚本</strong>
      <select aria-label="切换脚本" value={id} onChange={e=>choose(e.target.value)}>
        <option value="">新建脚本</option>
        {scripts.map(s=><option key={s.id} value={s.id}>{effects[s.effect]} · {s.targets.length} 个 · 第 {doc.keyframes.find(k=>k.id===s.anchor_id)?.frame} 帧</option>)}
      </select>
      <button type="button" onClick={close}>取消</button>
    </header>
    {anchor&&(current||base.shapes.length&&anchor.shapes.length)?
      <Editor key={id} {...props} anchor={anchor} current={current}/>:
      <p>请先在当前片段添加元素，或切换到已有脚本。</p>}
  </dialog>;
}

function Editor({doc,position,selection,apply,current,anchor}:Props&{current?:MotionScript;anchor:SketchKeyframe}){
  const others=(doc.motion_scripts??[]).filter(s=>s!==current);
  const used=new Set(others.filter(s=>doc.keyframes.find(k=>k.id===s.anchor_id)?.section_id===anchor.section_id).flatMap(s=>s.targets));
  const ordered=[...anchor.shapes].sort((a,b)=>a.x+a.w/2-b.x-b.w/2||a.y-b.y);
  const available=ordered.filter(s=>!used.has(s.id));
  const [draft,set]=useState<MotionScript>(()=>current??{
    id:crypto.randomUUID(),anchor_id:anchor.id,effect:"fade",
    targets:available.filter(s=>selection.includes(s.id)||(!selection.length&&available.length===1)).map(s=>s.id),
    params:{...preset(0),start:Math.max(0,position-anchor.frame)+3},
  });
  const {params:p,targets,effect}=draft;
  const [expanded,expand]=useState(!targets.length);
  const [code,edit]=useState<string>();
  const json=JSON.stringify({format:"forma-stagger-study/1",params:p},null,2);
  const [pin,record]=useState<MotionScript>();
  const [error,report]=useState("");
  const file=useRef<HTMLInputElement>(null);
  const update=(change:Partial<StaggerParams>)=>set({...draft,params:{...p,...change}});
  const next=targets.length?bindScript(doc,draft):{...doc,motion_scripts:others};
  const end=anchor.frame+settledFrame(p,Math.max(1,targets.length));
  const before=doc.sections?.find(s=>s.id===anchor.section_id)?.end??doc.frames;
  const after=next.sections?.find(s=>s.id===anchor.section_id)?.end??next.frames;
  const clipped=!!targets.length&&p.on&&end>=after;
  const locked=(s:typeof ordered[number])=>s.locks.color||effect!=="fade"&&s.locks.position;
  const active=available.some(s=>targets.includes(s.id)&&!locked(s));
  function remove(){
    const {motion_scripts:_,...rest}=doc;
    apply(others.length?{...rest,motion_scripts:others}:rest);
  }
  function readParams(source:string){
    const {params}=staggerFileSchema.parse(JSON.parse(source));
    set(prev=>({...prev,params}));report("");edit(undefined);
  }
  async function load(f:File){
    try{
      if(f.size>16384)throw Error();
      readParams(await f.text());
    }catch{report("无法导入。请选择 Forma 导出的节奏 JSON（最多 16 KB）。")}
  }
  return <>
    <div className="ms-body">
      <Player doc={next} from={anchor.frame} reference={pin?bindScript(doc,pin):undefined}/>
      <div className="ms-options">
        <details open={expanded} onToggle={e=>expand(e.currentTarget.open)}>
          <summary>绑定元素 · {targets.length} / {available.length}　起点 {anchor.frame} 帧</summary>
          <div className="ms-row">
            <button type="button" onClick={()=>set({...draft,targets:available.filter(s=>!locked(s)).map(s=>s.id)})}>全选可用</button>
            <button type="button" onClick={()=>set({...draft,targets:[]})}>清空</button>
          </div>
          <div className="ms-targets">
            {ordered.map(s=><label key={s.id}>
              <input type="checkbox" checked={targets.includes(s.id)} disabled={used.has(s.id)}
                onChange={e=>set({...draft,targets:available.filter(a=>a.id===s.id?e.target.checked:targets.includes(a.id)).map(a=>a.id)})}/>
              {s.name}{used.has(s.id)?" · 已绑定":locked(s)?" · 锁定":""}
            </label>)}
          </div>
          <small>首次按中心从左到右排序，改动绑定时重新排序。锁定属性涉及的动作会跳过。</small>
        </details>
        <div className="ms-row">
          <label><input type="checkbox" checked={p.on} onChange={e=>update({on:e.target.checked})}/>启用</label>
          <select aria-label="作用方式" value={effect} onChange={e=>{const value=e.target.value as MotionScript["effect"];set({...draft,effect:value,...(value==="wind"?{targets:targets.filter(id=>available.find(s=>s.id===id)?.kind==="text"),params:{...p,gap:0,direction:"forward",duration:doc.fps*4.8}}:{})})}}>
            {Object.entries(effects).map(([key,title])=><option key={key} value={key}>{title}</option>)}
          </select>
          <select aria-label="方向" value={p.direction} onChange={e=>update({direction:e.target.value as StaggerParams["direction"]})}>
            {Object.entries(directions).map(([key,title])=><option key={key} value={key}>{title}</option>)}
          </select>
        </div>
        <div className="ms-presets">{rhythms.map(({title},i)=><button type="button" key={i} aria-pressed={p.curve===i}
          onClick={()=>update({...preset(i),direction:p.direction,on:p.on})}>{title}</button>)}</div>
        {fields.map(([key,title,min,max])=><div key={key} className="ms-slider">
          <span>{title}</span>
          <input type="range" aria-label={title} min={min} max={Math.max(max,Math.ceil(p[key]))} step=".05" value={p[key]}
            onChange={e=>update({[key]:e.target.valueAsNumber})}/>
          <input type="number" aria-label={title+"帧数"} step="any" min={min} max={14400} value={Number(p[key].toFixed(4))}
            onChange={e=>{if(e.target.value&&e.target.validity.valid)update({[key]:e.target.valueAsNumber})}}/>
        </div>)}
        <small>单位为帧 · {doc.fps} fps{p.direction==="in"||p.direction==="out"?" · 对称组间隔为两倍基准":""}</small>
        <div className="ms-row">
          <button type="button" disabled={!targets.length} onClick={()=>record(draft)}>{pin?"更新对照":"固定对照"}</button>
          {pin&&<><button type="button" onClick={()=>set(pin)}>恢复对照</button>
            <button type="button" onClick={()=>record(undefined)}>关闭对照</button></>}
        </div>
        <div className="ms-row">
          <input hidden ref={file} type="file" accept=".json,application/json" aria-label="节奏文件"
            onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void load(f)}}/>
          <button type="button" onClick={()=>file.current?.click()}>导入节奏</button>
          <button type="button" onClick={()=>download("Forma-Stagger.json",json)}>导出 JSON</button>
          <button type="button" onClick={()=>download("Forma-Stagger.mjs",staggerModule(p,doc.fps,targets.length||14))}>导出 JS</button>
        </div>
        <details onToggle={e=>{if(!e.currentTarget.open)edit(undefined)}}>
          <summary>编辑节奏 JSON</summary>
          <textarea aria-label="节奏 JSON" spellCheck={false} rows={9} maxLength={16384} value={code??json}
            onChange={e=>edit(e.target.value)}/>
          <div className="ms-row">
            <button type="button" disabled={code===undefined} onClick={()=>{
              try{readParams(code!)}catch{report("JSON 格式或参数无效，已保留上次预览。")}
            }}>更新预览</button>
            <button type="button" onClick={()=>{edit(undefined);report("")}}>放弃文本修改</button>
          </div>
        </details>
        {error&&<small role="alert">{error}</small>}
      </div>
    </div>
    <footer>
      {current&&<button type="button" onClick={remove}>移除脚本</button>}
      <small>{code!==undefined?"请先更新预览或放弃文本修改":!targets.length?"勾选要驱动的元素":clipped?"动作超出可用片段，请缩短时长或间隔":others.length>=24?"已达 24 个脚本上限":
        !active?"所选元素已锁定":!p.on?"已停用，保留参数":after>before?"片段将延长至第 "+(after-1)+" 帧":"第 "+end+" 帧完成 · 保留原关键帧"}</small>
      <button type="button" className="ms-primary" disabled={code!==undefined||!targets.length||clipped||others.length>=24||(!active&&!current)}
        onClick={()=>{const result=sketchDocumentSchema.safeParse(next);if(result.success)apply(result.data);else report("请检查绑定和片段范围。")}}>应用到画布</button>
    </footer>
  </>;
}

function Player({doc,reference,from}:{doc:SketchDocument;reference?:SketchDocument;from:number}){
  const last=(doc.sections?.find(s=>s.start<=from&&s.end>from)?.end??doc.frames)-1;
  const other=reference?(reference.sections?.find(s=>s.start<=from&&s.end>from)?.end??reference.frames)-1:last;
  const end=Math.max(last,other);
  const [frame,seek]=useState(from);
  const [speed,rate]=useState(1);
  const [playing,play]=useState(()=>!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const at=Math.min(frame,end);
  useEffect(()=>{
    if(!playing)return;
    const start=performance.now(),first=at;
    let id=0;
    const tick=(now:number)=>{
      const step=Math.floor(Math.max(0,now-start)*speed*doc.fps/1000);
      seek(from+(first-from+step)%(end-from+1));
      id=requestAnimationFrame(tick);
    };
    id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
  },[playing,speed,from,end,doc.fps]);
  function go(t:number){play(false);seek(Math.min(end,Math.max(from,t)))}
  return <div className="ms-player">
    <div className="ms-pictures">
      {reference&&<div><small>对照</small><SketchPicture aspect={reference.aspect} light={reference.light} frame={sketchFrameAt(reference,Math.min(other,at))}/></div>}
      <div><small>当前</small><SketchPicture aspect={doc.aspect} light={doc.light} frame={sketchFrameAt(doc,Math.min(last,at))}/></div>
    </div>
    <input type="range" aria-label="脚本预览帧" min={from} max={end} value={at} onChange={e=>go(e.target.valueAsNumber)}/>
    <div className="ms-row">
      <button type="button" onClick={()=>go(at-1)} aria-label="上一帧">−1</button>
      <button type="button" onClick={()=>play(!playing)}>{playing?"暂停":"播放"}</button>
      <button type="button" onClick={()=>go(at+1)} aria-label="下一帧">+1</button>
      <select aria-label="预览速度" value={speed} onChange={e=>rate(Number(e.target.value))}>
        {[.25,.5,1,2].map(v=><option key={v} value={v}>{v}×</option>)}
      </select>
      <small>{at} / {end} 帧</small>
    </div>
  </div>;
}
