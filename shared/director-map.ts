import {reviewQuestion} from "./review-question.mjs";
type Input={id:string|number;slug?:string;title:string;dur?:number;dur_frames?:number;why?:string;intent?:string;camera?:string;motion?:string;material?:string;sound?:string};
const fields=["camera","motion","material"] as const;
const names={camera:"机位",motion:"动作",material:"素材"};
export function directorMap(scenes:Input[],fps:number){
  if(!(fps>0)||!Array.isArray(scenes))return [];
  let frame=0;
  const last=new Map<string,number>();
  return scenes.map((s,i)=>{
    const start=frame;
    frame+=Math.max(0,Number(s.dur_frames??s.dur)||0);
    const echoes:string[]=[],changes:string[]=[];
    for(const key of fields){
      const value=s[key]?.trim().replace(/\s+/g," ");
      if(!value)continue;
      const id=key+"|"+value, prior=last.get(id);
      if(prior!==undefined)echoes.push(names[key]+"同第 "+(prior+1)+" 场");
      if(i&&scenes[i-1]?.[key]?.trim()&&prior!==i-1)changes.push(names[key]);
      last.set(id,i);
    }
    const intent=s.intent||s.why||"";
    const speech=s.sound?.trim()||"";
    const method=speech||intent;
    const {question,experiment}=expressionIdea(method);
    return {scene:s.slug??String(s.id),title:s.title,start,end:frame,seconds:(frame-start)/fps,
      intent,question,experiment,echoes,changes,
      sound_chars:speech.replace(/\s/g,"").length,
      neighbors:[scenes[i-1],scenes[i+1]].filter(Boolean).map(x=>x!.slug??String(x!.id))};
  });
}
export function expressionIdea(method:string){
    const question=reviewQuestion(method);
    const experiment=/对比|差别/.test(question)?"保留共同参照，只让关键差异出现。":
      /起因/.test(question)?"试着隐去箭头与标签，让前一个动作直接改变后一个对象。":
      /定论/.test(question)?"让两种解释共享同一起点，在关键选择处分开。":
      /新信息/.test(question)?"保持视点不变，比较对象变化前后的状态。":
      "试一次静音观看，判断留白或动作是否传达预期感受。";
    return {question,experiment};
}
