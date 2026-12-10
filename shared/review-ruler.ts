/** Labels are presentation only; pointer & keyboard seeking remain on the exact frame clock. */
export function reviewRulerTicks(frames:number,fps:number,width:number) {
  if(!Number.isFinite(fps)||fps<=0||!Number.isFinite(frames)||frames<=0)return [{fraction:0,label:"0s"}];
  const duration=frames/fps;
  const segments=Math.max(1,Math.min(8,Math.floor((width-40)/61),Math.floor(frames)));
  const step=duration/segments;
  const precision=step>=1?1:step>=.1?2:3;
  const label=(seconds:number)=>`${Number(seconds.toFixed(precision))}s`;
  return Array.from({length:segments+1},(_,i)=>({fraction:i/segments,label:label(i*step)}))
    .filter((tick,i,ticks)=>i===0||tick.label!==ticks[i-1]?.label);
}
