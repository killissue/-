import { useState } from "react";
import type { VisualPlan } from "../../shared/design-space";
import { mediaHref } from "./review/model";

const roleLabels = { subject:"主体", support:"辅助", background:"背景" };
export const frameTime = (frame: number, fps: number) => `${(frame / fps).toFixed(2)} s`;

export function VisualPlanPane({ plan, onSeek }: { plan: VisualPlan; onSeek?: (seconds: number) => void }) {
  const [frame, setFrame] = useState(plan.stills[1]?.frame ?? plan.stills[0]?.frame);
  const [background, setBackground] = useState(plan.background[0]?.color);
  const still = plan.stills.find(item => item.frame === frame);
  const url = still && mediaHref(still.ref, location.origin);
  const colors = new Map(plan.palette.map(item => [item.id, item.hex]));
  return <details className="cds-visual">
    <summary>构图、分层、色板与动作节拍</summary>
    <p>{plan.framing}</p>
    {url ? <img className="cds-preview" src={url} alt={`${frameTime(still!.frame, plan.fps)} 关键帧`} loading="lazy" /> : null}
    {plan.stills.length ? <div className="cds-actions" aria-label="关键帧">
      {plan.stills.map(item => <button key={item.frame} type="button" className="app-button" aria-pressed={item.frame === frame} onClick={() => setFrame(item.frame)}>{frameTime(item.frame, plan.fps)}</button>)}
    </div> : null}
    <div className="cds-framing" aria-hidden="true">
      {plan.layers.map(({ id, role, rect:[x,y,w,h], color }) => <span key={id} data-focus={id === plan.focus}
        style={{left:`${x}%`,top:`${y}%`,width:`${w}%`,height:`${h}%`,backgroundColor:colors.get((role === "background" && background) || color)}} />)}
    </div>
    <ul className="cds-visual-layers" aria-label="元素分层">
      {plan.layers.map(item => <li key={item.id}>{roleLabels[item.role]} · {item.label}{item.id === plan.focus ? " · 焦点" : ""}</li>)}
    </ul>
    <ul className="cds-swatches" aria-label="按用途配色">
      {plan.palette.map(item => <li key={item.id}><span aria-hidden="true" style={{backgroundColor:item.hex}} />{item.label} <code>{item.hex}</code></li>)}
    </ul>
    {plan.background.length ? <div className="cds-mood">
      <h5>情绪背景</h5>
      <div className="cds-actions" aria-label="背景色节拍">
        {plan.background.filter((item,index) => index===0 || item.color !== plan.background[index-1]?.color).map(item =>
          <button type="button" className="app-button cds-mood-color" key={item.frame} onClick={() => { setBackground(item.color); onSeek?.(item.frame / plan.fps); }}>
            <span aria-hidden="true" style={{backgroundColor:colors.get(item.color)}} />{frameTime(item.frame,plan.fps)} · {item.label}
          </button>)}
      </div>
    </div> : null}
    {plan.beats.length ? <ol className="cds-beats" aria-label="样片动作节拍">
      {plan.beats.map(beat => <li key={beat.frame}>
        {onSeek ? <button type="button" className="app-button" onClick={() => onSeek(beat.frame / plan.fps)}>{frameTime(beat.frame,plan.fps)} · {beat.label}</button>
          : <strong>{frameTime(beat.frame,plan.fps)} · {beat.label}</strong>}
        <span>{beat.detail}</span>
      </li>)}
    </ol> : null}
  </details>;
}

export function CompositionOverlay({ first, second }: { first: VisualPlan; second: VisualPlan }) {
  const [position, setPosition] = useState("");
  const [mix, setMix] = useState(50);
  const matched = first.stills.flatMap(still => {
    const pair = second.stills.find(other => other.frame * first.fps === still.frame * second.fps);
    const left = mediaHref(still.ref, location.origin);
    const right = pair && mediaHref(pair.ref, location.origin);
    return left && right ? [{ key:String(still.frame), label:frameTime(still.frame,first.fps), left, right }] : [];
  });
  const current = matched.find(item => item.key === position) ?? matched[1] ?? matched[0];
  if (!current) return null;
  return <details className="cds-visual cds-overlay">
    <summary>同一时刻构图叠看</summary>
    <div className="cds-actions"><label>关键帧<select value={current.key} onChange={e => setPosition(e.target.value)}>
      {matched.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
    </select></label><label>第二版透明度 {mix}%<input type="range" min={0} max={100} value={mix} onChange={e => setMix(Number(e.target.value))} /></label></div>
    <div className="cds-overlay-canvas">
      <img className="cds-preview" src={current.left} alt={`第一版 ${current.label} 固定画面`} />
      <img className="cds-preview" src={current.right} alt={`第二版 ${current.label} 叠加画面`} style={{opacity:mix / 100}} />
    </div>
  </details>;
}
