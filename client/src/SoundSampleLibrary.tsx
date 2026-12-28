import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  designResourceToken, findDesignResources, isLocalSoundFile, type MotionResource,
} from "../../shared/design-resources.mjs";
import { api } from "./api";
import { readResourceBase64, useRefreshDesignCatalog } from "./DesignResourceEditor";
import { type useDesignResourceCatalog, useResourceSync } from "./design-resource-catalog";

const groups = ["环境声", "拟音", "人声", "音乐片段", "其他"] as const;
type Group = typeof groups[number];
const ext = /\.(wav|mp3|m4a|ogg|opus|flac)$/i;
const audioFiles = (entry: MotionResource) => (entry.files ?? []).filter(file => isLocalSoundFile(file.ref));
const categoryOf = (entry: MotionResource) => groups.find(group => entry.keywords.includes(group)) ?? "其他";
const pageSize = 20;

function CopySample({ id }: { id: string }) {
  const token = designResourceToken(id);
  const [status,setStatus] = useState<"idle"|"copied"|"manual">("idle");
  return <>
    <button type="button" className="app-button" onClick={async () => {
      try { await navigator.clipboard.writeText(token); setStatus("copied"); }
      catch { setStatus("manual"); }
    }}>复制引用</button>
    {status==="copied" && <span role="status">已复制</span>}
    {status==="manual" && <input aria-label="采样引用" readOnly value={token} onFocus={event=>event.currentTarget.select()} />}
  </>;
}

function ImportSample({ onClose, onSaved }: { onClose: () => void; onSaved: (title:string) => void }) {
  const refresh=useRefreshDesignCatalog();
  const heading=useId();
  const [file,setFile]=useState<File|null>(null);
  const [title,setTitle]=useState("");
  const save=useMutation({
    mutationFn: async ({audio,name,category,note,keywords,source}: {
      audio:File; name:string; category:Group; note:string; keywords:string; source:string;
    })=>{
      const format=audio.name.match(ext)?.[1]?.toLowerCase();
      if (!format || !audio.size || audio.size>10*1024*1024) throw new Error("请选择不超过 10 MB 的非空 WAV、MP3、M4A、OGG、Opus 或 FLAC。");
      const tags=keywords.split(/[、,，\n]/u).map(word=>word.trim()).filter(word=>word && !groups.includes(word as Group));
      if(tags.length>39 || tags.some(word=>word.length>60)) throw new Error("最多 39 个关键词，每个不超过 60 个字。");
      return await api.saveDesignResource({
        catalog:"design-assets", id:"sample-"+crypto.randomUUID(), expected:null,
        entry:{kind:"sound",storage:"long_term",title:name,summary:note||("可复用的"+category+"采样。"),
          source,keywords:[category,...tags]},
        files:[{role:"file",name:"sample."+format,label:name.slice(0,80),data_base64:await readResourceBase64(audio)}],
      });
    },
    onSuccess: async (_result,args)=>{ await refresh(); onSaved(args.name); },
  });
  return <form className="design-resource-editor" aria-labelledby={heading} onSubmit={event=>{
    event.preventDefault();
    if(!file||save.isPending)return;
    const data=new FormData(event.currentTarget);
    const name=title.trim();
    if(!name) return;
    save.mutate({audio:file,name,category:data.get("category") as Group,note:String(data.get("note")??"").trim(),
      keywords:String(data.get("keywords")??""),source:String(data.get("source")??"").trim()});
  }}>
    <h3 id={heading}>导入声音</h3>
    <fieldset disabled={save.isPending}>
      <label>音频文件<input required type="file" accept=".wav,.mp3,.m4a,.ogg,.opus,.flac" onChange={event=>{
        const chosen=event.target.files?.[0]??null; setFile(chosen); save.reset();
        if(chosen&&!title) setTitle(chosen.name.replace(ext,"").slice(0,160));
      }}/></label>
      <label>采样名称<input required maxLength={160} value={title} onChange={event=>setTitle(event.target.value)}/></label>
      <label>声音类型<select name="category" defaultValue="拟音">{groups.map(group=><option key={group}>{group}</option>)}</select></label>
      <label>关键词（用顿号或逗号隔开）<input name="keywords" maxLength={300} placeholder="例如：木地板、近距离、干声"/></label>
      <label>来源与授权（选填）<input name="source" maxLength={500} placeholder="例如：自己录制，可用于成片"/></label>
      <label>备注（选填）<textarea name="note" maxLength={2000} rows={2}/></label>
    </fieldset>
    {save.error && <p role="alert">{save.error.message}</p>}
    <div className="motion-resource-links">
      <button className="app-button is-primary" type="submit" disabled={save.isPending||!file||!title.trim()}>
        {save.isPending?"正在保存…":"保存采样"}
      </button>
      <button className="app-button" type="button" disabled={save.isPending} onClick={onClose}>取消</button>
    </div>
  </form>;
}

