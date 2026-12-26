export type Beat={start:number;end:number;text:string};
export function spokenBeats(srt:string,duration:number):Beat[]{
  const beats:Beat[]=[];
  const timestamp=(s:string)=>s.replace(",",".").split(":").reduce((n,v)=>n*60+Number(v),0);
  for(const block of srt.replace(/^\uFEFF/,"").split(/\r?\n[ \t]*\r?\n/)){
    const match=block.match(/^(\d{1,3}:\d\d:\d\d[,.]\d{3})[ \t]*-->[ \t]*(\d{1,3}:\d\d:\d\d[,.]\d{3})[^\r\n]*\r?\n([\s\S]+)/m);
    if(!match)continue;
    const start=timestamp(match[1]!),end=timestamp(match[2]!);
    const text=match[3]!.replace(/<[^>]+>/g,"").trim().replace(/\s+/g," ");
    if(!text||start>=end||start>=duration||end>duration+.5)continue;
    const last=beats.at(-1);
    if(last&&start<last.start)return [];
    if(last&&start-last.end<.25&&end-last.start<=20&&!/[。？！.!?][”」]?$/u.test(last.text)){
      last.text+=/[a-zA-Z]$/.test(last.text)?" "+text:"，"+text;
      last.end=Math.min(duration,Math.max(last.end,end));
    }else beats.push({start,end:Math.min(end,duration),text});
  }
  return beats;
}
export function moments(beat:Beat){
  return [.16,.5,.84].map(p=>beat.start+p*(beat.end-beat.start));
}
export {reviewQuestion} from "./review-question.mjs";
