import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { StoryStage } from "../../../shared/story-stage";
import type { StoryRigReport } from "./story-model-rig";
import { createStoryViewport, type StoryViewportView, type StoryTransformCallback, type StoryTransformTool, type StoryInspectionCamera } from "./story-viewport-engine";

export type StoryViewportHandle={getInspectionCamera:()=>StoryInspectionCamera|null;focusActorFace:(id:string)=>boolean;clearFaceFocus:()=>void;capturePathTrace:(denoise?:boolean)=>Promise<{png:string;report:{warnings:string[];samples:number;bounces:number;denoised:boolean}}>;captureShot:(pass?: "beauty"|"clay"|"wire")=>string|null};

export type StoryViewportProps = {
  ref?: Ref<StoryViewportHandle>;
  stage: StoryStage;
  time: number;
  view: StoryViewportView;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  tool?: StoryTransformTool;
  transformEnabled?: boolean;
  onTransform?: StoryTransformCallback;
  onRigReports?: (reports:Record<string,StoryRigReport>)=>void;
  onQuality?: (quality:"draft"|"balanced"|"final"|null)=>void;
};

export function StoryViewport({ref,stage,time,view,selectedId,onSelect,tool="translate",transformEnabled=true,onTransform,onRigReports,onQuality}:StoryViewportProps) {
  const host=useRef<HTMLDivElement>(null);
  const surface=useRef<ReturnType<typeof createStoryViewport> | null>(null);
  const latestPick=useRef(onSelect);
  const latestTransform=useRef(onTransform);
  const latestRigs=useRef(onRigReports);
  const latestQuality=useRef(onQuality);
  const mayTransform=transformEnabled&&!!onTransform;
  const live=useRef({stage,time,view,selectedId,tool,mayTransform});
  live.current={stage,time,view,selectedId,tool,mayTransform};
  latestPick.current=onSelect;
  latestTransform.current=onTransform;
  latestRigs.current=onRigReports;
  latestQuality.current=onQuality;
  const [modelMessage,setModelMessage]=useState("");
  const [status,setStatus]=useState<"initializing" | "ready" | "unavailable">("initializing");

  useImperativeHandle(ref,()=>({
    getInspectionCamera:()=>surface.current?.getInspectionCamera()??null,
    focusActorFace:id=>surface.current?.focusActorFace(id)??false,
    clearFaceFocus:()=>surface.current?.clearFaceFocus(),
    capturePathTrace:async(denoise=true)=>{if(!surface.current)throw Error("三维视口未就绪。");return surface.current.capturePathTrace("still",denoise);},
    captureShot:(pass="clay")=>surface.current?.captureShot(pass)??null,
  }),[]);

  useEffect(()=>{
    if (!host.current) return;
    let viewport: ReturnType<typeof createStoryViewport> | undefined;
    try {
      viewport=createStoryViewport(host.current,id=>latestPick.current?.(id),available=>setStatus(available?"ready":"unavailable"),
        (id,pose,final)=>latestTransform.current?.(id,pose,final),
        (loading,errors)=>setModelMessage(errors.length?errors.join("；"):loading?"正在校验并加载 "+loading+" 个模型…":""),reports=>latestRigs.current?.(reports),
        quality=>latestQuality.current?.(quality));
      surface.current=viewport;
      const props=live.current;
      viewport.update(props.stage,props.time,props.view,props.selectedId??null,props.tool,props.mayTransform);
      setStatus("ready");
    } catch {
      viewport?.dispose();
      viewport=undefined;
      surface.current=null;
      setStatus("unavailable");
    }
    return ()=>{
      surface.current=null;
      viewport?.dispose();
    };
  },[]);
  useEffect(()=>{surface.current?.update(stage,time,view,selectedId??null,tool,mayTransform);},[stage,time,view,selectedId,tool,mayTransform]);

  return <div ref={host} role="region" aria-label="剧情影棚三维视口" className="story-viewport"
    data-testid="story-viewport" data-story-viewport="" data-story-webgl={status} data-story-view={view} data-story-time={time.toFixed(4)}
    style={{position:"relative",aspectRatio:"16 / 9",background:"#263139",overflow:"hidden"}}>
    {modelMessage&&status==="ready"&&<p role="status" data-story-model-status="" style={{position:"absolute",bottom:0,left:0,right:0,zIndex:1,margin:0,padding:8,background:"rgba(28,32,38,.9)",color:"#fff"}}>{modelMessage}</p>}
    {status!=="ready" && <p role="status" style={{position:"absolute",inset:0,zIndex:1,display:"grid",placeItems:"center",textAlign:"center",margin:0,padding:"1rem",color:"#f1e8db"}}>
      {status==="initializing" ? "正在打开三维视口…" : "当前浏览器无法绘制 WebGL。场景仍可编辑和保存。"}
    </p>}
  </div>;
}
