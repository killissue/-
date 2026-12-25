// Real browser + FFmpeg preflight for the two newly surfaced 2D routes.
// Run with configured local browser: bun tests/capability-supply-render-e2e.ts [new-output-directory]
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {chromium} from "playwright";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {mediaTool,renderBrowser} from "../scripts/lib/media-tools.mjs";
import {SketchPicture} from "../client/src/SketchPicture";
import {sketchKeyframeSchema} from "../shared/design-sketch";
import type {Actions} from "../server/src/actions";
import type {z} from "zod";
const root=resolve(import.meta.dir,".."),app=await createApplication(root,testDir("supply-render-db"),true);
const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as z.output<typeof Actions.findCapabilityPaths.response>;
const target=process.argv[2]?resolve(process.argv[2]):testDir("supply-render-output");
if(process.argv[2])await mkdir(target);
const run=promisify(execFile);
const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
try{
 const dust=await call("findCapabilityPaths",{goal:{key:"dust",subject:"落罩",effect:"dust-emission",dimension:"2d",mode:"authored",
   output:"comparison-mp4",inputs:["shelter-shot-config"],outcome:"同镜头扬尘范围可改变"}});
 const title=await call("findCapabilityPaths",{goal:{key:"title",subject:"平面大标题",effect:"planar-graphics",dimension:"2d",mode:"authored",
   output:"svg",inputs:["caption-text"],outcome:"可见文字独立平面排版"}});
 assert(dust.routes.some(r=>r.plan.choices.some(c=>c.slug==="forma-motion"&&c.route==="shelter-dust-trial")));
 assert(title.routes.some(r=>r.plan.choices.some(c=>c.slug==="forma-svg"&&c.route==="planar-title")));
 assert(dust.routes.every(r=>r.status==="needs-runtime-check"));
 assert(title.routes.every(r=>r.status==="needs-runtime-check"));
 const input=resolve(target,"shelter.json"),preview=resolve(target,"shelter");
 await writeFile(input,JSON.stringify({scene:"shelter",start:0,end:60,base:{impact:1},trials:[{impact:1.5}],verify:true}));
 await run("node",["scripts/live-preview.mjs",input,preview],{cwd:root,env:{...process.env,DIRECTOR_DEBUG_BROWSER:renderBrowser()},timeout:180000,maxBuffer:2**20});
 const report=JSON.parse(await readFile(resolve(preview,"report.json"),"utf8"));
 const observed=report.reports[0];
 assert.equal(observed.verified,true);
 assert(observed.difference.frames>0&&observed.difference.first>=24&&observed.difference.last<41);
 assert(observed.difference.repeat_seek.identical);
 const video=resolve(preview,observed.video);
 await run(mediaTool("ffmpeg",root),["-v","error","-xerror","-i",video,"-f","null","-"]);
 const {stdout}=await run(mediaTool("ffprobe",root),["-v","error","-count_frames","-show_entries","stream=codec_type,width,height,r_frame_rate,nb_read_frames","-of","json",video]);
 const streams=JSON.parse(stdout).streams;
 assert.equal(streams.length,1);assert.deepEqual([streams[0].codec_type,streams[0].width,streams[0].height,streams[0].r_frame_rate,streams[0].nb_read_frames],["video",432,384,"30/1","60"]);

 // Use the existing SVG SketchPicture and native text layer rather than a
 // standalone fake SVG renderer. Actual browser layout and pixels are checked.
 const frame=sketchKeyframeSchema.parse({id:"frame-0",frame:0,background:"#182839",lockBackground:false,note:"",
  shapes:[{id:"title",kind:"text",name:"平面大标题",x:10,y:26,w:80,h:48,rotation:0,fill:"#f4ead8",stroke:"#f4ead8",
    border:false,shadow:false,opacity:100,text:"FORMA",note:"",font:"sans-serif",fontSize:185,fontWeight:700,textAlign:"center",
    locks:{position:false,color:false,order:false}}]});
 const markup=renderToStaticMarkup(createElement(SketchPicture,{frame,aspect:"wide",style:{width:"100%",height:"100%"}}));
 const svg=markup.replace("<svg ","<svg xmlns=\"http://www.w3.org/2000/svg\" ");
 assert(svg.includes("<text")&&svg.includes("FORMA"));
 await writeFile(resolve(target,"flat-title.svg"),svg,{flag:"wx"});
 const browser=await chromium.launch({headless:true,executablePath:renderBrowser()});
 try{
   const page=await browser.newPage({viewport:{width:1000,height:563},deviceScaleFactor:1});
   await page.route("**/*",r=>r.abort());
   await page.setContent("<!doctype html><meta charset=utf-8><style>html,body{margin:0;height:100%;overflow:hidden}</style>"+svg);
   await page.evaluate(()=>document.fonts.ready);
   const bounds=await page.evaluate(()=>{
     const text=document.querySelector("svg text")!,surface=document.querySelector("svg")!;
     const t=text.getBoundingClientRect(),s=surface.getBoundingClientRect();
     return {text:text.textContent,x:t.x,y:t.y,width:t.width,height:t.height,frameWidth:s.width,frameHeight:s.height};
   });
   assert.equal(bounds.text,"FORMA");assert(bounds.width>400&&bounds.height>100);
   assert(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=bounds.frameWidth&&bounds.y+bounds.height<=bounds.frameHeight);
   const first=await page.screenshot(),second=await page.screenshot();
   assert.equal(hash(first),hash(second));await writeFile(resolve(target,"flat-title.png"),first,{flag:"wx"});
   const evidence={dust:{...observed,decoded_streams:streams},title:{...bounds,repeat_png_sha256:hash(first)},routes:{dust,title}};
   await writeFile(resolve(target,"capability-render-evidence.json"),JSON.stringify(evidence,null,2),{flag:"wx"});
   console.log(JSON.stringify({dust:evidence.dust,title:evidence.title}));
 }finally{await browser.close();}
}finally{app.reader.raw.close();app.raw.close();}
