import {useQuery} from "@tanstack/react-query";
import {api} from "./api";
import {overlaps,tracks} from "../../shared/film-tracks";
import type {directorMap} from "../../shared/director-map";

type Props={scenes:Parameters<typeof directorMap>[0];rows:ReturnType<typeof directorMap>;index:number;choose:(i:number)=>void;projectId:number};
export function FilmTracks({scenes,rows,index,choose,projectId}:Props){
  const history=useQuery({queryKey:["film-history",projectId],enabled:false,retry:false,queryFn:async()=>{
    const projects=(await api.listProjects({})).projects.filter(p=>p.id!==projectId).slice(0,8);
    return Promise.all(projects.map(async p=>({id:p.id,name:p.name,scenes:(await api.listScenes({project_id:p.id})).scenes})));
  }});
  const matches=overlaps(scenes,history.data??[]);
  const values=rows.map((r,i)=>tracks(scenes[i]!,r.seconds));
  return <>
    <h4>全片导演 · 分镜计划</h4>
    <p>情绪、配乐和运镜取自描述。图层数和声音栏字数仅供估算。横向按场排列，— 表示缺少线索。点击列头查看该场。</p>
    <div className="film-grid"><table><thead><tr><th>轨道</th>{rows.map((_,i)=><th key={i}><button type="button" aria-pressed={index===i} onClick={()=>choose(i)}>第 {i+1} 场</button></th>)}</tr></thead>
      <tbody>{["情绪","视觉复杂度","配乐动态","信息密度","镜头运动","叙事时长"].map((name,k)=><tr key={name}><th>{name}</th>{values.map((v,i)=><td key={i} data-current={index===i}>{v[k]||"—"}</td>)}</tr>)}</tbody>
    </table></div>
    <h4>创意多样性 · <button type="button" disabled={history.isFetching} onClick={()=>void history.refetch()}>{history.isFetching?"读取中…":"对照其他项目"}</button></h4>
    {history.isError?<p>项目读取失败，请重试。</p>:history.data&&<p>{history.data.length?"已对照列表前 "+history.data.length+" 个其他项目。"+(matches.length?"以下是共同用词，系列风格可以保留。":"未发现词表内的共同线索。"):"暂无其他项目可对照。"}</p>}
    {matches.map(m=><details key={m.axis+m.id+m.tag}><summary>{m.axis} · {m.tag}　与《{m.name}》共有</summary>
      <p>本片第 {m.here.join("、")} 场 · 对方第 {m.there.join("、")} 场</p><p>可选尝试　{m.idea}</p></details>)}
  </>;
}
