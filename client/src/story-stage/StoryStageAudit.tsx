import {useEffect,useRef,useState} from "react";
import {evaluateStoryStage,type StoryStage} from "../../../shared/story-stage";

type Finding={a:string;b:string;first:number;last:number;depth:number;samples:number;approximate:boolean};
/** Sampled timeline audit, not a continuous swept-mesh collision guarantee. */
export default function StoryStageAudit({stage,blocked,seek}:{stage:StoryStage;blocked:boolean;seek:(seconds:number)=>void}){
 const [findings,setFindings]=useState<Finding[]|null>(null),[count,setCount]=useState(0),[progress,setProgress]=useState<number|null>(null);
 const [error,setError]=useState(""),[unknown,setUnknown]=useState<string[]>([]);
 const generation=useRef(0);
 useEffect(()=>{generation.current++;setFindings(null);setCount(0);setProgress(null);setUnknown([]);setError("");return ()=>{generation.current++;};},[stage]);
 const names=new Map(stage.objects.map(o=>[o.id,o.name]));
 const name=(id:string)=>id==="$floor"?"地面":names.get(id)??id;
 async function scan(){
  const revision=++generation.current, source=stage;
  const hz=12,total=Math.ceil(source.duration*hz)+1, rows=new Map<string,Finding>(),unsupported=new Set<string>();
  setFindings(null);setProgress(0);setError("");
  try{
   for(let i=0;i<total;i++){
    if(generation.current!==revision)return;
    const time=Math.min(i/hz,source.duration);
    const frame=evaluateStoryStage(source,time);
    for(const p of frame.diagnostics.unsupported)unsupported.add(p.object_id);
    for(const p of frame.diagnostics.penetrations){
     const key=p.a+"|"+p.b, old=rows.get(key);
     if(old){old.last=time;old.samples++;old.depth=Math.max(old.depth,p.depth);old.approximate||=p.approximate;}
     else rows.set(key,{...p,first:time,last:time,samples:1});
    }
    if(i%10===0){setProgress(i/total);await new Promise<void>(done=>window.setTimeout(done,0));}
   }
   if(generation.current!==revision)return;
   setFindings([...rows.values()].sort((a,b)=>a.first-b.first||b.depth-a.depth));setUnknown([...unsupported]);setCount(total);setProgress(null);
  }catch(e){if(generation.current===revision){setError(String(e));setProgress(null);}}
 }
 return <div className="story-timeline-audit">
  <button type="button" className="app-button" disabled={blocked||progress!==null} onClick={()=>void scan()}>{progress!==null?"检查中…":"检查全时间轴（12 次/秒）"}</button>
  {progress!==null&&<><progress max={1} value={progress}/><button type="button" className="app-button" onClick={()=>{generation.current++;setProgress(null);}}>取消检查</button></>}
  {error&&<p role="alert">{error}</p>}
  {findings!==null&&<>
   <p role="status" className="story-hint">检查 {count} 个采样点：{findings.length} 组重叠；{unknown.length} 个对象无碰撞代理。离散采样可能遗漏两帧之间的短暂穿模。</p>
   <ul>{findings.slice(0,100).map(f=><li key={f.a+"|"+f.b}><button type="button" className="app-button" onClick={()=>seek(f.first)}>{f.first.toFixed(2)} s</button> {name(f.a)} × {name(f.b)} · 最大 {f.depth.toFixed(3)} m{f.approximate?"（近似）":""}，命中 {f.samples} 次</li>)}</ul>
   {findings.length>100&&<p className="story-hint">只显示前 100 组。</p>}
  </>}
 </div>;
}
