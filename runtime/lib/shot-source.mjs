import { readFileSync,statSync } from "node:fs";
import { createRequire } from "node:module";
import { mediaTool, renderBrowser } from "./media-tools.mjs";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { shotFiles } from "../../shared/shot-files.mjs";

const resolver=createRequire(import.meta.url);
export const digest = text => createHash("sha256").update(text).digest("hex");
export async function shotSource(root,adapter) {
  const contents=await Promise.all(shotFiles(adapter).map(path=>readFile(resolve(root,path),"utf8")));
  return digest(JSON.stringify(contents));
}

// Compare the service's local tools with those actually resolved by the CLI.
// This only checks file availability and identity. It never launches software.
export function shotRuntime(root) {
  const missing=[],unknown=[],tools=[];
  for(const [name,locate] of [
    ["browser",()=>renderBrowser()],["ffmpeg",()=>mediaTool("ffmpeg",root)],
    ["ffprobe",()=>mediaTool("ffprobe",root)],
    ["vite",()=>resolver.resolve("vite/package.json")],
    ["playwright",()=>resolver.resolve("playwright/package.json")],
  ]) {
    try {
      const path=locate();
      const stat=statSync(path,{bigint:true});
      tools.push([name,path,String(stat.size),String(stat.mtimeNs)]);
    } catch(e) {
      const expected=["ENOENT","EACCES","MODULE_NOT_FOUND","ERR_MODULE_NOT_FOUND"].includes(e.code) ||
        /找不到本机|缺少本机|无法执行/.test(e.message);
      (expected?missing:unknown).push(name);
    }
  }
  const scripts=["scripts/live-preview.mjs","scripts/lib/video-output.mjs","scripts/lib/shot-source.mjs","scripts/lib/media-tools.mjs","scripts/lib/render-cache.mjs","package-lock.json"];
  const runtime=["runtime/lib/video-output.mjs","runtime/lib/shot-source.mjs","runtime/lib/media-tools.mjs"];
  const implementation=[...scripts,...runtime].flatMap(file=>{
    try{return [[file,digest(readFileSync(resolve(root,file)))]];}
    catch{if(file.startsWith("runtime/"))return [];unknown.push(file);return [[file,null]];}
  });
  return {missing,unknown,environment_hash:digest(JSON.stringify({tools,implementation,interval_cache:process.env.DIRECTOR_SHOT_INTERVAL_CACHE==="1"}))};
}
