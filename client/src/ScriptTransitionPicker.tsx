import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api, type ApiRequest } from "./api";
import type { TransitionPickerResource, TransitionResource } from "../../shared/script-transitions";

type Operation = ApiRequest<typeof api, "changeScriptTransition">["operation"];
type Boundary = {left_start:number;right_start:number};
type Placement = {id:number;revision:number;resource:TransitionResource;boundary:Boundary | null};
const timing = (r: TransitionResource) => r.duration_ms ? `${r.duration_ms} 毫秒` : "瞬切";
const sample = {"version":1,"id":"soft-dip","name":"轻柔入黑","duration_ms":500,"instruction":"前段渐隐至黑，随后淡入后段；保持对白连续。"};

export function useScriptTransitions({projectId,versionId,enabled,resources,placements,refresh}:{
  projectId:number;versionId:number|null;enabled:boolean;resources:TransitionPickerResource[];placements:Placement[];refresh:()=>Promise<unknown>;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const pick = useRef<HTMLElement>(null);
  const [armed,setArmed] = useState<string|null>(null);
  const [target,setTarget] = useState<Boundary|null>(null);
  const held=useRef<{pointer:number;x:number;y:number;resource:string;moving:boolean}|null>(null);
  const skipClick=useRef(false);
  const [dragging,setDragging] = useState(false);
  const [hover,setHover] = useState<number|null>(null);
  const [source,setSource] = useState("");
  const [notice,setNotice] = useState("");
  const place = useMutation({
    mutationFn:(operation:Operation) => {
      if (!enabled || versionId === null) throw new Error("请先保存当前文案，再调整转场");
      return api.changeScriptTransition({project_id:projectId,version_id:versionId,operation});
    },
    onError: error => {
      if (error.message.includes("请刷新")) {
        setTarget(null);
        setArmed(null);
        void refresh();
      }
    },
    onSuccess:async (_r, op) => {
      await refresh(); setArmed(null); setTarget(null); setNotice(op.kind==="place" ? "已保存到段间" : "已移除转场");
    },
  });
  const imp = useMutation({
    mutationFn:() => {
      if (source.length > 8192) throw new Error("转场 JSON 过长");
      let resource; try { resource=JSON.parse(source); } catch { throw new Error("无法读取 JSON，请检查格式"); }
      return api.importScriptTransition({resource});
    },
    onSuccess:async () => {setSource(""); setNotice("资源已导入，没有改变正文"); await refresh();},
  });
  const favorite = useMutation({
    mutationFn:(resource:TransitionPickerResource)=>api.setScriptTransitionFavorite({id:resource.id,favorite:!resource.favorite}),
    onSuccess:refresh,
  });
  const update = (boundary:Boundary, resource_id:string) => {
    if (enabled && !place.isPending && resources.some(resource=>resource.id===resource_id)) {
      const current = placements.find(item => item.boundary?.left_start === boundary.left_start && item.boundary.right_start === boundary.right_start);
      setNotice("");
      place.mutate({kind:"place",...boundary,resource_id,expected:current ? {id:current.id,revision:current.revision} : null});
    }
  };
  const remove = (placed:Placement) => place.mutate({kind:"remove",id:placed.id,expected_revision:placed.revision});
  const hitBoundary=(x:number,y:number):Boundary|null=>{
    if(!panel.current)return null;
    const el=document.elementFromPoint(x,y)?.closest<HTMLElement>("[data-transition-boundary]");
    if(!el || !panel.current.closest("[data-editor-project]")?.contains(el)) return null;
    return {left_start:Number(el.dataset.left),right_start:Number(el.dataset.right)};
  };
  const unresolved = placements.filter(item=>item.boundary===null);
  const list = <details ref={panel} className="script-transition-picker">
    <summary ref={pick}>转场资源 <span>{resources.length} 项</span></summary>
    <p>把资源拖到两段之间，或先点段间的「＋ 转场」再选。转场不计入正文，不会直接渲染。</p>
    {!enabled && <p>先保存文案，才能在段间添加转场。</p>}
    {target && <p role="status">已选段间位置，点一个转场即可放入。 <button type="button" onClick={()=>setTarget(null)}>取消</button></p>}
    {armed && !target && <p role="status">已选转场，点目标段间即可放入。 <button type="button" onClick={()=>setArmed(null)}>取消</button></p>}
    <ul className="script-transition-list">{resources.map(resource=><li key={resource.id}>
      <button type="button" className="app-button script-transition-resource" disabled={!enabled||place.isPending}
        aria-pressed={armed===resource.id} title={resource.instruction}
        onPointerDown={e=>{
          skipClick.current=false;
          if(e.button!==0 || e.pointerType==="touch")return;
          held.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,resource:resource.id,moving:false};
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e=>{
          const drag=held.current;
          if(!drag||drag.pointer!==e.pointerId)return;
          if(!drag.moving && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<7)return;
          drag.moving=true;
          setDragging(true);
          setHover(hitBoundary(e.clientX,e.clientY)?.right_start ?? null);
        }}
        onPointerUp={e=>{
          const drag=held.current;
          if(!drag||drag.pointer!==e.pointerId)return;
          const moved=drag.moving || Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>=7;
          held.current=null;setDragging(false);setHover(null);
          if(!moved)return;
          skipClick.current=true;
          const hit=hitBoundary(e.clientX,e.clientY);
          if(hit)update(hit,drag.resource);
        }}
        onPointerCancel={()=>{held.current=null;setDragging(false);setHover(null);}}
        onLostPointerCapture={()=>{held.current=null;setDragging(false);setHover(null);}}
        onClick={()=>{
          if(skipClick.current){skipClick.current=false;return;}
          if(target)update(target,resource.id);else setArmed(id=>id===resource.id ? null : resource.id);
        }}>
        {resource.name} <small>{timing(resource)} · {resource.uses} 次</small>
      </button>
      <button type="button" className="script-transition-favorite" disabled={favorite.isPending} aria-pressed={resource.favorite}
        aria-label={`${resource.favorite?"取消收藏":"收藏"}${resource.name}`} onClick={()=>favorite.mutate(resource)}>{resource.favorite?"★":"☆"}</button>
    </li>)}</ul>
    <details className="script-transition-import"><summary>导入转场 JSON</summary>
      <label>转场 JSON<textarea aria-label="转场 JSON" rows={5} value={source} onChange={e=>setSource(e.currentTarget.value)} /></label>
      <div className="text-editor-row">
        <button className="app-button" type="button" onClick={()=>setSource(JSON.stringify(sample,null,2))}>载入示例</button>
        <button className="app-button" type="button" disabled={!source.trim()||imp.isPending} onClick={()=>imp.mutate()}>导入转场</button>
      </div>
    </details>
    {unresolved.length>0 && <div className="script-transition-detached"><strong>待重新放置</strong><p>原来相邻的段落变了，下面的转场不会进入新任务包。</p>
      {unresolved.map(row=><div className="text-editor-row" key={row.id}>{row.resource.name}
        <button type="button" className="app-button" disabled={!enabled||place.isPending} onClick={()=>remove(row)}>移除旧位置</button>
      </div>)}</div>}
    {notice && <p role="status">{notice}</p>}
    {(place.error || imp.error || favorite.error) && <p role="alert">{(place.error ?? imp.error ?? favorite.error)?.message}</p>}
  </details>;
  const gap = (boundary:Boundary,index:number) => {
    const placed = placements.find(p=>p.boundary?.left_start===boundary.left_start&&p.boundary.right_start===boundary.right_start);
    const active = target?.right_start===boundary.right_start;
    return <div className="script-transition-gap" data-transition-boundary=""
      data-left={boundary.left_start} data-right={boundary.right_start}
      data-dragging={dragging} data-target={hover===boundary.right_start||active}>
      <button type="button" className="script-transition-pill" data-placed={Boolean(placed)}
        disabled={!enabled||place.isPending} aria-label={`第 ${index} 与第 ${index+1} 段之间：${placed?.resource.name ?? "添加转场"}`}
        onClick={()=>{
          if(armed){update(boundary,armed);return;}
          setTarget(boundary);
          if(panel.current)panel.current.open=true;
          pick.current?.focus();
        }}>{placed ? `转场 · ${placed.resource.name} · ${timing(placed.resource)}` : "＋ 转场"}</button>
      {placed && <button type="button" className="script-transition-remove" disabled={!enabled||place.isPending}
        aria-label={`移除${placed.resource.name}转场`} onClick={()=>remove(placed)}>×</button>}
    </div>;
  };
  return { list, gap };
}
