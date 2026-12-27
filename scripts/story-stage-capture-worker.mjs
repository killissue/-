// One frozen, validated stage per local Node worker. No UI actions, arbitrary
// paths or internet requests; the capture helper retains its loopback guard.
import {StringDecoder} from "node:string_decoder";
import {storyStageSchema} from "../shared/story-stage.ts";
import {captureStoryStageFrames} from "./lib/creative-preview.mjs";
import {storyExportLineLimit} from "../shared/story-export-profile.mjs";

const controller=new AbortController(), decoder=new StringDecoder("utf8");
let pending="",started=false,finished=false,resolveInput,rejectInput;
const input=new Promise((resolve,reject)=>{resolveInput=resolve;rejectInput=reject});
const fail=error=>{
  if(!started){started=true;rejectInput(error);}
  controller.abort(error);
};
function read(chunk){
  pending+=decoder.write(chunk);
  if(pending.length>1_100_000){fail(Error("影棚冻结场景超过输入上限"));return;}
  let at;
  while((at=pending.indexOf("\n"))!==-1){
    const line=pending.slice(0,at);pending=pending.slice(at+1);
    try{
      const value=JSON.parse(line);
      if(!started){started=true;resolveInput(value);}
      else if(value?.op==="cancel"&&Object.keys(value).length===1)controller.abort(Error("影棚导出已取消"));
      else throw Error("影棚捕获控制消息无效");
    }catch(error){fail(error);return;}
  }
}
process.stdin.on("data",read);
process.stdin.once("end",()=>{if(!finished)fail(Error("影棚捕获输入已关闭"));});
process.stdin.on("error",fail);
process.stdout.on("error",fail);
try{
  const raw=await input;
  if(!raw||typeof raw!=="object"||Object.keys(raw).some(k=>!["base","stage","fps","frames","render_mode","resolution"].includes(k)))throw Error("影棚捕获输入无效");
  const stage=storyStageSchema.parse(raw.stage);
  await captureStoryStageFrames({...raw,stage,signal:controller.signal},async(bytes,index,warnings)=>{
    controller.signal.throwIfAborted();
    const line=JSON.stringify({index,png:bytes.toString("base64"),warnings:warnings??[]})+"\n";
    if(line.length>storyExportLineLimit)throw Error("影棚帧超过传输上限");
    await new Promise((resolve,reject)=>process.stdout.write(line,error=>error?reject(error):resolve()));
  });
}catch(error){
  process.stderr.write((error instanceof Error?error.message:String(error)).slice(0,300)+"\n");
  process.exitCode=1;
}finally{
  finished=true;
  process.stdin.removeListener("data",read);
  process.stdin.destroy();
}
