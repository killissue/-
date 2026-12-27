import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {spawn,execFileSync} from "node:child_process";
import {once} from "node:events";
import {createHash} from "node:crypto";
import {chromium} from "playwright";
const here=dirname(fileURLToPath(import.meta.url)),out=resolve(process.argv[2]??"work/vfx-rain-baseline");
await mkdir(out,{recursive:true});
execFileSync("bun",["build",resolve(here,"view.ts"),"--target=browser","--outfile",resolve(out,"bundle.js")],{stdio:"inherit"});
const bundle=await readFile(resolve(out,"bundle.js"),"utf8");
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#f4f0e5;color:#24413f;font:17px system-ui,"Noto Sans CJK SC",sans-serif}main{width:1280px;height:720px;padding:24px 46px}header{height:124px;position:relative}header span{font-size:11px;font-weight:800;letter-spacing:3px;color:#6d8177}h1{margin:3px 0;font-size:39px;line-height:1.1}header p{margin:8px 0;color:#56675e}.panels{display:grid;grid-template-columns:1fr 1fr;gap:24px}section{border:1px solid #c5cbbf;background:#fffdf7;padding:13px 17px;border-radius:6px}section h2{font-size:20px;margin:0 0 8px;display:flex;justify-content:space-between}small{font-weight:400;color:#68776c}canvas{display:block;border-radius:3px}section p{margin:6px 0 0;font-size:14px;color:#55665c}footer{height:60px;display:flex;align-items:center;gap:20px;font-size:14px;font-variant-numeric:tabular-nums}.bar{width:320px;height:5px;background:#cfd6c9}i{display:block;height:100%;background:#376c70}</style><body></body></html>`;
const browser=await chromium.launch({executablePath:process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
try{
 const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});const errors=[];page.on("pageerror",e=>errors.push(String(e)));
 await page.setContent(html);await page.addScriptTag({content:bundle});await page.waitForFunction(()=>typeof window.drawRain==="function");
 await page.evaluate(()=>document.fonts.ready);
 const snap=async f=>{const m=await page.evaluate(f=>window.drawRain(f),f);const pic=await page.screenshot({type:"png"});return [m,pic]};
 const [m1,b1]=await snap(60);await snap(130);const [m2,b2]=await snap(60);
 const sha=b=>createHash("sha256").update(b).digest("hex");
 if(sha(b1)!==sha(b2)||JSON.stringify(m1)!==JSON.stringify(m2))throw Error("actual frame determinism failed");
 const args=["-y","-f","image2pipe","-vcodec","png","-r","24","-i","-","-an","-c:v","libx264","-preset","fast","-crf","18","-pix_fmt","yuv420p","-movflags","+faststart",resolve(out,"vfx-rain-baseline.mp4")];
 const ff=spawn("ffmpeg",args,{stdio:["pipe","ignore","inherit"]});const done=once(ff,"exit");const checks=[];
 for(let f=0;f<144;f++){
   const [m,pic]=await snap(f);if(m.paper!==m.three||m.ids.length!==m.three)throw Error("adapter mismatch "+f);
   checks.push(m);if([0,24,60,108,143].includes(f))await writeFile(resolve(out,`frame-${f}.png`),pic);
   if(!ff.stdin.write(pic))await once(ff.stdin,"drain");
 }
 ff.stdin.end();const [code]=await done;if(code!==0||errors.length)throw Error("render failed "+code+" "+errors.join());
 const report={schema:"forma-vfx-baseline-evidence/v1",frames:144,fps:24,dimensions:[1280,720],firstFrameEmpty:checks[0].three===0,lastFrameEmpty:checks.at(-1).three===0,allAdapterCountsMatch:true,repeatedActualPngIdentical:true,sampleFrame60:sha(b1),contacts:checks.at(-1).contacts,maxVisible:Math.max(...checks.map(m=>m.three)),pageErrors:errors};
 await writeFile(resolve(out,"evidence.json"),JSON.stringify(report,null,2));console.log(report);
}finally{await browser.close()}
