import {FilmTracks} from "./FilmTracks";
import {directorMap,expressionIdea} from "../../shared/director-map";
import {useState} from "react";
import "./director-map.css";
export function DirectorMap({scenes,fps,projectId}:{projectId:number;scenes:Parameters<typeof directorMap>[0];fps:number}){
  const [selected,set]=useState(0);
  const [sentence,pick]=useState(0);
  const rows=directorMap(scenes,fps);
  const index=Math.min(selected,rows.length-1);
  const row=rows[index];
  if(!row)return null;
  const lines=(scenes[index]?.sound||"").match(/[^。！？\n]+[。！？]?/g)??[];
  const maxChars=rows.reduce((peak,r)=>Math.max(peak,r.sound_chars),1);
  const idea=lines[sentence]?expressionIdea(lines[sentence]):row;
  return <details className="director-map delivery-panel">
    <summary>全片节奏与表达 · {rows.length} 场 · {Math.round(rows.at(-1)!.end/fps)} 秒</summary>
    <p>条宽表示计划时长，短场保留最小点击宽度。声音栏已填 {rows.filter(r=>r.sound_chars>0).length}/{rows.length} 场。竖条表示文字量，不能据此判断实际语速。</p>
    <div className="dm-bars">{rows.map((r,i)=><button key={r.scene} type="button" title={r.title+" · "+r.seconds.toFixed(1)+" 秒"}
      aria-label={"第 "+(i+1)+" 场 "+r.title} aria-pressed={i===index} onClick={()=>{set(i);pick(0);}}
      style={{flexGrow:r.seconds}}><i style={{height:r.sound_chars*95/maxChars+"%"}}/><b>{i+1}</b></button>)}</div>
    <h4>{row.title} · {(row.start/fps).toFixed(1)}–{(row.end/fps).toFixed(1)} 秒</h4>
    <p>{row.intent||scenes[index]?.motion||"未填写分镜意图"}</p>
    {row.changes.length>0&&<p>与前场描述不同的部分　{row.changes.join("、")}</p>}
    {row.echoes.length>0&&<p>相同描述　{row.echoes.join("，")}。保留呼应时可让同一对象承载新含义。</p>}
    {lines.length>1&&<select aria-label="按句查看表达" style={{maxWidth:"100%"}} value={sentence} onChange={e=>pick(Number(e.target.value))}>
      {lines.map((line,k)=><option key={k} value={k}>{k+1}　{line}</option>)}
    </select>}
    {lines[sentence]&&<p>{lines[sentence]}</p>}
    <strong>{idea.question}</strong><p>可选试法　{idea.experiment}</p>
    <FilmTracks {...{scenes,rows,index,projectId}} choose={i=>{set(i);pick(0);}}/>
  </details>;
}
