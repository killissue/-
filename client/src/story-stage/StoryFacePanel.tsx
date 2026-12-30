import {useEffect,useState} from "react";
import {faceChannels,faceChannelLabels,facePreset,facePresetLabels,neutralFace,sampleFace,resolveExpressionBranch,toonPreset,toonPresetLabels,toonChannels,toonChannelLabels,toonChannelBounds,neutralToonExpression,clampToonExpression,mapToonToFace,DEFAULT_EXPRESSION_BRANCH,TOON_EXPRESSION_BRANCH,type FaceChannel,type FaceKey,type FacePreset,type FaceTrack,type FaceValues,type ExpressionBranch,type ToonExpressionValues,type ToonPreset} from "../../../shared/skeletal-motion/facial-expression";
type Props={track?:FaceTrack|null;value?:FaceValues;at:number;duration:number;modelSha?:string;morphNames?:string[];faceError?:string;
 apply:(track:FaceTrack|null)=>void;record:(keys:FaceKey[])=>void;remove:()=>void;seek:(time:number)=>void};
const round=(n:number)=>Number(n.toFixed(2));
export default function StoryFacePanel({track,value,at,duration,modelSha,morphNames,faceError,apply,record,remove,seek}:Props){
 const [strength,setStrength]=useState(1),[ease,setEase]=useState<FaceKey["ease"]>("smooth");
 const [channel,setChannel]=useState<FaceChannel>("smile"),[target,setTarget]=useState("");
 const [branch,setBranch]=useState<ExpressionBranch>(DEFAULT_EXPRESSION_BRANCH);
 const [toon,setToon]=useState<ToonExpressionValues>(neutralToonExpression);
 const current=value??neutralFace(),exact=track?.keys.find(k=>k.time===at);
 function write(v:FaceValues){record([{time:at,values:v,ease:exact?.ease??ease}]);}
 function writeToon(next:ToonExpressionValues){const clamped=clampToonExpression(next);setToon(clamped);record([{time:at,values:mapToonToFace(clamped),ease:exact?.ease??ease,branch:TOON_EXPRESSION_BRANCH,toon:clamped}]);}
 useEffect(()=>{
  if(!exact)return;
  if(exact.branch===TOON_EXPRESSION_BRANCH){setBranch(TOON_EXPRESSION_BRANCH);setToon(clampToonExpression(exact.toon??{}));}
  else setBranch(DEFAULT_EXPRESSION_BRANCH);
 },[at,exact?.branch,exact?.time]);
 const blinkEnd=round(at+.25),blinkMiddle=round(at+.12),canBlink=!!track&&(!modelSha||!!track.binding?.targets.blinkLeft&&!!track.binding?.targets.blinkRight)&&blinkEnd<=duration&&!track.keys.some(k=>k.time>at&&k.time<=blinkEnd);
 function blink(){if(!track||!canBlink)return;record([
  {time:at,values:sampleFace(track,at),ease:"smooth"},
  {time:blinkMiddle,values:{...sampleFace(track,blinkMiddle),blinkLeft:1,blinkRight:1},ease:"smooth"},
  {time:blinkEnd,values:sampleFace(track,blinkEnd),ease:"smooth"}
 ]);}
 const binding=track?.binding?.targets??{};
 function bind(){
  if(!modelSha||!morphNames?.includes(target)||Object.entries(binding).some(([k,n])=>k!==channel&&n===target))return;
  apply({...track??{base:neutralFace(),keys:[]},binding:{model_sha256:modelSha,targets:{...binding,[channel]:target}}});
 }
 const toonActive=branch===TOON_EXPRESSION_BRANCH;
 return <details className="story-face-panel">
  <summary>表情控制 <span>{track?track.keys.length+" 个关键帧":"未启用"}</span></summary>
  {modelSha&&<div className="story-face-bind">
   <p className="story-hint">模型表情必须绑定原件中的实际形变目标。未绑定的通道不驱动模型。</p>
   {!morphNames?.length?<p className="story-hint">当前模型未检测到可用 morph target。</p>:<>
    <label className="story-plain">控制通道<select aria-label="表情绑定通道" value={channel} onChange={e=>{setChannel(e.target.value as FaceChannel);setTarget("");}}>{faceChannels.map(k=><option value={k} key={k}>{faceChannelLabels[k]}</option>)}</select></label>
    <label className="story-plain">模型形变<select aria-label="模型形变目标" value={target} onChange={e=>setTarget(e.target.value)}><option value="">选择形变</option>{morphNames.map(n=><option value={n} key={n} disabled={Object.entries(binding).some(([k,v])=>k!==channel&&v===n)}>{n}</option>)}</select></label>
    <button type="button" className="app-button" onClick={bind} disabled={!target}>绑定表情通道</button>
    {Object.entries(binding).map(([k,n])=><div className="story-face-mapping" key={k}><span>{faceChannelLabels[k as FaceChannel]} → {n}</span>{Object.keys(binding).length>1&&<button type="button" className="app-button" onClick={()=>{if(track){const next={...binding};delete next[k as FaceChannel];apply({...track,binding:{model_sha256:modelSha,targets:next}});}}}>移除</button>}</div>)}
   </>}
   {faceError&&<p role="alert" className="story-hint">{faceError}</p>}
  </div>}
  {!track&&!modelSha&&<button type="button" className="app-button story-primary" onClick={()=>apply({base:neutralFace(),keys:[]})}>启用表情轨</button>}
  {track&&<>
   <p className="story-hint">独立于身体表演。预设或微调会在播放头记录表情，不改变位置、骨骼、物理或镜头。</p>
   <label className="story-plain">表情分支<select aria-label="表情分支" value={branch} onChange={e=>setBranch(resolveExpressionBranch(e.target.value))}><option value="standard">标准</option><option value="toon-exaggerated">夸张卡通表演</option></select></label>
   <label className="story-face-strength">预设强度 <output>{Math.round(strength*100)}%</output><input type="range" aria-label="预设强度" min="0" max="1" step=".05" value={strength} onChange={e=>setStrength(e.currentTarget.valueAsNumber)}/></label>
   {toonActive
    ?<div className="story-face-presets" aria-label="夸张卡通预设">{Object.entries(toonPresetLabels).map(([id,label])=><button type="button" key={id} className="app-button" onClick={()=>writeToon(toonPreset(id as ToonPreset,strength))}>{label}</button>)}</div>
    :<div className="story-face-presets" aria-label="情绪预设">{Object.entries(facePresetLabels).map(([id,label])=><button type="button" key={id} className="app-button" onClick={()=>write(facePreset(id as FacePreset,strength))}>{label}</button>)}</div>}
   <label className="story-plain">入点缓动<select aria-label="表情缓动" value={exact?.ease??ease} onChange={e=>{const v=e.target.value as FaceKey["ease"];setEase(v);if(exact)record([{...exact,ease:v}]);}}><option value="smooth">平滑</option><option value="linear">线性</option><option value="hold">保持后切换</option></select></label>
   {toonActive
    ?<details><summary>卡通细调 · {toonChannels.length} 通道</summary>
     <div className="story-face-channels">{toonChannels.map(k=>{const [min,max]=toonChannelBounds[k];return <label key={k}><span>{toonChannelLabels[k]}</span><output>{toon[k].toFixed(2)}</output><input type="range" min={min} max={max} step=".05" aria-label={toonChannelLabels[k]} value={toon[k]} onChange={e=>writeToon({...toon,[k]:e.currentTarget.valueAsNumber})}/></label>;})}</div>
    </details>
    :<details><summary>面部细调 · {faceChannels.length} 通道</summary>
     <div className="story-face-channels">{faceChannels.map(k=><label key={k}><span>{faceChannelLabels[k]}</span><output>{Math.round(current[k]*100)}%</output><input type="range" min="0" max="1" step=".05" aria-label={faceChannelLabels[k]} value={current[k]} disabled={!!modelSha&&!binding[k]} onChange={e=>write({...current,[k]:e.currentTarget.valueAsNumber})}/></label>)}</div>
    </details>}
   <div className="story-inspector-tools"><button type="button" className="app-button" onClick={()=>write(toonActive?mapToonToFace(toon):current)}>记录表情</button><button type="button" className="app-button" disabled={!exact} onClick={remove}>移除表情点</button><button type="button" className="app-button" disabled={!canBlink} title={canBlink?"插入独立 0.25 秒眨眼":"后方已有表情点或超出片长"} onClick={blink}>插入眨眼</button></div>
   <div className="story-cues" aria-label="表情关键帧">{track.keys.map(k=><button key={k.time} type="button" className="app-button" aria-pressed={k.time===at} onClick={()=>seek(k.time)}>{k.time.toFixed(2)}s</button>)}</div>
   <button type="button" className="app-button story-quiet" onClick={()=>apply(null)}>关闭表情轨（可撤销）</button>
  </>}
 </details>;
}
