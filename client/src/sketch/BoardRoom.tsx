import {useRef,useState} from "react";
import {sketchHeights} from "../../../shared/design-sketch";
import type {SketchDocument as Doc,SketchKeyframe} from "../../../shared/design-sketch";
import {boards,removeActive,addBoard,place,activate,groupSelection} from "../../../shared/sketch-boards";
import {SketchPicture} from "../SketchPicture";
import {frameId} from "./canvas-helpers";
import "./boards.css";

const height=(aspect:Doc["aspect"])=>sketchHeights[aspect];
export function BoardRoom({doc,frame,ids,select,commit,history,closeSelection,change}:{
 doc:Doc;frame:SketchKeyframe;ids:string[];select:(ids:string[])=>void;commit:(d:Doc)=>void;
 history:(dir:"undo"|"redo")=>void;closeSelection:()=>void;change:(fields:Partial<SketchKeyframe>)=>boolean
}){
 const dialog=useRef<HTMLDialogElement>(null),plane=useRef<HTMLDivElement>(null);
 const [open,show]=useState(false),[error,warn]=useState("");
 const [view,set]=useState({x:0,y:0,k:0.4});
 const [moving,move]=useState<{id:string;x:number;y:number}>();
 const drag=useRef<{x:number;y:number;id?:string;left:number;top:number}|null>(null);
 const groupIds=[...new Set(frame.shapes.flatMap(l=>l.groups??[]))];
 const list=boards(doc),active=list[0]!,selected=frame.shapes.filter(s=>ids.includes(s.id));
 function fit(d:Doc){
  const all=boards(d),box=plane.current!.getBoundingClientRect();
  const x=Math.min(...all.map(b=>b.x)),y=Math.min(...all.map(b=>b.y));
  const w=Math.max(...all.map(b=>b.x))+1000-x,h=Math.max(...all.map(b=>b.y+height(b.paper.aspect)))-y;
  const k=Math.max(.001,Math.min((box.width-60)/w,(box.height-100)/h,1));
  set({k,x:(box.width-w*k)/2-x*k,y:(box.height-h*k)/2-y*k+14});
 }
 function switchTo(next:Doc){commit(next);closeSelection();warn("")}
 function group(join:boolean){
  try{const shapes=groupSelection(frame.shapes,ids,join?frameId():undefined);
   if(change({shapes})){select(shapes.filter((s,i)=>s!==frame.shapes[i]).map(s=>s.id));warn("")}
  }catch(e){warn((e as Error).message)}
 }
 function instance(){
  const s=selected[0]!,id=frameId();
  const copy={...s,id,name:s.name.slice(0,74)+" · 实例",groups:undefined,inkGroup:undefined,
   x:Math.max(0,Math.min(100-s.w,s.x+4)),instance:s.instance??{board:active.id,frame:frame.id,layer:s.id}};
  if(change({shapes:[...frame.shapes,copy]}))select([id]);
 }
 return <><button type="button" className="app-button" onClick={()=>{show(true);dialog.current!.showModal();requestAnimationFrame(()=>fit(doc))}}>画板</button>
 <dialog className="board-room" ref={dialog} aria-label="画板工作区" onClose={()=>{show(false);move(undefined);drag.current=null}} onKeyDown={e=>e.stopPropagation()}>
 {open&&<>
 <header><strong>画板 · {list.length}/16</strong>
 {(["blank","copy","linked"] as const).map((mode,i)=><button type="button" key={mode} disabled={list.length>=16} onClick={()=>{
  const next=addBoard(doc,frameId(),mode);switchTo(next);fit(next);
 }}>{["新建画板","独立副本","联动画板"][i]}</button>)}
 <button type="button" onClick={()=>fit(doc)}>适合窗口</button>
 {(["undo","redo"] as const).map((dir,i)=><button key={dir} type="button" onClick={()=>{history(dir);closeSelection()}}>{["撤销","重做"][i]}</button>)}
 <button type="button" onClick={()=>dialog.current!.close()}>返回编辑</button></header>
 <div className="board-plane" ref={plane} style={{backgroundPosition:view.x+"px "+view.y+"px"}}
 onWheel={e=>{
  if(drag.current)return;
  const r=e.currentTarget.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  const k=Math.min(3,Math.max(.01,view.k*Math.exp(-e.deltaY*.0015)));
  set({x:x-(x-view.x)*k/view.k,y:y-(y-view.y)*k/view.k,k});
 }}
 onPointerDown={e=>{
  if(e.button!==0||drag.current)return;
  const id=(e.target as HTMLElement).closest<HTMLElement>("[data-board]")?.dataset.board;
  const b=list.find(b=>b.id===id)??view;
  drag.current={x:e.clientX,y:e.clientY,left:b.x,top:b.y,id};e.currentTarget.setPointerCapture(e.pointerId)
 }}
 onPointerMove={e=>{
  const d=drag.current;if(!d)return;
  const dx=e.clientX-d.x,dy=e.clientY-d.y;
  if(d.id)move({id:d.id,x:d.left+dx/view.k,y:d.top+dy/view.k});
  else set({...view,x:d.left+dx,y:d.top+dy});
 }}
 onPointerCancel={()=>{drag.current=null;move(undefined)}}
 onPointerUp={e=>{
  const d=drag.current;drag.current=null;move(undefined);
  if(!d?.id)return;
  const dx=e.clientX-d.x,dy=e.clientY-d.y;
  if(Math.hypot(dx,dy)>3)commit(place(doc,d.id,d.left+dx/view.k,d.top+dy/view.k));
  else if(d.id!==active.id)switchTo(activate(doc,d.id));
 }}>
 {list.map(b=>{
  const pos=moving?.id===b.id?moving:b,p=b.paper;
  return <div key={b.id} data-board={b.id} className="board-card" aria-current={active.id===b.id} style={{left:pos.x*view.k+view.x,top:pos.y*view.k+view.y,width:1000*view.k,height:height(p.aspect)*view.k}}>
   <span>{p.title}</span><SketchPicture frame={b===active?frame:p.keyframes[0]!} aspect={p.aspect} light={p.light}/>
  </div>
 })}
 <small>{Math.round(view.k*100)}% · 滚轮缩放 · 拖动平移或排列 · 单击切换</small></div>
 <aside><b>画板</b>{list.map(b=><button type="button" key={b.id} aria-pressed={b===active} onClick={()=>{if(b!==active)switchTo(activate(doc,b.id))}}>{b.paper.title}</button>)}
 <button type="button" disabled={list.length===1} onClick={()=>{const next=removeActive(doc);switchTo(next);fit(next)}}>移除当前画板</button>
 <b>图层 · 第 {frame.frame} 帧</b>
 <div><button type="button" disabled={selected.length<2} onClick={()=>group(true)}>嵌套编组</button>
 <button type="button" disabled={!selected.some(s=>s.groups)} onClick={()=>group(false)}>解组一层</button>
 <button type="button" disabled={selected.length!==1||frame.shapes.length>=256||!doc.keyframes.includes(frame)} onClick={instance}>创建实例</button>
 <button type="button" disabled={!selected.some(s=>s.instance)} onClick={()=>change({shapes:frame.shapes.map(s=>ids.includes(s.id)?{...s,instance:undefined}:s)})}>解除联动</button></div>
 {error&&<p role="alert">{error}</p>}
 {frame.shapes.map(s=><label key={s.id} style={{paddingLeft:5+8*(s.groups?.length??0)}}><input type="checkbox" checked={ids.includes(s.id)} onChange={()=>select(ids.includes(s.id)?ids.filter(id=>id!==s.id):[...ids,s.id])}/>
 {s.groups?.map(g=>"组"+(1+groupIds.indexOf(g))).join("/")}{s.instance?" ◇ ":" "}{s.name}</label>)}
 <small>◇ 跟随源层的文字与外观，位置和尺寸独立。其他画板显示首帧。</small></aside>
 </>}</dialog></>
}
