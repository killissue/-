import {resolve} from "node:path";
import {z} from "zod";
import {motionFps,motionKinds,motionRegion,motionMaxSeconds} from "../../shared/motion-reference";
import {reverseSourceSchema} from "../../shared/reverse-engineering";
import {analyzeMotionVideo} from "./motion-analysis";
import {getReverseClip,referenceHash} from "./reverse-video";

const line=z.string().trim().max(500).default("");
const inputSchema=z.strictObject({
  source:reverseSourceSchema, title:z.string().trim().max(90).default(""),
  intent:line, motion:line, camera:line, material:line, sound:line, style:line,
  region:motionRegion.default([0,0,100,100]),
  objects:z.array(z.strictObject({
    name:z.string().trim().min(1).max(80),
    x:z.number().min(0).max(1), y:z.number().min(0).max(1)
  })).max(32).default([]),
  timing:z.boolean().default(true)
});

// Keep measured timing distinct from the director's interpretation. No object,
// contact, or camera label is inferred from the magnitude of a pixel change.
export async function draftReverseSegment(root:string,folder:string,fps:number,input:unknown){
  const {source,title,intent,motion,camera,material,sound,style,region,objects,timing}=inputSchema.parse(input);
  const clip=await getReverseClip(folder,source.id);
  const duration=source.end-source.start;
  if(!clip||source.end>clip.duration||duration<.1-1e-8)throw Error("请选择本项目原片内至少 0.1 秒的片段");
  const file=resolve(folder,clip.id+"."+clip.format);
  if(await referenceHash(file)!==clip.id)throw Error("参考视频已改变，请重新导入");
  const frames=Math.max(1,Math.round(duration*fps));
  const range={start:source.start,end:source.end,region};
  const warnings:string[]=[];
  const measured=timing && duration>=.5 && duration<=motionMaxSeconds+1e-5;
  if(timing&&!measured)warnings.push("仅 0.5–12 秒片段自动测量动作时刻，已保留原片范围。");
  const result=measured?await analyzeMotionVideo(root,file,range):null;
  if(result&&!result.points.length)warnings.push("未找到稳定的变化时刻，请手动标注关键帧。");
  const [x,y,w,h]=region;
  const roi=[x/100,y/100,Math.min(w/100,1-x/100),Math.min(h/100,1-y/100)];
  const marks=(result?.points??[]).flatMap(point=>{
    const second=source.start+point.frame/motionFps;
    if(second>=source.end)return [];
    const note=motionKinds[point.kind]+(point.kind==="rebound"&&point.evidence?.reversal!=="supported"?"（方向未确认）":"");
    return [{name:"signal-"+point.kind,frame:Math.min(frames-1,Math.round(point.frame*fps/motionFps)),
      note,source_mark:{id:source.id,second,basis:"media",roi,...(w===100&&h===100?{drawing:{kind:"frame"}}:{})}}];
  });
  const timingHint=marks.length?"画面变化候选，按镜内帧复核："+marks.map(m=>m.note+" F"+m.frame).join("、"):"";
  const layers=objects.map(({name,x,y},i)=>({id:"subject-"+(i+1),type:"other",content:name,at:{x,y},in:null,out:null}));
  return {scene:{
    title:title||`参考 ${source.start.toFixed(2)}–${source.end.toFixed(2)}s`,
    dur_frames:frames, intent:intent||title||"复核原片中的动作与构图", motion:motion||timingHint,
    camera,material,sound,style,layers,marks,carry:{reverse_source:source}
  },warnings};
}
