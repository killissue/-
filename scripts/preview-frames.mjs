import { readFile } from "node:fs/promises";
import { saveFramePreview } from "./lib/preview-frames.mjs";

const [requestPath,outPath,...extra]=process.argv.slice(2);
const previousPath=extra[0]==="--against"?extra[1]:undefined;
if(!requestPath||!outPath||!(extra.length===0||extra.length===2&&previousPath)) {
  console.error("用法：node scripts/preview-frames.mjs <请求.json> <新输出目录> [--against <之前的manifest.json>]");
  process.exit(2);
}
const request = JSON.parse(await readFile(requestPath,"utf8"));
console.log(JSON.stringify(await saveFramePreview(request,outPath,previousPath)));
