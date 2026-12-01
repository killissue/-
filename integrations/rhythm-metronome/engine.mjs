const ok=(x,m)=>{ if(!x)throw new Error(m); };
const numeric=(x,a,b)=>typeof x==="number"&&Number.isFinite(x)&&x>=a&&x<=b;
const id=x=>typeof x==="string"&&/^[a-z0-9][a-z0-9:_-]{0,79}$/i.test(x);
const kinds=["beat","downbeat","subdivision","onset","action","cut","manual"];
const round=x=>Math.round(x*1000)/1000;
function unique(xs, label){
 const seen=new Set();
 for(const v of xs){ok(!seen.has(v),label+"：重复 ID");seen.add(v);}
}
function orderedNumbers(xs,max=20000){
 return Array.isArray(xs)&&xs.length<=max&&xs.every((x,i)=>numeric(x,0,86400000)&&(!i||x>xs[i-1]));
}
export function buildGrid({durationMs,tempos=[],music=[],markers=[]}={}){
 ok(numeric(durationMs,1,3600000),"时间轴必须在 1 ms 到 1 小时之间");
 ok(Array.isArray(tempos)&&tempos.length<=64&&Array.isArray(music)&&music.length<=64&&Array.isArray(markers)&&markers.length<=20000,"音轨或标记数量异常");
 const points=[];
 const add=(p)=>{
   if(p.ms<0||p.ms>=durationMs)return;
   ok(points.length<20000,"节拍点超过 20000，请分段或减少细分");
   points.push(p);
 };
 const tempoFields=(s,i)=>s&&id(s.id)&&numeric(s.fromMs,0,durationMs)&&s.fromMs<durationMs&&(!i||s.fromMs>tempos[i-1].fromMs)
     &&numeric(s.bpm,20,400)&&Number.isInteger(s.beatsPerBar??4)&&numeric(s.beatsPerBar??4,1,12)
     &&[1,2,3,4,6,8].includes(s.division??1)&&numeric(s.phaseMs??s.fromMs,-3600000,3600000);
 ok(tempos.every(tempoFields),"BPM 段落必须按起点升序，且需要合法拍号、细分及 BPM");
 unique(tempos.map(x=>x.id),"BPM 段落");
 for(const [i,s] of tempos.entries()){
   const end=tempos[i+1]?.fromMs??durationMs, meter=s.beatsPerBar??4, division=s.division??1;
   const origin=s.phaseMs??s.fromMs, interval=60000/s.bpm/division;
   const first=Math.ceil((s.fromMs-origin)/interval-1e-10);
   for(let n=first;;n++){
     const ms=origin+n*interval;
     if(ms>=end-1e-9)break;
     const kind=n%(meter*division)===0?"downbeat":n%division===0?"beat":"subdivision";
     add({id:"tempo:"+s.id+":"+n,ms:Math.max(s.fromMs,ms),kind,source:"tempo",sourceId:s.id});
   }
 }
 for(const s of music){
   ok(s&&id(s.id)&&numeric(s.atMs??0,-3600000,durationMs)&&numeric(s.sourceInMs??0,0,86400000)
    &&numeric(s.sourceOutMs??86400000,s.sourceInMs??0,86400000)&&numeric(s.speed??1,.125,8),"音乐导入范围无效");
   const src=s.analysis??s;
   const {beats=[],onsets=[],downbeats=[]}=src;
   ok([beats,onsets,downbeats].every(x=>orderedNumbers(x)),"音乐时间戳必须非负、升序且去重");
   const start=s.sourceInMs??0,end=s.sourceOutMs??src.duration_ms??86400000,at=s.atMs??0,speed=s.speed??1;
   ok(end>start&&numeric(end,.001,86400000),"音乐截取范围或检测时长无效");
   const accented=new Set(downbeats);
   for(const [kind, seq] of [["beat",beats],["downbeat",downbeats],["onset",onsets]]){
     for(const [i,t] of seq.entries()){
       if(t<start||t>=end||(kind==="beat"&&accented.has(t)))continue;
       add({id:"music:"+s.id+":"+kind+":"+i,ms:at+(t-start)/speed,kind,source:"music",sourceId:s.id});
     }
   }
 }
 unique(music.map(x=>x.id),"音乐轨");
 for(const m of markers){
   ok(m&&id(m.id)&&numeric(m.ms,0,durationMs)&&m.ms<durationMs&&["action","cut","manual"].includes(m.kind),"动作／切镜／手动标记无效或超出时间轴");
   if(m.status==="candidate"||m.enabled===false)continue;
   add({id:"marker:"+m.id,ms:m.ms,kind:m.kind,source:"marker",sourceId:m.id});
 }
 unique(markers.map(x=>x.id),"动作／切镜标记");
 return points.sort((a,b)=>a.ms-b.ms||a.id.localeCompare(b.id,"en"));
}
export function planCues(config){
 const {durationMs,cues=[],fps=24,sampleRate=48000,toleranceMs=90}=config;
 ok(numeric(fps,1,240)&&Number.isInteger(sampleRate)&&numeric(sampleRate,8000,192000)&&numeric(toleranceMs,0,500)&&Array.isArray(cues)&&cues.length<=20000,"帧率、采样率、窗口或音效数量无效");
 const points=buildGrid(config);
 const lane=Object.fromEntries(kinds.map(k=>[k,[]]));
 for(const p of points){
   lane[p.kind].push(p);
   if(p.kind==="downbeat")lane.beat.push(p);
 }
 const byId=new Map(points.map(p=>[p.id,p]));
 const latestFrame=Math.ceil(durationMs*fps/1000)-1, latestSample=Math.ceil(durationMs*sampleRate/1000)-1;
 function near(rows,target,tol){
   let l=0,r=rows.length;
   while(l<r){const m=(l+r)>>1;if(rows[m].ms<target)l=m+1;else r=m;}
   const pair=[rows[l-1],rows[l]].filter(Boolean).sort((a,b)=>Math.abs(a.ms-target)-Math.abs(b.ms-target)||a.ms-b.ms||a.id.localeCompare(b.id,"en"));
   if(!pair.length||Math.abs(pair[0].ms-target)>tol+1e-9)return null;
   const winner=pair[0]; 
   // Equal-time duplicates across lanes use the first stable ID.
   let left=0,right=Math.min(rows.length,l+1); while(left<right){const m=(left+right)>>1;if(rows[m].ms<winner.ms)left=m+1;else right=m;} 
   return rows[left];
 }
 const plans=cues.map(c=>{
   ok(c&&id(c.id)&&numeric(c.ms,0,durationMs)&&c.ms<durationMs,"音效 ID 或时间无效");
   const snapTo=c.snapTo??["beat"], tol=c.toleranceMs??toleranceMs;
   const use=c.type??"flexible";
   ok(["flexible","sync"].includes(use)&&Array.isArray(snapTo)&&snapTo.every(k=>kinds.includes(k))&&numeric(tol,0,500),"吸附类型或窗口无效");
   let result=c.ms, p=null, status="outside-window";
   if(c.anchorId!==undefined)ok(typeof c.anchorId==="string"&&c.anchorId.length<=140&&numeric(c.offsetMs??0,-10000,10000),"锚点 ID 或偏移量无效");
   if(c.locked)status="locked";
   else if(c.anchorId){
     p=byId.get(c.anchorId)??null;
     const anchored=p?p.ms+(c.offsetMs??0):NaN;
     if(numeric(anchored,0,durationMs)&&anchored<durationMs){result=anchored;status="anchored";}
     else {p=null;status="missing-anchor";}
   } else if(use==="sync"||!snapTo.length)status=use==="sync"?"protected":"unsnapped";
   else {
     for(const kind of snapTo){p=near(lane[kind],c.ms,tol);if(p)break;}
     if(p){result=p.ms;status="snapped";}
   }
   return {id:c.id,originalMs:round(c.ms),ms:round(result),deltaMs:round(result-c.ms),status,pointId:p?.id??null,kind:p?.kind??null,
     frame:Math.min(latestFrame,Math.round(result*fps/1000)),sample:Math.min(latestSample,Math.round(result*sampleRate/1000))};
 });
 unique(plans.map(c=>c.id),"音效");
 return {version:1,durationMs,fps,sampleRate,points:points.map(p=>({...p,ms:round(p.ms)})),cues:plans};
}
export function clicks(plan,{subdivisions=false,includeCues=false}={}){
 const output=[];
 for(const p of plan.points){
   if(!["beat","downbeat",...(subdivisions?["subdivision"]:[])].includes(p.kind))continue;
   if(output.length&&Math.abs(output.at(-1).ms-p.ms)<.001){if(p.kind==="downbeat")output.at(-1).kind="downbeat";continue;}
   output.push({ms:p.ms,kind:p.kind});
 }
 if(includeCues)for(const c of plan.cues)output.push({ms:c.ms,kind:"cue"});
 return output.sort((a,b)=>a.ms-b.ms);
}

