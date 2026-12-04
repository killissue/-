import {useState,type ReactNode} from "react";
import {useMutation} from "@tanstack/react-query";
import type { CollectionFields } from "../../shared/collection";
import "./collection.css";

export function CollectionForm({initial,save,children,disabled=false,editing=false}: {
  initial:CollectionFields; save:(fields:CollectionFields)=>Promise<unknown>; children?:ReactNode;
  disabled?:boolean; editing?:boolean;
}) {
  const [title,setTitle]=useState(initial.title);
  const [tags,setTags]=useState(initial.tags.join("、"));
  const [note,setNote]=useState(initial.note);
  const mutation=useMutation({mutationFn:save});
  const submit=()=>{
    const list=[...new Set(tags.split(/[,，、]+/u).map(item=>item.trim()).filter(Boolean))];
    mutation.mutate({title:title.trim(),note:note.trim(),tags:list});
  };
  return <form className="collection-form" onSubmit={event=>{event.preventDefault();if(!mutation.isPending&&!disabled&&title.trim())submit();}}>
    {children}
    <label>收藏名称<input value={title} maxLength={120} required readOnly={mutation.isPending} onChange={event=>{setTitle(event.target.value);mutation.reset();}}/></label>
    <label>标签<input value={tags} maxLength={300} readOnly={mutation.isPending} placeholder="如：背光、构图、转场" onChange={event=>{setTags(event.target.value);mutation.reset();}}/></label>
    <label>用途或喜欢的细节<textarea value={note} maxLength={2000} rows={2} readOnly={mutation.isPending} onChange={event=>{setNote(event.target.value);mutation.reset();}}/></label>
    <div className="collection-actions">
      <button type="submit" className="app-button is-primary" disabled={disabled||mutation.isPending||!title.trim()}>{editing?"保存收藏信息":"确认收录"}</button>
      {mutation.isPending?<span role="status">正在保存…</span>:mutation.isSuccess?<span role="status">{editing?"已更新收藏":"已收录到媒体与草图收藏"}</span>:null}
    </div>
    {mutation.isError?<p role="alert">{mutation.error.message}</p>:null}
  </form>;
}
