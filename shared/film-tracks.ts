type Scene={intent?:string;why?:string;style?:string;material?:string;motion?:string;camera?:string;sound?:string;layers?:unknown[]};
function tags(text:string,pattern:RegExp){
  return [...new Set(text.match(pattern))];
}
export function tracks(s:Scene,seconds:number){
  const visual=[s.style,s.material,s.motion,s.camera].join(" ");
  const brief=[s.intent,s.why,s.sound,visual].join(" ");
  const count=s.sound?.replace(/\s/g,"").length;
  return [
    tags(brief,/平静|紧张|压迫|温暖|克制|疑问|悬念|释然|震撼|沉思|焦虑|孤独|希望|悲伤|好奇|敬畏|困惑/g).join("、"),
    s.layers?.length?s.layers.length+" 层":"",
    tags(brief,/渐强|渐弱|淡入音乐|音乐淡出|静音|无配乐|音乐停顿|鼓点|重拍|弱拍|高潮/g).join("、"),
    count&&seconds>0?(count/seconds).toFixed(1)+" 字/s":"",
    s.camera?.trim()||tags(visual,/推进|拉远|平移|跟拍|环绕|推近|固定镜头|摇镜|俯冲|变焦/g).join("、"),
    seconds>0?seconds.toFixed(1)+" s":""
  ];
}
const routes=[
  ["视觉语言",/线刻|版画|水彩|剪纸|水墨|拼贴|写实|扁平|素描|霓虹|像素|油画|手绘|极简/g,"保留构图，把轮廓换成光影，看关系是否依然清楚。"],
  ["叙事",/对比|对照|倒叙|提问|反问|设问|递进|并置|反转|类比|因果|悬念|回忆|蒙太奇/g,"从结果开场，再逐步揭示原因。"],
  ["技术",/3D|2D|三维|粒子|定格|实拍|逐帧|程序生成|矢量|webgl|svg|着色器|延时摄影/gi,"用实物演示或程序模拟同一过程，比较哪种更能说明变化。"],
  ["运镜",/推进|拉远|平移|跟拍|环绕|推近|固定镜头|摇镜|俯冲|变焦/g,"让主体穿过固定视野，观察空间关系能否自行显现。"]
] as const;
export function overlaps(current:Scene[],others:{id:number;name:string;scenes:Scene[]}[]){
  return routes.flatMap(([axis,pattern,idea],i)=>{
    function collect(rows:Scene[]){
      const hits=new Map<string,number[]>();
      rows.forEach((s,j)=>{
        const text=(i===1?[s.intent,s.why,s.motion,s.sound]:i===3?[s.camera,s.motion]:[s.style,s.material,s.motion]).join(" ").toUpperCase();
        for(const tag of tags(text,pattern)){
          const ids=hits.get(tag)??[];
          ids.push(j+1);hits.set(tag,ids);
        }
      });
      return hits;
    }
    const local=collect(current);
    return others.flatMap(other=>[...collect(other.scenes)].flatMap(([tag,there])=>{
      const here=local.get(tag);
      return here?[{axis,tag,idea,here,there,name:other.name,id:other.id}]:[];
    }));
  });
}
export function rms(data:Float32Array){
  let sum=0;
  for(const x of data)sum+=x*x;
  return data.length?Math.sqrt(sum/data.length):0;
}
