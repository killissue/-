import {useState} from "react";
import {useMutation} from "@tanstack/react-query";
import {api} from "../../api";
import {useInvalidate} from "../../app/shared";
import {DirectorReferenceCard,DirectorReferencePicker} from "../../story-stage/DirectorReferences";
import type {DirectorReference,DirectorReferencePointer} from "../../../../shared/director-reference";

export function SceneDirectorReference({projectId,sceneId,reference,note}:{projectId:number;sceneId:number;reference?:DirectorReference;note?:string}) {
  const invalidate=useInvalidate();
  const [open,setOpen]=useState(false);
  const [selected,setSelected]=useState<DirectorReferencePointer|null|undefined>(undefined);
  const [text,setText]=useState("");
  const save=useMutation({
    mutationFn:()=>api.setSceneDirectorReference({project_id:projectId,scene_id:sceneId,director_source:selected,note:text.trim()}),
    onSuccess:async()=>{await invalidate();setOpen(false);},
  });
  const begin=()=>{save.reset();setSelected(undefined);setText(note??"");setOpen(true);};
  return <section className="director-scene-ref" aria-label="分镜导演数据">
    {reference&&<DirectorReferenceCard reference={reference}/>}
    {!open?<>
      {note&&<p>{note}</p>}
      <button type="button" className="app-button" onClick={begin}>{reference||note?"编辑导演批注":"引用导演数据"}</button>
    </>:<form onSubmit={e=>{e.preventDefault();save.mutate();}}>
      <DirectorReferencePicker projectId={projectId} value={selected===undefined?reference:selected} onChange={setSelected}/>
      <label>分镜批注<textarea aria-label="分镜导演批注" rows={2} maxLength={2000} value={text} onChange={e=>setText(e.currentTarget.value)}
        placeholder="例如：保留这里的入画走位，镜头切换再晚一点。"/></label>
      <div className="director-scene-actions">
        <button type="submit" className="app-button" disabled={save.isPending||(selected===undefined&&text.trim()===(note??""))}>保存导演批注</button>
        <button type="button" className="app-button" disabled={save.isPending} onClick={()=>setOpen(false)}>取消</button>
      </div>
      {save.isError&&<p role="alert">{save.error.message}</p>}
    </form>}
  </section>;
}
