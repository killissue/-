import { useRef, useState } from "react";
import type { MusicPoint } from "../../shared/music-timing";

export function useRhythmPreview() {
  const audio=useRef<HTMLAudioElement>(null);
  const stopAt=useRef<number|null>(null);
  const [error,setError]=useState("");
  const play=(point:MusicPoint)=>{
    const player=audio.current;
    if(!player) return;
    setError("");
    player.pause();
    const time=point.ms/1000;
    player.currentTime=Math.max(0,time-.10);
    stopAt.current=time+.35;
    void player.play().catch((problem:unknown)=>{
      if(problem instanceof DOMException&&problem.name==="AbortError") return;
      setError("无法试听参考音乐");
    });
  };
  const check=()=>{
    if(audio.current&&stopAt.current!==null&&audio.current.currentTime>=stopAt.current){
      audio.current.pause();
      stopAt.current=null;
    }
  };
  return {audio,play,check,error};
}
