export function clickWav(plan,events,startMs=0){
 const rate=plan.sampleRate,n=Math.ceil((plan.durationMs-startMs)*rate/1000);
 if(n<1||n>rate*300)throw Error("WAV 最长 5 分钟，请分段导出");
 const buf=new Float32Array(n);
 for(const e of events){
  if(e.ms<startMs)continue;
  const start=Math.round((e.ms-startMs)*rate/1000);
  const freq={downbeat:1450,beat:920,subdivision:650,cue:420}[e.kind]??920;
  const level={downbeat:.36,beat:.25,subdivision:.115,cue:.24}[e.kind]??.2;
  const len=Math.min(n-start,Math.ceil(rate*.055));
  for(let i=0;i<len;i++)buf[start+i]+=level*Math.sin(2*Math.PI*freq*i/rate)*Math.exp(-i/rate*94)*(1-i/len);
 }
 const bytes=new ArrayBuffer(44+n*2),v=new DataView(bytes);
 function ascii(o,s){for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));}
 ascii(0,"RIFF");v.setUint32(4,36+n*2,true);ascii(8,"WAVEfmt ");v.setUint32(16,16,true);
 v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);
 v.setUint16(32,2,true);v.setUint16(34,16,true);ascii(36,"data");v.setUint32(40,n*2,true);
 for(let i=0;i<n;i++)v.setInt16(44+2*i,Math.round(32767*Math.max(-1,Math.min(1,buf[i]))),true);
 return bytes;
}
