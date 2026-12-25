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
export function reviewQuestion(text:string){
  if(/是否|有没有|难道|或许|可能|？/.test(text))return "画面给观众留下了哪几种解释？有没有把假设画成定论？";
  if(/然而|但|相反|不同|差异|错位|相比|却/.test(text))return "对比双方有什么共同条件？差别在哪一刻变得可见？";
  if(/因此|通过|形成|导致|使|带来|协作|从而|塑造/.test(text))return "从起因到结果，中间哪一步看得见？哪一步仍需旁白补充？";
  if(/逐渐|变化|演化|持续|成为|过程|开始/.test(text))return "同一对象发生了什么变化？运动传递了什么新信息？";
  return "暂时忽略文字和声音，画面本身提供了什么信息或情绪？";
}
