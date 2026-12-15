import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { favoriteFirst } from "../../shared/library-ranking.mjs";
import { api } from "./api";
import { useLibraryFavorites } from "./library-favorites";
import { designResourceHref, type AnnotationDesignResource } from "../../shared/annotation-resources";
import { isProjectCache, findDesignResources, resourceKinds, type ResourceKind } from "../../shared/design-resources.mjs";
import { useDesignResourceCatalog } from "./design-resource-catalog";
import { designPurpose, ResourcePurpose } from "./ResourcePurpose";
import "./design-resource-references.css";

const pageSize = 8;

export function DesignResourceReferences({ resources }: { resources: AnnotationDesignResource[] }) {
  if (!resources.length) return null;
  return <section className="annotation-resource-links" aria-label="引用的设计资源">
    <span>引用的设计资源</span>
    <ul>
      {resources.map(resource => <li key={resource.id}>
        <a href={designResourceHref(resource.id)} target="_blank" rel="noreferrer">{resource.title}</a>
      </li>)}
    </ul>
  </section>;
}

export function DesignResourcePicker({ resources, onChange, maximum, initialKind, label = "引用设计资源" }: {
  resources: AnnotationDesignResource[];
  onChange: (resources: AnnotationDesignResource[]) => void;
  label?: string;
  maximum?: number;
  initialKind?:ResourceKind;
}) {
  const field = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [kind,setKind]=useState<ResourceKind|"">(initialKind??"");
  const [limit, setLimit] = useState(pageSize);
  const catalog = useDesignResourceCatalog(open);
  const favorites = useLibraryFavorites(open);
  const usage = useQuery({ queryKey: ["design-resource-usage"], staleTime: Infinity, queryFn: () => api.getDesignResourceUsage({}), enabled: open });
  const counts = usage.data?.counts;
  const results = favoriteFirst(findDesignResources(catalog.data?.resources ?? [], query, kind), item => favorites.resources.has(item.id),
    (a, b) => (counts?.[b.id] ?? 0) - (counts?.[a.id] ?? 0));
  const selected = new Set(resources.map(resource => resource.id));
  const atLimit = maximum !== undefined && selected.size >= maximum;
  const remove = (id: string) => onChange(resources.filter(resource => resource.id !== id));

  return <details className="annotation-resource-picker" onToggle={event => {
    const next = event.currentTarget.open;
    setOpen(next);
    if (!next && initialKind) {
      setKind(initialKind);
      setQuery("");
      setLimit(pageSize);
    }
  }}>
    <summary>{label}{resources.length ? ` · ${resources.length}` : ""}</summary>
    <div className="annotation-resource-fields">
      {resources.length ? <ul className="annotation-resource-selected" aria-label="已选设计资源">
        {resources.map(resource => <li key={resource.id}>
          <span>{resource.title}</span>
          <button type="button" className="app-button" aria-label={`移除 ${resource.title}`} onClick={() => remove(resource.id)}>移除</button>
        </li>)}
      </ul> : null}
      <search aria-label="搜索可引用的设计资源">
        <label htmlFor={field}>搜索设计资源</label>
        <input id={field} name="design_resource_query" type="search" value={query} maxLength={150}
          placeholder="名称、编号或关键词" autoComplete="off" spellCheck={false}
          onChange={event => { setQuery(event.target.value); setLimit(pageSize); }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
          }} />
        {initialKind ? <label>引用类型<select value={kind} onChange={event=>{setKind(event.target.value as ResourceKind|"");setLimit(pageSize)}}>
          <option value={initialKind}>{resourceKinds[initialKind]}</option>
          <option value="">全部设计资源</option>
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
    </div>
  </details>;
}
