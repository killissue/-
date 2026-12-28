import { useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, MouseEvent, PointerEvent } from "react";
import {useMutation} from "@tanstack/react-query";
import {api} from "../../api";
import {creativePathBoardSchema,creativePathMaxCoordinate,creativePathRelationLabels,creativePathStampLabels,type CreativePathBoardData} from "../../../../shared/creative-path-brief";
import "./creative-path-board.css";
import { apiFetch } from "../../control-auth";

type Board = CreativePathBoardData;
export type CreativePathDraft = { name:string; goal:string; script:string };
const key="forma.creative-path.draft.v1";
const guide: Record<string,string> = {
  question:"一句话写下，这个作品最想让人明白或感受到什么？",
  evidence:"哪些材料、观察或参考能撑住这个想法？",
  script:"写下开头、展开和收尾；这里先定主体结构。",
  image:"哪个画面能把想法讲清楚？写下关键镜头。",
  sound:"哪一刻应该听到什么？哪一刻应该留白？",
  proof:"看片时，哪一个细节能证明这条路走对了？",
};
const initial:Board={
  name:"",
  cards:[
    {id:"evidence",title:"素材线索",body:"",tone:"sage"},
    {id:"question",title:"核心问题",body:"",tone:"ochre"},
    {id:"proof",title:"预览验证",body:"",tone:"pale"},
    {id:"script",title:"文稿骨架",body:"",tone:"pale"},
    {id:"image",title:"画面计划",body:"",tone:"pale"},
    {id:"sound",title:"声音与留白",body:"",tone:"sage"},
  ],
  links:[{a:"evidence",b:"question"},{a:"question",b:"proof"},{a:"question",b:"script"},{a:"script",b:"image"},{a:"image",b:"sound"},{a:"image",b:"proof"}],
};
const maxCards=24;
const maxBundles=12;
type Card=Board["cards"][number];
type Asset=NonNullable<Card["asset"]>;
type Stamp=NonNullable<Card["stamps"]>[number];
type Link=Board["links"][number];
type Relation=NonNullable<Link["kind"]>;
const relationKinds=Object.keys(creativePathRelationLabels) as Relation[];
const stampKinds=Object.keys(creativePathStampLabels) as Stamp["kind"][];
const assetURL=(asset:Asset)=>"/api/creative-path-assets/"+asset.id;
const assetKind=(asset:Asset)=>asset.mime.startsWith("image/")?"照片":asset.mime.startsWith("audio/")?"音频":asset.mime.startsWith("video/")?"视频":"文档";
const acceptAssets=".png,.jpg,.jpeg,.webp,.gif,.txt,.md,.pdf,.docx,.wav,.mp3,.ogg,.opus,.m4a,.aac,.flac,.mp4,.webm,.mov,.ogv";
const makeId=(prefix:string)=>prefix+"-"+crypto.randomUUID();
function ClipIcon(){
  return <svg width="17" height="22" viewBox="0 0 16 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d="M10.4 7.1v10.9a2.6 2.6 0 0 1-5.2 0V5.6a3.7 3.7 0 0 1 7.4 0v12.6a4.8 4.8 0 0 1-9.6 0V7.3" strokeLinecap="round"/>
  </svg>;
}
function Stamps({stamps=[]}:{stamps?:Stamp[]}){
  return stamps.length>0&&<span className="paper-stamps">{stamps.map(stamp=>
    <span className="paper-stamp" data-stamp-kind={stamp.kind} key={stamp.kind}>{creativePathStampLabels[stamp.kind]}</span>
  )}</span>;
}

const linkId=(a:string,b:string)=>[a,b].sort().join(":");
function loadBoard():Board {
  try{
    const raw=localStorage.getItem(key);
    if(!raw||raw.length>250_000)return initial;
    const parsed=creativePathBoardSchema.safeParse(JSON.parse(raw));
    if(!parsed.success||initial.cards.some(card=>!parsed.data.cards.some(saved=>saved.id===card.id)))return initial;
    return parsed.data;
  }catch{return initial;}
}
type Point={x:number;y:number};
type FreeDrag={id:string;pointer:number;start:Point;anchor:Point;position:Point;moved:boolean};
const pad=12, gutter=28, paperHeight=190;
const limit=(v:number)=>Math.max(pad,Math.min(creativePathMaxCoordinate,Math.round(v)));
function placePapers(nodes:readonly {id:string;position?:Point}[],width:number,paperWidth:number){
  const positions=new Map<string,Point>();
  for(const node of nodes)if(node.position)positions.set(node.id,node.position);
  const columns=Math.max(1,Math.min(3,Math.floor((width-2*pad+gutter)/(paperWidth+gutter))));
  const stride=columns===1?0:Math.min(316,(width-2*pad-paperWidth)/(columns-1));
  const left=(width-paperWidth-(columns-1)*stride)/2;
  const pitch=paperHeight+(columns===3?56:gutter);
  let i=0;
  for(const node of nodes)if(!node.position){
    let point:Point;
    do{
      point={x:limit(left+(i%columns)*stride),y:limit(pad+Math.floor(i/columns)*pitch)};
      i++;
    }while(i<60&&[...positions.values()].some(p=>Math.abs(p.x-point.x)<paperWidth+10&&Math.abs(p.y-point.y)<paperHeight+10));
    positions.set(node.id,point);
  }
  return positions;
}

