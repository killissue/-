import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Editor, sceneNames } from "./Editor";
import { Recorded, type Sources } from "./Recorded";
import "./live-preview.css";

class Guard extends Component<{children:ReactNode},{error:string}> {
  override state={error:""};
  static getDerivedStateFromError(e:Error) {return {error:e.message};}
  override render() {return this.state.error?<p role="alert">{this.state.error}</p>:this.props.children;}
}
export default function LivePreview(props:Sources&{close:()=>void}) {
  const {close,runId,videos,sketch}=props;
  const dialog=useRef<HTMLDialogElement>(null);
  const [source,choose]=useState(sketch?"@sketch":videos.length?"@video":"fiber");
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return createPortal(<dialog ref={dialog} aria-label="局部试演" className="lp-dialog"
    onKeyDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();close();}}>
    <div className="lp-stack">
      <header className="lp-row">
        <strong>局部试演</strong>
        <select value={source} aria-label="试演来源" onChange={e=>choose(e.target.value)}>
          {sketch&&<option value="@sketch">草图修订</option>}
          {videos.length>0&&<option value="@video">视频批次</option>}
          {sceneNames.map(s=><option key={s} value={s}>{s==="fiber"?"示例 · 棉线断裂":"可编辑 · "+s}</option>)}
        </select>
        <span>执行单 #{runId} · 不影响验收</span>
        <button type="button" onClick={close}>关闭试演</button>
      </header>
      <Guard key={source}>
        {source.startsWith("@")?<Recorded {...props} sketch={source==="@sketch"?sketch:undefined}/>:<Editor name={source} runId={runId}/>}
      </Guard>
    </div>
  </dialog>,document.fullscreenElement??document.body);
}
