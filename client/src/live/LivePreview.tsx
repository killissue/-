import { Component, useState, type ReactNode } from "react";
import { Recorded, type Sources } from "./Recorded";
import "./live-preview.css";

class Guard extends Component<{children:ReactNode},{error:string}> {
  override state={error:""};
  static getDerivedStateFromError(e:Error) {return {error:e.message};}
  override render() {return this.state.error?<p role="alert">{this.state.error}</p>:this.props.children;}
}

// Render inside the review player's slot. Keep the main player mounted and paused.
export default function RevisionComparison(props:Sources&{close:()=>void}) {
  const {close,videos,sketch}=props;
  const [useSketch,setSketch]=useState(videos.length<2);
  const draft=useSketch?sketch:undefined;
  return <section aria-label="修改前后对照" className="review-viewer-column lp-dialog"
    onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape")close();}}>
    <div className="lp-stack">
      <header className="lp-row">
        <strong>修改前后</strong>
        {sketch && videos.length>1 && <select value={useSketch?"sketch":"video"} aria-label="对照来源" onChange={e=>setSketch(e.target.value==="sketch")}>
          <option value="video">视频批次</option><option value="sketch">草图修订</option>
        </select>}
        <button type="button" autoFocus onClick={close}>返回预览</button>
      </header>
      <Guard key={draft?"sketch":"video"}><Recorded {...props} sketch={draft}/></Guard>
    </div>
  </section>;
}