export function BrainIcon() {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.65"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 6a3.2 3.2 0 0 0-6.3-.7A4 4 0 0 0 3.5 12a3.7 3.7 0 0 0 2.4 5.9 3.2 3.2 0 0 0 6.1.1V6Zm0 0a3.2 3.2 0 0 1 6.3-.7 4 4 0 0 1 2.2 6.7 3.7 3.7 0 0 1-2.4 5.9 3.2 3.2 0 0 1-6.1.1M8 9.2a2.8 2.8 0 0 0-2.1 3M16 9.2a2.8 2.8 0 0 1 2.1 3M9 14.5l3 1.2m3-1.2-3 1.2"/>
  </svg>;
}

function RelationEditor({edge,readOnly,onSave,onRemove,otherTitle,onJump}:{edge:Link;readOnly:boolean;onSave:(link:Link)=>boolean;onRemove:()=>void;otherTitle:string;onJump:()=>void}){
  const [kind,setKind]=useState<Relation>(edge.kind??"related");
  const [note,setNote]=useState(edge.note??"");
  const [direction,setDirection]=useState(false);
  return <li className="path-relation" data-relation={edge.kind??"related"}>
    <div className="path-relation-head"><button type="button" className="path-link-jump" onClick={onJump}>{otherTitle}</button>
      <span className="path-relation-chip">{creativePathRelationLabels[edge.kind??"related"]}</span>
      {!readOnly&&<button type="button" aria-label={`解除与${otherTitle}的连线`} className="path-unlink" onClick={onRemove}>×</button>}</div>
    {readOnly?<p>{edge.note||"未写说明"}</p>:<details>
      <summary>编辑关系</summary>
      <form onSubmit={event=>{event.preventDefault();if(onSave({a:direction?edge.b:edge.a,b:direction?edge.a:edge.b,kind,note:note.trim()}))setDirection(false);}}>
        <label>关系类型<select value={kind} onChange={event=>setKind(event.target.value as Relation)}>
        {relationKinds.map(relation=><option value={relation} key={relation}>{creativePathRelationLabels[relation]}</option>)}
        </select></label>
        {kind!=="related"&&<label className="path-check"><input type="checkbox" checked={direction} onChange={event=>setDirection(event.target.checked)}/>交换起点和终点</label>}
        <label>{kind==="requires"?"前一步必须交付什么？":"关系说明"}<input aria-label="关系说明" value={note} maxLength={240}
          onChange={event=>setNote(event.target.value)} placeholder={kind==="requires"?"例如：转场节奏表":"例如：只借用节拍，不用原声"} required={kind==="requires"}/></label>
        <button type="submit" className="path-metal-button" disabled={kind==="requires"&&!note.trim()}>保存关系</button>
      </form>
    </details>}
  </li>;
}

