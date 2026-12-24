import { useId, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { favoriteFirst } from "../../shared/library-ranking.mjs";
import { api } from "./api";
import { useLibraryFavorites } from "./library-favorites";
import { designResourceHref, type AnnotationDesignResource } from "../../shared/annotation-resources";
import { designResourceIds, designResourceToken, isProjectCache, isLocalSoundFile, findDesignResources, resourceKinds, type ResourceKind } from "../../shared/design-resources.mjs";
import { useDesignResourceCatalog } from "./design-resource-catalog";
import { designPurpose, ResourcePurpose } from "./ResourcePurpose";
import "./design-resource-references.css";

const pageSize = 8;

export function DesignResourceReferences({ resources, audition = false }: { resources: AnnotationDesignResource[]; audition?:boolean }) {
  const catalog=useDesignResourceCatalog(audition&&resources.length>0);
  if (!resources.length) return null;
  return <section className="annotation-resource-links" aria-label="引用的设计资源">
    <span>引用的设计资源</span>
    <ul>
      {resources.map(resource => {
        const entry=audition?catalog.data?.resources.find(item=>item.id===resource.id&&item.kind==="sound"):undefined;
        return <li key={resource.id}>
          <a href={designResourceHref(resource.id)} target="_blank" rel="noreferrer">{resource.title}</a>
          {entry?.files?.filter(file=>isLocalSoundFile(file.ref)).map(file=><audio key={file.ref}
            controls preload="none" aria-label={"试听 "+file.label} src={file.ref} style={{maxInlineSize:"100%"}}
            onPlay={event=>{
              const player=event.currentTarget;
              player.closest(".annotation-resource-links")?.querySelectorAll("audio").forEach(other=>{if(other!==player)other.pause();});
            }}/>)}
        </li>;
      })}
    </ul>
  </section>;
}

export function DesignResourcePicker({ resources, onChange, maximum, initialKind, onlyKind, soundTab, alternatives, label = "引用设计资源" }: {
  resources: AnnotationDesignResource[];
  onChange: (resources: AnnotationDesignResource[]) => void;
  label?: string;
  alternatives?: { id:string; label:string; count?:number; selected?:boolean; content:ReactNode }[];
  maximum?: number;
  initialKind?:ResourceKind;
  onlyKind?:ResourceKind;
  soundTab?:boolean;
}) {
  const field = useId();
  const compact=!!alternatives?.length;
  const [tab,setTab]=useState<string|null>(null);
  const [openDetails,setOpenDetails]=useState(false);
  const open=compact?tab!==null:openDetails;
  const active=tab==="resources"||tab==="sound"?undefined:alternatives?.find(item=>item.id===tab);
  const fixedKind=onlyKind??(tab==="sound"?"sound":undefined);
  const triggers=useRef(new Map<string,HTMLButtonElement>());
  const loadCatalog=!active;
  const count=resources.length;
  const [query, setQuery] = useState("");
  const [kind,setKind]=useState<ResourceKind|"">(initialKind??"");
  const [limit, setLimit] = useState(pageSize);
  const catalog = useDesignResourceCatalog(open&&loadCatalog);
  const favorites = useLibraryFavorites(open&&loadCatalog);
  const usage = useQuery({ queryKey: ["design-resource-usage"], staleTime: Infinity, queryFn: () => api.getDesignResourceUsage({}), enabled: open&&loadCatalog });
  const counts = usage.data?.counts;
  const results = favoriteFirst(findDesignResources(catalog.data?.resources ?? [], query, fixedKind??kind)
    .filter(item=>fixedKind!=="sound"||item.files?.some(file=>isLocalSoundFile(file.ref))), item => favorites.resources.has(item.id),
    (a, b) => (counts?.[b.id] ?? 0) - (counts?.[a.id] ?? 0));
  const selected = new Set(resources.map(resource => resource.id));
  const atLimit = maximum !== undefined && selected.size >= maximum;
  const remove = (id: string) => onChange(resources.filter(resource => resource.id !== id));

  const resourcePanel=<div className="annotation-resource-fields">
      {resources.length ? <ul className="annotation-resource-selected" aria-label="已选设计资源">
        {resources.map(resource => <li key={resource.id}>
          <span>{resource.title}</span>
          <button type="button" className="app-button" aria-label={`移除 ${resource.title}`} onClick={() => remove(resource.id)}>移除</button>
        </li>)}
      </ul> : null}
      <search aria-label="搜索可引用的设计资源">
        <label htmlFor={field}>搜索设计资源</label>
        <input id={field} name="design_resource_query" type="search" value={query} maxLength={150}
          placeholder="名称、编号或粘贴提示词" autoComplete="off" spellCheck={false}
          onPaste={event => {
            const ids = designResourceIds(event.clipboardData.getData("text/plain"));
            if (!ids.length) return;
            event.preventDefault();
            setKind("");
            setQuery(ids.map(designResourceToken).join(" "));
            setLimit(pageSize);
          }}
          onChange={event => { setQuery(event.target.value); setLimit(pageSize); }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
          }} />
        {!fixedKind ? <label>引用类型<select value={kind} onChange={event=>{setKind(event.target.value as ResourceKind|"");setLimit(pageSize)}}>
          <option value="">全部设计资源</option>
          {(Object.keys(resourceKinds) as ResourceKind[]).map(value=><option key={value} value={value}>{resourceKinds[value]}</option>)}
        </select></label> : null}
      </search>
      {atLimit ? <p>最多绑定 {maximum} 项设计资源。</p> : null}
      {catalog.isError ? <p role="alert">
        无法读取资料目录。 <button type="button" className="app-button" onClick={() => void catalog.refetch()}>重试</button>
      </p> : catalog.isPending ? <p role="status">正在读取设计资源…</p> : <>
        <p className="annotation-resource-count" role="status">
          {results.length ? `${results.length} 条设计资源` : "没有匹配的设计资源。"}
        </p>
        {results.length ? <ul className="annotation-resource-options">
          {results.slice(0, limit).map(resource => <li key={resource.id}>
            <label>
              <input type="checkbox" name="design_resource_ids" value={resource.id} checked={selected.has(resource.id)} disabled={atLimit&&!selected.has(resource.id)}
                onChange={event => event.target.checked
                  ? onChange([...resources, { id: resource.id, title: resource.title }])
                  : remove(resource.id)} />
              <span><ResourcePurpose kind={designPurpose(resource)} />{" "}
                {favorites.resources.has(resource.id) ? "★ " : ""}{resource.title}<small>{resourceKinds[resource.kind]}{isProjectCache(resource) && " · 工程缓存"}</small></span>
            </label>
          </li>)}
        </ul> : null}
        {results.length > limit ? <button type="button" className="app-button" onClick={() => setLimit(limit + pageSize)}>显示更多资源</button> : null}
      </>}
    </div>;
  if(compact) {
    const categories=[{id:"resources",label:"设计资料",count:resources.length,selected:false},
      ...(soundTab?[{id:"sound",label:"声音采样",count:0,selected:false}]:[]),...alternatives!];
    return <div className="annotation-resource-picker annotation-reference-compact"
      onKeyDown={event=>{
        if(event.key!=="Escape"||event.nativeEvent.isComposing||!tab)return;
        event.preventDefault();event.stopPropagation();
        triggers.current.get(tab)?.focus();
        setTab(null);
      }}>
      <div className="annotation-reference-switch" role="group" aria-label="引用分类">
        <span className="annotation-reference-label" aria-hidden="true">引用</span>
        {categories.map(item=><button type="button" className="app-button" key={item.id}
          ref={el=>{if(el)triggers.current.set(item.id,el);else triggers.current.delete(item.id);}}
          aria-expanded={tab===item.id} aria-controls={field+"-panel"}
          aria-label={item.label+(item.selected?"，已引用":item.count?`，已引用 ${item.count} 项`:"")}
          data-reference-selected={item.selected||undefined}
          onClick={()=>{setQuery("");setLimit(pageSize);setTab(current=>current===item.id?null:item.id);}}>
          {item.label}{item.count?<small aria-hidden="true">{item.count}</small>:null}
        </button>)}
      </div>
      <div id={field+"-panel"} className="annotation-reference-panel" hidden={!open}>
        {open ? active?.content ?? resourcePanel : null}
      </div>
    </div>;
  }
  return <details className="annotation-resource-picker" onToggle={event=>{
    const next=event.currentTarget.open;
    setOpenDetails(next);
    if(!next&&initialKind){setKind(initialKind);setQuery("");setLimit(pageSize);}
  }}>
    <summary>{label}{count?` · ${count}`:""}</summary>
    {resourcePanel}
  </details>;
}
