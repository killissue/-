import {useState} from "react";
import {SemanticPreprocessPanel} from "./SemanticPreprocessPanel";
import type {ScriptRelationGraph} from "../../shared/script-relation-graph";

const labels={in_front:"在前",occludes:"遮挡",before:"先于",looks_at:"看向",part_of:"属于",bound_to:"绑定到"};
const groups=[
  {id:"picture",name:"画面构造",kinds:["occludes","in_front","part_of"]},
  {id:"binding",name:"绑定与交接",kinds:["bound_to"]},
  {id:"action",name:"人物动作",kinds:["looks_at"]},
  {id:"beats",name:"叙事顺序",kinds:["before"]},
] as const;

export function ScriptDirectionGraph({graph,status,changed,version,projectId,versionId,pending,error,onGenerate}:{
  graph?:ScriptRelationGraph|null;status?:string;changed:boolean;version:number|null;projectId?:number;versionId?:number|null;pending:boolean;error?:string;onGenerate:()=>void;
}) {
  const [copied,setCopied]=useState(false);
  const labelsById=new Map(graph?.nodes.map(node=>[node.id,node.label]));
  const scoped=status==="current"&&graph?.edges.some(edge=>edge.scope);
  const canUse=!!graph&&status==="current"&&!changed;
  async function copy(){
    if(!canUse)return;
    try {
      await navigator.clipboard.writeText(JSON.stringify({
        role:"工作指导，不替代视觉规划的画面主体目标",
        usage:"先核对关系及镜头范围；只有定位到镜头和帧段的关系会随执行单交给渲染。",
        graph,
      },null,2));
      setCopied(true);
    }catch{setCopied(false);}
  }
  return <aside aria-label="编导图谱" className="script-direction-graph">
    <header>
      <div><span className="script-direction-eyebrow">工作指导</span><h4>编导图谱</h4></div>
      {graph?<small data-stale={!canUse||undefined}>文稿 v{graph.script_version}{!canUse?" · 待复核":""}</small>:null}
    </header>
    <p className="text-editor-muted">把正文里的前后、遮挡和动作关系交给 AI。画面目标仍由视觉规划决定。</p>
    <div className="script-direction-actions">
      <button type="button" className="app-button" disabled={pending||changed||version===null||scoped} onClick={onGenerate}>
        {pending?"生成中…":graph?"重新生成":"AI 生成图谱"}
      </button>
      {canUse?<button type="button" className="app-button" onClick={()=>void copy()}>{copied?"已复制":"复制工作指导"}</button>:null}
    </div>
    {projectId!==undefined&&<SemanticPreprocessPanel stage="graph" projectId={projectId} versionId={versionId??undefined} disabled={changed||version===null||!!scoped||pending}/>}
    {scoped?<p className="text-editor-muted">已有镜头关系，整稿重生成已锁定。AI 可在原图逐条更新。</p>:null}
    {changed?<p className="text-editor-muted">先保存正文，再为这个版本生成图谱。</p>:null}
    {error?<p className="script-direction-message" role="alert">{error}</p>:null}
    {!graph&&!error?<p className="script-direction-empty">尚无图谱。生成后可在这里核对 AI 理解的关系。</p>:null}
    {graph?<div className="script-direction-groups">{groups.map(group=>{
      const edges=graph.edges.filter(edge=>(group.kinds as readonly string[]).includes(edge.kind));
      if(!edges.length)return null;
      return <section key={group.id} data-relation-group={group.id}>
        <h5>{group.name} <span>{edges.length}</span></h5>
        <ul>{edges.map(edge=><li key={edge.id}>
          <div className="script-direction-line">
            <b>{labelsById.get(edge.from)}</b><span>{labels[edge.kind]} <span aria-hidden="true">→</span></span><b>{labelsById.get(edge.to)}</b>
          </div>
          {edge.scope?<p>{edge.scope.scene_id} · {edge.scope.start_frame}–{edge.scope.end_frame-1} 帧{edge.anchors?(" · "+edge.anchors.child+" → "+edge.anchors.parent):null}</p>:null}
          {edge.note?<p>{edge.note}</p>:null}
        </li>)}</ul>
      </section>;
    })}</div>:null}
  </aside>;
}