export default function CreativePathBoard({ onClose,onTransfer,onShell,snapshot }: {
  onClose:()=>void;onTransfer?:(draft:CreativePathDraft)=>void;onShell?:(id:number,members:number)=>void;snapshot?:Board;
}) {
  const dialog=useRef<HTMLDialogElement>(null), surface=useRef<HTMLDivElement>(null), noteInput=useRef<HTMLTextAreaElement>(null);
  const inspector=useRef<HTMLElement>(null), canvasWindow=useRef<HTMLDivElement>(null);
  const drag=useRef<FreeDrag|null>(null), swallowedClick=useRef<string|null>(null);
  const [moving,setMoving]=useState<{id:string;position:Point}|null>(null);
  const [viewport,setViewport]=useState({width:360,height:460});
  const [showInspector,setShowInspector]=useState(true);
  const titleId=useId(), inspectorId=useId();
  const [board,setBoard]=useState(()=>snapshot??loadBoard());
  const liveBoard=useRef(board);
  const readOnly=snapshot!==undefined;
  const bundles=board.bundles??[];
  const [clipMode,setClipMode]=useState(false);
  const [clipTitle,setClipTitle]=useState("");
  const [clipIds,setClipIds]=useState<string[]>([]);
  const [uploading,setUploading]=useState(false);
  const [stampKind,setStampKind]=useState<Stamp["kind"]>("script");
  const [stampNote,setStampNote]=useState("");
  const [expanded,setExpanded]=useState(false);
  const [activeId,setActive]=useState("question");
  const [connecting,setConnecting]=useState(false);
  const [newTitle,setNewTitle]=useState("");
  const [adding,setAdding]=useState(false);
  const [notice,setNotice]=useState("");
  const [localSaved,setLocalSaved]=useState(true);
  const [branches,setBranches]=useState<"creative"|"reverse"|"both">("creative");
  const shell=useMutation({
    mutationFn:(snapshot:Board)=>api.createCreativePathShell({board:snapshot,branches}),
    onSuccess:result=>onShell?.(result.project_id,result.members.length),
  });
  useLayoutEffect(()=>{if(dialog.current&&!dialog.current.open)dialog.current.showModal();},[]);
  useLayoutEffect(()=>{
    const node=canvasWindow.current;
    if(!node)return;
    const measure=()=>setViewport(old=>{
      const width=node.clientWidth,height=node.clientHeight;
      return width===old.width&&height===old.height?old:{width,height};
    });
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(node);
    return()=>observer.disconnect();
  },[]);
  const boardWidth=Math.max(312,viewport.width);
  const paperWidth=viewport.width>=640?208:Math.min(164,Math.floor((boardWidth-2*pad-gutter)/2));
  const positions=placePapers([...board.cards,...bundles],boardWidth,paperWidth);
  const pointFor=(id:string)=>moving?.id===id?moving.position:positions.get(id)!;
  const occupied=[...positions.keys()].map(pointFor);
  const planeWidth=Math.max(boardWidth,...occupied.map(p=>p.x+paperWidth+pad));
  const planeHeight=Math.max(viewport.height,...occupied.map(p=>p.y+paperHeight+pad));
  const activeBundle=bundles.find(bundle=>bundle.id===activeId);
  const activeCard=activeBundle?undefined:board.cards.find(card=>card.id===activeId)??board.cards[0]!;
  const active=activeBundle??activeCard!;
  const selectedAsset=activeCard?.asset;
  const activeStamps=active.stamps??[];
  const clipped=new Set(bundles.flatMap(bundle=>bundle.cardIds));
  const stampChoice=stampKinds.find(kind=>kind===stampKind&&!activeStamps.some(stamp=>stamp.kind===kind))
    ??stampKinds.find(kind=>!activeStamps.some(stamp=>stamp.kind===kind));
  const titleFor=(id:string)=>board.cards.find(card=>card.id===id)?.title??bundles.find(bundle=>bundle.id===id)?.title??id;

  function put(next:Board){
    if(readOnly)return;
    liveBoard.current=next;setBoard(next);
    try{localStorage.setItem(key,JSON.stringify(next));setLocalSaved(true);}
    catch{setLocalSaved(false);}
  }
  function validate(next:Board,message:string){
    const checked=creativePathBoardSchema.safeParse(next);
    if(!checked.success){setNotice(checked.error.issues[0]?.message??"没能保存修改。");return false;}
    put(checked.data);setNotice(message);return true;
  }
  function choose(id:string){
    setActive(id);setStampNote("");setExpanded(false);
  }
  function commitPosition(id:string,position:Point){
    const current=liveBoard.current;
    const located=<T extends {id:string;position?:Point}>(node:T)=>
      ({...node,position:node.id===id?position:positions.get(node.id)??node.position});
    // Freeze the other papers at their current spots on the first placement;
    // resizing the window after that must not shuffle a hand-composed layout.
    put({...current,cards:current.cards.map(located),...(current.bundles&&{bundles:current.bundles.map(located)})});
  }
  function beginMove(event:PointerEvent<HTMLButtonElement>,id:string){
    swallowedClick.current=null;
    if(readOnly||connecting||drag.current||!event.isPrimary||event.button!==0)return;
    const rect=surface.current?.getBoundingClientRect();
    const position=positions.get(id);
    if(!rect||!position)return;
    const start={x:event.clientX,y:event.clientY};
    drag.current={id,pointer:event.pointerId,start,
      anchor:{x:start.x-rect.left-position.x,y:start.y-rect.top-position.y},position,moved:false};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function movePaper(event:PointerEvent<HTMLButtonElement>){
    const session=drag.current,rect=surface.current?.getBoundingClientRect();
    if(!session||session.pointer!==event.pointerId||!rect)return;
    const {clientX,clientY}=event;
    if(!session.moved&&Math.hypot(clientX-session.start.x,clientY-session.start.y)<5)return;
    session.position={x:limit(clientX-rect.left-session.anchor.x),y:limit(clientY-rect.top-session.anchor.y)};
    if(!session.moved){session.moved=true;choose(session.id);}
    setMoving({id:session.id,position:session.position});
  }
  function endMove(event:PointerEvent<HTMLButtonElement>,cancelled=false){
    const session=drag.current;
    if(!session||session.pointer!==event.pointerId)return;
    // Include the release coordinate when the browser coalesces final motion.
    if(!cancelled)movePaper(event);
    drag.current=null;
    if(!session.moved)return;
    setMoving(null);
    swallowedClick.current=session.id;
    if(!cancelled)commitPosition(session.id,session.position);
  }
  function paperKey(event:KeyboardEvent<HTMLButtonElement>,id:string){
    const delta=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[event.key];
    if(readOnly||connecting||drag.current||!delta||event.altKey||event.ctrlKey||event.metaKey)return;
    event.preventDefault();
    const point=positions.get(id)!;
    const step=event.shiftKey?4:16;
    choose(id);commitPosition(id,{x:limit(point.x+delta[0]!*step),y:limit(point.y+delta[1]!*step)});
    const paper=event.currentTarget;
    requestAnimationFrame(()=>paper.scrollIntoView({block:"nearest",inline:"nearest"}));
  }
  function paperBindings(id:string){
    const point=pointFor(id);
    return {style:{left:point.x,top:point.y,width:paperWidth,height:paperHeight},
      "data-moving":moving?.id===id,
      onPointerDown:(event:PointerEvent<HTMLButtonElement>)=>beginMove(event,id),
      onPointerMove:movePaper,
      onPointerUp:(event:PointerEvent<HTMLButtonElement>)=>endMove(event),
      onPointerCancel:(event:PointerEvent<HTMLButtonElement>)=>endMove(event,true),
      onLostPointerCapture:(event:PointerEvent<HTMLButtonElement>)=>endMove(event,true),
      onKeyDown:(event:KeyboardEvent<HTMLButtonElement>)=>paperKey(event,id),
      onClick:(event:MouseEvent<HTMLButtonElement>)=>{
        if(event.detail&&swallowedClick.current===id){swallowedClick.current=null;return;}
        clickCard(id);
      },
    };
  }
  function clickCard(id:string){
    if(!connecting){choose(id);return;}
    if(id===active.id){setConnecting(false);return;}
    const existing=board.links.find(edge=>linkId(edge.a,edge.b)===linkId(active.id,id));
    if(existing){setNotice("这两端已经连在一起。可在右侧编辑关系。");setConnecting(false);return;}
    if(validate({...board,links:[...board.links,{a:active.id,b:id}]},"已连线。可在右侧指定关系，未指定时只表示关联。"))setConnecting(false);
  }
  function add(e:FormEvent){
    e.preventDefault();
    if(!newTitle.trim()||board.cards.length>=maxCards)return;
    const id=makeId("card");
    put({...board,cards:[...board.cards,{id,title:newTitle.trim(),body:"",tone:"pale"}]});
    choose(id);setNewTitle("");setAdding(false);setConnecting(false);
  }
  function removeCard(){
    if(!activeCard||Object.hasOwn(guide,activeCard.id))return;
    const removed=new Set([activeCard.id]);
    const remaining=bundles.flatMap(bundle=>{
      const cardIds=bundle.cardIds.filter(id=>id!==activeCard.id);
      if(cardIds.length<2){removed.add(bundle.id);return [];}
      return [{...bundle,cardIds}];
    });
    put({...board,cards:board.cards.filter(card=>!removed.has(card.id)),links:board.links.filter(edge=>!removed.has(edge.a)&&!removed.has(edge.b)),
      ...(board.bundles&&{bundles:remaining})});
    choose("question");setConnecting(false);
  }
  function addClip(event:FormEvent){
    event.preventDefault();
    const cardIds=clipIds.filter(id=>!clipped.has(id)&&board.cards.some(card=>card.id===id));
    if(cardIds.length<2||bundles.length>=maxBundles)return;
    const id=makeId("clip");
    if(validate({...board,bundles:[...bundles,{id,title:clipTitle.trim(),cardIds}]},"纸片已夹成一叠，原文件未改。")){
      setClipMode(false);setClipTitle("");setClipIds([]);setConnecting(false);choose(id);
    }
  }
  function unclip(){
    if(!activeBundle)return;
    const linked=board.links.some(edge=>edge.a===activeBundle.id||edge.b===activeBundle.id);
    if(linked&&!window.confirm("拆夹会同时移除连到这叠纸的线，原纸和它们自己的连线会保留。确定拆夹？"))return;
    put({...board,bundles:bundles.filter(bundle=>bundle.id!==activeBundle.id),links:board.links.filter(edge=>edge.a!==activeBundle.id&&edge.b!==activeBundle.id)});
    choose(activeBundle.cardIds[0]!);setConnecting(false);setNotice("已拆夹，原纸及素材仍保留。");
  }
  function saveStamps(stamps:Stamp[]){
    const next=activeBundle?{...board,bundles:bundles.map(bundle=>bundle.id===activeBundle.id?{...bundle,stamps}:bundle)}
      :{...board,cards:board.cards.map(card=>card.id===active.id?{...card,stamps}:card)};
    put(next);
  }
  async function uploadFiles(files:File[]){
    if(readOnly||uploading||!files.length)return;
    setUploading(true);setConnecting(false);setNotice("");
    let completed=0;
    const failures:string[]=[];
    try{
      for(const file of files){
        if(liveBoard.current.cards.length>=maxCards){failures.push("板上已没有空纸位。");break;}
        try{
          if(file.size>15*1024*1024)throw new Error("每个文件最多 15 MiB。");
          const data=new FormData();data.set("file",file);
          const response=await apiFetch("/api/creative-path-assets",{method:"POST",body:data});
          const result=await response.json() as {ok:boolean;data?:Asset;error?:string};
          if(!response.ok||!result.ok||!result.data)throw new Error(result.error||"未能保存文件。");
          const asset=result.data;
          const body=(asset.mime.startsWith("text/")?await file.slice(0,8192).text():"").slice(0,2000).trim();
          const id=makeId("card"), title=asset.name.replace(/\.[a-z0-9]+$/i,"").slice(0,40).trim()||"素材";
          const current=liveBoard.current;
          const next={...current,cards:[...current.cards,{id,title,body,tone:"pale" as const,asset}]};
          const checked=creativePathBoardSchema.safeParse(next);
          if(!checked.success)throw new Error(checked.error.issues[0]?.message??"素材卡无效。");
          put(checked.data);choose(id);completed++;
        }catch(error){failures.push(file.name+"："+(error instanceof Error?error.message:"上传失败。"));}
      }
    }finally{
      setUploading(false);
      setNotice([completed&&`已钉上 ${completed} 份本地素材。`,...failures].filter(Boolean).join(" "));
    }
  }
  const hasClues=board.cards.some(card=>card.body.trim()||card.asset);
  const authored=hasClues||!!board.name.trim();
  function transfer(){
    const goal=board.cards.find(card=>card.id==="question")?.body.trim()??"";
    const script=board.cards.find(card=>card.id==="script")?.body.trim()??"";
    const details=board.cards.filter(card=>!["question","script"].includes(card.id)&&card.body.trim())
      .map(card=>"【"+card.title+"】"+card.body.trim());
    onTransfer?.({name:board.name.trim(),goal:[goal,...details].filter(Boolean).map(part=>part.replace(/\s*\n\s*/gu," ")).join("；"),script});
  }
  const lines=board.links.filter(edge=>edge.a===active.id||edge.b===active.id);
  const markerPrefix=titleId.replace(/[^a-z0-9-]/gi,"");
  const imageSrc=selectedAsset&&selectedAsset.mime.startsWith("image/")?assetURL(selectedAsset):null;
  return <dialog ref={dialog} className="creative-path-terminal" aria-labelledby={titleId}
    onClose={onClose} onCancel={event=>{if(shell.isPending||uploading)event.preventDefault();else if(drag.current){event.preventDefault();drag.current=null;setMoving(null);}else if(connecting){event.preventDefault();setConnecting(false);}}}>
    <header className="path-topbar">
      <button type="button" className="path-return" disabled={shell.isPending||uploading} onClick={()=>dialog.current?.close()}>← 返回创作项目</button>
      <span className="path-console-name"><span aria-hidden="true">●</span> FORMA / 创作路径</span>
      <span className="path-save" role="status">{readOnly?"已保存 · 只读":localSaved?"本机草稿":"本机保存不可用"}</span>
    </header>
    <main className="path-layout" data-inspector={showInspector} inert={shell.isPending}>
      <section className="path-wall" aria-label="创作推理板">
        <header className="path-heading">
          <h1 id={titleId}>创作推理板</h1>
          <div className="path-heading-actions"><button type="button" className="path-metal-button path-jump-edit" onClick={()=>{
            const focus=()=>{(noteInput.current??inspector.current)?.focus();};
            if(showInspector)focus();
            else{setShowInspector(true);requestAnimationFrame(focus);}
          }}>{readOnly?"阅读选中纸片":"编辑选中纸片"}</button>
          {!readOnly&&<button type="button" className="path-metal-button" disabled={uploading||board.cards.length>=maxCards} aria-expanded={adding} onClick={()=>setAdding(!adding)}>＋ 新线索</button>}
          {!readOnly&&<label className="path-metal-button path-file-picker">
            <input type="file" aria-label="钉上本地素材" accept={acceptAssets} multiple disabled={uploading||board.cards.length>=maxCards}
              onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value="";void uploadFiles(files);}}/>
            {uploading?"正在钉上…":"＋ 钉上本地素材"}
          </label>}
          {!readOnly&&<button type="button" className="path-metal-button" disabled={bundles.length>=maxBundles||board.cards.length-clipped.size<2}
            aria-expanded={clipMode} onClick={()=>{setClipMode(!clipMode);setConnecting(false);}}><ClipIcon/>回形针打包</button>}
          <button type="button" className="path-metal-button path-inspector-toggle" aria-controls={inspectorId}
            aria-expanded={showInspector} onClick={()=>setShowInspector(!showInspector)}>{showInspector?"收起侧栏":"展开侧栏"}</button></div>
        </header>
        {adding&&<form className="path-add" onSubmit={add}>
          <label>线索标题<input value={newTitle} maxLength={40} onChange={event=>setNewTitle(event.target.value)} required disabled={uploading} /></label>
          <button type="submit" className="path-metal-button" disabled={uploading}>钉上去</button>
        </form>}
        {clipMode&&!readOnly&&<form className="path-clip-form" onSubmit={addClip}>
          <label className="path-clip-title">纸叠名称<input value={clipTitle} maxLength={40} required onChange={event=>setClipTitle(event.target.value)} placeholder="例如：卫星天线参考照"/></label>
          <fieldset><legend>选至少两张同类或同一主题的纸</legend>
            <div className="path-clip-choices">{board.cards.filter(card=>!clipped.has(card.id)).map(card=>
              <label className="path-check" key={card.id}><input type="checkbox" aria-label={`夹入《${card.title}》`} checked={clipIds.includes(card.id)}
                onChange={event=>setClipIds(ids=>event.target.checked?[...ids,card.id]:ids.filter(id=>id!==card.id))}/>{card.title}</label>)}</div></fieldset>
          <button type="submit" className="path-metal-button" disabled={clipIds.length<2||!clipTitle.trim()}>夹成一叠</button>
        </form>}
        <div className="path-canvas-window" ref={canvasWindow} tabIndex={0} aria-label="推理板画布">
        <div className="path-surface" ref={surface} data-wiring={connecting} data-read-only={readOnly} style={{width:planeWidth,height:planeHeight}}>
          <svg className="path-threads" aria-hidden="true" viewBox={`0 0 ${planeWidth} ${planeHeight}`}>
            <defs>{relationKinds.filter(relation=>relation!=="related").map(relation=>
              <marker key={relation} id={markerPrefix+"-"+relation} markerWidth="7" markerHeight="7" refX="5.5" refY="3.5" orient="auto" viewBox="0 0 7 7">
                <path className="thread-arrow" data-relation={relation} d="M 0 0 L 7 3.5 L 0 7 Z"/>
              </marker>)}</defs>
            {board.links.map(edge=>{
              if(!positions.has(edge.a)||!positions.has(edge.b))return null;
              const pin=(id:string)=>{const p=pointFor(id);return {x:p.x+paperWidth*.5,y:p.y+14};};
              const a=pin(edge.a),b=pin(edge.b);
              const kind=edge.kind??"related";
              const slack=Math.min(45,Math.hypot(a.x-b.x,a.y-b.y)*.13);
              const x=(a.x+b.x)/2,y=(a.y+b.y)/2,cy=y+slack;
              const endDirection=Math.atan2(b.y-cy,b.x-x);
              const endX=b.x-10*Math.cos(endDirection),endY=b.y-10*Math.sin(endDirection);
              const d=`M ${a.x} ${a.y} Q ${x} ${cy} ${endX} ${endY}`;
              const focused=edge.a===active.id||edge.b===active.id;
              return <g key={linkId(edge.a,edge.b)} data-thread={linkId(edge.a,edge.b)} data-focused={focused} data-relation={kind}>
                <path className="thread-shadow" d={d}/><path className="thread-fiber" d={d} markerEnd={kind==="related"?undefined:`url(#${markerPrefix}-${kind})`}/>
                {kind!=="related"&&<text className="thread-caption" x={x} y={y+slack*.5-5}>{creativePathRelationLabels[kind]}</text>}
              </g>;
            })}
          </svg>
          {board.cards.map((card,index)=>{
            const bundle=bundles.find(pack=>pack.cardIds.includes(card.id));
            return <button type="button" key={card.id} data-path-card={card.id} data-tone={card.tone}
              className="path-paper" aria-pressed={card.id===active.id} {...paperBindings(card.id)}>
              <span className="path-pin" data-thread-pin={card.id} aria-hidden="true"/>
              <span className="paper-id">{card.asset?assetKind(card.asset):"线索"} {String(index+1).padStart(2,"0")}</span>
              <strong>{card.title}</strong>
              {card.asset?.mime.startsWith("image/")&&<img className="paper-photo" src={assetURL(card.asset)} alt="" loading="lazy" draggable={false} />}
              <span className="paper-preview">{card.body.trim()||card.asset?.locator||card.asset?.name||guide[card.id]||"在右侧记录这条线索。"}</span>
              <Stamps stamps={card.stamps}/>
              {bundle&&<span className="paper-in-clip" title={bundle.title}><ClipIcon/>{bundle.title}</span>}
            </button>;
          })}
          {bundles.map(bundle=><button type="button" key={bundle.id} data-path-bundle={bundle.id}
            className="path-paper path-paper-stack" aria-pressed={bundle.id===active.id} {...paperBindings(bundle.id)}>
            <span className="path-pin path-clip-pin" data-thread-pin={bundle.id} aria-hidden="true"><ClipIcon/></span>
            <span className="paper-id">回形针纸叠</span><strong>{bundle.title}</strong>
            <span className="paper-preview">{bundle.cardIds.map(titleFor).join("、")}</span><Stamps stamps={bundle.stamps}/>
          </button>)}
        </div></div>
        <footer className="path-board-footer"><span aria-hidden="true">◉</span> {readOnly?"点纸片查看原文。":connecting?`从「${active.title}」出发：点另一张纸完成连线`:"拖动纸片自由摆放；点击编辑。键盘方向键也可移动。"}</footer>
      </section>
      <aside className="path-inspector" id={inspectorId} hidden={!showInspector} ref={inspector} tabIndex={-1} aria-label="线索编辑">
        <div className="path-note-head"><span>{readOnly?"已保存的线索":"选中线索"}</span><h2>{active.title}</h2></div>
        {readOnly&&<label className="path-project-name">项目名（选填）<input value={board.name} readOnly maxLength={160}/></label>}
        {activeCard&&<>
          {selectedAsset&&<section className="path-media" aria-label="本地素材预览" key={selectedAsset.id}>
            {imageSrc&&<img src={imageSrc} alt={selectedAsset.name}/>}
            {selectedAsset.mime.startsWith("audio/")&&<audio controls preload="metadata" src={assetURL(selectedAsset)} aria-label="试听素材"/>}
            {selectedAsset.mime.startsWith("video/")&&<video controls preload="metadata" src={assetURL(selectedAsset)} aria-label="预览视频素材"/>}
            <a href={assetURL(selectedAsset)+"?download=1"} download={selectedAsset.name}>打开原文件：{selectedAsset.name}</a>
            <label>页码或时间范围<input value={selectedAsset.locator??""} readOnly={readOnly} maxLength={120}
              placeholder="例如：第 4–6 页 / 00:08–00:14"
              onChange={event=>put({...board,cards:board.cards.map(card=>card.id===activeCard.id?{...card,asset:{...selectedAsset,locator:event.target.value}}:card)})}/></label>
          </section>}
          <label>{selectedAsset?"摘录或备注":"线索内容"}<textarea aria-label="线索内容" ref={noteInput} readOnly={readOnly} value={activeCard.body} rows={selectedAsset?3:4} maxLength={2000}
            onChange={event=>put({...board,cards:board.cards.map(card=>card.id===activeCard.id?{...card,body:event.target.value}:card)})}
            placeholder={selectedAsset?"摘录你想让 AI 看的部分，或写下使用要求。":guide[activeCard.id]||"把这条线索写下来。"} /></label>
        </>}
        {activeBundle&&<section className="path-stack-detail" aria-label="纸叠内容">
          <button type="button" className="path-metal-button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?"收起纸叠":"展开纸叠"}</button>
          {expanded&&<ul>{activeBundle.cardIds.map(id=>
            <li key={id}><button type="button" className="path-link-jump" onClick={()=>{choose(id);setConnecting(false);}}>{titleFor(id)}</button></li>)}</ul>}
          {!readOnly&&<button type="button" className="path-metal-button" onClick={unclip}>拆开回形针</button>}
        </section>}
        <section className="path-stamp-editor" aria-label="用途印章">
          <h3>用途印章</h3>
          {activeStamps.map(stamp=><div className="path-stamp-row" key={stamp.kind}>
            <span className="paper-stamp" data-stamp-kind={stamp.kind}>{creativePathStampLabels[stamp.kind]}</span>
            <label>用法<input aria-label={creativePathStampLabels[stamp.kind]+"印章说明"} value={stamp.note} readOnly={readOnly} maxLength={300} placeholder="例如：只作节奏参考"
              onChange={event=>saveStamps(activeStamps.map(item=>item.kind===stamp.kind?{...item,note:event.target.value}:item))}/></label>
            {!readOnly&&<button type="button" className="path-unlink" aria-label={`移除${creativePathStampLabels[stamp.kind]}印章`}
              onClick={()=>saveStamps(activeStamps.filter(item=>item.kind!==stamp.kind))}>×</button>}
          </div>)}
          {!activeStamps.length&&readOnly&&<p className="path-handoff">未指定用途。</p>}
          {!readOnly&&stampChoice&&<details>
            <summary>添加用途</summary>
            <form onSubmit={event=>{event.preventDefault();saveStamps([...activeStamps,{kind:stampChoice,note:stampNote}]);setStampNote("");}}>
              <label>印章用途<select value={stampChoice} onChange={event=>setStampKind(event.target.value as Stamp["kind"])}>
                {stampKinds.filter(kind=>!activeStamps.some(stamp=>stamp.kind===kind)).map(kind=><option key={kind} value={kind}>{creativePathStampLabels[kind]}</option>)}
              </select></label>
              <label>印章说明（可选）<input value={stampNote} onChange={event=>setStampNote(event.target.value)} maxLength={300} placeholder="例如：提取节拍，不使用原音"/></label>
              <button type="submit" className="path-metal-button">盖印章</button>
            </form>
          </details>}
        </section>
        {!readOnly&&<div className="path-edit-buttons">
          <button type="button" className="path-metal-button" aria-pressed={connecting} onClick={()=>{setNotice("");setConnecting(!connecting);}}>
            {connecting?"取消连线":"开始连线"}</button>
          {activeCard&&!Object.hasOwn(guide,activeCard.id)&&<button type="button" className="path-metal-button" onClick={removeCard}>移除线索</button>}
        </div>}
        <section className="path-link-list" aria-label="关联线索">
          <h3>相连的纸片与纸叠</h3>
          {lines.length ? <ul>{lines.map(edge=>{
            const id=edge.a===active.id?edge.b:edge.a;
            const label=edge.kind&&edge.kind!=="related"?(edge.a===active.id?"→ ":"← ")+titleFor(id):titleFor(id);
            return <RelationEditor key={linkId(edge.a,edge.b)} edge={edge} otherTitle={label} readOnly={readOnly}
              onJump={()=>{choose(id);setConnecting(false);}}
              onSave={next=>validate({...board,links:board.links.map(candidate=>candidate===edge?next:candidate)},"关系已保存。")}
              onRemove={()=>put({...board,links:board.links.filter(candidate=>candidate!==edge)})}/>;
          })}</ul>:<p>还没有连到其他纸片或纸叠。</p>}
        </section>
        {!readOnly&&<p className="path-inspector-notice" role="status">{notice}</p>}
        {!readOnly&&<div className="path-handoff-actions">
          <h3>项目交接</h3>
          <label className="path-project-name">项目名（选填）<input value={board.name} maxLength={160} placeholder="未命名创作"
            onChange={event=>put({...board,name:event.target.value})}/></label>
          <label>从这张板创建
            <select value={branches} onChange={event=>setBranches(event.target.value as typeof branches)}>
              <option value="creative">创作项目</option>
              <option value="reverse">逆向工程</option>
              <option value="both">创作项目 + 逆向工程</option>
            </select>
          </label>
          <button type="button" className="path-transfer" disabled={!hasClues||!board.name.trim()||shell.isPending||uploading}
            onClick={()=>shell.mutate(board)}>{shell.isPending?"正在保存…":branches==="both"?"创建两项目并成组 →":branches==="reverse"?"创建逆向工程 →":"建空壳并关联指引 →"}</button>
          <p className="path-handoff">未盖章的正文会随开工单交接，整叠盖章按用途分流。建空壳不会启动制作。</p>
          {shell.error&&<p role="alert">{shell.error.message}</p>}
          <button type="button" className="path-metal-button" disabled={!authored||uploading} onClick={transfer}>带入新建表单 →</button>
          <p className="path-handoff">已有表单内容优先。</p>
        </div>}
      </aside>
    </main>
  </dialog>;
}
