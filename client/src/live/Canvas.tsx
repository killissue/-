import { useLayoutEffect, useRef, useState } from "react";
import type { Values } from "../../../shared/live-preview";
import type { Sampler } from "./sampler";

export function Canvas({sampler,frame,values,label}:{sampler:Pick<Sampler<unknown>,"at"|"update"|"width"|"height"|"stats">;frame:number;values:Values;label:string}) {
  const node=useRef<HTMLCanvasElement>(null);
  const [error,setError]=useState("");
  useLayoutEffect(()=>{
    const out=node.current!;
    const ctx=out.getContext("2d")!;
    ctx.clearRect(0,0,out.width,out.height);
    try {
      sampler.update(values);
      ctx.drawImage(sampler.at(frame),0,0);
      out.dataset.frame=String(frame);
      out.dataset.draws=String(sampler.stats.draws);
      out.dataset.hits=String(sampler.stats.hits);
      setError("");
    } catch(e) {delete out.dataset.frame;setError((e as Error).message);}
  },[frame,sampler,values]);
  return <figure><canvas ref={node} aria-label={label} width={sampler.width} height={sampler.height}/>
    {error&&<span role="alert">{error}</span>}</figure>;
}
