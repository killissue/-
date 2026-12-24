import {useDeferredValue,useState} from "react";
import {useMutation,useQuery} from "@tanstack/react-query";
import {api} from "./api";
import {CollectionForm} from "./CollectionForm";
import {SketchPicture} from "./SketchPicture";
import {CollectionMotion} from "./MotionReference";
import type { CollectionView } from "../../shared/collection";
import { sketchCollectionDrag } from "../../shared/sketch-selection";
import { ResourcePurpose } from "./ResourcePurpose";

export type ShapeCollection=Extract<CollectionView,{kind:"shapes"}>;
const labels={video:"视频",image:"静帧",shapes:"画布元素"};
const purposes={video:"video",image:"still",shapes:"sketch"} as const;

function CollectionCard({item,insert,drag,space}: {item:CollectionView;insert?:(item:ShapeCollection)=>void;drag?:(item:ShapeCollection|null)=>void;space:number}) {
  const [expanded,setExpanded]=useState(false);
  const [armed,setArmed]=useState(false);
  const [editing,setEditing]=useState(false);
  const removal=useMutation({mutationFn:()=>api.removeCollection({id:item.id})});
  const src=item.kind==="shapes" ? "" : `/collection-media/${item.media.file}`;
  return <li className="collection-card">
    <details onToggle={event=>{setExpanded(event.currentTarget.open);if(!event.currentTarget.open){setArmed(false);setEditing(false);}}}>
      <summary><ResourcePurpose kind={purposes[item.kind]} /><strong>{item.title}</strong>
        {item.tags.length&&!expanded?<span className="collection-summary-tags">{item.tags.slice(0,3).join(" · ")}</span>:null}</summary>
      {expanded?<div className="collection-content">
        <div className="collection-preview">{item.kind==="shapes" ? <SketchPicture aspect={item.design.aspect} light={item.design.light}
          frame={{id:item.id,frame:0,background:"#263B52",lockBackground:false,note:"",shapes:item.design.shapes}}/>
          : !item.available ? <p role="status">本机收藏媒体文件缺失。</p>
          : item.kind==="image" ? <img src={src} alt={item.title} width={320} height={180} loading="lazy"/>
          : <video src={src} controls playsInline preload="metadata" aria-label={item.title} onLoadedMetadata={event=>{
            if(item.media.offset>0&&item.media.offset<event.currentTarget.duration)event.currentTarget.currentTime=item.media.offset;
          }} />}</div>
        <div className="collection-meta">
        <p className="collection-source">{item.source.project_name||"原项目"} · {item.kind==="shapes" ? `${item.design.shapes.length} 个元素 · 第 ${item.design.frame} 帧`
          : item.media.batch_id==="final"?"最终交付":item.media.batch_id}{item.kind==="video"&&item.media.offset>0 ? ` · 参考 ${item.media.offset.toFixed(2)} 秒` : ""}</p>
        {item.tags.length?<ul className="collection-tags" aria-label="收藏标签">{item.tags.map(tag=><li key={tag}>{tag}</li>)}</ul>:null}
        {item.note?<p className="collection-note">{item.note}</p>:null}
        {insert&&item.kind==="shapes" ? <div className="collection-actions"><button type="button" className="app-button is-primary"
          disabled={item.design.shapes.length>space} onClick={()=>insert(item)}
          draggable={!!drag && item.design.shapes.length<=space} onDragStart={event=>{
            if(!drag || item.design.shapes.length>space){event.preventDefault();return;}
            event.dataTransfer.effectAllowed="copy";
            event.dataTransfer.setData(sketchCollectionDrag,item.id);
            drag(item);
          }} onDragEnd={()=>drag?.(null)} title="也可拖到画布指定位置">插入本帧</button>
          {item.design.shapes.length>space?<span>此帧最多再放 {space} 个元素</span>:null}</div> : !insert ? <>
          <div className="collection-actions">
            {src&&item.available?<a href={src} className="app-button" download={`${item.title}.${item.kind!=="shapes" ? item.media.file.split(".").at(-1) : ""}`}>下载</a>:null}
            <button type="button" className="app-button" aria-expanded={editing} onClick={()=>{setEditing(value=>!value);setArmed(false);}}>编辑收藏</button>
            <button type="button" className="app-button is-danger" disabled={removal.isPending} onClick={()=>armed ? removal.mutate() : setArmed(true)}>{armed?"确认移除收藏副本":"移除收藏副本"}</button>
            {armed?<button type="button" className="app-button is-quiet" disabled={removal.isPending} onClick={()=>setArmed(false)}>取消移除</button>:null}
          </div>
          {armed&&item.kind!=="shapes"?<p className="collection-source">最后一条对应收藏移除时，其收藏文件也会移除。</p>:null}
          {removal.isError?<p role="alert">{removal.error.message}</p>:null}
          {editing?<CollectionForm initial={item} editing save={fields=>api.updateCollection({id:item.id,...fields})}/>:null}
        </>:null}
        </div>
      </div>:null}
      {expanded&&!insert&&item.kind==="video"&&item.available?<CollectionMotion item={item}/>:null}
    </details>
  </li>;
}

export default function CollectionLibrary({insert,drag,space=36}: {insert?:(item:ShapeCollection)=>void;drag?:(item:ShapeCollection|null)=>void;space?:number}) {
  const [query,setQuery]=useState("");
  const [kind,setKind]=useState<keyof typeof labels|"">("");
  const [page,setPage]=useState(0);
  const search=useDeferredValue(query);
  const selected=insert ? "shapes" : kind||undefined;
  const size=12;
  const response=useQuery({queryKey:["collections",search,selected,page],queryFn:()=>api.listCollections({query:search,kind:selected,offset:page*size,limit:size})});
  const total=response.data?.total??0;
  return <section className="collection-library" aria-label={insert?"从收藏中插入":"收藏"}>
    <search className="collection-actions" aria-label="搜索收藏">
      <label>关键词<input type="search" value={query} maxLength={200} placeholder="名称、标签、笔记或元素名称" onChange={event=>{setQuery(event.target.value);setPage(0);}}/></label>
      {!insert?<label>类型<select value={kind} onChange={event=>{setKind(event.target.value as typeof kind);setPage(0);}}>
        <option value="">全部收藏</option>{Object.entries(labels).map(([value,label])=><option value={value} key={value}>{label}</option>)}
      </select></label>:null}
    </search>
    <div className="collection-actions collection-result-tools">
      {response.isError?<p role="alert">{response.error.message} <button className="app-button" type="button" onClick={()=>void response.refetch()}>重试</button></p>
        : <p role="status" className="collection-source">{response.isPending?"正在读取收藏…":total?`${total} 项收藏`:search?"没有符合关键词的收藏。":"暂无收藏。可在审片或设计画布中收录。"}</p>}
      {!response.isError&&(page>0||total>size)?<nav className="collection-actions" aria-label="收藏分页">
        <button type="button" className="app-button" disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
        <button type="button" className="app-button" disabled={(page+1)*size>=total} onClick={()=>setPage(page+1)}>下一页</button>
      </nav>:null}
    </div>
    {!insert?<p className="collection-source">管理收录的视频、静帧和草图组合。资料星标可在「已收藏资料」查看。</p>:null}
    <ul className="collection-list">{response.data?.items.map(item=><CollectionCard key={item.id} item={item} insert={insert} drag={drag} space={space}/>)}</ul>
  </section>;
}
