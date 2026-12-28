import {spawn} from "node:child_process";
import {StringDecoder} from "node:string_decoder";
import {fileURLToPath} from "node:url";
import {renderNode} from "./media-tools.mjs";

import {storyExportPngLimit,storyExportLineLimit} from "../../shared/story-export-profile.mjs";

const lineLimit=storyExportLineLimit;
const inputLimit=1_000_000;
const pngLimit=storyExportPngLimit;
const helper=fileURLToPath(new URL("../../scripts/story-stage-capture-worker.mjs",import.meta.url));

/** Validate a single worker frame before it can reach the existing FFmpeg path. */
export function decodeStoryFrameMessage(line,expectedIndex){
  if(typeof line!=="string"||line.length>lineLimit)throw Error("影棚捕获帧传输超限");
  const item=JSON.parse(line);
  if(!item||typeof item!=="object"||Object.keys(item).some(k=>!["index","png","warnings"].includes(k))||
     item.index!==expectedIndex||typeof item.png!=="string"||item.png.length>Math.ceil(pngLimit/3)*4||
     !/^[A-Za-z0-9+/]+={0,2}$/.test(item.png)||!Array.isArray(item.warnings)||item.warnings.length>30||
     item.warnings.some(x=>typeof x!=="string"||x.length>150))throw Error("影棚捕获进程返回无效帧");
  const bytes=Buffer.from(item.png,"base64");
  if(bytes.length<33||bytes.length>pngLimit||bytes.toString("base64")!==item.png||
     bytes.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")throw Error("影棚捕获进程返回无效 PNG");
  return {bytes,index:item.index,warnings:item.warnings};
}

/** Windows pinned Bun cannot reliably launch Playwright/Chromium. Keep capture
 * in one standard Node process, retain one frozen scene and loopback guard,
 * and stream bounded PNG messages with backpressure to the unchanged encoder.
 * @param {Parameters<typeof import("./creative-preview.mjs").captureStoryStageFrames>[0]} input
 * @param {Parameters<typeof import("./creative-preview.mjs").captureStoryStageFrames>[1]} consume
 */
export async function captureStoryStageFramesViaNode(input,consume){
  const {signal,base,stage,frames,fps,render_mode="raster",resolution}=input;
  signal.throwIfAborted();
  const request=JSON.stringify({base,stage,frames,fps,render_mode,resolution})+"\n";
  if(Buffer.byteLength(request)>inputLimit)throw Error("影棚冻结场景超过输入上限");
  const child=spawn(renderNode(),[helper],{windowsHide:true,stdio:["pipe","pipe","pipe"]});
  let stderr="",stopping=false,killTimer;
  const closed=new Promise(resolve=>{
    child.once("error",error=>resolve({code:null,error}));
    child.once("close",code=>resolve({code}));
  });
  // Consume EPIPE even when cancellation races with a process exit.
  child.stdin.on("error",()=>{});
  child.stderr.setEncoding("utf8").on("data",chunk=>{stderr=(stderr+chunk).slice(-1000)});
  const stop=()=>{
    if(stopping)return;
    stopping=true;
    // Allow Playwright to close its own isolated browser first. The worker
    // also aborts if its parent's input pipe disappears.
    if(!child.stdin.destroyed)child.stdin.write('{"op":"cancel"}\n',()=>{});
    killTimer=setTimeout(()=>{child.kill();child.stdin.destroy();child.stdout.destroy();},20_000);
    killTimer.unref();
  };
  signal.addEventListener("abort",stop,{once:true});
  if(signal.aborted)stop();
  try{
    signal.throwIfAborted();
    await new Promise((resolve,reject)=>child.stdin.write(request,error=>error?reject(error):resolve()));
    const decoder=new StringDecoder("utf8");
    let pending="",received=0;
    for await(const chunk of child.stdout){
      signal.throwIfAborted();
      pending+=decoder.write(chunk);
      let at;
      while((at=pending.indexOf("\n"))!==-1){
        if(at>lineLimit||received>=frames)throw Error("影棚捕获帧数量或传输上限无效");
        const parsed=decodeStoryFrameMessage(pending.slice(0,at),received);
        pending=pending.slice(at+1);
        await consume(parsed.bytes,parsed.index,parsed.warnings);
        received++;
      }
      if(pending.length>lineLimit)throw Error("影棚捕获帧传输超限");
    }
    pending+=decoder.end();
    const exit=await closed;
    signal.throwIfAborted();
    if(pending.length||exit.code!==0||received!==frames)
      throw Error("Node 影棚捕获失败："+(exit.error?.message??stderr.trim()??"").slice(0,220));
  }catch(error){
    stop();
    child.stdout.destroy();
    await closed;
    throw error;
  }finally{
    if(killTimer)clearTimeout(killTimer);
    child.stdin.end();
    signal.removeEventListener("abort",stop);
  }
}
