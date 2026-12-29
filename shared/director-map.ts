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
// Coverage of the fields directorMap reads, so an empty track reads as
// "not filled in" rather than "the film has none". Counts only, no score.
export function directorMapCoverage(scenes:Input[]){
  const total=Array.isArray(scenes)?scenes.length:0;
  const filled=(pick:(s:Input)=>unknown)=>Array.isArray(scenes)?scenes.filter(s=>pick(s)).length:0;
  const text=(value?:string)=>Boolean(value?.trim());
  const fields={
    intent:{label:"意图",filled:filled(s=>text(s.intent)||text(s.why)),total},
    sound:{label:"声音",filled:filled(s=>text(s.sound)),total},
    camera:{label:"机位",filled:filled(s=>text(s.camera)),total},
    motion:{label:"动作",filled:filled(s=>text(s.motion)),total},
    material:{label:"素材",filled:filled(s=>text(s.material)),total},
    duration:{label:"时长",filled:filled(s=>Number(s.dur_frames??s.dur)>0),total},
  };
  return {scenes:total,fields,
    empty_fields:Object.values(fields).filter(f=>total&&!f.filled).map(f=>f.label),
    note:"空字段表示分镜未填写，不表示成片没有；echoes/changes/question 只基于已填字段。"};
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

// Text-only hypotheses. A concept belongs to one selected line, never the whole script.
export function preflight(input:Input, line?:number, concept=""){
  const speech=input.sound?.trim();
  const text=speech||input.intent?.trim()||input.why?.trim()||"";
  const lines=text.split(/(?<=[。！？!?；;])(?=[^”’」』])|(?<=[。！？!?][”’」』])|\r?\n+/u)
    .map(s=>s.trim()).filter(Boolean);
  if(line!==undefined&&(!Number.isInteger(line)||line<1||line>lines.length))throw Error("句子序号超出当前场景");
  if(concept.trim()&&line===undefined)throw Error("请用 --line 指定构思对应的句子");
  const beats=lines.flatMap((quote,i)=>{
    if(line!==undefined&&line!==i+1)return [];
    const ideas:{risk:string;experiment:string}[]=[];
    const layout=concept.trim();
    if(/(?:不会.{0,24}(?:改变|变化|增加|减少)|不因|不随|不受|保持|仍然|依然|始终|不变|恒定|守恒)/.test(quote)&&
       /数量|计量|个数|总量|质量|体积|长度|数目|[零一二两三四五六七八九十百千万\d]+[个枚只颗件]/.test(quote)){
      const split=/并排|左右|分屏|两组|两幅/.test(layout);
      const tracked=/逐[个枚一]|编号|连续|轨迹|连线|同色标/.test(layout);
      ideas.push({
        risk:split&&!tracked?"并排的两组可能被当成不同样本，观众如何核对对象的对应关系？":
          tracked?"身份线索能否在变换中保持可见，且不遮挡要比较的量？":"观众能分清什么发生了变化、哪个量保持不变吗？",
        experiment:"先让旁观者指出不变量，再比较连续变换与并排参照。若是独立样本，不必建立逐个对应。"
      });
    }
    if(/传递|跨越|记录下来|共享|转交/.test(quote))ideas.push({
      risk:"观众能辨认传递的内容吗，还是只看到两个端点？",
      experiment:"试着保留一条可辨认的信息，在接收端展示它怎样被读取或使用。"
    });
    if(/或许|是否|有没有(?:一种)?可能|能否|未必|不一定|不能证明/.test(quote))ideas.push({
      risk:"假设或保留意见会不会被画成唯一结论？",
      experiment:"对照两种解释，检查镜头是否提前排除了其中一种。"
    });
    if(/因此|从而|导致|使得|便能够|才会|塑造/.test(quote))ideas.push({
      risk:"前后出现的两件事是否缺少可见的因果联系？",
      experiment:"暂时去掉箭头和结论文字，看前一动作是否改变了后续条件。"
    });
    return [{line:i+1,quote,...expressionIdea(quote),ideas}];
  });
  return {scene:input.slug??String(input.id),source:speech?"分镜声音栏":text?"分镜意图":"无文本",
    concept:concept.trim(),beats,guide:"仅按文字提示可能的误读，未检查成片。可自行取舍、另拟方案或保留原构思。句序不代表时间码。"};
}

type Route = {name:string;concept:string;strength:string;risk:string;probe:string};
type Options = {quote:string;routes:Route[];selection?:{names:string[];reason:string}};

export function compareIdeas(input:Input,line:number,options:Options){
  const base=preflight(input,line);
  const beat=base.beats[0];
  if(!beat||options?.quote!==beat.quote)throw Error("原句不匹配，请重新读取当前分镜");
  if(!Array.isArray(options.routes)||options.routes.length<2)throw Error("比较需要至少两个构思");
  const names=new Set<string>(),concepts=new Set<string>();
  function text(value:string){
    if(typeof value!=="string"||!value.trim())throw Error("请填写方案名称、画面、优势、风险、试验或取舍理由");
    return value.trim();
  }
  const routes=options.routes.map(route=>{
    const name=text(route?.name),concept=text(route.concept);
    const key=concept.replace(/\s+/g,"");
    if(names.has(name)||concepts.has(key))throw Error("方案名称或画面重复");
    names.add(name);concepts.add(key);
    const hints=preflight(input,line,concept).beats[0]!.ideas;
    return {name,concept,strength:text(route.strength),risk:text(route.risk),probe:text(route.probe),hints};
  });
  const pick=options.selection;
  let selection=null;
  if(pick!==undefined){
    if(!Array.isArray(pick?.names))throw Error("选择应为方案名称数组");
    const selected=pick.names.map(text);
    if(new Set(selected).size!==selected.length||selected.some(n=>!names.has(n)))throw Error("所选方案不存在或重复");
    selection={names:selected,reason:text(pick.reason),next:routes.filter(r=>selected.includes(r.name)).map(r=>r.probe)};
  }
  return {scene:base.scene,source:base.source,line,quote:beat.quote,intent:input.intent||input.why||"",
    routes,selection,guide:"优势、风险和取舍来自构思稿，提示仅用于试验。未渲染、未改写项目。可暂不选择、合并或全部放弃。"};
}

/** Preserve script order. Do not infer cuts from sentence lengths or bridge a silent scene. */
export function handoffs(scenes:Input[],scene:string,line?:number){
  const at=scenes.findIndex(s=>(s.slug??String(s.id))===scene);
  if(at<0)throw Error("场景不存在");
  function cues(index:number){
    const input=scenes[index];
    if(!input)return [];
    const plan=preflight(input);
    return plan.beats.map(b=>({scene:plan.scene,line:b.line,quote:b.quote,source:plan.source}));
  }
  const current=cues(at);
  if(line!==undefined&&(!Number.isInteger(line)||line<1||line>current.length))throw Error("句子序号超出当前场景");
  const previous=cues(at-1).at(-1),next=cues(at+1)[0];
  const chain=[...(previous?[previous]:[]),...current,...(next?[next]:[])];
  const cuts=chain.slice(1).flatMap((to,i)=>{
    const from=chain[i]!;
    if(![from,to].some(c=>c.scene===scene&&(line===undefined||c.line===line)))return [];
    const reference=to.quote.match(/^(?:而当|当|而|但|于是|因此|随后|接着|如果|那么|由此|[，,\s])*(这种|这些|这个|这份|上述|同一|它们|它|他|她|其余)/u)?.[1];
    const prompts:string[]=[];
    if(reference)prompts.push("“"+reference+"”指向上句的什么？下一镜靠什么让观众认出它？");
    if(/记录|传递|保存|写下/.test(to.quote))prompts.push("信息换了载体，能否从上一镜的对象追踪到新载体上的对应标记？");
    if(/因此|从而|于是|由此/.test(to.quote))prompts.push("上一镜的结果能否解释下一镜的起点？");
    if(/然而|但是|反过来|相反|却/.test(to.quote))prompts.push("转折时要保留哪个参照，让差异显现？");
    if(!prompts.length)prompts.push("前一镜留下了什么，后一镜增加了什么？若有意跳切，观众靠什么重新定位？");
    return [{from,to,crossScene:from.scene!==to.scene,prompts}];
  });
  return {scene,cuts,guide:"按分镜文字相邻关系提出问题，未测量成片。句界不一定是剪辑点。可保留主动跳切、留白或同一长镜头。"};
}