export function SoundSampleLibrary({ catalog }: { catalog: ReturnType<typeof useDesignResourceCatalog> }) {
  const heading=useId(), searchId=useId();
  const [query,setQuery]=useState("");
  const [group,setGroup]=useState<Group|"">("");
  const [importing,setImporting]=useState(false);
  const [notice,setNotice]=useState("");
  const [page,setPage]=useState(0);
  const sound=(catalog.data?.resources??[]).filter(item=>item.kind==="sound"&&audioFiles(item).length);
  const matching=findDesignResources(sound,query,"sound").filter(item=>!group||categoryOf(item)===group).reverse();
  const lastPage=Math.max(0,Math.ceil(matching.length/pageSize)-1), current=Math.min(page,lastPage);
  const visible = matching.slice(current*pageSize,(current+1)*pageSize);
  const syncLabel = useResourceSync(visible.map(entry => entry.id));
  return <section className="sound-sample-library" aria-labelledby={heading}>
    <header className="motion-resource-toolbar">
      <div><h3 id={heading}>声音采样库</h3><p>把声音留在本机，先试听，再给 AI 或审片批注引用。</p></div>
      <button className="app-button is-primary" type="button" aria-expanded={importing} onClick={()=>{setImporting(!importing);setNotice("");}}>
        {importing?"收起导入":"导入采样"}
      </button>
    </header>
    {importing && <ImportSample onClose={()=>setImporting(false)} onSaved={name=>{
      setNotice("已保存「"+name+"」");setImporting(false);setQuery("");setGroup("");setPage(0);
    }}/>}
    {notice&&<p role="status">{notice}</p>}
    <search className="motion-resource-field">
      <label htmlFor={searchId}>搜索声音</label>
      <input id={searchId} type="search" value={query} maxLength={300} placeholder="名称、关键词或粘贴引用" onChange={event=>{setQuery(event.target.value);setPage(0);}}/>
    </search>
    <div className="motion-resource-links" role="group" aria-label="声音分类">
      {(["",...groups] as const).map(key=><button key={key} type="button"
        className={"app-button"+(key===group?" is-primary":"")} aria-pressed={key===group} onClick={()=>{setGroup(key);setPage(0);}}>{key||"全部"}</button>)}
    </div>
    {catalog.isError?<p role="alert">无法读取声音目录。<button type="button" className="app-button" onClick={()=>void catalog.refetch()}>重试</button></p>
      :catalog.isPending?<p role="status">正在读取声音…</p>
      :!matching.length?<p>{sound.length?"没有符合条件的声音。":"还没有采样。可以先导入一段脚步声或环境底声。"}</p>:null}
    <ul className="sound-sample-list">
      {visible.map(entry=><li key={entry.id} className="motion-resource-card">
        <div className="motion-resource-toolbar"><strong>{entry.title}</strong><span className="motion-resource-meta">{categoryOf(entry)}</span></div>
        {syncLabel.missingPack(entry.id) ? <p role="status"><strong>资源包未下载</strong> · 请在设计资料库下载对应资源包后再试听</p>
          : syncLabel(entry.id) ? <p role="status"><strong>{syncLabel(entry.id)}</strong> · 请核对本地附件后刷新</p> : null}
        <ul className="motion-sound-previews" aria-label={entry.title+"的采样"}>{audioFiles(entry).map(audio=><li key={audio.ref}>
          {audio.label!==entry.title && <span>{audio.label}</span>}
          <audio controls preload="none" aria-label={"试听 "+audio.label} src={audio.ref} onPlay={event=>{
            const current=event.currentTarget;
            current.closest(".sound-sample-library")?.querySelectorAll("audio").forEach(player=>{if(player!==current)player.pause();});
          }}/>
          <a className="app-button" download href={audio.ref} aria-label={"下载 "+audio.label}>下载</a>
        </li>)}</ul>
        <div className="motion-resource-links">
          <CopySample id={entry.id}/>
          <a className="app-button" href={"/?module=capabilities&resource=design&exact=1&asset="+encodeURIComponent(entry.id)}>查看资料</a>
        </div>
        {entry.source && entry.source!=="用户提供" && <p className="motion-resource-meta">来源：{entry.source}{entry.original?.startsWith("https://")&&<> · <a href={entry.original} target="_blank" rel="noreferrer">原始来源</a></>}</p>}
      </li>)}
    </ul>
    {lastPage>0 && <nav aria-label="声音翻页" className="motion-resource-links">
      <button className="app-button" type="button" disabled={current===0} onClick={()=>setPage(current-1)}>上一页</button>
      <span>{current+1} / {lastPage+1}</span>
      <button className="app-button" type="button" disabled={current===lastPage} onClick={()=>setPage(current+1)}>下一页</button>
    </nav>}
  </section>;
}
