import {useQuery} from "@tanstack/react-query";
import {api} from "./api";
import {overlaps,tracks} from "../../shared/film-tracks";
import type {directorMap} from "../../shared/director-map";

type Props={scenes:Parameters<typeof directorMap>[0];rows:ReturnType<typeof directorMap>;index:number;choose:(i:number)=>void;projectId:number};
export function FilmTracks({scenes,rows,index,choose,projectId}:Props){
  const history=useQuery({queryKey:["film-history",projectId],enabled:false,retry:false,queryFn:async()=>{
    const {comparison}=await api.listProjects({comparison_for:projectId});
    if(!comparison)throw new Error("需要更新本地服务");
    const result=await Promise.allSettled(comparison.samples.map(async p=>({
      id:p.id,name:p.name,scenes:(await api.listScenes({project_id:p.id,read_only:true})).scenes
    })));
    const projects=result.flatMap(x=>x.status==="fulfilled"&&x.value.scenes.length?[x.value]:[]);
    return {projects,eligible:comparison.eligible,missed:result.length-projects.length};
  }});
  const sample=history.data?.projects??[];
  const matches=history.isError||history.isFetching?[]:overlaps(scenes,sample);
  const coverage=["情绪","视觉复杂度","配乐动态","信息密度","镜头运动","叙事时长"];
  const empty=["未识别情绪描述","未登记图层","未识别配乐提示","缺少声音文本或时长","未填写机位或未识别运镜","缺少时长"];
  const values=rows.map((r,i)=>tracks(scenes[i]!,r.seconds));
  return <>
    <h4>全片导演 · 分镜计划</h4>
    <p>情绪、配乐和运镜取自描述，覆盖率按可显示的场次计算。机位栏已填 {scenes.filter(s=>s.camera?.trim()).length}/{scenes.length} 场。图层数和声音栏字数仅供估算。横向按场排列，— 表示缺少线索。点击列头查看该场。</p>
    <div className="film-grid"><table><thead><tr><th>轨道</th>{rows.map((_,i)=><th key={i}><button type="button" aria-pressed={index===i} onClick={()=>choose(i)}>第 {i+1} 场</button></th>)}</tr></thead>
      <tbody>{coverage.map((name,k)=>{
        const count=values.filter(v=>v[k]).length;
        return <tr key={name}><th>{name} <small>{count}/{values.length}</small></th>
          {count?values.map((v,i)=><td key={i} data-current={index===i}>{v[k]||"—"}</td>):
            <td colSpan={values.length}>{empty[k]}</td>}</tr>;
      })}</tbody>
    </table></div>
    <h4>创意多样性 · <button type="button" disabled={history.isFetching} onClick={()=>void history.refetch()}>{history.isFetching?"读取中…":"对照其他项目"}</button></h4>
    {history.isError?<p>项目读取失败，请重试。</p>:!history.isFetching&&history.data&&<p role="status">
      有分镜的其他创作项目共 {history.data.eligible} 个，按场数、更新时间取前 8 个。
      实际对照 {sample.length} 个项目、{sample.reduce((n,p)=>n+p.scenes.length,0)} 场。
      {history.data.missed>0&&<>另有 {history.data.missed} 个项目读取失败或已无分镜，请重试。</>}
      {sample.length<3?"样本不足 3 个，不判断风格趋同。":!matches.length&&"本次样本没有匹配词表的共同描述。"}
      {matches.length>0&&"共同用词仅供核对，可以保留系列风格。"}
    </p>}
    {matches.map(m=><details key={m.axis+m.id+m.tag}><summary>{m.axis} · {m.tag}　与《{m.name}》共有</summary>
      <p>本片第 {m.here.join("、")} 场 · 对方第 {m.there.join("、")} 场</p><p>可选尝试　{m.idea}</p></details>)}
  </>;
}
