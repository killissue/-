import {linkedPreview} from "../../../shared/sketch-boards";
import {useQuery} from "@tanstack/react-query";
import {PaperTree,type TreeProps} from "./PaperTree";
import {useState,useRef,useEffect} from "react";
import {SketchPicture} from "../SketchPicture";
import {sketchDocumentSchema,type SketchDocument as Doc,type SketchKeyframe as Frame} from "../../../shared/design-sketch";
import {inspectLayers,previewLayers,arrangements,arrangeLayers,styleFields} from "../../../shared/sketch-batch";
import {parseSketchPaper,serializeSketchPaper} from "../../../shared/sketch-paper";
import "./loop.css";
type Version={name:string;brief:string;idea:string;feedback:string;doc:Doc;at:number};
type Style={name:string;fields:ReturnType<typeof styleFields>};
const localSnapshotLimit=12;
function read<T>(key:string):T[]{try{return JSON.parse(localStorage.getItem(key)??"[]")}catch{return []}}
function isQuotaExceeded(error:unknown){
 return !!error&&typeof error==="object"&&(("name" in error&&(error as {name?:string}).name==="QuotaExceededError")||("code" in error&&(error as {code?:number}).code===22));
}
function writeLocal<T>(key:string,items:T[]){
 try{localStorage.setItem(key,JSON.stringify(items));return items}
 catch(error){
  if(isQuotaExceeded(error))throw Error("本机存储空间不足。请优先使用服务端「项目版本」，或删除旧的本机快照后再试。");
  throw error;
 }
}
function keepLocalSnapshots(items:Version[]){return items.length>localSnapshotLimit?items.slice(-localSnapshotLimit):items}
export function DesignLoop({tree,doc,frame,cache,ids,select,apply,restore,undo,canUndo,snap,toggle,disabled,download}:{
 tree:TreeProps;doc:Doc;frame:Frame;cache:string;ids:string[];select:(ids:string[])=>void;apply:(f:Frame)=>boolean;
 restore:(v:Doc,at:number)=>void;undo:()=>void;canUndo:boolean;snap:boolean;toggle:()=>void;disabled:boolean;download:()=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null),expected=useRef("");
 const [compare,page]=useState(false),[opened,open]=useState(false);
 const support=useQuery({
  queryKey:["paper-tree-support"],enabled:opened&&compare,staleTime:10000,
  queryFn:async()=>{
    const res=await fetch("/api/actions?name=listDesignRevisions&schema=1&part=full");
    if(!res.ok)throw Error("无法读取版本接口");
    const data=await res.json();
    return !!data.actions?.[0]?.response?.properties?.revisions?.items?.properties?.branch;
  }
 });
 const key=cache+".variants",stylesKey="forma.sketch.styles.v1";
 const [versions,store]=useState(()=>keepLocalSnapshots(read<Version>(key))),[styles,library]=useState(()=>read<Style>(stylesKey));
 const [name,title]=useState(""),[idea,explain]=useState(""),[feedback,comment]=useState("");
 const [brief,describe]=useState(versions.at(-1)?.brief??""),[styleName,label]=useState("");
 const [raw,write]=useState(""),[msg,tell]=useState("");
 const [trial,show]=useState<{base:Doc;frame:Frame}>();
 const picked=frame.shapes.filter(s=>ids.includes(s.id));
 const pending=trial?.base===doc&&trial.frame.frame===frame.frame?trial.frame:null;
 function guard(fn:()=>void){tell("");try{fn()}catch(e){tell(String(e))}}
 function stage(input:unknown){
  show(undefined);write(JSON.stringify(input,null,2));
  show({base:doc,frame:linkedPreview(doc,previewLayers(frame,input))});
 }
 useEffect(()=>{
  if(!expected.current)return;
  tell(expected.current===JSON.stringify(inspectLayers(frame))?"已应用 · 回读一致 · "+frame.shapes.length+" 层":"图层回读不一致，请撤销");
  expected.current="";
 },[doc]);
 function saveVersion(){
  const v={doc,at:frame.frame,name:name.trim()||"方案 "+(versions.length+1),idea,feedback,brief};
  if(versions.some(item=>item.name===v.name))throw Error("版本名称已存在");
  const next=keepLocalSnapshots([...versions,v]);
  writeLocal(key,next);store(next);title("");explain("");comment("");
  tell(versions.length>=localSnapshotLimit?"已保留完整稿纸 · "+v.name+" · 本机最多保留 "+localSnapshotLimit+" 条，已淘汰最旧快照":"已保留完整稿纸 · "+v.name);
 }
 async function image(file:File){
  try{
   if(file.size>510000||!["image/png","image/jpeg","image/webp"].includes(file.type))throw Error("请使用 510 KB 内 PNG、JPEG 或 WebP");
   const bitmap=await createImageBitmap(file);
   const ratio=bitmap.width/bitmap.height;bitmap.close();
   const src=await new Promise<string>((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=no;r.readAsDataURL(file)});
   stage([{op:"create",id:crypto.randomUUID(),set:{name:file.name.slice(0,80),w:36,h:40,image:{src,ratio,zoom:1,x:50,y:50,mask:"rect"}}}]);
  }catch(e){tell(String(e))}
 }
 const canvas=(d:Doc,f:Frame)=><SketchPicture aspect={d.aspect} frame={f} light={d.light}/>;
 const btn=(text:string,fn:()=>void,off=false)=><button type="button" key={text} className="app-button" disabled={off} onClick={()=>guard(fn)}>{text}</button>;
 return <>
 {btn("设计精修",()=>{open(true);dialog.current?.showModal()},disabled)}
 <dialog className="design-loop" aria-label="设计精修" ref={dialog} onClose={()=>open(false)}>
 {opened&&<>
  <div className="loop-row">{btn("图层与批量",()=>page(false))}{btn("方案对比",()=>page(true))}
   {btn("撤销上一步",()=>{undo();show(undefined)},!canUndo||disabled)}
   {btn("导出核对",()=>{
     const text=serializeSketchPaper(doc);
     if(serializeSketchPaper(parseSketchPaper(text))!==text)throw Error("导出回读不一致");
     download();tell("设计数据回读一致 · 已导出可编辑稿纸");
   })}{btn("关闭精修",()=>dialog.current?.close())}
  </div>
  <strong role="status">{msg}</strong>
  {!compare?<>
   <div className="loop-grid"><section><strong>当前稿 · 第 {frame.frame} 帧</strong>{canvas(doc,frame)}</section>
    <section><strong>{pending?"应用后预览":"选中图层 · 从底到顶"}</strong>{pending?canvas(doc,pending):<div className="loop-list">
     {inspectLayers(frame).map(s=><label key={s.id}><input type="checkbox" checked={ids.includes(s.id)} onChange={()=>select(ids.includes(s.id)?ids.filter(id=>id!==s.id):[...ids,s.id])}/>
      {s.z} · {s.image?"图片":s.vector?"矢量":s.kind} · {s.text||s.name} · {s.x}% / {s.y}% · {s.fill}<code>{s.id}</code></label>)}
    </div>}</section></div>
   <div className="loop-row">
    {btn("拖动吸附 1% "+(snap?"开":"关"),toggle)}
    {Object.entries(arrangements).map(([k,v])=>btn(v,()=>stage(arrangeLayers(frame,ids,k as keyof typeof arrangements)),ids.length<(k==="dx"||k==="dy"?3:2)))}
   </div>
   <div className="loop-row">
    {btn("添加矢量",()=>stage([{op:"create",id:crypto.randomUUID(),set:{name:"矢量",vector:{points:[[0,100],[50,0],[100,100]],closed:true,smooth:false,width:3}}}]))}
    <label className="app-button">添加图片<input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void image(f);e.target.value=""}}/></label>
    <input placeholder="样式名称" value={styleName} onChange={e=>label(e.target.value)}/>
    {btn("保存样式",()=>{
     const next=[...styles.filter(s=>s.name!==styleName),{name:styleName,fields:styleFields(picked[0]!)}];
     writeLocal(stylesKey,next);library(next);tell("样式已保存到本机")
    },ids.length!==1||!styleName.trim())}
    {styles.map(s=>btn("套用 "+s.name,()=>stage(picked.map(f=>{
     const set={...s.fields};if(f.kind!=="text"){delete set.font;delete set.fontSize;delete set.fontWeight;delete set.letterSpacing;delete set.textAlign}
     return {op:"update",id:f.id,set:JSON.parse(JSON.stringify(set))}
    })),!ids.length))}
   </div>
   <details><summary>完整图层 JSON · z 从 0 起由底向上</summary><textarea readOnly value={JSON.stringify(inspectLayers(frame),null,2)}/></details>
   <p>坐标与宽高用画幅 %，字号与字距用 1000 宽设计单位。方向键 1%，Shift 5%，Alt 0.1%。</p>
   <textarea aria-label="批量操作 JSON" placeholder={'[{"op":"create","id":"a","set":{"kind":"rect","x":10}},{"op":"update","id":"a","set":{"fill":"#FFCC00"},"z":0}]'} value={raw} onChange={e=>{write(e.target.value);show(undefined);tell("")}}/>
   <div className="loop-row">
    {btn("读取选中项",()=>{show(undefined);write(JSON.stringify(picked.map(({id,kind,locks,...set})=>({op:"update",id,set})),null,2))},!ids.length)}
    {btn("预览整批",()=>stage(JSON.parse(raw)))}
    {btn("应用整批",()=>{
     if(!pending||!apply(pending))throw Error("应用失败，请检查关键帧和锁定状态");
     expected.current=JSON.stringify(inspectLayers(pending));show(undefined);write("");
    },!pending||disabled)}
    {pending&&btn("取消预览",()=>show(undefined))}
   </div>
  </>:<>
   {support.data===false&&<p role="status">当前服务尚未加载版本树接口，请重启 Forma 后刷新。仍可保存本机版本。</p>}
   {support.isError&&<p role="alert">无法核对版本接口，请检查连接。</p>}
   <input placeholder="目的 / 受众 / 参考" value={brief} onChange={e=>describe(e.target.value)}/>
   <div className="loop-row"><input placeholder="方案名称" value={name} onChange={e=>title(e.target.value)}/>
    <input placeholder="构思与取舍" value={idea} onChange={e=>explain(e.target.value)}/>
    <input placeholder="反馈与精修" value={feedback} onChange={e=>comment(e.target.value)}/>
    {btn("保存项目版本",()=>{void tree.saveBranch({name:name.trim()||"画布方案",brief,idea,feedback,at:frame.frame,parent:tree.parent??tree.revision??null})
      .then(id=>{tell("项目版本 r"+id+" 已保存并回读");title("");explain("");comment("")}).catch(err=>tell(String(err)))},disabled||!support.data)}
    {btn("保存本机版本",saveVersion)}</div>
   {support.data&&<PaperTree tree={tree} ids={ids} current={frame} restore={apply} disabled={disabled}/>}
   <p>本机快照 · 仅保存在此浏览器，最多 {localSnapshotLimit} 条，回退替换整张稿纸，可撤销。重要稿纸请用「保存项目版本」。</p>
   <div className="loop-grid">{versions.map(v=><section key={v.name}>
    <strong>{v.name} <span className="loop-local-only">仅本机</span></strong>{canvas(v.doc,v.doc.keyframes.find(f=>f.frame===v.at)??v.doc.keyframes[0]!)}
    <p>{v.brief}</p><p>{v.idea}</p><p>{v.feedback}</p>
    {btn("回退到 "+v.name,()=>{restore(sketchDocumentSchema.parse(v.doc),v.at);tell("已回退到 "+v.name);show(undefined)},disabled)}
   </section>)}<section><strong>当前稿</strong>{canvas(doc,frame)}</section></div>
  </>}
 </>}</dialog></>
}
