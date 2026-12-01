const $=id=>document.getElementById(id);
let effective, serial=0;const drafts={};
let plan, imported, ctx, source, raf, initial=0, started=0, active=false, playbackGeneration=0, taps=[];
const status=(value,err=false)=>{$("status").textContent=value;$("status").classList.toggle("error",err);};
function stop(){
 playbackGeneration++;active=false;cancelAnimationFrame(raf); $("clock").classList.remove("playing");
 if(source){source.onended=null;try{source.stop();}catch{}source=null;}
}
function clock(ms){$("time").value=ms; $("clock").textContent=(ms/1000).toFixed(2)+" s";}
function draw(keepPosition=false){
 const pos=keepPosition?+$("time").value:0;stop();
 const ex=$("example").value, isFree=ex==="free"; $("bpm").disabled=!isFree;$("phase").disabled=!isFree;for(const name of ["meter","division","tap"])$(name).disabled=!isFree;
 const config=structuredClone(ex==="custom"?imported:demos[ex]);
 if(isFree){config.tempos[0].bpm=$("bpm").valueAsNumber;config.tempos[0].phaseMs=$("phase").valueAsNumber;config.tempos[0].beatsPerBar=+$("meter").value;config.tempos[0].division=+$("division").value;}
 config.toleranceMs=$("tol").valueAsNumber;
 const draft=drafts[ex];
 if(draft){config.markers=[...(config.markers??[]),...draft.markers];config.cues=[...(config.cues??[]),...draft.cues];}
 plan=planCues(config);effective=config;
 $("time").max=Math.ceil(plan.durationMs)-1;clock(Math.min(pos,+$("time").max));
 for(const lane of ["beat","visual","cue","rows"])$(lane).replaceChildren();
 const mark=(lane,ms,kind,desc)=>{
  const tag=document.createElement("i");tag.className="mark "+kind;tag.style.left=100*ms/plan.durationMs+"%";tag.title=desc+" · "+ms+" ms";$(lane).append(tag);
 };
 for(const p of plan.points)mark(p.source==="marker"?"visual":"beat",p.ms,p.kind,p.kind);
 for(const c of plan.cues){
  mark("cue",c.originalMs,"original",c.id+" 原位置");mark("cue",c.ms,"cue",c.id+" 建议位置");
  const line=document.createElement("div");line.className="entry";
  const state={locked:"已锁定",protected:"同步音，不挪动",unsnapped:"不上拍","outside-window":"窗口内无点",snapped:"已吸附",anchored:"跟随锚点","missing-anchor":"锚点缺失，未移动"}[c.status];
  for(const [i,t] of [c.id,c.originalMs+" → "+c.ms+" ms",state].entries()){
   const x=document.createElement(i===2?"small":"span");x.textContent=t;line.append(x);
  }
  $("rows").append(line);
 }
 status(plan.points.length+" 个参考点 · "+plan.cues.length+" 条位置建议。试听为点击参考，不替换原素材。");
}
function refresh(){try{draw();}catch(e){plan=null;status(e.message,true);}}
$("example").addEventListener("change",refresh);
for(const n of ["bpm","phase","tol","meter","division"])$(n).addEventListener("change",refresh);
$("time").addEventListener("input",()=>{const ms=+$("time").value;stop();clock(ms);});
$("tap").addEventListener("click",()=>{
 const now=performance.now();if(taps.length&&now-taps.at(-1)>3000)taps=[];
 if(taps.length&&now-taps.at(-1)<145)return;
 taps.push(now);if(taps.length>8)taps.shift();
 if(taps.length<4){status("继续敲拍（"+taps.length+"/4）");return;}
 const d=taps.slice(1).map((t,i)=>t-taps[i]).sort((a,b)=>a-b),mid=Math.floor(d.length/2);
 const median=d.length%2?d[mid]:(d[mid-1]+d[mid])/2;
 const bpm=Math.min(400,Math.max(20,Math.round(600000/median)/10));
 $("bpm").value=bpm;refresh();if(plan)status("敲拍估计 "+bpm+" BPM；首拍位置仍可单独设定。");
});
$("stop").addEventListener("click",()=>{stop();clock(0);});
$("play").addEventListener("click",async()=>{
 if(!plan)return;
 stop();
 try{
  const current=plan, generation=playbackGeneration;ctx??=new AudioContext();await ctx.resume();
  if(current!==plan||generation!==playbackGeneration)return;
  initial=+$("time").value;
  if(initial>=plan.durationMs-12)initial=0;
  const durationMs=Math.min(plan.durationMs,initial+60000);
  const wav=clickWav({...plan,durationMs},clicks(plan,{subdivisions:$("sub").checked,includeCues:true}).filter(e=>e.ms<durationMs),initial);
  const rendered=await ctx.decodeAudioData(wav);
  if(current!==plan||generation!==playbackGeneration)return;
  source=ctx.createBufferSource();source.buffer=rendered;source.connect(ctx.destination);
  started=ctx.currentTime+.025;active=true;
  $("clock").classList.add("playing");
  const step=()=>{if(!active)return;clock(Math.min(durationMs-1,initial+Math.max(0,ctx.currentTime-started)*1000));raf=requestAnimationFrame(step);};
  source.onended=()=>{stop();clock(durationMs>=plan.durationMs?0:durationMs);};
  source.start(started);step();
 }catch(e){status(e.message,true);}
});
async function file(event,music){
 try{
  const f=event.target.files[0];if(!f)return;
  if(f.size>5e6)throw Error("JSON 最大 5 MB");
  const data=JSON.parse(await f.text());
  const analysis=data.analysis??data;
  imported=music?{
   durationMs:Math.max(8000,analysis.duration_ms??0,...["beats","onsets","downbeats"].flatMap(k=>Array.isArray(analysis[k])?[0,Number(analysis[k].at(-1))+1||0]:[0])),
   music:[{id:"imported",analysis}]
  }:data;
  delete drafts.custom;$("tol").value=imported.toleranceMs??90;
  $("example").value="custom";draw();
 }catch(e){stop();plan=null;status(e.message,true);}
 finally{event.target.value="";}
}
$("project").addEventListener("change",e=>file(e,false));
$("music").addEventListener("change",e=>file(e,true));
function download(data,type,name){
 const a=document.createElement("a");a.download=name;a.href=URL.createObjectURL(new Blob([data],{type}));a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
for(const [button,list] of [["mark","markers"],["propose","cues"]])$(button).addEventListener("click",()=>{
 if(!plan)return;
 const d=drafts[$("example").value]??={markers:[],cues:[]};
 const mode=$("snap").value;
 let id;
 do{id="added-"+(++serial);}while((effective[list]??[]).some(x=>x.id===id));
 const ms=+$("time").value;
 d[list].push(list==="markers"?{id,ms,kind:"manual"}:mode==="sync"?{id,ms,type:"sync"}:{id,ms,snapTo:[mode]});
 try {draw(true);status((list==="markers"?"已记卡点 ":"已记录音效 ")+ms+" ms。");}
 catch(e){d[list].pop();status(e.message,true);}
});
$("clear").addEventListener("click",()=>{delete drafts[$("example").value];try{draw(true);}catch(e){status(e.message,true);}});
$("save").addEventListener("click",()=>{if(plan)download(JSON.stringify(effective,null,2),"application/json","卡点-项目配置.json");});
$("wav").addEventListener("click",()=>{if(!plan)return;try{download(clickWav(plan,clicks(plan,{subdivisions:$("sub").checked,includeCues:true})),"audio/wav","卡点-点击轨.wav");}catch(e){status(e.message,true);}});
$("json").addEventListener("click",()=>{if(plan)download(JSON.stringify(plan,null,2),"application/json","卡点-时间表.json");});
draw();
